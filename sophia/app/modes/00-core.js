/* Sophia — live-only animation modes: shared toolkit.
 *
 * Modes live in app/modes/*.js and are concatenated by scripts/sync-live.mjs into
 * live/modes.js (never loaded by the offline HyperFrames renderer, which keeps the
 * composition deterministic). The first mode is the composition's own DOM visualizer
 * (the 28-band bars driven by the GSAP timeline); every extra mode registers here and
 * renders on a 2D canvas placed over the analyzer panel.
 *
 * Mode contract:
 *   { id, label, create? }
 *   - no `create`  → the default composition DOM is shown (spectrum bars)
 *   - `create(canvas)` → returns { render(frame, timeSec, opts), destroy?() }
 *       frame = { data[28], peak[28], wave[64], bass, mid, high } (all 0..1, wave −0.9..0.9)
 *       timeSec = current timeline time (0..16, loops)
 *       opts.scope = false hides the oscilloscope waveform (WAVEFORM button / W key)
 *
 * To add a mode: create a new app/modes/*.js file (sorted after 00-core.js and before
 * 90-registry.js), wrap it in an IIFE and call M.define({ id, label, create }). The mode
 * button, M cycle and 1..9 quick-pick shortcuts pick it up automatically.
 */
(function () {
  "use strict";

  var IMPL = (window.__AMP_MODES_IMPL__ = window.__AMP_MODES_IMPL__ || { defs: [] });

  var TAU = Math.PI * 2;
  var WHITE = [255, 255, 255];
  var BLACK = [0, 0, 0];

  // Every mode draws in the same 1200×724 logical design space, but the backing bitmap is
  // supersampled 1.5× (1800 px wide) so the ~1508 px analyzer panel in the full-bleed
  // 1080p live layout is downscaled rather than blurrily upscaled.
  var DESIGN_W = 1200;
  var DESIGN_H = 724;
  var BACKING_W = 1800;
  var MIN_BACKING_H = 540;

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function clampWave(v) {
    return v < -1 ? -1 : v > 1 ? 1 : v;
  }

  function scopeVisible(opts) {
    return !opts || opts.scope !== false;
  }

  // Theme palette (app/themes.js). The cached palette below is rebuilt only when the
  // current theme's canvas palette changes, so a theme switch recolors running canvas
  // animations immediately without re-deriving colors every frame.
  var FALLBACK = {
    accent: [198, 255, 61],
    accent2: [90, 185, 255],
    accent3: [255, 122, 92],
    bg: [5, 7, 12],
    panel: [5, 7, 11],
    border: [44, 52, 72],
    winBg: [23, 26, 36],
    ink: [238, 241, 246],
    muted: [124, 134, 156],
    bar: [
      [255, 59, 59],
      [255, 106, 44],
      [255, 210, 63],
      [198, 255, 61],
      [47, 224, 106],
    ],
    seg: [
      [198, 255, 61],
      [236, 255, 80],
      [255, 210, 63],
      [255, 138, 61],
      [255, 74, 58],
    ],
    peak: [243, 255, 220],
  };

  function currentCanvas() {
    var api = window.__AMP_THEMES__;
    var th = api && typeof api.current === "function" ? api.current() : null;
    return (th && th.canvas) || FALLBACK;
  }

  function mixRgb(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function cssRgb(rgb) {
    return "rgb(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + ")";
  }

  function rgba(rgb, a) {
    return (
      "rgba(" +
      Math.round(rgb[0]) + "," +
      Math.round(rgb[1]) + "," +
      Math.round(rgb[2]) + "," +
      a +
      ")"
    );
  }

  // Sample a multi-stop palette at t in [0..1], returning an RGB array.
  function colorAtRgb(t, stops) {
    var x = clamp01(t) * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(x));
    var k = x - i;
    var a = stops[i];
    var b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }

  // Cached evenly-sampled palette ramps (RGB + CSS string variants) per theme and count.
  function ramp(palette, stops, count) {
    var key =
      (stops === palette.seg ? "s" : stops === palette.bar ? "b" : "o") + ":" + count;
    var entry = palette.ramps[key];
    if (!entry) {
      entry = { rgb: [], css: [] };
      for (var i = 0; i < count; i++) {
        var c = colorAtRgb(count > 1 ? i / (count - 1) : 0, stops);
        entry.rgb.push(c);
        entry.css.push(cssRgb(c));
      }
      palette.ramps[key] = entry;
    }
    return entry;
  }

  function lutIndex(t) {
    return (clamp01(t) * 255 + 0.5) | 0;
  }

  function segColorRgb(palette, t) {
    return palette.segLutRgb[lutIndex(t)];
  }

  function segColorCss(palette, t) {
    return palette.segLutCss[lutIndex(t)];
  }

  // Per-theme derived palette: static CSS strings, pre-sampled ramps and a 256-entry
  // segment-palette LUT. Cached by the theme's stable `canvas` object reference.
  var paletteCache = [];

  function buildPalette(src) {
    var palette = {
      src: src,
      accent: src.accent,
      accent2: src.accent2,
      accent3: src.accent3,
      bg: src.bg,
      panel: src.panel,
      border: src.border,
      winBg: src.winBg,
      ink: src.ink,
      muted: src.muted,
      bar: src.bar,
      seg: src.seg,
      peak: src.peak,
      accentCss: cssRgb(src.accent),
      accent2Css: cssRgb(src.accent2),
      accent3Css: cssRgb(src.accent3),
      bgCss: cssRgb(src.bg),
      peakCss: cssRgb(src.peak),
      barCss: src.bar.map(cssRgb),
      ramps: {},
      segLutRgb: [],
      segLutCss: [],
    };
    for (var i = 0; i < 256; i++) {
      var c = colorAtRgb(i / 255, src.seg);
      palette.segLutRgb.push(c);
      palette.segLutCss.push(cssRgb(c));
    }
    return palette;
  }

  function canvasPalette() {
    var src = currentCanvas();
    for (var i = 0; i < paletteCache.length; i++) {
      if (paletteCache[i].src === src) return paletteCache[i].palette;
    }
    var palette = buildPalette(src);
    paletteCache.push({ src: src, palette: palette });
    return palette;
  }

  // Deterministic LCG (no Math.random in the live loop).
  function seededRandom(seed) {
    var state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  // Shared canvas setup: aspect-matched backing bitmap + contain-fit transform into the
  // 1200×724 design space. `begin()` clears the bitmap and restores the design transform.
  function createStage(canvas) {
    var cssW = canvas.clientWidth || DESIGN_W;
    var cssH = canvas.clientHeight || DESIGN_H;
    var pixelW = BACKING_W;
    var pixelH = Math.max(MIN_BACKING_H, Math.round((pixelW * cssH) / cssW));
    canvas.width = pixelW;
    canvas.height = pixelH;
    var ctx = canvas.getContext("2d");
    var fit = Math.min(pixelW / DESIGN_W, pixelH / DESIGN_H);
    var offsetX = (pixelW - DESIGN_W * fit) / 2;
    var offsetY = (pixelH - DESIGN_H * fit) / 2;

    return {
      ctx: ctx,
      begin: function () {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, pixelW, pixelH);
        ctx.setTransform(fit, 0, 0, fit, offsetX, offsetY);
      },
    };
  }

  // Shared oscilloscope line path (Horizon, Cascade, Bounce). Leaves the path open for the
  // caller to stroke with underglow + core styles.
  function drawWaveLine(ctx, wave, x0, x1, baseY, amp, fallbackCount) {
    var wn = wave.length || fallbackCount || 0;
    if (!wn) return false;
    var span = x1 - x0;
    ctx.beginPath();
    if (wn === 1) {
      var only = clampWave(wave[0] || 0);
      var mx = x0 + span / 2;
      var my = baseY + only * amp;
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + 0.01, my);
    } else {
      for (var i = 0; i < wn; i++) {
        var wv = clampWave(wave[i] || 0);
        var wx = x0 + (i / (wn - 1)) * span;
        var wy = baseY + wv * amp;
        if (i === 0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
    }
    return true;
  }

  IMPL.TAU = TAU;
  IMPL.WHITE = WHITE;
  IMPL.BLACK = BLACK;
  IMPL.DESIGN_W = DESIGN_W;
  IMPL.DESIGN_H = DESIGN_H;
  IMPL.clamp01 = clamp01;
  IMPL.clampWave = clampWave;
  IMPL.scopeVisible = scopeVisible;
  IMPL.mixRgb = mixRgb;
  IMPL.cssRgb = cssRgb;
  IMPL.rgba = rgba;
  IMPL.colorAtRgb = colorAtRgb;
  IMPL.ramp = ramp;
  IMPL.segColorRgb = segColorRgb;
  IMPL.segColorCss = segColorCss;
  IMPL.canvasPalette = canvasPalette;
  IMPL.seededRandom = seededRandom;
  IMPL.createStage = createStage;
  IMPL.drawWaveLine = drawWaveLine;
  IMPL.define = function (def) {
    IMPL.defs.push(def);
  };
})();
