/* VINYL TURNTABLE
 * A record spins at 30 rpm on a dark deck: 28 concentric grooves light up as themed
 * spectrum arcs with peak glints, the label rotates and pulses with the bass, a tonearm
 * rides the groove on the right and the oscilloscope runs across the front of the deck.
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

  function createVinyl(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var LOOP = 16;
    var CX = 462;
    var CY = 342;
    var R_RIM = 266;
    var R_OUT = 238;
    var R_IN = 102;
    var R_LABEL = 78;
    var BAND_STEP = (R_OUT - R_IN) / (N - 1);
    var SCOPE_BASE = H - 48;
    var SCOPE_AMP = 18;

    var PIVOT_X = 1012;
    var PIVOT_Y = 112;
    var ARM_LEN = 418;
    var ARM_REST = 2.34;

    var bandPhase = [];
    var ringR = [];
    for (var b = 0; b < N; b++) {
      // Fibonacci-style stagger keeps the active arcs spread around the disc.
      bandPhase.push(b * 2.3999632297);
      // bass band (0) sits on the outer groove, treble sits nearest the label
      ringR.push(R_OUT - b * BAND_STEP);
    }

    // Deterministic tiny surface ticks that spin with the record.
    var SPECKS = 34;
    var speckR = [];
    var speckA = [];
    var speckLen = [];
    var rnd = seededRandom(0x71a1e5);
    for (var s = 0; s < SPECKS; s++) {
      speckR.push(R_LABEL + 8 + rnd() * (R_RIM - R_LABEL - 22));
      speckA.push(rnd() * TAU);
      speckLen.push(0.015 + rnd() * 0.045);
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
          bgEnd: rgba(p.bg, 0),
          panel: p.panel,
          winBg: p.winBg,
          border: p.border,
          muted: p.muted,
          accentSoft: mixRgb(p.accent, WHITE, 0.34),
          accentHot: mixRgb(p.accent, WHITE, 0.72),
          unlit: mixRgb(p.muted, WHITE, 0.22),
          labelTop: mixRgb(p.winBg, p.accent, 0.17),
          labelMid: mixRgb(p.panel, p.accent2, 0.09),
          labelEdge: mixRgb(p.border, p.accent, 0.25),
          metalDark: mixRgb(p.bg, p.ink, 0.11),
          metalMid: mixRgb(p.border, p.ink, 0.22),
          metalLight: mixRgb(p.muted, WHITE, 0.35),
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
      var spin = (t / LOOP) * TAU * 8; // 8 turns per 16 s loop = 30 rpm
      var i;
      var b;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Deck backdrop: deep panel with a soft pool of light under the platter.
      var bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, rgba(accent2, (0.03 + high * 0.025).toFixed(3)));
      bg.addColorStop(0.5, rgba(cc.muted, 0.025));
      bg.addColorStop(1, rgba(accent, (0.03 + bass * 0.045).toFixed(3)));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      var spot = ctx.createRadialGradient(CX, CY, 40, CX, CY, 430);
      spot.addColorStop(0, rgba(accent, (0.07 + bass * 0.09 + mid * 0.03).toFixed(3)));
      spot.addColorStop(0.55, rgba(accent2, (0.03 + high * 0.04).toFixed(3)));
      spot.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, W, H);

      // Subtle deck edge line.
      var deckLine = ctx.createLinearGradient(0, 0, W, 0);
      deckLine.addColorStop(0, rgba(accent, 0));
      deckLine.addColorStop(0.25, rgba(accent2, 0.12 + mid * 0.1));
      deckLine.addColorStop(0.75, rgba(accent, 0.1 + bass * 0.1));
      deckLine.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = deckLine;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(44, CY);
      ctx.lineTo(W - 44, CY);
      ctx.stroke();

      // ---- Platter & vinyl disc
      ctx.fillStyle = rgba(cc.bg, 0.85);
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM + 18, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cc.metalMid, 0.35);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM + 9, 0, TAU);
      ctx.stroke();

      var disc = ctx.createRadialGradient(CX - 70, CY - 80, 20, CX, CY, R_RIM);
      disc.addColorStop(0, rgba(cc.winBg, 0.98));
      disc.addColorStop(0.55, rgba(cc.bg, 0.98));
      disc.addColorStop(0.86, rgba(mixRgb(cc.bg, accent2, 0.08), 1));
      disc.addColorStop(1, rgba(mixRgb(cc.bg, accent, 0.12), 1));
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM, 0, TAU);
      ctx.fill();

      // Fixed glossy sheen clipped to the disc.
      ctx.save();
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM, 0, TAU);
      ctx.clip();
      var sheen = ctx.createLinearGradient(CX - R_RIM, CY - R_RIM, CX + R_RIM, CY + R_RIM);
      sheen.addColorStop(0, rgba(accent2, 0.14 + high * 0.06));
      sheen.addColorStop(0.28, rgba(accent2, 0));
      sheen.addColorStop(0.62, rgba(accent, 0));
      sheen.addColorStop(0.84, rgba(accent, 0.06 + mid * 0.05));
      sheen.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = sheen;
      ctx.fillRect(CX - R_RIM, CY - R_RIM, R_RIM * 2, R_RIM * 2);

      // Sheen wedge sliding slowly over the disc.
      var sweepA = -0.8 + spin * 0.5;
      ctx.fillStyle = rgba(cc.peak, 0.025 + high * 0.025);
      ctx.beginPath();
      ctx.moveTo(CX, CY);
      ctx.arc(CX, CY, R_RIM, sweepA, sweepA + 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Outer rim ring.
      ctx.strokeStyle = rgba(mixRgb(accent, cc.muted, 0.35), 0.42 + bass * 0.18);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM - 1.5, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent, 0.13 + bass * 0.12);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(CX, CY, R_RIM + 2, 0, TAU);
      ctx.stroke();

      // Unlit groove rings (all 28 bands always visible as record grooves).
      ctx.strokeStyle = rgba(cc.unlit, 0.16);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      for (b = 0; b < N; b++) {
        ctx.moveTo(CX + ringR[b], CY);
        ctx.arc(CX, CY, ringR[b], 0, TAU);
      }
      ctx.stroke();

      // Rotating surface specks / scuffs.
      ctx.strokeStyle = rgba(cc.peak, 0.14);
      ctx.lineWidth = 1;
      for (i = 0; i < SPECKS; i++) {
        var sa = speckA[i] + spin;
        var sr = speckR[i];
        ctx.beginPath();
        ctx.arc(CX, CY, sr, sa, sa + speckLen[i]);
        ctx.stroke();
      }

      // 28 spectrum band arcs, bass on the outer groove → treble near the label.
      for (b = 0; b < N; b++) {
        var v = clamp01(data[b] || 0);
        var pk = clamp01((peak && peak[b]) || 0);
        var rgb = cc.bandRgb[b];
        var rr = ringR[b];
        var start = bandPhase[b] + spin;
        var sweep = (0.06 + v * 0.9) * TAU;

        // Faint groove shimmer so the whole record feels alive even on quiet bands.
        ctx.strokeStyle = rgba(rgb, (0.08 + v * 0.16).toFixed(3));
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(CX, CY, rr, start, start + sweep);
        ctx.stroke();

        if (v > 0.025) {
          // Wide glow underlay.
          ctx.strokeStyle = rgba(rgb, (0.11 + v * 0.2).toFixed(3));
          ctx.lineWidth = 9.5;
          ctx.beginPath();
          ctx.arc(CX, CY, rr, start, start + sweep);
          ctx.stroke();

          // Crisp coloured groove.
          var active = mixRgb(rgb, WHITE, 0.16 + v * 0.34);
          ctx.strokeStyle = rgba(active, (0.42 + v * 0.55).toFixed(3));
          ctx.lineWidth = 3.1 + v * 1.3;
          ctx.beginPath();
          ctx.arc(CX, CY, rr, start, start + sweep);
          ctx.stroke();

          // Bright groove head.
          var hx = CX + Math.cos(start + sweep) * rr;
          var hy = CY + Math.sin(start + sweep) * rr;
          ctx.fillStyle = rgba(cc.accentHot, (0.3 + v * 0.6).toFixed(3));
          ctx.beginPath();
          ctx.arc(hx, hy, 1.4 + v * 1.5, 0, TAU);
          ctx.fill();
        }

        // Peak glint: white cap slightly ahead of the lit arc.
        if (pk > 0.04) {
          var pa = start + (0.06 + pk * 0.9) * TAU;
          var px = CX + Math.cos(pa) * rr;
          var py = CY + Math.sin(pa) * rr;
          ctx.fillStyle = rgba(accent, 0.24 + pk * 0.22);
          ctx.beginPath();
          ctx.arc(px, py, 6.5 + pk * 2, 0, TAU);
          ctx.fill();
          ctx.fillStyle = rgba(cc.peak, 0.48 + pk * 0.5);
          ctx.beginPath();
          ctx.arc(px, py, 1.5 + pk * 1.8, 0, TAU);
          ctx.fill();
        }
      }

      // ---- Center label
      var labelR = R_LABEL + bass * 5;
      var pulse = ctx.createRadialGradient(CX, CY, labelR - 2, CX, CY, labelR + 64);
      pulse.addColorStop(0, rgba(accent, (0.18 + bass * 0.25).toFixed(3)));
      pulse.addColorStop(0.45, rgba(accent2, (0.06 + high * 0.08).toFixed(3)));
      pulse.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = pulse;
      ctx.beginPath();
      ctx.arc(CX, CY, labelR + 64, 0, TAU);
      ctx.fill();

      var label = ctx.createRadialGradient(CX - 20, CY - 28, 4, CX, CY, labelR);
      label.addColorStop(0, cssRgb(cc.labelTop));
      label.addColorStop(0.62, cssRgb(cc.labelMid));
      label.addColorStop(1, cssRgb(cc.panel));
      ctx.beginPath();
      ctx.arc(CX, CY, labelR, 0, TAU);
      ctx.fillStyle = label;
      ctx.fill();

      ctx.strokeStyle = rgba(accent, 0.65 + bass * 0.25);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(CX, CY, labelR, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, 0.42);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(CX, CY, labelR - 11, 0, TAU);
      ctx.stroke();

      // Rotating label ticks.
      var TICKS = 36;
      for (i = 0; i < TICKS; i++) {
        var la = spin + (i / TICKS) * TAU;
        var major = i % 3 === 0;
        var lr1 = labelR - (major ? 20 : 16);
        var lr2 = labelR - 13;
        ctx.strokeStyle = rgba(major ? accent : accent2, major ? 0.62 : 0.3);
        ctx.lineWidth = major ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(CX + Math.cos(la) * lr1, CY + Math.sin(la) * lr1);
        ctx.lineTo(CX + Math.cos(la) * lr2, CY + Math.sin(la) * lr2);
        ctx.stroke();
      }

      // Label artwork: a spinning crescent and a bass-reactive equalizer arc.
      ctx.strokeStyle = rgba(accent, 0.32);
      ctx.lineWidth = 2.4;
      var artA = spin + 0.6;
      ctx.beginPath();
      ctx.arc(CX, CY, labelR * 0.52, artA, artA + 1.75);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, (0.24 + high * 0.35).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, labelR * 0.38, -artA - 1.3, -artA + 0.35);
      ctx.stroke();

      // Spindle + hole.
      var spindle = ctx.createRadialGradient(CX - 2, CY - 2, 0, CX, CY, 11);
      spindle.addColorStop(0, rgba(WHITE, 0.85));
      spindle.addColorStop(0.35, rgba(cc.metalLight, 0.85));
      spindle.addColorStop(0.7, rgba(cc.metalDark, 0.95));
      spindle.addColorStop(1, rgba(cc.bg, 1));
      ctx.beginPath();
      ctx.arc(CX, CY, 10.5, 0, TAU);
      ctx.fillStyle = spindle;
      ctx.fill();
      ctx.fillStyle = rgba(cc.bg, 1);
      ctx.beginPath();
      ctx.arc(CX, CY, 4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cc.peak, 0.34 + bass * 0.4);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(CX, CY, 10.8, 0, TAU);
      ctx.stroke();

      // ---- Tonearm (pivot top-right, stylus riding the outer groove)
      var swing = Math.sin((t / LOOP) * TAU * 2) * 0.012 - bass * 0.017 + (mid - 0.4) * 0.02;
      var armA = ARM_REST + swing;
      var dirX = Math.cos(armA);
      var dirY = Math.sin(armA);
      var tipX = PIVOT_X + dirX * ARM_LEN;
      var tipY = PIVOT_Y + dirY * ARM_LEN;
      var counterX = PIVOT_X - dirX * 92;
      var counterY = PIVOT_Y - dirY * 92;

      // Tonearm base plate.
      ctx.fillStyle = rgba(cc.metalDark, 0.9);
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 42, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cc.border, 0.7);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 42, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, 0.28 + high * 0.15);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 31, 0, TAU);
      ctx.stroke();

      // Counterweight behind the pivot.
      var cw = ctx.createRadialGradient(counterX - 6, counterY - 7, 2, counterX, counterY, 25);
      cw.addColorStop(0, rgba(cc.metalLight, 0.9));
      cw.addColorStop(0.45, rgba(cc.metalMid, 0.95));
      cw.addColorStop(1, rgba(cc.metalDark, 1));
      ctx.fillStyle = cw;
      ctx.beginPath();
      ctx.arc(counterX, counterY, 24, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(accent, 0.3);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(counterX, counterY, 24, 0, TAU);
      ctx.stroke();

      // Main arm tube: dark underlay, metallic core, accent highlight.
      ctx.strokeStyle = rgba(cc.bg, 0.75);
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(counterX, counterY);
      ctx.lineTo(PIVOT_X, PIVOT_Y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.strokeStyle = rgba(cc.metalMid, 0.95);
      ctx.lineWidth = 8.6;
      ctx.beginPath();
      ctx.moveTo(counterX, counterY);
      ctx.lineTo(PIVOT_X, PIVOT_Y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.strokeStyle = rgba(cc.metalLight, 0.55);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(counterX, counterY);
      ctx.lineTo(PIVOT_X, PIVOT_Y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Pivot cap + bolt.
      ctx.fillStyle = rgba(cc.metalDark, 1);
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 17, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cc.peak, 0.45);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 17, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = rgba(accent, 0.85);
      ctx.beginPath();
      ctx.arc(PIVOT_X, PIVOT_Y, 5.5, 0, TAU);
      ctx.fill();

      // Headshell at the end of the arm.
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.rotate(armA + Math.PI / 2);
      ctx.fillStyle = rgba(cc.metalDark, 0.98);
      ctx.strokeStyle = rgba(accent, 0.5);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7, -14);
      ctx.lineTo(7, -14);
      ctx.lineTo(10, 6);
      ctx.lineTo(4, 16);
      ctx.lineTo(-4, 16);
      ctx.lineTo(-10, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgba(accent2, 0.8);
      ctx.fillRect(-2.4, -8, 4.8, 12);
      ctx.restore();

      // Stylus tip glow + contact ripples.
      var tipGX = tipX + dirX * 12;
      var tipGY = tipY + dirY * 12;
      var tipGlow = ctx.createRadialGradient(tipGX, tipGY, 0, tipGX, tipGY, 28);
      tipGlow.addColorStop(0, rgba(cc.accentHot, (0.4 + high * 0.45).toFixed(3)));
      tipGlow.addColorStop(0.35, rgba(accent, (0.18 + bass * 0.18).toFixed(3)));
      tipGlow.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = tipGlow;
      ctx.beginPath();
      ctx.arc(tipGX, tipGY, 28, 0, TAU);
      ctx.fill();
      ctx.fillStyle = cc.peakCss;
      ctx.beginPath();
      ctx.arc(tipGX, tipGY, 2.5 + high * 1.1, 0, TAU);
      ctx.fill();

      for (i = 0; i < 2; i++) {
        var ripple = ((t * 0.9 + i * 0.5) % 1 + 1) % 1;
        ctx.strokeStyle = rgba(accent, ((1 - ripple) * 0.26 * (0.35 + high)).toFixed(3));
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(tipGX, tipGY, 8 + ripple * 34, 0, TAU);
        ctx.stroke();
      }

      // Oscilloscope across the front edge of the deck.
      if (showScope) {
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

  M.define({ id: "vinyl", label: "VINYL TURNTABLE", create: createVinyl });
})();
