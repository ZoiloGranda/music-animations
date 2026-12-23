/* Sophia — live-only color themes.
 *
 * Injected into live/index.html by scripts/sync-live.mjs before modes.js and live-runtime.js
 * (never loaded by the offline HyperFrames render, which keeps its default neon-lime look).
 *
 * Each theme defines the app chrome (CSS custom properties on <html>) AND the animation
 * palette (bar gradient, radial segments, oscilloscope, peeks, canvas modes). The shared
 * palette cache in app/modes/00-core.js keys off window.__AMP_THEMES__.current().canvas,
 * so a theme switch re-derives colors once and recolors running canvas animations
 * immediately without restarting them.
 *
 * To add a theme: append an entry to DEFINITIONS below. The theme selector button and the
 * C / Shift+C shortcuts pick it up automatically.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "sophia-theme";
  var WHITE = [255, 255, 255];
  var BLACK = [0, 0, 0];

  var DEFINITIONS = [
    {
      id: "lime",
      label: "NEON LIME",
      accent: "#c6ff3d",
      accent2: "#5ab9ff",
      accent3: "#ff7a5c",
      bg: "#05070c",
      panel: "#05070b",
      border: "#2c3448",
      winBg: "#171a24",
      ink: "#eef1f6",
      muted: "#7c869c",
      bar: ["#ff3b3b", "#ff6a2c", "#ffd23f", "#c6ff3d", "#2fe06a"],
      seg: ["#c6ff3d", "#ecff50", "#ffd23f", "#ff8a3d", "#ff4a3a"],
    },
    {
      id: "ice",
      label: "CYBER ICE",
      accent: "#3df2ff",
      accent2: "#8b9dff",
      accent3: "#ff6bd6",
      bg: "#040810",
      panel: "#060b16",
      border: "#26405c",
      winBg: "#0d1a2c",
      ink: "#e8f4ff",
      muted: "#7890ab",
      bar: ["#ff4fd8", "#b06bff", "#5ab9ff", "#3df2ff", "#9dfff0"],
      seg: ["#7dfff4", "#3df2ff", "#5ab9ff", "#b06bff", "#ff4fd8"],
    },
    {
      id: "sunset",
      label: "SUNSET DRIVE",
      accent: "#ffb238",
      accent2: "#ff5f8f",
      accent3: "#a77bff",
      bg: "#0b060e",
      panel: "#110912",
      border: "#4a2e42",
      winBg: "#1e1120",
      ink: "#fff1e6",
      muted: "#a18494",
      bar: ["#ff4d6d", "#ff6b6b", "#ff9f45", "#ffd166", "#fff3b0"],
      seg: ["#ffd166", "#ffb238", "#ff8a4c", "#ff5f8f", "#a77bff"],
    },
    {
      id: "matrix",
      label: "MATRIX EMERALD",
      accent: "#4dff8f",
      accent2: "#2fe0c8",
      accent3: "#ffd84d",
      bg: "#020a06",
      panel: "#04100a",
      border: "#204a35",
      winBg: "#0a1d14",
      ink: "#e9fff2",
      muted: "#79a38c",
      bar: ["#ffd84d", "#b4ff4d", "#6dff6a", "#4dff8f", "#1fa87a"],
      seg: ["#4dff8f", "#6dff6a", "#a8ff4d", "#e6ff4d", "#ffd84d"],
    },
    {
      id: "laser",
      label: "LASER MAGENTA",
      accent: "#ff4fd8",
      accent2: "#b06bff",
      accent3: "#4de8ff",
      bg: "#090412",
      panel: "#0d0618",
      border: "#44285e",
      winBg: "#180b2b",
      ink: "#f5edff",
      muted: "#9580b3",
      bar: ["#ff4fd8", "#b06bff", "#7a5cff", "#4de8ff", "#8affff"],
      seg: ["#4de8ff", "#7f7bff", "#b06bff", "#ff4fd8", "#ff7a8a"],
    },
    {
      id: "forest",
      label: "DEEP FOREST",
      accent: "#9be35a",
      accent2: "#4fc7a1",
      accent3: "#e6a15c",
      bg: "#060d08",
      panel: "#08110b",
      border: "#274433",
      winBg: "#102016",
      ink: "#eef5e6",
      muted: "#8aa18c",
      bar: ["#e07a3f", "#d9a441", "#b7d957", "#7fce62", "#3c9f7a"],
      seg: ["#9be35a", "#b9dd68", "#e6c05c", "#e6a15c", "#d9774f"],
    },
    {
      id: "silver",
      label: "STERLING SILVER",
      accent: "#d5dbe5",
      accent2: "#8f9bab",
      accent3: "#f1f4f8",
      bg: "#07080b",
      panel: "#0a0c11",
      border: "#3b4350",
      winBg: "#191c24",
      ink: "#f4f6fa",
      muted: "#8b94a3",
      bar: ["#f7f9fb", "#dde2ea", "#bcc5d1", "#95a0b0", "#6c7788"],
      seg: ["#f6f8fb", "#e0e5ec", "#c4cbd6", "#a0aab8", "#7c8798"],
    },
    {
      id: "gold",
      label: "SOLID GOLD",
      accent: "#f7c948",
      accent2: "#d9a441",
      accent3: "#fff1b8",
      bg: "#0a0703",
      panel: "#0f0b05",
      border: "#4a3a20",
      winBg: "#1f180d",
      ink: "#fff4d9",
      muted: "#a8977a",
      bar: ["#fff3c4", "#ffe08a", "#f7c948", "#d9a441", "#a06b1f"],
      seg: ["#fff1b8", "#f7d469", "#f7c948", "#d9a441", "#a87424"],
    },
    {
      id: "obsidian",
      label: "OBSIDIAN BLACK",
      accent: "#d0d0d0",
      accent2: "#8a8a8a",
      accent3: "#5e5e5e",
      bg: "#000000",
      panel: "#060606",
      border: "#242424",
      winBg: "#121212",
      ink: "#f2f2f2",
      muted: "#7d7d7d",
      bar: ["#e2e2e2", "#ababab", "#737373", "#3d3d3d", "#151515"],
      seg: ["#151515", "#2b2b2b", "#4b4b4b", "#7b7b7b", "#cfcfcf"],
    },
    {
      id: "crimson",
      label: "CRIMSON SIGNAL",
      accent: "#ff3b4e",
      accent2: "#ff7a59",
      accent3: "#ffd166",
      bg: "#120406",
      panel: "#18070a",
      border: "#5a2630",
      winBg: "#2a0d12",
      ink: "#ffe8ea",
      muted: "#b07a82",
      bar: ["#ffd166", "#ff9f45", "#ff5c47", "#ff3b4e", "#b71c3a"],
      seg: ["#ffd166", "#ff9f45", "#ff5c47", "#ff3b4e", "#c9184a"],
    },
    {
      id: "bluehour",
      label: "BLUE HOUR",
      accent: "#4d8dff",
      accent2: "#36d6ff",
      accent3: "#b7c8ff",
      bg: "#030a1a",
      panel: "#061024",
      border: "#223b6b",
      winBg: "#0c1c3d",
      ink: "#e8f0ff",
      muted: "#7e93b8",
      bar: ["#b7c8ff", "#6aa8ff", "#4d8dff", "#2f6fe0", "#1b3f9e"],
      seg: ["#b7c8ff", "#7fb4ff", "#4d8dff", "#36d6ff", "#2f6fe0"],
    },
    {
      id: "daylight",
      label: "DAYLIGHT LAB",
      light: true,
      accent: "#005cff",
      accent2: "#d7268f",
      accent3: "#d94e00",
      bg: "#eef2f7",
      bgDeep: "#c9d4e3",
      panel: "#f8fafc",
      border: "#c5cfdd",
      winBg: "#dde5f0",
      ink: "#101827",
      muted: "#5f6f85",
      bar: ["#ff6a00", "#ff3b8d", "#b23cff", "#005cff", "#0aa6c9"],
      seg: ["#0aa6c9", "#005cff", "#7c4dff", "#d7268f", "#ff6a00"],
    },
    {
      id: "copper",
      label: "COPPER PATINA",
      accent: "#ff8a3d",
      accent2: "#39c6a5",
      accent3: "#ffd2a1",
      bg: "#0c0705",
      panel: "#140c08",
      border: "#4d3124",
      winBg: "#24160f",
      ink: "#fff0e4",
      muted: "#a8826d",
      bar: ["#ffd2a1", "#ffb16e", "#ff8a3d", "#d96a2b", "#8f3d1f"],
      seg: ["#ffd2a1", "#ffb16e", "#ff8a3d", "#39c6a5", "#1e8f7a"],
    },
    {
      id: "bubblegum",
      label: "BUBBLEGUM STATIC",
      accent: "#ff7ac8",
      accent2: "#b69cff",
      accent3: "#7de8c3",
      bg: "#140b17",
      panel: "#1b0f20",
      border: "#4d2f55",
      winBg: "#2d1835",
      ink: "#fff0fb",
      muted: "#b595bd",
      bar: ["#ffd1ef", "#ff9ed9", "#ff7ac8", "#b69cff", "#7de8c3"],
      seg: ["#ffd1ef", "#ff9ed9", "#ff7ac8", "#b69cff", "#7de8c3"],
    },
  ];

  function hexToRgb(hex) {
    var h = String(hex).replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgbToHex(rgb) {
    function part(v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length < 2 ? "0" + s : s;
    }
    return "#" + part(rgb[0]) + part(rgb[1]) + part(rgb[2]);
  }

  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function scale(rgb, k) {
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
  }

  function rgbStr(rgb) {
    return rgb.join(", ");
  }

  function rgba(rgb, a) {
    return "rgba(" + rgbStr(rgb) + ", " + a + ")";
  }

  function buildTheme(def) {
    var accent = hexToRgb(def.accent);
    var accent2 = hexToRgb(def.accent2);
    var accent3 = hexToRgb(def.accent3);
    var bg = hexToRgb(def.bg);
    var panel = hexToRgb(def.panel);
    var border = hexToRgb(def.border);
    var ink = hexToRgb(def.ink);
    var muted = hexToRgb(def.muted);
    var bar = def.bar.map(hexToRgb);
    var seg = def.seg.map(hexToRgb);
    var light = !!def.light;
    var label = mix(muted, ink, 0.18);
    var peak = light ? mix(accent, BLACK, 0.32) : mix(accent, WHITE, 0.78);

    var vars = {
      /* base surfaces + text */
      "--bg": def.bg,
      "--bg-rgb": rgbStr(bg),
      "--bg-deep": def.bgDeep || rgbToHex(scale(bg, 0.45)),
      "--panel-bg": def.panel,
      "--panel-rgb": rgbStr(panel),
      "--panel-border": def.border,
      "--win-bg": def.winBg,
      "--ink": def.ink,
      "--muted": def.muted,
      "--label": rgbToHex(label),
      "--stat-key": rgbToHex(label),
      "--stat-val": def.ink,
      "--dash": light ? rgba(ink, 0.12) : "rgba(255, 255, 255, 0.08)",

      /* accents (keep --lime/--sky/--coral names used by the composition) */
      "--lime": def.accent,
      "--lime-rgb": rgbStr(accent),
      "--sky": def.accent2,
      "--sky-rgb": rgbStr(accent2),
      "--coral": def.accent3,
      "--coral-rgb": rgbStr(accent3),

      /* time panel */
      "--time-glow": rgba(accent, light ? 0.25 : 0.55),
      "--time-sub": rgbToHex(mix(muted, ink, 0.08)),
      "--tick-off": rgbToHex(mix(panel, border, 0.5)),
      "--tick-on": def.accent,
      "--tick-on-glow": rgba(accent, light ? 0.32 : 0.6),

      /* level meters */
      "--lvl-off": rgbToHex(mix(panel, border, 0.45)),
      "--lvl-bass": def.accent,
      "--lvl-bass-glow": rgba(accent, light ? 0.3 : 0.55),
      "--lvl-mid": def.accent2,
      "--lvl-mid-glow": rgba(accent2, light ? 0.3 : 0.55),
      "--lvl-high": def.accent3,
      "--lvl-high-glow": rgba(accent3, light ? 0.3 : 0.55),

      /* analyzer */
      "--grid-a": light ? rgba(ink, 0.09) : "rgba(255, 255, 255, 0.05)",
      "--grid-b": light ? rgba(ink, 0.045) : "rgba(255, 255, 255, 0.025)",
      "--bar-gradient":
        "linear-gradient(180deg, " +
        def.bar[0] + " 0%, " + def.bar[1] + " 16%, " + def.bar[2] + " 38%, " +
        def.bar[3] + " 62%, " + def.bar[4] + " 100%)",
      "--bar-glow": rgba(accent, light ? 0.16 : 0.22),
      "--peak-bg": rgbToHex(peak),
      "--peak-glow": rgba(accent, light ? 0.5 : 0.9),
      "--scope-bg": rgba(accent, light ? 0.05 : 0.04),
      "--scope-border": rgba(accent, light ? 0.22 : 0.14),
      "--scope-tag": rgba(accent, light ? 0.85 : 0.65),
      "--scope-grid": rgba(accent, light ? 0.18 : 0.15),
      "--scope-line": def.accent,
      "--flash": def.accent,

      /* header strip + controls */
      "--marquee-bg": def.panel,
      "--marquee-bg-rgb": rgbStr(panel),
      "--marquee-border": rgbToHex(mix(border, panel, 0.08)),
      "--marquee-ink": rgbToHex(mix(ink, muted, 0.32)),
      "--marquee-dot": rgbToHex(mix(muted, panel, 0.25)),
      "--btn-bg-1": rgbToHex(mix(panel, border, 0.55)),
      "--btn-bg-2": rgbToHex(mix(panel, border, 0.15)),
      "--btn-hover-border": rgbToHex(mix(border, ink, 0.2)),
      "--btn-hover-ink": rgbToHex(
        light ? mix(accent, BLACK, 0.15) : mix(accent, WHITE, 0.45)
      ),

      /* offline caption (hidden in live, kept coherent) */
      "--caption": rgbToHex(mix(muted, ink, 0.25)),
      "--caption-2": rgbToHex(mix(muted, ink, 0.35)),
    };

    return {
      id: def.id,
      label: def.label,
      vars: vars,
      canvas: {
        accent: accent,
        accent2: accent2,
        accent3: accent3,
        bg: bg,
        panel: panel,
        border: border,
        winBg: hexToRgb(def.winBg),
        ink: ink,
        muted: muted,
        bar: bar,
        seg: seg,
        peak: peak,
      },
    };
  }

  var themes = DEFINITIONS.map(buildTheme);
  var index = 0;

  var api = {
    list: themes,
    index: 0,
    storageKey: STORAGE_KEY,
    current: function () {
      return themes[index];
    },
    apply: function (i) {
      if (!themes.length) return null;
      index = ((i % themes.length) + themes.length) % themes.length;
      var th = themes[index];
      var rootStyle = document.documentElement.style;
      for (var k in th.vars) {
        if (Object.prototype.hasOwnProperty.call(th.vars, k)) rootStyle.setProperty(k, th.vars[k]);
      }
      document.documentElement.setAttribute("data-theme", th.id);
      api.index = index;
      return th;
    },
    indexOfId: function (id) {
      for (var i = 0; i < themes.length; i++) {
        if (themes[i].id === id) return i;
      }
      return -1;
    },
  };

  // Apply the saved theme as early as possible (while <head> is parsed) so the webview
  // does not flash the default palette before the runtime boots.
  var saved = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    saved = null;
  }
  var savedIndex = api.indexOfId(saved);
  api.apply(savedIndex >= 0 ? savedIndex : 0);

  window.__AMP_THEMES__ = api;
})();
