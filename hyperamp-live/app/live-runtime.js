/* HyperAmp Live — live runtime for the Tauri desktop build.
 *
 * Injected into live/index.html by scripts/sync-live.mjs (never loaded by the HyperFrames
 * renderer, which keeps the composition deterministic). It:
 *   1. defines window.__AMP_LIVE__ synchronously so the composition script uses the live
 *      frame source instead of the baked FFT data;
 *   2. listens to the Rust backend's "viz://frame" / "viz://status" events;
 *   3. drives the composition's own paused GSAP timeline in real time (tl.seek every rAF),
 *      so all motion still comes from the HyperFrames composition;
 *   4. wires the desktop chrome: window-fit scaling, titlebar drag region, Winamp buttons,
 *      keyboard shortcuts (F/F11 fullscreen, T always-on-top, Esc leave fullscreen).
 */
(function () {
  "use strict";

  var TAURI = window.__TAURI__ || null;
  if (!TAURI || !TAURI.event || !TAURI.core) {
    console.error("[hyperamp-live] Tauri API not available — running without live audio");
    return;
  }
  var invoke = TAURI.core.invoke;

  // ------------------------------------------------------------------ live state
  var DUR = 16; // the composition timeline loops over its authored duration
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
    duration: DUR,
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
      if (s.state === "live") {
        if (!live.startedAt) live.startedAt = performance.now();
        showStatus("● LIVE · SYSTEM AUDIO · " + (s.target || ""), "", false);
      } else if (s.state === "starting") {
        showStatus("◌ CONNECTING TO SYSTEM AUDIO…", "warn", true);
      } else if (s.state === "reconnecting") {
        showStatus("◌ AUDIO LOST · RECONNECTING…", "warn", true);
      } else {
        showStatus("⚠ " + String(s.message || "AUDIO CAPTURE ERROR").toUpperCase(), "err", true);
      }
    });
  }

  // ------------------------------------------------------------------ desktop chrome
  function setupChrome() {
    document.documentElement.classList.add("live");
    var byId = function (id) {
      return document.getElementById(id);
    };

    // live copy for the marquee (two identical copies so the scroll loop is seamless)
    var part =
      '<span class="note">♪</span> LIVE SYSTEM AUDIO <span class="dot">·</span> CAPTURED FROM THE PIPEWIRE MONITOR <span class="dot">·</span> 28-BAND LIVE FFT <span class="dot">·</span> REAL-TIME GSAP TIMELINE <span class="dot">·</span> HYPERFRAMES COMPOSITION <span class="dot">·</span> ';
    byId("marquee-text").innerHTML = part + part;
    byId("page-caption").innerHTML =
      "HYPERAMP LIVE <i>·</i> SYSTEM AUDIO REACTIVE <i>·</i> <b>28-BAND LIVE FFT</b> <i>·</i> 60 FPS";
    var statText = ["LIVE INPUT", "SYSTEM AUDIO", "28-BAND FFT", "HYPERFRAMES LIVE"];
    var statVals = document.querySelectorAll(".stat-row .v");
    for (var i = 0; i < statVals.length; i++) {
      if (statText[i]) statVals[i].textContent = statText[i];
    }
    var sub = document.querySelector(".time-sub");
    if (sub) sub.textContent = "PIPEWIRE MONITOR · 44.1 KHZ · LIVE";
    document.title = "HyperAmp Live";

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

    // window chrome: drag region on the titlebar + the three Winamp buttons
    var drag = document.querySelectorAll(
      ".titlebar, .titlebar .app-icon, .titlebar .title-text, .titlebar .title-spacer"
    );
    for (var d = 0; d < drag.length; d++) drag[d].setAttribute("data-tauri-drag-region", "");
    var actions = ["minimize", "maximize", "close"];
    var btns = document.querySelectorAll(".win-btn");
    for (var b = 0; b < btns.length; b++) {
      (function (btn, action) {
        btn.addEventListener("click", function () {
          invoke("window_control", { action: action }).catch(function () {});
        });
      })(btns[b], actions[b]);
    }

    // keyboard: F / F11 = fullscreen, Esc = leave fullscreen, T = always on top
    window.addEventListener("keydown", function (e) {
      if (e.key === "f" || e.key === "F" || e.key === "F11") {
        e.preventDefault();
        invoke("toggle_fullscreen").catch(function () {});
      } else if (e.key === "Escape") {
        invoke("exit_fullscreen").catch(function () {});
      } else if (e.key === "t" || e.key === "T") {
        invoke("toggle_always_on_top").catch(function () {});
      }
    });
  }

  // ------------------------------------------------------------------ real-time loop
  function startLoop() {
    var timelines = window.__timelines || {};
    var tl = timelines.main;
    if (!tl) {
      console.error("[hyperamp-live] composition timeline (window.__timelines.main) not found");
      return;
    }
    var bars = document.querySelectorAll(".bar");
    var poly = document.getElementById("scope-line");
    var timeEl = document.getElementById("time-display");
    var t0 = performance.now();
    var frames = 0;
    var lastReport = { at: t0, frames: 0 };

    function loop() {
      var nowMs = performance.now();
      var t = ((nowMs - t0) / 1000) % DUR;
      tl.seek(t, false); // drive the composition's own paused timeline
      frames++;
      // diagnostics for the automated smoke test (Rust prints only with HYPERAMP_DEBUG_RENDER=1)
      if (frames % 30 === 0) {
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
    Promise.all([listenFrame(), listenStatus()])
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
