/* Musani — live runtime for the Tauri desktop build.
 *
 * Injected into live/index.html by scripts/sync-live.mjs (never loaded by the HyperFrames
 * renderer, which keeps the composition deterministic). It:
 *   1. defines window.__AMP_LIVE__ synchronously so the composition script uses the live
 *      frame source instead of the baked FFT data;
 *   2. listens to the Rust backend's "viz://frame" / "viz://status" events;
 *   3. drives the composition's own paused GSAP timeline in real time (tl.seek every rAF),
 *      so all motion still comes from the HyperFrames composition;
 *   4. wires the desktop chrome: window-fit scaling, the theme selector (app/themes.js;
 *      left side cycles, right side opens a list; C / Shift+C keys), the animation-mode picker
 *      (left side cycles, right side opens a list; M cycles, 1..9 quick-picks the first nine; modes live in
 *      app/modes/*.js), the oscilloscope-waveform toggle (button + W key, persisted in
 *      localStorage) and keyboard shortcuts (F/F11 fullscreen, T always-on-top, Esc leave
 *      fullscreen). Window controls come from the native OS titlebar — the composition's
 *      Winamp titlebar is hidden in live.css.
 */
(function () {
  "use strict";

  var TAURI = window.__TAURI__ || null;
  if (!TAURI || !TAURI.event || !TAURI.core) {
    console.error("[musani] Tauri API not available — running without live audio");
    return;
  }
  var invoke = TAURI.core.invoke;

  // ------------------------------------------------------------------ live state
  // The composition timeline loops over the authored duration on the root clip; read it
  // lazily so the hook is ready before <body> (and #root) has been parsed.
  function compositionDuration() {
    var root = document.getElementById("root");
    var raw = root && root.getAttribute("data-duration");
    var parsed = parseFloat(raw);
    return isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  var live = {
    ready: false,
    startedAt: 0, // performance.now() when the capture went live
    status: { state: "starting", message: "" },
    frame: {
      data: new Array(28).fill(0),
      peak: new Array(28).fill(0),
      wave: new Array(64).fill(0),
      bass: 0,
      mid: 0,
      high: 0,
    },
  };
  var prevFrame = null;

  // Synchronous hook consumed by index.html (see `LIVE_API` there).
  window.__AMP_LIVE__ = {
    getFrame: function () {
      var f = prevFrame ? prevFrame : live.frame;
      var sec = live.startedAt ? Math.max(0, (performance.now() - live.startedAt) / 1000) : 0;
      return {
        data: f.data,
        peak: f.peak,
        wave: f.wave,
        bass: f.bass,
        mid: f.mid,
        high: f.high,
        elapsed: Math.floor(sec),
        tickFrac: (sec % 60) / 60,
      };
    },
  };
  Object.defineProperty(window.__AMP_LIVE__, "duration", {
    enumerable: true,
    get: compositionDuration,
  });

  // Renderer diagnostics (the debug_report IPC) stay off unless MUSANI_DEBUG_RENDER=1.
  var debug = { render: false };
  function initDebug() {
    return invoke("render_debug_enabled")
      .then(function (enabled) {
        debug.render = !!enabled;
      })
      .catch(function () {
        debug.render = false;
      });
  }

  function showStatus(text, cls, sticky) {
    var el = document.getElementById("live-status");
    if (!el) return;
    el.textContent = text;
    el.className = "on" + (cls ? " " + cls : "");
    el.style.opacity = "1";
    clearTimeout(showStatus.timer);
    if (sticky) return;
    showStatus.timer = setTimeout(function () {
      el.style.opacity = "0";
      showStatus.timer = setTimeout(function () {
        el.className = "";
      }, 700);
    }, 4500);
  }

  // Split selector buttons: left side cycles to the next option, right side (the arrow
  // zone) opens the dropdown list. Keyboard activation (detail === 0) acts like the left
  // side so Enter/Space still cycles, matching the original button behaviour.
  function isArrowClick(btn, e) {
    if (e.detail === 0) return false;
    var arrow = btn.querySelector(".mode-btn-arrow, .theme-btn-arrow");
    if (!arrow) return false;
    var btnRect = btn.getBoundingClientRect();
    var arrowRect = arrow.getBoundingClientRect();
    var scale = btnRect.height / Math.max(1, btn.offsetHeight) || 1;
    return e.clientX >= arrowRect.left - 4 * scale;
  }

  // ------------------------------------------------------------------ live audio bridge
  function listenFrame() {
    return TAURI.event.listen("viz://frame", function (ev) {
      var f = ev.payload || {};
      if (!f.bars || !f.peak || !f.wave) return;
      prevFrame = {
        data: f.bars,
        peak: f.peak,
        wave: f.wave,
        bass: f.bass || 0,
        mid: f.mid || 0,
        high: f.high || 0,
      };
      live.frame = prevFrame;
      live.ready = true;
    });
  }

  function listenStatus() {
    return TAURI.event.listen("viz://status", function (ev) {
      var s = ev.payload || {};
      live.status = s;
      updateSourceFromStatus(s);
      if (s.state === "live") {
        if (!live.startedAt) live.startedAt = performance.now();
        var name = String(s.label || s.device || s.target || "SYSTEM AUDIO").toUpperCase();
        showStatus("● LIVE · SYSTEM AUDIO · " + name, "", false);
      } else if (s.state === "silent") {
        showStatus("◌ NO SIGNAL · SOURCE IS SILENT", "warn", true);
      } else if (s.state === "starting") {
        showStatus("◌ CONNECTING TO SYSTEM AUDIO…", "warn", true);
      } else if (s.state === "reconnecting") {
        showStatus("◌ AUDIO LOST · RECONNECTING…", "warn", true);
      } else {
        showStatus("⚠ " + String(s.message || "AUDIO CAPTURE ERROR").toUpperCase(), "err", true);
      }
    });
  }

  // ------------------------------------------------------------------ audio source picker
  // The Rust backend lists PipeWire output sinks (`list_audio_sources`) and switches the
  // capture target live (`set_audio_target`). "@DEFAULT_SINK@" follows the default output;
  // the backend watches default-sink changes and restarts pw-record automatically. The
  // choice is remembered in localStorage unless MUSANI_AUDIO_TARGET was set at launch.
  var SOURCE_STORAGE_KEY = "musani-source";
  var audioSource = {
    target: "@DEFAULT_SINK@",
    defaultSink: "",
    defaultLabel: "",
    envTarget: null,
    sources: [],
    button: null,
    menu: null,
    open: false,
  };

  function sourceLabelFor(target) {
    if (!target || target === "@DEFAULT_SINK@") return "DEFAULT OUTPUT";
    for (var i = 0; i < audioSource.sources.length; i++) {
      if (audioSource.sources[i].target === target) {
        return audioSource.sources[i].label || audioSource.sources[i].target;
      }
    }
    return target;
  }

  function renderSourceButton() {
    if (!audioSource.button) return;
    var label = sourceLabelFor(audioSource.target);
    audioSource.button.querySelector(".source-btn-v").textContent = label;
    var desc =
      audioSource.target === "@DEFAULT_SINK@"
        ? "Following default output: " +
          (audioSource.defaultLabel || audioSource.defaultSink || "system default")
        : "Capturing: " + label;
    audioSource.button.title = "Choose audio source (" + desc + ")";
    audioSource.button.setAttribute("aria-label", "Choose audio source, current " + label);
  }

  function renderSourceMenu() {
    var menu = audioSource.menu;
    if (!menu) return;
    while (menu.firstChild) menu.removeChild(menu.firstChild);

    var title = document.createElement("div");
    title.className = "source-menu-title";
    title.textContent = "Audio source";
    menu.appendChild(title);

    var addItem = function (target, label, sub, active) {
      var item = document.createElement("button");
      item.type = "button";
      item.className = "source-item" + (active ? " active" : "");
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", active ? "true" : "false");
      item.title = label + (sub ? " — " + sub : "");
      var dot = document.createElement("span");
      dot.className = "source-item-dot";
      item.appendChild(dot);
      var text = document.createElement("span");
      text.className = "source-item-text";
      var l = document.createElement("span");
      l.className = "source-item-label";
      l.textContent = label;
      text.appendChild(l);
      var s = document.createElement("span");
      s.className = "source-item-sub";
      s.textContent = sub;
      text.appendChild(s);
      item.appendChild(text);
      item.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        selectSource(target);
      });
      menu.appendChild(item);
    };

    var defaultSub = audioSource.defaultLabel || audioSource.defaultSink || "system default";
    addItem(
      "@DEFAULT_SINK@",
      "FOLLOW DEFAULT OUTPUT",
      defaultSub,
      audioSource.target === "@DEFAULT_SINK@"
    );

    var foundActive = audioSource.target === "@DEFAULT_SINK@";
    for (var i = 0; i < audioSource.sources.length; i++) {
      var src = audioSource.sources[i];
      if (src.target === audioSource.target) foundActive = true;
      var sub = src.is_default ? src.target + " · DEFAULT" : src.target;
      addItem(src.target, src.label || src.target, sub, src.target === audioSource.target);
    }
    if (!audioSource.sources.length) {
      var empty = document.createElement("div");
      empty.className = "source-menu-empty";
      empty.textContent = "No PipeWire output sinks found";
      menu.appendChild(empty);
    }
    if (!foundActive) {
      // Configured via MUSANI_AUDIO_TARGET (or a disconnected device): keep it visible.
      addItem(audioSource.target, audioSource.target, "selected at launch", true);
    }
  }

  function closeSourceMenu() {
    if (!audioSource.menu) return;
    audioSource.open = false;
    audioSource.menu.classList.remove("open");
    if (audioSource.button) audioSource.button.setAttribute("aria-expanded", "false");
  }

  function positionSourceMenu() {
    if (!audioSource.menu || !audioSource.button || !audioSource.button.parentNode) return;
    var parent = audioSource.button.parentNode;
    var right = parent.offsetWidth - (audioSource.button.offsetLeft + audioSource.button.offsetWidth);
    audioSource.menu.style.right = Math.max(0, right) + "px";
  }

  function openSourceMenu() {
    if (!audioSource.menu) return;
    closeModeMenu();
    closeThemeMenu();
    audioSource.open = true;
    renderSourceMenu();
    positionSourceMenu();
    audioSource.menu.classList.add("open");
    if (audioSource.button) audioSource.button.setAttribute("aria-expanded", "true");
  }

  function selectSource(target) {
    closeSourceMenu();
    if (target === audioSource.target) return;
    invoke("set_audio_target", { target: target })
      .then(function () {
        audioSource.target = target;
        try {
          localStorage.setItem(SOURCE_STORAGE_KEY, target);
        } catch (err) {
          /* localStorage unavailable — source still applies for this session */
        }
        renderSourceButton();
        if (audioSource.open) renderSourceMenu();
        showStatus("◌ SWITCHING AUDIO SOURCE…", "warn", true);
      })
      .catch(function (err) {
        showStatus(
          "⚠ COULD NOT SWITCH AUDIO SOURCE · " + String(err).toUpperCase(),
          "err",
          true
        );
      });
  }

  function refreshSources() {
    return invoke("list_audio_sources").then(function (p) {
      if (!p) return;
      audioSource.sources = p.sources || [];
      audioSource.defaultSink = p.default_sink || "";
      audioSource.defaultLabel = p.default_label || "";
      audioSource.envTarget = p.env_target || null;
      if (typeof p.target === "string") audioSource.target = p.target;
      renderSourceButton();
      if (audioSource.open) renderSourceMenu();
    });
  }

  function initAudioSource() {
    return invoke("list_audio_sources")
      .then(function (p) {
        audioSource.sources = (p && p.sources) || [];
        audioSource.defaultSink = (p && p.default_sink) || "";
        audioSource.defaultLabel = (p && p.default_label) || "";
        audioSource.envTarget = (p && p.env_target) || null;
        audioSource.target = (p && p.target) || "@DEFAULT_SINK@";
        renderSourceButton();

        if (!audioSource.envTarget) {
          var saved = null;
          try {
            saved = localStorage.getItem(SOURCE_STORAGE_KEY);
          } catch (err) {
            saved = null;
          }
          if (saved && saved !== audioSource.target) {
            var valid = saved === "@DEFAULT_SINK@";
            if (!valid) {
              for (var i = 0; i < audioSource.sources.length; i++) {
                if (audioSource.sources[i].target === saved) {
                  valid = true;
                  break;
                }
              }
            }
            if (valid) {
              return invoke("set_audio_target", { target: saved }).then(function () {
                audioSource.target = saved;
                renderSourceButton();
                renderSourceMenu();
              });
            }
            try {
              localStorage.removeItem(SOURCE_STORAGE_KEY);
            } catch (err) {
              /* ignore */
            }
          }
        }
        renderSourceMenu();
      })
      .catch(function (err) {
        console.error("[musani] could not list audio sources", err);
        renderSourceButton();
        renderSourceMenu();
      });
  }

  function updateSourceFromStatus(s) {
    if (!s || typeof s !== "object") return;
    var changed = false;
    if (typeof s.target === "string" && s.target && s.target !== audioSource.target) {
      audioSource.target = s.target;
      changed = true;
    }
    if (s.target === "@DEFAULT_SINK@" && s.device && s.device !== audioSource.defaultSink) {
      audioSource.defaultSink = s.device;
      audioSource.defaultLabel = s.label || s.device;
      changed = true;
    }
    if (changed) {
      renderSourceButton();
      if (audioSource.open) renderSourceMenu();
    }
  }

  function setupSource(parentEl) {
    var btn = document.createElement("button");
    btn.id = "source-btn";
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML =
      '<span class="source-btn-dot"></span>' +
      '<span class="ctrl-text">' +
      '<span class="source-btn-k">Source</span>' +
      '<span class="source-btn-v"></span>' +
      "</span>" +
      '<span class="source-btn-arrow" aria-hidden="true"></span>';
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (audioSource.open) {
        closeSourceMenu();
      } else {
        openSourceMenu();
        refreshSources().catch(function () {});
      }
    });
    parentEl.appendChild(btn);

    var menu = document.createElement("div");
    menu.id = "source-menu";
    menu.className = "source-menu";
    menu.setAttribute("role", "menu");
    parentEl.appendChild(menu);
    audioSource.button = btn;
    audioSource.menu = menu;
    renderSourceButton();
    renderSourceMenu();

    document.addEventListener("mousedown", function (e) {
      if (!audioSource.open) return;
      if (btn.contains(e.target) || menu.contains(e.target)) return;
      closeSourceMenu();
    });
  }

  // ------------------------------------------------------------------ animation modes
  // Modes are registered in app/modes/*.js (window.__AMP_MODES__.list). Index 0 is the
  // composition's own DOM bars; canvas modes render over the analyzer panel while the
  // runtime keeps seeking the GSAP timeline as usual.
  var MODE_STORAGE_KEY = "musani-mode";
  var modeDefs =
    (window.__AMP_MODES__ && window.__AMP_MODES__.list) || [
      { id: "spectrum", label: "SPECTRUM BARS", create: null },
    ];
  var mode = {
    index: 0,
    id: modeDefs[0].id,
    instance: null,
    canvas: null,
    analyzer: null,
    button: null,
    menu: null,
    open: false,
    root: null,
    lastFrame: null,
    lastTime: 0,
  };

  function renderModeLabel() {
    if (!mode.button) return;
    var def = modeDefs[mode.index];
    mode.button.querySelector(".mode-btn-k").textContent =
      "Animation " + (mode.index + 1) + " / " + modeDefs.length;
    mode.button.querySelector(".mode-btn-v").textContent = def.label;
    mode.button.title = "Click to cycle animation · click arrow for list (M = next, 1–9 = quick pick)";
    mode.button.setAttribute(
      "aria-label",
      "Cycle animation, current " + def.label + "; open animation list from the right side"
    );
  }

  function renderModeMenu() {
    var menu = mode.menu;
    if (!menu) return;
    while (menu.firstChild) menu.removeChild(menu.firstChild);

    var title = document.createElement("div");
    title.className = "mode-menu-title";
    title.textContent = "Animation mode";
    menu.appendChild(title);

    for (var i = 0; i < modeDefs.length; i++) {
      (function (index) {
        var def = modeDefs[index];
        var active = index === mode.index;
        var item = document.createElement("button");
        item.type = "button";
        item.className = "mode-item" + (active ? " active" : "");
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", active ? "true" : "false");
        item.title = def.label + (index < 9 ? " (key " + (index + 1) + ")" : "");
        var key = document.createElement("span");
        key.className = "mode-item-key";
        key.textContent = String(index + 1);
        item.appendChild(key);
        var label = document.createElement("span");
        label.className = "mode-item-label";
        label.textContent = def.label;
        item.appendChild(label);
        item.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          closeModeMenu();
          if (index !== mode.index) setMode(index);
        });
        menu.appendChild(item);
      })(i);
    }
  }

  function positionModeMenu() {
    if (!mode.menu || !mode.button || !mode.button.parentNode) return;
    var parent = mode.button.parentNode;
    var right = parent.offsetWidth - (mode.button.offsetLeft + mode.button.offsetWidth);
    mode.menu.style.right = Math.max(0, right) + "px";
  }

  function closeModeMenu() {
    if (!mode.menu) return;
    mode.open = false;
    mode.menu.classList.remove("open");
    if (mode.button) mode.button.setAttribute("aria-expanded", "false");
  }

  function openModeMenu() {
    if (!mode.menu) return;
    closeSourceMenu();
    closeThemeMenu();
    mode.open = true;
    renderModeMenu();
    positionModeMenu();
    mode.menu.classList.add("open");
    if (mode.button) mode.button.setAttribute("aria-expanded", "true");
  }

  function setMode(index) {
    var n = modeDefs.length;
    var i = ((index % n) + n) % n;
    var def = modeDefs[i];
    mode.index = i;
    mode.id = def.id;
    try {
      localStorage.setItem(MODE_STORAGE_KEY, def.id);
    } catch (err) {
      /* localStorage unavailable — mode still applies for this session */
    }

    if (mode.instance && typeof mode.instance.destroy === "function") {
      try {
        mode.instance.destroy();
      } catch (err) {
        console.error("[musani] mode destroy failed", err);
      }
    }
    mode.instance = null;
    var alt = typeof def.create === "function";
    if (mode.analyzer) mode.analyzer.classList.toggle("alt-mode", alt);
    if (alt) {
      if (!mode.canvas) {
        mode.canvas = document.createElement("canvas");
        mode.canvas.className = "mode-canvas";
        mode.canvas.setAttribute("aria-hidden", "true");
        mode.analyzer.appendChild(mode.canvas);
      }
      mode.canvas.style.display = "block";
      try {
        mode.instance = def.create(mode.canvas);
      } catch (err) {
        console.error("[musani] failed to start mode " + def.id, err);
        mode.instance = null;
      }
    } else if (mode.canvas) {
      mode.canvas.style.display = "none";
    }
    if (mode.root) mode.root.setAttribute("data-anim-mode", def.id);
    renderModeLabel();
    if (mode.open) {
      renderModeMenu();
      positionModeMenu();
    }
    if (mode.instance && typeof mode.instance.render === "function") {
      mode.instance.render(mode.lastFrame || live.frame, mode.lastTime, {
        scope: scope.enabled,
      });
    }
  }

  function cycleMode(step) {
    setMode(mode.index + (step || 1));
  }

  function tickModes(frame, t) {
    mode.lastFrame = frame;
    mode.lastTime = t;
    if (mode.instance && typeof mode.instance.render === "function") {
      mode.instance.render(frame, t, { scope: scope.enabled });
    }
  }

  function setupModes(parentEl) {
    mode.root = document.getElementById("root");
    mode.analyzer = document.querySelector(".analyzer");
    var btn = document.createElement("button");
    btn.id = "mode-btn";
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML =
      '<span class="mode-btn-dot"></span>' +
      '<span class="ctrl-text">' +
      '<span class="mode-btn-k"></span>' +
      '<span class="mode-btn-v"></span>' +
      "</span>" +
      '<span class="mode-btn-arrow" aria-hidden="true"></span>';
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isArrowClick(btn, e)) {
        if (mode.open) {
          closeModeMenu();
        } else {
          openModeMenu();
        }
      } else {
        cycleMode(1);
      }
    });
    parentEl.appendChild(btn);
    var menu = document.createElement("div");
    menu.id = "mode-menu";
    menu.className = "mode-menu";
    menu.setAttribute("role", "menu");
    parentEl.appendChild(menu);
    mode.button = btn;
    mode.menu = menu;
    renderModeMenu();
    document.addEventListener("mousedown", function (e) {
      if (!mode.open) return;
      if (btn.contains(e.target) || menu.contains(e.target)) return;
      closeModeMenu();
    });
    var initial = 0;
    try {
      var saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved) {
        for (var i = 0; i < modeDefs.length; i++) {
          if (modeDefs[i].id === saved) {
            initial = i;
            break;
          }
        }
      }
    } catch (err) {
      /* localStorage unavailable — start on the default mode */
    }
    setMode(initial);
  }

  // ------------------------------------------------------------------ oscilloscope toggle
  // Hides the oscilloscope waveform everywhere: the default OSC panel and the wave trace
  // drawn inside the canvas modes. The choice is remembered in localStorage.
  var SCOPE_STORAGE_KEY = "musani-scope";
  var scope = { enabled: true, button: null };

  function renderScopeLabel() {
    if (!scope.button) return;
    scope.button.querySelector(".scope-btn-v").textContent = scope.enabled ? "ON" : "OFF";
    scope.button.classList.toggle("off", !scope.enabled);
    scope.button.setAttribute("aria-pressed", scope.enabled ? "true" : "false");
    scope.button.title = "Toggle oscilloscope waveform (W)";
  }

  function applyScope() {
    document.documentElement.classList.toggle("scope-off", !scope.enabled);
    renderScopeLabel();
    if (mode.instance && typeof mode.instance.render === "function") {
      mode.instance.render(mode.lastFrame || live.frame, mode.lastTime, {
        scope: scope.enabled,
      });
    }
  }

  function setScope(enabled) {
    scope.enabled = !!enabled;
    try {
      localStorage.setItem(SCOPE_STORAGE_KEY, scope.enabled ? "on" : "off");
    } catch (err) {
      /* localStorage unavailable — scope state still applies for this session */
    }
    applyScope();
  }

  function toggleScope() {
    setScope(!scope.enabled);
  }

  function setupScope(parentEl) {
    try {
      scope.enabled = localStorage.getItem(SCOPE_STORAGE_KEY) !== "off";
    } catch (err) {
      scope.enabled = true;
    }
    var btn = document.createElement("button");
    btn.id = "scope-btn";
    btn.type = "button";
    btn.innerHTML =
      '<span class="scope-btn-dot"></span>' +
      '<span class="ctrl-text">' +
      '<span class="scope-btn-k">Waveform</span>' +
      '<span class="scope-btn-v"></span>' +
      "</span>";
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      toggleScope();
    });
    parentEl.appendChild(btn);
    scope.button = btn;
    applyScope();
  }

  // ------------------------------------------------------------------ color themes
  // Themes are defined in app/themes.js (window.__AMP_THEMES__). Applying a theme sets
  // CSS custom properties on <html> for the whole app chrome AND swaps the palette that
  // the canvas modes' shared cache (app/modes/00-core.js) resolves for the animations.
  // Saved in localStorage.
  var theme = { index: 0, button: null, menu: null, open: false };

  function themeDefs() {
    return (window.__AMP_THEMES__ && window.__AMP_THEMES__.list) || [];
  }

  function renderThemeLabel() {
    if (!theme.button) return;
    var defs = themeDefs();
    if (!defs.length) return;
    var def = defs[theme.index];
    theme.button.querySelector(".theme-btn-k").textContent =
      "Theme " + (theme.index + 1) + " / " + defs.length;
    theme.button.querySelector(".theme-btn-v").textContent = def.label;
    theme.button.title = "Click to cycle theme · click arrow for list (C / Shift+C)";
    theme.button.setAttribute(
      "aria-label",
      "Cycle color theme, current " + def.label + "; open theme list from the right side"
    );
  }

  function themeSwatchStyle(def) {
    var c = def.canvas || {};
    var rgb = function (v) {
      return "rgb(" + v[0] + ", " + v[1] + ", " + v[2] + ")";
    };
    if (!c.accent || !c.accent2 || !c.accent3) return "";
    return (
      "linear-gradient(135deg, " +
      rgb(c.accent) +
      " 0%, " +
      rgb(c.accent2) +
      " 50%, " +
      rgb(c.accent3) +
      " 100%)"
    );
  }

  function renderThemeMenu() {
    var menu = theme.menu;
    if (!menu) return;
    var defs = themeDefs();
    while (menu.firstChild) menu.removeChild(menu.firstChild);

    var title = document.createElement("div");
    title.className = "theme-menu-title";
    title.textContent = "Color theme";
    menu.appendChild(title);

    for (var i = 0; i < defs.length; i++) {
      (function (index) {
        var def = defs[index];
        var active = index === theme.index;
        var item = document.createElement("button");
        item.type = "button";
        item.className = "theme-item" + (active ? " active" : "");
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", active ? "true" : "false");
        item.title = def.label;
        var swatch = document.createElement("span");
        swatch.className = "theme-item-swatch";
        var bg = themeSwatchStyle(def);
        if (bg) swatch.style.background = bg;
        item.appendChild(swatch);
        var label = document.createElement("span");
        label.className = "theme-item-label";
        label.textContent = def.label;
        item.appendChild(label);
        item.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          closeThemeMenu();
          if (index !== theme.index) setTheme(index);
        });
        menu.appendChild(item);
      })(i);
    }
  }

  function positionThemeMenu() {
    if (!theme.menu || !theme.button || !theme.button.parentNode) return;
    var parent = theme.button.parentNode;
    var right = parent.offsetWidth - (theme.button.offsetLeft + theme.button.offsetWidth);
    theme.menu.style.right = Math.max(0, right) + "px";
  }

  function closeThemeMenu() {
    if (!theme.menu) return;
    theme.open = false;
    theme.menu.classList.remove("open");
    if (theme.button) theme.button.setAttribute("aria-expanded", "false");
  }

  function openThemeMenu() {
    if (!theme.menu) return;
    closeSourceMenu();
    closeModeMenu();
    theme.open = true;
    renderThemeMenu();
    positionThemeMenu();
    theme.menu.classList.add("open");
    if (theme.button) theme.button.setAttribute("aria-expanded", "true");
  }

  function setTheme(index) {
    var api = window.__AMP_THEMES__;
    if (!api || !api.list || !api.list.length) return;
    var n = api.list.length;
    var i = ((index % n) + n) % n;
    var def = api.apply(i) || api.list[i];
    theme.index = i;
    try {
      if (api.storageKey) localStorage.setItem(api.storageKey, def.id);
    } catch (err) {
      /* localStorage unavailable — theme still applies for this session */
    }
    renderThemeLabel();
    if (theme.open) {
      renderThemeMenu();
      positionThemeMenu();
    }
  }

  function cycleTheme(step) {
    if (!themeDefs().length) return;
    setTheme(theme.index + (step || 1));
  }

  function setupThemes(parentEl) {
    var api = window.__AMP_THEMES__;
    if (!api || !api.list || !api.list.length) return;
    theme.index = typeof api.index === "number" ? api.index : 0;
    api.apply(theme.index);
    var btn = document.createElement("button");
    btn.id = "theme-btn";
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML =
      '<span class="theme-btn-dot"></span>' +
      '<span class="ctrl-text">' +
      '<span class="theme-btn-k"></span>' +
      '<span class="theme-btn-v"></span>' +
      "</span>" +
      '<span class="theme-btn-arrow" aria-hidden="true"></span>';
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isArrowClick(btn, e)) {
        if (theme.open) {
          closeThemeMenu();
        } else {
          openThemeMenu();
        }
      } else {
        cycleTheme(1);
      }
    });
    parentEl.appendChild(btn);
    var menu = document.createElement("div");
    menu.id = "theme-menu";
    menu.className = "theme-menu";
    menu.setAttribute("role", "menu");
    parentEl.appendChild(menu);
    theme.button = btn;
    theme.menu = menu;
    renderThemeLabel();
    renderThemeMenu();
    document.addEventListener("mousedown", function (e) {
      if (!theme.open) return;
      if (btn.contains(e.target) || menu.contains(e.target)) return;
      closeThemeMenu();
    });
  }

  // ------------------------------------------------------------------ desktop chrome
  function setupChrome() {
    document.documentElement.classList.add("live");
    var byId = function (id) {
      return document.getElementById(id);
    };

    // static brand lockup for the top rail (the offline render keeps its scrolling marquee)
    byId("marquee-text").innerHTML =
      '<span class="brand-mark" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24">' +
      '<rect x="3" y="10" width="4" height="9" rx="1"/>' +
      '<rect x="10" y="4" width="4" height="15" rx="1"/>' +
      '<rect x="17" y="8" width="4" height="11" rx="1"/>' +
      "</svg>" +
      "</span>" +
      '<span class="brand-name">MUSANI</span>' +
      '<span class="brand-rule" aria-hidden="true"></span>' +
      '<span class="brand-sub">System audio monitor</span>';
    var timeLbl = document.querySelector(".time-panel .lbl");
    if (timeLbl) timeLbl.textContent = "Elapsed time";
    var levelsPanel = document.querySelector(".levels-panel");
    if (levelsPanel && !levelsPanel.querySelector(".rack-heading")) {
      var levelsHeading = document.createElement("div");
      levelsHeading.className = "rack-heading";
      levelsHeading.textContent = "Signal levels";
      levelsPanel.insertBefore(levelsHeading, levelsPanel.firstChild);
    }
    var statKeys = ["Input", "Capture", "Analysis", "Engine"];
    var statText = ["SYSTEM AUDIO", "PIPEWIRE", "28-BAND FFT", "HYPERFRAMES"];
    var statKeyEls = document.querySelectorAll(".stat-row .k");
    for (var j = 0; j < statKeyEls.length; j++) {
      if (statKeys[j]) statKeyEls[j].textContent = statKeys[j];
    }
    var statVals = document.querySelectorAll(".stat-row .v");
    for (var i = 0; i < statVals.length; i++) {
      if (statText[i]) statVals[i].textContent = statText[i];
    }
    var sub = document.querySelector(".time-sub");
    if (sub) sub.textContent = "PIPEWIRE MONITOR · 44.1 KHZ · LIVE";
    document.title = "Musani";

    var statusEl = byId("live-status");
    if (statusEl) statusEl.style.transition = "opacity 0.6s ease";

    // the 1920x1080 composition is scaled to fit the window (letterboxed, crisp text)
    var rootEl = byId("root");
    var fit = function () {
      var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      rootEl.style.transform = "scale(" + s.toFixed(5) + ")";
    };
    window.addEventListener("resize", fit);
    fit();

    var controls = document.createElement("div");
    controls.id = "live-controls";
    rootEl.appendChild(controls);
    setupSource(controls);
    setupModes(controls);
    setupScope(controls);
    setupThemes(controls);

    // window controls come from the native OS titlebar (the in-window titlebar is hidden
    // in live.css), so there are no fake Winamp buttons or drag regions to wire here

    // keyboard: F / F11 = fullscreen, Esc = leave fullscreen, T = always on top,
    // M = next animation, 1..9 = pick an animation directly, W = toggle waveform,
    // C = next color theme, Shift+C = previous theme
    window.addEventListener("keydown", function (e) {
      // leave modified shortcuts (Ctrl/Alt/Meta) to the OS/webview and ignore auto-repeat
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (e.key === "f" || e.key === "F" || e.key === "F11") {
        e.preventDefault();
        invoke("toggle_fullscreen").catch(function () {});
      } else if (e.key === "Escape") {
        if (audioSource.open) {
          e.preventDefault();
          closeSourceMenu();
        } else if (mode.open) {
          e.preventDefault();
          closeModeMenu();
        } else if (theme.open) {
          e.preventDefault();
          closeThemeMenu();
        } else {
          invoke("exit_fullscreen").catch(function () {});
        }
      } else if (e.key === "t" || e.key === "T") {
        invoke("toggle_always_on_top").catch(function () {});
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        cycleMode(1);
      } else if (e.key === "w" || e.key === "W") {
        e.preventDefault();
        toggleScope();
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        cycleTheme(e.shiftKey ? -1 : 1);
      } else if (e.key >= "1" && e.key <= "9") {
        var pick = parseInt(e.key, 10) - 1;
        if (pick < modeDefs.length) {
          e.preventDefault();
          setMode(pick);
        }
      }
    });
  }

  // ------------------------------------------------------------------ real-time loop
  function startLoop() {
    var timelines = window.__timelines || {};
    var tl = timelines.main;
    if (!tl) {
      console.error("[musani] composition timeline (window.__timelines.main) not found");
      return;
    }
    var DUR = compositionDuration();
    if (!DUR) {
      console.error("[musani] #root is missing a valid data-duration");
    }
    var bars = document.querySelectorAll(".bar");
    var poly = document.getElementById("scope-line");
    var timeEl = document.getElementById("time-display");
    var t0 = performance.now();
    var frames = 0;
    var lastReport = { at: t0, frames: 0 };

    function loop() {
      var nowMs = performance.now();
      var t = DUR > 0 ? ((nowMs - t0) / 1000) % DUR : 0;
      tl.seek(t, false); // drive the composition's own paused timeline
      tickModes(live.frame, t);
      frames++;
      // diagnostics for the automated smoke test; gated so normal runs do no JSON/IPC work
      if (debug.render && frames % 30 === 0) {
        var heights = [];
        for (var i = 0; i < bars.length; i++) {
          heights.push(Number((parseFloat(bars[i].style.height) || 0).toFixed(1)));
        }
        var fps = (frames - lastReport.frames) / Math.max(0.001, (nowMs - lastReport.at) / 1000);
        lastReport = { at: nowMs, frames: frames };
        invoke("debug_report", {
          payload: {
            t: Number(t.toFixed(2)),
            frames: frames,
            fps: Number(fps.toFixed(1)),
            bars: heights,
            wavePoints: (poly.getAttribute("points") || "").trim().split(/\s+/).filter(Boolean).length,
            levels: { bass: live.frame.bass, mid: live.frame.mid, high: live.frame.high },
            time: timeEl.textContent,
            mode: mode.id,
            scope: scope.enabled,
            theme: (themeDefs()[theme.index] || {}).id || "default",
            source: audioSource.target,
            status: live.status.state,
            ready: live.ready,
          },
        }).catch(function () {});
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  function boot() {
    setupChrome();
    Promise.all([listenFrame(), listenStatus(), initDebug()])
      .then(function () {
        return initAudioSource();
      })
      .then(function () {
        return invoke("start_capture");
      })
      .catch(function (err) {
        showStatus("⚠ LIVE BRIDGE ERROR · " + String(err), "err", true);
      });
    startLoop();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
