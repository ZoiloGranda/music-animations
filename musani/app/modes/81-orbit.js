/* PHASE ORBIT
 * The 64-sample waveform becomes a Lissajous-style X/Y phase portrait in the centre of a
 * slowly turning orbital instrument: glowing trace, travelling tracer, rotating dashed
 * gyro rings and 28 band satellites orbiting the rim with their own energy wakes.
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
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;

  function createOrbit(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var CX = W / 2;
    var CY = H / 2 - 4;
    var N = 28;
    var RING_R = 246;
    var ORBIT_R = 162;
    var TICKS = 48;
    var STARS = 72;

    var stars = [];
    var rnd = seededRandom(0x0b17a11e);
    for (var s = 0; s < STARS; s++) {
      stars.push({
        x: 46 + rnd() * (W - 92),
        y: 38 + rnd() * (H - 76),
        r: 0.7 + rnd() * 1.3,
        phase: rnd() * TAU,
        speed: 0.6 + rnd() * 1.5,
        tint: rnd(),
      });
    }

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var bandRamp = ramp(p, p.seg, N);
        var bandGlow = [];
        var bandCore = [];
        for (var b = 0; b < N; b++) {
          bandGlow.push(rgba(bandRamp.rgb[b], 0.22));
          bandCore.push(cssRgb(mixRgb(bandRamp.rgb[b], WHITE, 0.34)));
        }
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          accent2Css: p.accent2Css,
          peakCss: p.peakCss,
          bgEnd: rgba(p.bg, 0),
          muted: p.muted,
          accentSoft: mixRgb(p.accent, WHITE, 0.35),
          accentHot: mixRgb(p.accent, WHITE, 0.72),
          traceCoreCss: cssRgb(mixRgb(p.accent, WHITE, 0.3)),
          bandCss: bandRamp.css,
          bandRgb: bandRamp.rgb,
          bandGlow: bandGlow,
          bandCore: bandCore,
        };
      }
      return colors;
    }

    function orbitPoint(wave, idx, scale) {
      var wn = wave.length || 64;
      if (!wn) return [CX, CY];
      var i0 = ((idx % wn) + wn) % wn;
      var i1 = (i0 + 1) % wn;
      var q = (i0 + Math.floor(wn / 4)) % wn;
      var x = clampWave(wave[i0] || 0);
      var y = clampWave(wave[q] || 0);
      return [CX + x * ORBIT_R * scale, CY + y * ORBIT_R * scale];
    }

    function traceOrbit(wave, n, scale) {
      ctx.beginPath();
      for (var i = 0; i < n; i++) {
        var pt = orbitPoint(wave, i, scale);
        if (i === 0) ctx.moveTo(pt[0], pt[1]);
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.closePath();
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
      var wn = wave.length || 64;
      var t = timeSec || 0;
      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;
      var i;
      var b;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Deep space wash with a bass-breathing central aura.
      var bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, rgba(accent2, (0.025 + mid * 0.025).toFixed(3)));
      bgGrad.addColorStop(0.55, rgba(cc.muted, 0.025));
      bgGrad.addColorStop(1, rgba(accent, (0.02 + bass * 0.04).toFixed(3)));
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      var aura = ctx.createRadialGradient(CX, CY, 24, CX, CY, 390);
      aura.addColorStop(0, rgba(accent, (0.055 + bass * 0.11 + mid * 0.03).toFixed(3)));
      aura.addColorStop(0.48, rgba(accent2, (0.03 + high * 0.055 + mid * 0.02).toFixed(3)));
      aura.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // Twinkling background stars.
      for (i = 0; i < STARS; i++) {
        var st = stars[i];
        var tw = 0.5 + 0.5 * Math.sin(t * st.speed + st.phase);
        var sa = (0.1 + 0.38 * high + 0.16 * tw) * (0.45 + 0.55 * tw);
        if (sa < 0.025) continue;
        ctx.fillStyle = rgba(st.tint > 0.5 ? accent2 : accent, sa.toFixed(3));
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, TAU);
        ctx.fill();
      }

      // Rotating dashed gyro rings (subtle 3D instrument feel).
      var gyroSpeed = 0.22 + mid * 0.42;
      ctx.save();
      ctx.translate(CX, CY);

      ctx.save();
      ctx.rotate(-0.38 + Math.sin(t * gyroSpeed * 0.6) * 0.12);
      ctx.scale(1, 0.34);
      ctx.beginPath();
      ctx.arc(0, 0, RING_R + 46, 0, TAU);
      ctx.restore();
      ctx.strokeStyle = rgba(accent2, (0.11 + high * 0.2).toFixed(3));
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 12]);
      ctx.lineDashOffset = -t * 22;
      ctx.stroke();

      ctx.save();
      ctx.rotate(0.62 - Math.sin(t * gyroSpeed * 0.5) * 0.1);
      ctx.scale(1, 0.38);
      ctx.beginPath();
      ctx.arc(0, 0, RING_R + 74, 0, TAU);
      ctx.restore();
      ctx.strokeStyle = rgba(accent, (0.08 + mid * 0.16).toFixed(3));
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 16]);
      ctx.lineDashOffset = t * 16;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Main instrument ring + calm inner guide ring.
      ctx.strokeStyle = rgba(accent, (0.15 + bass * 0.2).toFixed(3));
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(CX, CY, RING_R, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, (0.08 + mid * 0.17).toFixed(3));
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(CX, CY, RING_R - 24, 0, TAU);
      ctx.stroke();

      // Compass tick marks around the instrument ring.
      for (i = 0; i < TICKS; i++) {
        var ta = -Math.PI / 2 + (i / TICKS) * TAU - t * 0.035;
        var major = i % 4 === 0;
        var r1 = RING_R - (major ? 9 : 5);
        var r2 = RING_R + (major ? 5 : 2);
        ctx.strokeStyle = rgba(major ? cc.accentSoft : accent, major ? 0.32 : 0.18);
        ctx.lineWidth = major ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(CX + Math.cos(ta) * r1, CY + Math.sin(ta) * r1);
        ctx.lineTo(CX + Math.cos(ta) * r2, CY + Math.sin(ta) * r2);
        ctx.stroke();
      }

      // Crosshair axes inside the inner ring.
      ctx.strokeStyle = rgba(accent, 0.09);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(CX - ORBIT_R - 28, CY);
      ctx.lineTo(CX + ORBIT_R + 28, CY);
      ctx.moveTo(CX, CY - ORBIT_R - 28);
      ctx.lineTo(CX, CY + ORBIT_R + 28);
      ctx.stroke();

      // Soft heart behind the phase portrait.
      var pulse = 14 + bass * 22;
      var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, pulse + 24);
      heart.addColorStop(0, rgba(cc.accentHot, (0.5 + bass * 0.45).toFixed(3)));
      heart.addColorStop(0.38, rgba(accent, (0.24 + bass * 0.38).toFixed(3)));
      heart.addColorStop(1, rgba(accent, 0));
      ctx.beginPath();
      ctx.arc(CX, CY, pulse + 24, 0, TAU);
      ctx.fillStyle = heart;
      ctx.fill();

      // 28 band satellites orbiting the rim, coloured across the spectrum palette.
      var ringSpin = t * 0.055;
      for (b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        var pv = clamp01((peak && peak[b]) || 0);
        var ang = -Math.PI / 2 + (b / N) * TAU + ringSpin;
        var rr = RING_R + v * 70;
        var pc = cc.bandCss[b];
        var rgb = cc.bandRgb[b];

        // radial tether from the base ring out to the satellite
        if (v > 0.025) {
          var cosA = Math.cos(ang);
          var sinA = Math.sin(ang);
          ctx.strokeStyle = rgba(rgb, (0.18 + v * 0.36).toFixed(3));
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(CX + cosA * (RING_R - 4), CY + sinA * (RING_R - 4));
          ctx.lineTo(CX + cosA * rr, CY + sinA * rr);
          ctx.stroke();

          // tangential wake arc trailing behind the satellite
          var wake = 0.055 + v * 0.16;
          ctx.strokeStyle = rgba(rgb, (0.18 + v * 0.42).toFixed(3));
          ctx.lineWidth = 3.4;
          ctx.beginPath();
          ctx.arc(CX, CY, rr, ang - wake, ang);
          ctx.stroke();
        }

        // soft halo + bright node
        ctx.fillStyle = rgba(rgb, (0.12 + v * 0.22).toFixed(3));
        ctx.beginPath();
        ctx.arc(CX + Math.cos(ang) * rr, CY + Math.sin(ang) * rr, 10 + v * 4, 0, TAU);
        ctx.fill();

        ctx.fillStyle = pc;
        ctx.beginPath();
        ctx.arc(CX + Math.cos(ang) * rr, CY + Math.sin(ang) * rr, 2.6 + v * 2.4 + high * 0.5, 0, TAU);
        ctx.fill();

        ctx.fillStyle = rgba(cc.accentHot, (0.3 + v * 0.65).toFixed(3));
        ctx.beginPath();
        ctx.arc(CX + Math.cos(ang) * rr, CY + Math.sin(ang) * rr, 1.1 + v * 1.2, 0, TAU);
        ctx.fill();

        // peak flare just outside the band satellite
        if (pv > 0.035) {
          var pr = RING_R + pv * 80;
          ctx.fillStyle = cc.peakCss;
          ctx.globalAlpha = 0.35 + pv * 0.6;
          ctx.beginPath();
          ctx.arc(CX + Math.cos(ang) * pr, CY + Math.sin(ang) * pr, 1.6 + pv * 1.2, 0, TAU);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // The phase portrait itself (hidden by the waveform toggle).
      if (showScope && wn) {
        var scale = 0.84 + bass * 0.16;
        var pts = wn;
        traceOrbit(wave, pts, scale);
        ctx.fillStyle = rgba(accent, (0.035 + bass * 0.05 + mid * 0.025).toFixed(3));
        ctx.fill();

        ctx.strokeStyle = rgba(accent, (0.07 + bass * 0.06).toFixed(3));
        ctx.lineWidth = 20;
        ctx.stroke();

        ctx.strokeStyle = rgba(accent2, (0.16 + high * 0.14).toFixed(3));
        ctx.lineWidth = 8;
        ctx.stroke();

        ctx.strokeStyle = rgba(accent, 0.42);
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.strokeStyle = cc.traceCoreCss;
        ctx.lineWidth = 2.1 + mid * 0.8;
        ctx.stroke();

        // Travelling tracer with a short glowing trail along the phase loop.
        var headF = ((t * 7.5 + mid * 5) % pts + pts) % pts;
        var headI = Math.floor(headF);
        var prev = null;
        for (i = 8; i >= 0; i--) {
          var idx = headI - i;
          var tp = orbitPoint(wave, idx, scale);
          var k = 1 - i / 9;
          if (prev) {
            ctx.strokeStyle = rgba(cc.accentHot, (k * 0.36).toFixed(3));
            ctx.lineWidth = 1.2 + k * 3.2;
            ctx.beginPath();
            ctx.moveTo(prev[0], prev[1]);
            ctx.lineTo(tp[0], tp[1]);
            ctx.stroke();
          }
          prev = tp;
          if (i === 0) {
            var tg = ctx.createRadialGradient(tp[0], tp[1], 0, tp[0], tp[1], 20);
            tg.addColorStop(0, rgba(cc.accentHot, 0.85));
            tg.addColorStop(0.35, rgba(accent, 0.35));
            tg.addColorStop(1, rgba(accent, 0));
            ctx.fillStyle = tg;
            ctx.beginPath();
            ctx.arc(tp[0], tp[1], 20, 0, TAU);
            ctx.fill();
            ctx.fillStyle = cc.peakCss;
            ctx.beginPath();
            ctx.arc(tp[0], tp[1], 3.4, 0, TAU);
            ctx.fill();
          }
        }
      }
    }

    return { render: render };
  }

  M.define({ id: "orbit", label: "PHASE ORBIT", create: createOrbit });
})();
