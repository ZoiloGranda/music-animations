/* LIQUID BLOB
 * A glossy metaball-like organism stretches around the centre: the 28 bands bulge its
 * rim like liquid lobes, bass swells the whole body, mids ripple the surface, peaking
 * bands throw bright droplets off the edge and the oscilloscope glides in the basin below.
 */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  var TAU = M.TAU;
  var WHITE = M.WHITE;
  var clamp01 = M.clamp01;
  var scopeVisible = M.scopeVisible;
  var mixRgb = M.mixRgb;
  var cssRgb = M.cssRgb;
  var rgba = M.rgba;
  var ramp = M.ramp;
  var canvasPalette = M.canvasPalette;
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  function createBlob(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var LOOP = 16;
    var K = 120;
    var CX = W / 2;
    var CY = 322;
    var R_BASE = 168;
    var SCOPE_BASE = H - 48;
    var SCOPE_AMP = 18;

    var bx = new Array(K);
    var by = new Array(K);
    var br = new Array(K);
    var angles = new Array(K);
    for (var i = 0; i < K; i++) angles[i] = -Math.PI / 2 + (i / K) * TAU;

    var BUBBLES = 30;
    var bubX = [];
    var bubY = [];
    var bubR = [];
    var bubPhase = [];
    var bubSpeed = [];
    var bubTint = [];
    var rnd = seededRandom(0xb10b1a55);
    for (var s = 0; s < BUBBLES; s++) {
      var ang = rnd() * TAU;
      var dist = 300 + rnd() * 240;
      bubX.push(Math.max(32, Math.min(W - 32, CX + Math.cos(ang) * dist)));
      bubY.push(Math.max(34, Math.min(H - 96, CY + Math.sin(ang) * dist)));
      bubR.push(1.4 + rnd() * 3.2);
      bubPhase.push(rnd() * TAU);
      bubSpeed.push(0.6 + rnd() * 1.6);
      bubTint.push(rnd());
    }

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var band = ramp(p, p.seg, N);
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          accent2Css: p.accent2Css,
          peak: p.peak,
          peakCss: p.peakCss,
          bg: p.bg,
          bgCss: p.bgCss,
          bgEnd: rgba(p.bg, 0),
          muted: p.muted,
          accentSoft: mixRgb(p.accent, WHITE, 0.36),
          accentHot: mixRgb(p.accent, WHITE, 0.72),
          deep: mixRgb(p.bg, p.accent2, 0.16),
          bandRgb: band.rgb,
          bandCss: band.css,
        };
      }
      return colors;
    }

    function radiusAt(angle, data, peak, rot, phase, bass, mid) {
      var start = -Math.PI / 2 + rot;
      var rel = angle - start;
      rel -= Math.floor(rel / TAU) * TAU;
      var f = (rel / TAU) * N;
      var fi = Math.floor(f);
      var i0 = fi % N;
      var i1 = (i0 + 1) % N;
      var frac = f - fi;
      var k = frac * frac * (3 - 2 * frac);
      var v = clamp01(data[i0] || 0) * (1 - k) + clamp01(data[i1] || 0) * k;
      var pk = clamp01(peak[i0] || 0) * (1 - k) + clamp01(peak[i1] || 0) * k;
      var ripple =
        Math.sin(angle * 4 + phase * 3) * (3.5 + mid * 10) +
        Math.sin(angle * 7 - phase * 4 + 1.3) * (2 + mid * 5);
      return R_BASE + bass * 24 + v * 68 + pk * 18 + ripple;
    }

    function buildPath() {
      ctx.beginPath();
      var mx = (bx[K - 1] + bx[0]) / 2;
      var my = (by[K - 1] + by[0]) / 2;
      ctx.moveTo(mx, my);
      for (var i = 0; i < K; i++) {
        var j = (i + 1) % K;
        var nx = (bx[i] + bx[j]) / 2;
        var ny = (by[i] + by[j]) / 2;
        ctx.quadraticCurveTo(bx[i], by[i], nx, ny);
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
      var t = timeSec || 0;
      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;
      var phase = (t / LOOP) * TAU;
      var rot = phase; // one full turn per 16 s loop
      var i;
      var b;
      var sumR = 0;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Deep liquid backdrop.
      var bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, rgba(mixRgb(cc.bg, accent2, 0.07), 1));
      bg.addColorStop(0.55, cc.bgCss);
      bg.addColorStop(1, rgba(mixRgb(cc.bg, accent, 0.06), 1));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      var aura = ctx.createRadialGradient(CX, CY, 70, CX, CY, 470);
      aura.addColorStop(0, rgba(accent, (0.1 + bass * 0.13 + mid * 0.04).toFixed(3)));
      aura.addColorStop(0.45, rgba(accent2, (0.05 + high * 0.06 + mid * 0.03).toFixed(3)));
      aura.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // Floating bubbles outside the body.
      for (i = 0; i < BUBBLES; i++) {
        var bx0 = bubX[i] + Math.sin(phase * bubSpeed[i] + bubPhase[i]) * 12;
        var by0 = bubY[i] + Math.cos(phase * (bubSpeed[i] * 0.7) + bubPhase[i]) * 9;
        var tw = 0.55 + 0.45 * Math.sin(phase * 2 + bubPhase[i]);
        var tint = bubTint[i] > 0.5 ? accent2 : accent;
        var ca = (0.09 + high * 0.16) * tw;
        ctx.strokeStyle = rgba(tint, Math.max(0.03, ca).toFixed(3));
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(bx0, by0, bubR[i] * (5 + tw * 2), 0, TAU);
        ctx.stroke();
        ctx.fillStyle = rgba(cc.accentSoft, (0.14 + high * 0.28).toFixed(3));
        ctx.beginPath();
        ctx.arc(bx0 - bubR[i] * 2, by0 - bubR[i] * 2, bubR[i] * 0.75, 0, TAU);
        ctx.fill();
      }

      // Compute the metaball boundary from the 28 interpolated lobes.
      for (i = 0; i < K; i++) {
        var a = angles[i];
        var r = radiusAt(a, data, peak, rot, phase, bass, mid);
        br[i] = r;
        sumR += r;
        bx[i] = CX + Math.cos(a) * r;
        by[i] = CY + Math.sin(a) * r;
      }
      var rAvg = sumR / K;

      // Soft shadow/refraction beneath the blob.
      ctx.save();
      ctx.translate(0, 16);
      ctx.fillStyle = rgba(cc.bg, 0.55);
      buildPath();
      ctx.fill();
      ctx.restore();

      // Main translucent liquid body.
      buildPath();
      var body = ctx.createRadialGradient(CX - 88, CY - 106, 12, CX, CY, rAvg * 1.24);
      body.addColorStop(0, rgba(mixRgb(accent, WHITE, 0.42), 0.8));
      body.addColorStop(0.28, rgba(accent, 0.5 + bass * 0.12));
      body.addColorStop(0.62, rgba(accent2, (0.24 + mid * 0.16).toFixed(3)));
      body.addColorStop(1, rgba(cc.deep, 0.82));
      ctx.fillStyle = body;
      ctx.fill();

      // Inner caustics and glossy highlights clipped to the blob.
      ctx.save();
      buildPath();
      ctx.clip();

      var hiX = CX - 84 + Math.sin(phase) * 22;
      var hiY = CY - 100 + Math.cos(phase * 2) * 16;
      var hi = ctx.createRadialGradient(hiX, hiY, 4, hiX, hiY, 150);
      hi.addColorStop(0, rgba(cc.peak, (0.18 + high * 0.16).toFixed(3)));
      hi.addColorStop(0.45, rgba(cc.accentSoft, (0.07 + high * 0.06).toFixed(3)));
      hi.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = hi;
      ctx.fillRect(CX - 360, CY - 360, 720, 720);

      var loX = CX + 74 + Math.cos(phase) * 26;
      var loY = CY + 96 + Math.sin(phase * 2) * 18;
      var lo = ctx.createRadialGradient(loX, loY, 6, loX, loY, 186);
      lo.addColorStop(0, rgba(accent2, (0.16 + mid * 0.12).toFixed(3)));
      lo.addColorStop(0.6, rgba(accent2, 0.04));
      lo.addColorStop(1, rgba(accent2, 0));
      ctx.fillStyle = lo;
      ctx.fillRect(CX - 380, CY - 380, 760, 760);

      // Curved specular arcs near the top-left shoulder.
      ctx.strokeStyle = rgba(cc.peak, (0.23 + high * 0.18).toFixed(3));
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(CX - 18, CY - 16, rAvg * 0.68, Math.PI * 1.04, Math.PI * 1.42);
      ctx.stroke();
      ctx.strokeStyle = rgba(cc.peak, (0.11 + high * 0.1).toFixed(3));
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(CX - 18, CY - 16, rAvg * 0.76, Math.PI * 1.08, Math.PI * 1.28);
      ctx.stroke();
      ctx.restore();

      // Luminous rim in three passes.
      buildPath();
      ctx.strokeStyle = rgba(accent, (0.1 + bass * 0.11 + mid * 0.04).toFixed(3));
      ctx.lineWidth = 20;
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, (0.25 + high * 0.2 + bass * 0.1).toFixed(3));
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = rgba(mixRgb(accent, WHITE, 0.4 + bass * 0.2), (0.78 + mid * 0.16).toFixed(3));
      ctx.lineWidth = 2.9;
      ctx.stroke();

      // 28 band orbs riding the rim + peak droplets thrown off the edge.
      for (b = 0; b < N; b++) {
        var v = clamp01(data[b] || 0);
        var pk = clamp01((peak && peak[b]) || 0);
        var angB = -Math.PI / 2 + rot + (b / N) * TAU;
        var rB = radiusAt(angB, data, peak, rot, phase, bass, mid);
        var cosB = Math.cos(angB);
        var sinB = Math.sin(angB);
        var nx = CX + cosB * rB;
        var ny = CY + sinB * rB;
        var rgb = cc.bandRgb[b];

        // rim halo + orb
        ctx.fillStyle = rgba(rgb, (0.11 + v * 0.24 + pk * 0.08).toFixed(3));
        ctx.beginPath();
        ctx.arc(nx, ny, 6 + v * 9 + pk * 5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba(mixRgb(rgb, WHITE, 0.26 + v * 0.34), (0.42 + v * 0.58).toFixed(3));
        ctx.beginPath();
        ctx.arc(nx, ny, 1.9 + v * 2.8 + pk * 1.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba(cc.peak, (0.34 + v * 0.5).toFixed(3));
        ctx.beginPath();
        ctx.arc(nx, ny, 0.9 + v * 1.3, 0, TAU);
        ctx.fill();

        // detached peak droplet flying off along the local lobe direction
        if (pk > 0.06) {
          var dropR = rB + 16 + pk * 26 + Math.sin(phase * 2 + b * 0.7) * 3;
          var dx = CX + cosB * dropR;
          var dy = CY + sinB * dropR;
          ctx.strokeStyle = rgba(rgb, (0.18 + pk * 0.26).toFixed(3));
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(nx + cosB * 7, ny + sinB * 7);
          ctx.lineTo(dx, dy);
          ctx.stroke();
          ctx.fillStyle = rgba(rgb, (0.22 + pk * 0.3).toFixed(3));
          ctx.beginPath();
          ctx.arc(dx, dy, 5 + pk * 4, 0, TAU);
          ctx.fill();
          ctx.fillStyle = rgba(cc.peak, (0.5 + pk * 0.48).toFixed(3));
          ctx.beginPath();
          ctx.arc(dx, dy, 1.4 + pk * 2.1, 0, TAU);
          ctx.fill();
        }
      }

      // Oscilloscope across the bottom basin.
      if (showScope) {
        var wash = ctx.createLinearGradient(0, SCOPE_BASE - 86, 0, H);
        wash.addColorStop(0, rgba(accent2, 0));
        wash.addColorStop(0.55, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
        wash.addColorStop(1, rgba(accent, (0.05 + bass * 0.05).toFixed(3)));
        ctx.fillStyle = wash;
        ctx.fillRect(0, SCOPE_BASE - 86, W, H - SCOPE_BASE + 86);

        ctx.strokeStyle = rgba(accent, 0.1);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(90, SCOPE_BASE);
        ctx.lineTo(W - 90, SCOPE_BASE);
        ctx.stroke();
        if (drawWaveLine(ctx, wave, 90, W - 90, SCOPE_BASE, SCOPE_AMP, 64)) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = rgba(accent, 0.15);
          ctx.lineWidth = 9;
          ctx.stroke();
          ctx.strokeStyle = cc.accentCss;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }
    }

    return { render: render };
  }

  M.define({ id: "blob", label: "LIQUID BLOB", create: createBlob });
})();
