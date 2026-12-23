/* NEON HORIZON
 * A synthwave skyline: 28 gradient bars rise from the horizon like a city, reflect in a
 * perspective grid floor, the bass swells a striped half-sun, and the oscilloscope wave
 * ripples along the horizon line.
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
  var segColorCss = M.segColorCss;
  var canvasPalette = M.canvasPalette;
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  function createHorizon(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var CX = W / 2;
    var HZ = 398; // horizon
    var FLOOR = H - HZ;
    var N = 28;
    var BAR_SPAN = 1084;
    var BAR_X0 = (W - BAR_SPAN) / 2;
    var MAX_H = 214;

    // deterministic star field (seeded LCG, no Math.random in the live loop)
    var stars = [];
    var rnd = seededRandom(0x5eed1337);
    for (var s = 0; s < 64; s++) {
      stars.push({
        x: rnd() * W,
        y: 18 + rnd() * (HZ - 120),
        size: rnd() < 0.72 ? 2 : 3,
        phase: rnd() * TAU,
        speed: 0.6 + rnd() * 1.6,
        warm: rnd() < 0.28,
      });
    }

    var heights = new Array(N);
    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        colors = {
          palette: p,
          accent: p.accent,
          accent2: p.accent2,
          peakCss: p.peakCss,
          accentCss: p.accentCss,
          bg: p.bg,
          glowHot: p.bar[1],
          glowMid: p.bar[2],
          coolStarCss: cssRgb(mixRgb(p.accent2, WHITE, 0.55)),
          warmStarCss: cssRgb(mixRgb(p.bar[2], WHITE, 0.45)),
          sunGlow: mixRgb(p.bar[2], WHITE, 0.25),
          skyCss: [
            p.bgCss,
            cssRgb(mixRgb(p.panel, p.winBg, 0.5)),
            cssRgb(mixRgb(mixRgb(p.panel, p.border, 0.45), p.winBg, 0.3)),
          ],
          floorCss: [cssRgb(mixRgb(p.panel, p.border, 0.35)), p.bgCss],
          barCss: p.barCss,
          glowMidEnd: rgba(p.accent2, 0),
          glowHotEnd: rgba(p.bar[1], 0),
          bgFade0: rgba(p.bg, 0),
          bgFade88: rgba(p.bg, 0.88),
        };
      }
      return colors;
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
      var t = timeSec || 0;
      var i;
      var b;

      var c = getColors();
      var accent = c.accent;
      var accent2 = c.accent2;

      stage.begin();

      // --- sky
      var sky = ctx.createLinearGradient(0, 0, 0, HZ);
      sky.addColorStop(0, c.skyCss[0]);
      sky.addColorStop(0.55, c.skyCss[1]);
      sky.addColorStop(1, c.skyCss[2]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, HZ);

      // warm horizon glow (bass-reactive)
      var glow = ctx.createRadialGradient(CX, HZ, 10, CX, HZ, 470);
      glow.addColorStop(0, rgba(c.glowHot, (0.24 + bass * 0.24).toFixed(3)));
      glow.addColorStop(0.42, rgba(c.glowMid, (0.09 + mid * 0.1).toFixed(3)));
      glow.addColorStop(1, c.glowMidEnd);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, HZ);

      // stars
      for (i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = 0.22 + 0.78 * Math.abs(Math.sin(t * st.speed * 0.55 + st.phase));
        ctx.globalAlpha = clamp01(0.2 + tw * (0.35 + high * 0.55));
        ctx.fillStyle = st.warm ? c.warmStarCss : c.coolStarCss;
        ctx.fillRect(st.x, st.y, st.size, st.size);
      }
      ctx.globalAlpha = 1;

      // --- striped half-sun sitting on the horizon (bass swells its radius)
      var sunR = 132 + bass * 26;
      var sunGlow = ctx.createRadialGradient(CX, HZ, sunR * 0.25, CX, HZ, sunR * 2.1);
      sunGlow.addColorStop(0, rgba(c.sunGlow, (0.24 + bass * 0.2).toFixed(3)));
      sunGlow.addColorStop(1, c.glowHotEnd);
      ctx.fillStyle = sunGlow;
      ctx.fillRect(CX - sunR * 2.2, HZ - sunR * 2.2, sunR * 4.4, sunR * 2.2);

      var sunTop = HZ - sunR;
      var gapStart = HZ - sunR * 0.56;
      for (var sy = sunTop; sy < HZ; sy += 4.5) {
        if (sy > gapStart && Math.floor((sy - gapStart) / 7.5) % 2 === 1) continue;
        var up = HZ - sy;
        var half = Math.sqrt(Math.max(0, sunR * sunR - up * up));
        var frac = (sy - sunTop) / sunR;
        ctx.fillStyle = segColorCss(c.palette, 0.46 + 0.54 * frac);
        ctx.fillRect(CX - half, sy, half * 2, 3.8);
      }

      // --- skyline bars rising from the horizon
      var slot = BAR_SPAN / N;
      var barW = slot * 0.6;
      var barGrad = ctx.createLinearGradient(0, HZ - MAX_H - 6, 0, HZ);
      barGrad.addColorStop(0, c.barCss[0]);
      barGrad.addColorStop(0.28, c.barCss[1]);
      barGrad.addColorStop(0.55, c.barCss[2]);
      barGrad.addColorStop(0.8, c.barCss[3]);
      barGrad.addColorStop(1, c.barCss[4]);
      ctx.fillStyle = barGrad;
      for (b = 0; b < n; b++) {
        var h = 12 + clamp01(data[b] || 0) * MAX_H;
        heights[b] = h;
        var x0 = BAR_X0 + b * slot + (slot - barW) / 2;
        ctx.fillRect(x0, HZ - h, barW, h);
      }

      // peak caps: accent underglow + bright themed cap
      ctx.fillStyle = rgba(accent, 0.3);
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          var cy = HZ - (p * MAX_H + 14);
          var cx0 = BAR_X0 + b * slot + (slot - barW) / 2;
          ctx.fillRect(cx0 - 3, cy - 4, barW + 6, 14);
        }
      }
      ctx.fillStyle = c.peakCss;
      for (b = 0; b < n; b++) {
        var pv = clamp01((peak && peak[b]) || 0);
        if (pv > 0.035) {
          var cy2 = HZ - (pv * MAX_H + 14);
          var cx2 = BAR_X0 + b * slot + (slot - barW) / 2;
          ctx.fillRect(cx2, cy2, barW, 5);
        }
      }

      // --- floor base + mirrored bar reflections
      var floor = ctx.createLinearGradient(0, HZ, 0, H);
      floor.addColorStop(0, c.floorCss[0]);
      floor.addColorStop(1, c.floorCss[1]);
      ctx.fillStyle = floor;
      ctx.fillRect(0, HZ, W, FLOOR);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, HZ, W, FLOOR);
      ctx.clip();
      ctx.translate(0, HZ * 2);
      ctx.scale(1, -1);
      ctx.globalAlpha = 0.27 + bass * 0.1;
      ctx.fillStyle = barGrad;
      for (b = 0; b < n; b++) {
        var xr = BAR_X0 + b * slot + (slot - barW) / 2;
        ctx.fillRect(xr, HZ - heights[b] * 0.75, barW, heights[b] * 0.75);
      }
      ctx.restore();

      // depth fade over the reflections
      var fade = ctx.createLinearGradient(0, HZ, 0, H);
      fade.addColorStop(0, c.bgFade0);
      fade.addColorStop(1, c.bgFade88);
      ctx.fillStyle = fade;
      ctx.fillRect(0, HZ, W, FLOOR);

      // --- perspective grid floor
      var gridA = 0.13 + high * 0.3;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = rgba(accent2, gridA.toFixed(3));
      ctx.beginPath();
      for (i = 1; i <= 7; i++) {
        var gy = HZ + FLOOR * Math.pow(i / 7, 2.05);
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      for (var k = -8; k <= 8; k++) {
        var bx = CX + k * 185;
        ctx.moveTo(CX, HZ);
        ctx.lineTo(bx, H);
      }
      ctx.stroke();

      // --- neon horizon line (pulses with bass)
      var hline = ctx.createLinearGradient(0, 0, W, 0);
      hline.addColorStop(0, rgba(accent, 0));
      hline.addColorStop(0.5, rgba(accent, (0.55 + bass * 0.4).toFixed(3)));
      hline.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = hline;
      ctx.lineWidth = 9;
      ctx.globalAlpha = 0.2 + bass * 0.25;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();

      // --- oscilloscope wave rippling along the horizon (hidden when toggled off)
      if (showScope && drawWaveLine(ctx, wave, 24, W - 24, HZ, 13 + bass * 14, 64)) {
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(accent, 0.14);
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = c.accentCss;
        ctx.stroke();
      }
    }

    return { render: render };
  }

  M.define({ id: "horizon", label: "NEON HORIZON", create: createHorizon });
})();
