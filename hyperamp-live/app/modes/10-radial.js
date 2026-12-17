/* RADIAL BLOOM
 * 28 segmented spokes radiate from a pulsing core: bass swells the inner halo, the raw
 * oscilloscope wave wraps around the core as a ring, peaks stay capped in white.
 */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  var TAU = M.TAU;
  var WHITE = M.WHITE;
  var clamp01 = M.clamp01;
  var clampWave = M.clampWave;
  var scopeVisible = M.scopeVisible;
  var mixRgb = M.mixRgb;
  var cssRgb = M.cssRgb;
  var rgba = M.rgba;
  var ramp = M.ramp;
  var canvasPalette = M.canvasPalette;
  var createStage = M.createStage;

  function createRadial(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var CX = W / 2;
    var CY = H / 2;
    var N = 28;
    var SEGS = 16;
    var R0 = 122;
    var LEN = 218;
    var STEP = LEN / SEGS;
    var SEG_LEN = STEP - 4.2;
    var SEG_W = 9.6;
    var BANDS = 64;

    // Precompute spoke coordinates: spokes[b][j] = [x1, y1, x2, y2]
    var spokes = [];
    var units = [];
    for (var b = 0; b < N; b++) {
      var ang = -Math.PI / 2 + (b / N) * TAU;
      var c = Math.cos(ang);
      var s = Math.sin(ang);
      units.push([c, s]);
      var list = [];
      for (var j = 0; j < SEGS; j++) {
        var r1 = R0 + j * STEP + 2.1;
        var r2 = r1 + SEG_LEN;
        list.push([CX + c * r1, CY + s * r1, CX + c * r2, CY + s * r2]);
      }
      spokes.push(list);
    }
    // Precompute wave-ring direction vectors
    var waveDirs = [];
    for (var w = 0; w < BANDS; w++) {
      var wa = -Math.PI / 2 + (w / BANDS) * TAU;
      waveDirs.push([Math.cos(wa), Math.sin(wa)]);
    }

    var litCount = new Array(N);
    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          bg: p.bg,
          peakCss: p.peakCss,
          accentCss: p.accentCss,
          bgCss: p.bgCss,
          coreTopCss: cssRgb(mixRgb(p.panel, p.border, 0.3)),
          heartHot: mixRgb(p.accent, WHITE, 0.72),
          unlit: mixRgb(p.muted, WHITE, 0.25),
          segColors: ramp(p, p.seg, SEGS).css,
        };
      }
      return colors;
    }

    function strokeSpoke(x1, y1, x2, y2) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }

    function render(frame, timeSec, opts) {
      var data = (frame && frame.data) || [];
      var peak = (frame && frame.peak) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var showScope = scopeVisible(opts);
      var n = Math.min(N, data.length || N);
      var i;

      var c = getColors();
      var accent = c.accent;
      var accent2 = c.accent2;

      stage.begin();
      ctx.lineCap = "round";

      // Halo — bass warms the centre, highs tint the rim
      var halo = ctx.createRadialGradient(CX, CY, R0 * 0.35, CX, CY, 360);
      halo.addColorStop(0, rgba(accent, (0.05 + bass * 0.12).toFixed(3)));
      halo.addColorStop(0.55, rgba(accent2, (0.03 + high * 0.07).toFixed(3)));
      halo.addColorStop(1, rgba(c.bg, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      // Guide rings
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent, 0.1);
      for (i = 0; i < 3; i++) {
        var gr = R0 - 10 + i * ((LEN + 22) / 2);
        ctx.beginPath();
        ctx.arc(CX, CY, gr, 0, TAU);
        ctx.stroke();
      }

      // Bass pulse ring around the spokes
      ctx.beginPath();
      ctx.arc(CX, CY, R0 - 12 + bass * 22, 0, TAU);
      ctx.lineWidth = 11;
      ctx.strokeStyle = rgba(accent, (0.08 + bass * 0.22).toFixed(3));
      ctx.stroke();

      // Unlit LED segments
      var anyUnlit = false;
      ctx.beginPath();
      for (var b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        var lit = Math.round(v * SEGS);
        litCount[b] = lit;
        for (var j = lit; j < SEGS; j++) {
          var sp = spokes[b][j];
          strokeSpoke(sp[0], sp[1], sp[2], sp[3]);
          anyUnlit = true;
        }
      }
      if (anyUnlit) {
        ctx.lineWidth = SEG_W;
        ctx.strokeStyle = rgba(c.unlit, 0.1);
        ctx.stroke();
      }

      // Lit segments, batched by radius so every ring of LEDs shares one colour
      ctx.lineWidth = SEG_W;
      for (var j = 0; j < SEGS; j++) {
        ctx.beginPath();
        var drew = false;
        for (b = 0; b < n; b++) {
          if (j < litCount[b]) {
            sp = spokes[b][j];
            strokeSpoke(sp[0], sp[1], sp[2], sp[3]);
            drew = true;
          }
        }
        if (drew) {
          ctx.strokeStyle = c.segColors[j];
          ctx.stroke();
        }
      }

      // Peak caps: soft accent underglow + bright themed caps
      ctx.beginPath();
      var anyPeak = false;
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          var pr = R0 + p * LEN + 11;
          var u = units[b];
          strokeSpoke(CX + u[0] * pr, CY + u[1] * pr, CX + u[0] * (pr + 0.01), CY + u[1] * (pr + 0.01));
          anyPeak = true;
        }
      }
      if (anyPeak) {
        ctx.lineWidth = 17;
        ctx.strokeStyle = rgba(accent, 0.22);
        ctx.stroke();
        ctx.lineWidth = SEG_W;
        ctx.strokeStyle = c.peakCss;
        ctx.stroke();
      }

      // Core: dark disc + oscilloscope ring + bass-pulsing centre
      var coreR = 86;
      var core = ctx.createRadialGradient(CX, CY, 4, CX, CY, coreR);
      core.addColorStop(0, c.coreTopCss);
      core.addColorStop(1, c.bgCss);
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.fillStyle = core;
      ctx.fill();

      // mid drives the core rim, high adds a thin secondary ring outside it
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = rgba(accent, (0.22 + mid * 0.5).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.stroke();

      ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.42).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, coreR + 7 + high * 6, 0, TAU);
      ctx.stroke();

      // Oscilloscope ring (hidden when the waveform toggle is off)
      var wn = wave.length || BANDS;
      if (showScope && wn) {
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wv = clampWave(wave[i] || 0);
          var wr = 55 + wv * 16;
          var wd = waveDirs[i % BANDS];
          var wx = CX + wd[0] * wr;
          var wy = CY + wd[1] * wr;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.closePath();
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(accent, 0.13);
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = c.accentCss;
        ctx.stroke();
      }

      // Bass-pulsing heart
      var pulse = 10 + bass * 15;
      var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, pulse + 14);
      heart.addColorStop(0, rgba(c.heartHot, (0.55 + bass * 0.45).toFixed(3)));
      heart.addColorStop(0.45, rgba(accent, (0.28 + bass * 0.42).toFixed(3)));
      heart.addColorStop(1, rgba(accent, 0));
      ctx.beginPath();
      ctx.arc(CX, CY, pulse + 14, 0, TAU);
      ctx.fillStyle = heart;
      ctx.fill();
    }

    return { render: render };
  }

  M.define({ id: "radial", label: "RADIAL BLOOM", create: createRadial });
})();
