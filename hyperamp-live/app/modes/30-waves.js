/* WAVE FIELD
 * Luminous oscilloscope ribbons instead of bars: the 64-sample wave sweeps across the
 * panel once per ribbon, each ribbon's amplitude driven by the average energy of its
 * frequency slice (high bands on top → bass at the bottom) and colored across the
 * active theme palette.
 */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  var WHITE = M.WHITE;
  var clamp01 = M.clamp01;
  var scopeVisible = M.scopeVisible;
  var mixRgb = M.mixRgb;
  var cssRgb = M.cssRgb;
  var rgba = M.rgba;
  var ramp = M.ramp;
  var canvasPalette = M.canvasPalette;
  var createStage = M.createStage;

  function createWaves(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;

    var RIBBONS = 6;
    var SAMPLES = 96;
    var PAD_X = 54;
    var TOP_Y = H * 0.22;
    var BOTTOM_Y = H * 0.8;
    var SPACING = (BOTTOM_Y - TOP_Y) / (RIBBONS - 1);

    // Precompute the per-sample horizontal geometry (shared by every ribbon, every frame).
    var sampleU = [];
    var sampleEdge = [];
    var sampleX = [];
    for (var si = 0; si <= SAMPLES; si++) {
      var su = si / SAMPLES;
      sampleU.push(su);
      sampleEdge.push(Math.pow(Math.sin(Math.PI * su), 0.6));
      sampleX.push(PAD_X + su * (W - PAD_X * 2));
    }

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var rampRgb = ramp(p, p.seg, RIBBONS).rgb;
        var ribbons = [];
        for (var r = 0; r < RIBBONS; r++) {
          // top ribbon = highest frequency slice (t=0), bottom = bass (t=1)
          var rgb = rampRgb[RIBBONS - 1 - r];
          ribbons.push({
            rgb: rgb,
            laneCss: rgba(rgb, 0.1),
            coreCss: cssRgb(mixRgb(rgb, WHITE, 0.12)),
          });
        }
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          bg: p.bg,
          accentEnd: rgba(p.accent, 0),
          bgEnd: rgba(p.bg, 0),
          ribbons: ribbons,
        };
      }
      return colors;
    }

    function waveAt(wave, u) {
      var n = wave.length || 0;
      if (!n) return 0;
      if (n === 1) return Math.max(-1, Math.min(1, wave[0] || 0));
      var x = u * (n - 1);
      var i0 = Math.floor(x);
      var i1 = Math.min(n - 1, i0 + 1);
      var k = x - i0;
      return Math.max(-1, Math.min(1, (wave[i0] || 0) * (1 - k) + (wave[i1] || 0) * k));
    }

    function sliceEnergy(data, r) {
      var n = data.length || 0;
      if (!n) return 0;
      // r = 0 is the top ribbon (highest frequency slice), bottom ribbon = bass
      var frac = r / (RIBBONS - 1);
      var center = Math.round((1 - frac) * (n - 1));
      var sum = 0;
      var count = 0;
      for (var d = -2; d <= 2; d++) {
        var idx = center + d;
        if (idx >= 0 && idx < n) {
          sum += clamp01(data[idx] || 0);
          count++;
        }
      }
      return count ? sum / count : 0;
    }

    function traceRibbon(baseY, amp, r, energy, t, wave, phase) {
      ctx.beginPath();
      var prevX = 0;
      var prevY = 0;
      for (var i = 0; i <= SAMPLES; i++) {
        var u = sampleU[i];
        var edge = sampleEdge[i];
        var wv = waveAt(wave, u);
        // A per-ribbon travelling harmonic keeps the stacked traces from looking identical;
        // kept slow and low-amplitude so calm music stays calm.
        var harmonic =
          Math.sin(u * Math.PI * (1.8 + r * 0.37) + t * (0.4 + r * 0.08) + phase);
        var ripple =
          Math.sin(u * Math.PI * (2.2 + r * 0.18) + t * (0.65 + r * 0.06) + phase) *
          (0.5 + energy * 2.2);
        var drift = Math.sin(t * (0.35 + r * 0.045) + r * 0.85) * (0.7 + energy * 1.8);
        var x = sampleX[i];
        var y = baseY + (wv * amp + harmonic * (2 + energy * 6) + ripple) * edge + drift;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          var mx = (prevX + x) / 2;
          var my = (prevY + y) / 2;
          ctx.quadraticCurveTo(prevX, prevY, mx, my);
        }
        prevX = x;
        prevY = y;
      }
      ctx.lineTo(prevX, prevY);
    }

    function render(frame, timeSec, opts) {
      var data = (frame && frame.data) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var showScope = scopeVisible(opts);
      var t = timeSec || 0;

      var c = getColors();
      var accent = c.accent;
      var accent2 = c.accent2;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // soft breathing aura behind the field
      var aura = ctx.createRadialGradient(W / 2, H * 0.48, 30, W / 2, H * 0.48, W * 0.58);
      aura.addColorStop(0, rgba(accent, (0.05 + bass * 0.07).toFixed(3)));
      aura.addColorStop(0.5, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
      aura.addColorStop(1, c.bgEnd);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // bass pulse rising from the bottom edge (no shadow filters — cheap in WebKit)
      var floorGlow = ctx.createLinearGradient(0, H * 0.58, 0, H);
      floorGlow.addColorStop(0, c.accentEnd);
      floorGlow.addColorStop(1, rgba(accent, (0.03 + bass * 0.08 + high * 0.02).toFixed(3)));
      ctx.fillStyle = floorGlow;
      ctx.fillRect(0, H * 0.58, W, H * 0.42);

      var r;
      // faint guide lanes
      ctx.lineWidth = 1;
      for (r = 0; r < RIBBONS; r++) {
        var laneY = TOP_Y + r * SPACING;
        ctx.strokeStyle = c.ribbons[r].laneCss;
        ctx.beginPath();
        ctx.moveTo(PAD_X, laneY);
        ctx.lineTo(W - PAD_X, laneY);
        ctx.stroke();
      }

      // luminous ribbons: soft wide underglow, medium halo, crisp themed core
      if (!showScope) return;
      for (r = 0; r < RIBBONS; r++) {
        var frac = r / (RIBBONS - 1);
        var energy = sliceEnergy(data, r);
        var baseY = TOP_Y + r * SPACING;
        var amp = 8 + energy * 34 + (r === RIBBONS - 1 ? bass * 5 : 0);
        var ribbon = c.ribbons[r];
        var phase = r * 0.95;

        // Trace the ribbon once, then restroke the same path for underglow, halo and core.
        traceRibbon(baseY, amp, r, energy, t, wave, phase);

        ctx.strokeStyle = rgba(ribbon.rgb, (0.05 + energy * 0.07).toFixed(3));
        ctx.lineWidth = 18;
        ctx.stroke();

        ctx.strokeStyle = rgba(ribbon.rgb, (0.15 + energy * 0.14).toFixed(3));
        ctx.lineWidth = 7;
        ctx.stroke();

        ctx.strokeStyle = ribbon.coreCss;
        ctx.lineWidth = 2.1 + energy * 1.1;
        ctx.stroke();
      }
    }

    return { render: render };
  }

  M.define({ id: "waves", label: "WAVE FIELD", create: createWaves });
})();
