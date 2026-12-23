/* CONSTELLATION
 * 28 band stars form a winding constellation across a nebula sky: active stars brighten,
 * flare and draw glowing connections, energy pulses travel along the links, meteors streak
 * through when the highs sparkle and the oscilloscope becomes an aurora along the horizon.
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

  function createConstellation(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var LOOP = 16;
    var SKY_STARS = 96;
    var METEORS = 5;
    var AURORA_Y = H - 86;
    var AURORA_AMP = 24;

    var rnd = seededRandom(0xce1e57a5);
    var nodeX = [];
    var nodeY = [];
    var nodeR = [];
    var nodePhase = [];
    var nodeSpeed = [];
    for (var b = 0; b < N; b++) {
      var x = 100 + (b / (N - 1)) * 1000 + (rnd() * 2 - 1) * 26;
      var y =
        316 +
        Math.sin(b * 0.56 + 0.5) * 104 +
        Math.sin(b * 0.21 + 1.1) * 36 +
        (rnd() * 2 - 1) * 22;
      nodeX.push(x);
      nodeY.push(Math.max(104, Math.min(510, y)));
      nodeR.push(1.4 + rnd() * 1.5);
      nodePhase.push(rnd() * TAU);
      nodeSpeed.push(0.6 + rnd() * 1.6);
    }

    // Constellation links: the main chain plus triangle chords every third star.
    var edges = [];
    for (b = 0; b < N - 1; b++) {
      edges.push({ a: b, c: b + 1, phase: rnd(), cycles: 1 + Math.floor(rnd() * 2) });
    }
    for (b = 0; b < N - 3; b += 3) {
      edges.push({ a: b, c: b + 3, phase: rnd(), cycles: 1 + Math.floor(rnd() * 2) });
    }

    // Distant background stars.
    var starX = [];
    var starY = [];
    var starR = [];
    var starPhase = [];
    var starSpeed = [];
    var starTint = [];
    for (var s = 0; s < SKY_STARS; s++) {
      starX.push(34 + rnd() * (W - 68));
      starY.push(26 + rnd() * (H - 70));
      starR.push(0.6 + rnd() * 1.2);
      starPhase.push(rnd() * TAU);
      starSpeed.push(0.5 + rnd() * 1.8);
      starTint.push(rnd());
    }

    // Occasional meteors driven by the high-frequency envelope.
    var meteorX = [];
    var meteorY = [];
    var meteorDX = [];
    var meteorDY = [];
    var meteorPhase = [];
    var meteorCycles = [];
    var meteorLen = [];
    for (var m = 0; m < METEORS; m++) {
      meteorX.push(70 + rnd() * 640);
      meteorY.push(34 + rnd() * 220);
      meteorDX.push(0.78 + rnd() * 0.34);
      meteorDY.push(0.28 + rnd() * 0.32);
      meteorPhase.push(rnd());
      meteorCycles.push(1 + Math.floor(rnd() * 2));
      meteorLen.push(72 + rnd() * 86);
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
          ink: p.ink,
          muted: p.muted,
          accentSoft: mixRgb(p.accent, WHITE, 0.34),
          accentHot: mixRgb(p.accent, WHITE, 0.72),
          lineLow: mixRgb(p.accent2, WHITE, 0.18),
          lineHot: mixRgb(p.accent2, WHITE, 0.64),
          bandRgb: band.rgb,
          bandCss: band.css,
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
      var t = timeSec || 0;
      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;
      var i;
      var b;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Night-sky gradient.
      var sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, rgba(mixRgb(cc.bg, accent2, 0.07), 1));
      sky.addColorStop(0.52, cc.bgCss);
      sky.addColorStop(1, rgba(mixRgb(cc.bg, accent, 0.06), 1));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Soft bass/mid nebulae drifting behind the constellation.
      var nebA = ctx.createRadialGradient(350, 270, 20, 350, 270, 390);
      nebA.addColorStop(0, rgba(accent2, (0.075 + bass * 0.1 + mid * 0.03).toFixed(3)));
      nebA.addColorStop(0.55, rgba(accent2, (0.025 + bass * 0.03).toFixed(3)));
      nebA.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = nebA;
      ctx.fillRect(0, 0, W, H);

      var nebB = ctx.createRadialGradient(850, 400, 16, 850, 400, 360);
      nebB.addColorStop(0, rgba(accent, (0.055 + mid * 0.08 + high * 0.03).toFixed(3)));
      nebB.addColorStop(0.55, rgba(accent, (0.02 + mid * 0.025).toFixed(3)));
      nebB.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = nebB;
      ctx.fillRect(0, 0, W, H);

      // Distant stars.
      for (i = 0; i < SKY_STARS; i++) {
        var tw = 0.5 + 0.5 * Math.sin(t * starSpeed[i] + starPhase[i]);
        var sa = (0.1 + 0.34 * high + 0.22 * tw) * (0.42 + 0.58 * tw);
        if (sa < 0.02) continue;
        ctx.fillStyle = rgba(starTint[i] > 0.55 ? accent2 : cc.accentSoft, sa.toFixed(3));
        ctx.beginPath();
        ctx.arc(starX[i], starY[i], starR[i], 0, TAU);
        ctx.fill();
      }

      // Meteors streaking across the sky when the highs are bright.
      var meteorEnergy = Math.max(0, high - 0.06);
      if (meteorEnergy > 0.01) {
        for (i = 0; i < METEORS; i++) {
          var mu = (meteorPhase[i] + (t / LOOP) * meteorCycles[i]) % 1;
          if (mu < 0) mu += 1;
          var mArc = Math.sin(Math.PI * mu);
          var ma = Math.min(0.75, meteorEnergy * mArc * 0.85);
          if (ma < 0.02) continue;
          var hx = meteorX[i] + meteorDX[i] * mu * 520;
          var hy = meteorY[i] + meteorDY[i] * mu * 520;
          var tx = hx - meteorDX[i] * meteorLen[i];
          var ty = hy - meteorDY[i] * meteorLen[i];
          var mg = ctx.createLinearGradient(tx, ty, hx, hy);
          mg.addColorStop(0, rgba(accent2, 0));
          mg.addColorStop(0.72, rgba(cc.accentSoft, (ma * 0.5).toFixed(3)));
          mg.addColorStop(1, rgba(cc.accentHot, ma.toFixed(3)));
          ctx.strokeStyle = mg;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.fillStyle = rgba(cc.peak, Math.min(1, ma * 1.25).toFixed(3));
          ctx.beginPath();
          ctx.arc(hx, hy, 2.2, 0, TAU);
          ctx.fill();
        }
      }

      // Constellation links with travelling energy pulses.
      var lineLow = cc.lineLow;
      var lineHot = cc.lineHot;
      for (i = 0; i < edges.length; i++) {
        var e = edges[i];
        var va = clamp01(data[e.a] || 0);
        var vc = clamp01(data[e.c] || 0);
        var eAvg = (va + vc) / 2;
        var lineAlpha = 0.055 + eAvg * 0.42 + high * 0.025;
        var x1 = nodeX[e.a];
        var y1 = nodeY[e.a];
        var x2 = nodeX[e.c];
        var y2 = nodeY[e.c];

        if (eAvg > 0.12) {
          ctx.strokeStyle = rgba(accent2, (0.04 + eAvg * 0.12).toFixed(3));
          ctx.lineWidth = 5.5 + eAvg * 4;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        ctx.strokeStyle = rgba(mixRgb(lineLow, lineHot, eAvg), Math.min(0.95, lineAlpha).toFixed(3));
        ctx.lineWidth = 0.9 + eAvg * 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (eAvg > 0.08) {
          var pu = (e.phase + (t / LOOP) * e.cycles) % 1;
          if (pu < 0) pu += 1;
          var pArc = Math.sin(Math.PI * pu);
          var dotA = (0.16 + eAvg * 0.7) * pArc;
          if (dotA > 0.03) {
            var qx = x1 + (x2 - x1) * pu;
            var qy = y1 + (y2 - y1) * pu;
            var tailX = x1 + (x2 - x1) * Math.max(0, pu - 0.08);
            var tailY = y1 + (y2 - y1) * Math.max(0, pu - 0.08);
            ctx.strokeStyle = rgba(cc.accentHot, (dotA * 0.45).toFixed(3));
            ctx.lineWidth = 1.4 + eAvg * 1.6;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(qx, qy);
            ctx.stroke();
            ctx.fillStyle = rgba(cc.peak, dotA.toFixed(3));
            ctx.beginPath();
            ctx.arc(qx, qy, 1.5 + eAvg * 1.4, 0, TAU);
            ctx.fill();
          }
        }
      }

      // Band stars.
      for (b = 0; b < N; b++) {
        var v = clamp01(data[b] || 0);
        var pk = clamp01((peak && peak[b]) || 0);
        var x = nodeX[b];
        var y = nodeY[b];
        var twk = 0.65 + 0.35 * Math.sin(t * nodeSpeed[b] + nodePhase[b]);
        var rgb = mixRgb(cc.bandRgb[b], WHITE, 0.34 + v * 0.34);
        var haloR = 10 + v * 16 + pk * 9;
        var coreR = nodeR[b] * (0.66 + v * 0.72) + v * 1.1;

        ctx.fillStyle = rgba(cc.bandRgb[b], (0.055 + v * 0.11 + high * 0.025).toFixed(3));
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, TAU);
        ctx.fill();

        ctx.fillStyle = rgba(rgb, (0.13 + v * 0.24).toFixed(3));
        ctx.beginPath();
        ctx.arc(x, y, 4 + v * 5.5 + pk * 1.5, 0, TAU);
        ctx.fill();

        // Star flare cross for active / peaking bands.
        if (v > 0.4 || pk > 0.04) {
          var flare = 5 + v * 8 + pk * 17;
          ctx.strokeStyle = rgba(cc.accentHot, ((0.16 + v * 0.22 + pk * 0.4) * twk).toFixed(3));
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(x - flare, y);
          ctx.lineTo(x + flare, y);
          ctx.moveTo(x, y - flare * 0.78);
          ctx.lineTo(x, y + flare * 0.78);
          ctx.stroke();
        }

        // Peak ring around the star.
        if (pk > 0.04) {
          ctx.strokeStyle = rgba(cc.peak, (0.1 + pk * 0.36).toFixed(3));
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(x, y, 7 + pk * 13, 0, TAU);
          ctx.stroke();
        }

        ctx.fillStyle = rgba(cc.peak, ((0.62 + v * 0.38) * twk).toFixed(3));
        ctx.beginPath();
        ctx.arc(x, y, coreR, 0, TAU);
        ctx.fill();

        ctx.fillStyle = rgba(WHITE, (0.45 + v * 0.45).toFixed(3));
        ctx.beginPath();
        ctx.arc(x - coreR * 0.18, y - coreR * 0.18, Math.max(0.7, coreR * 0.42), 0, TAU);
        ctx.fill();
      }

      // Aurora oscilloscope along the horizon (hidden by the waveform toggle).
      if (showScope) {
        var wash = ctx.createLinearGradient(0, AURORA_Y - 96, 0, H);
        wash.addColorStop(0, rgba(accent2, 0));
        wash.addColorStop(0.55, rgba(accent2, (0.03 + mid * 0.035).toFixed(3)));
        wash.addColorStop(1, rgba(accent, (0.05 + bass * 0.05).toFixed(3)));
        ctx.fillStyle = wash;
        ctx.fillRect(0, AURORA_Y - 96, W, H - AURORA_Y + 96);

        if (drawWaveLine(ctx, wave, 86, W - 86, AURORA_Y, AURORA_AMP, 64)) {
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = rgba(accent, 0.1);
          ctx.lineWidth = 20;
          ctx.stroke();
          ctx.strokeStyle = rgba(accent2, 0.2);
          ctx.lineWidth = 8;
          ctx.stroke();
          ctx.strokeStyle = cc.accentCss;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }
    }

    return { render: render };
  }

  M.define({ id: "constellation", label: "CONSTELLATION", create: createConstellation });
})();
