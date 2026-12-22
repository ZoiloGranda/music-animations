/* DNA HELIX
 * Two glowing strands twist across the panel as a double helix: 28 band rungs stretch and
 * light up between the strands, base-pair beads glow along each rung, peaks flare white at
 * the strand contacts and the oscilloscope runs in the basin below.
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

  function createHelix(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var LOOP = 16;
    var TURNS = 2.75;
    var TURN_ANGLE = TURNS * TAU;
    var X0 = 78;
    var X1 = W - 78;
    var SPAN = X1 - X0;
    var CY = 320;
    var R_BASE = 164;
    var SEG = 144;
    var SCOPE_BASE = H - 48;
    var SCOPE_AMP = 19;

    var rungX = [];
    var rungPhase = [];
    for (var b = 0; b < N; b++) {
      var u = b / (N - 1);
      rungX.push(X0 + u * SPAN);
      rungPhase.push(u * TURN_ANGLE);
    }

    var sampleU = [];
    for (var si = 0; si <= SEG; si++) sampleU.push(si / SEG);

    var DUST = 74;
    var dustX = [];
    var dustY = [];
    var dustR = [];
    var dustPhase = [];
    var dustSpeed = [];
    var dustTint = [];
    var rnd = seededRandom(0xd4a0e11);
    for (var d = 0; d < DUST; d++) {
      dustX.push(36 + rnd() * (W - 72));
      dustY.push(30 + rnd() * (H - 72));
      dustR.push(0.6 + rnd() * 1.3);
      dustPhase.push(rnd() * TAU);
      dustSpeed.push(0.5 + rnd() * 1.5);
      dustTint.push(rnd());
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
          strandStart: cssRgb(mixRgb(p.accent, WHITE, 0.14)),
          strandEnd: cssRgb(mixRgb(p.accent2, WHITE, 0.2)),
          strandBackA: p.accent,
          strandBackB: p.accent2,
          bandRgb: band.rgb,
          bandCss: band.css,
        };
      }
      return colors;
    }

    function traceStrands(rotation, radius, wantFront) {
      ctx.beginPath();
      for (var strand = 0; strand < 2; strand++) {
        var sign = strand === 0 ? 1 : -1;
        var prevX = 0;
        var prevY = 0;
        var prevZ = 0;
        var have = false;
        for (var i = 0; i <= SEG; i++) {
          var u = sampleU[i];
          var phase = u * TURN_ANGLE + rotation;
          var x = X0 + u * SPAN;
          var y = CY + sign * radius * Math.sin(phase);
          var z = sign * Math.cos(phase);
          if (have) {
            var segZ = (prevZ + z) / 2;
            var isFront = segZ >= 0;
            if (isFront === wantFront) {
              ctx.moveTo(prevX, prevY);
              ctx.lineTo(x, y);
            }
          }
          prevX = x;
          prevY = y;
          prevZ = z;
          have = true;
        }
      }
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
      var rotation = (t / LOOP) * TAU * 2 + bass * 0.18;
      var radius = R_BASE + bass * 17 + mid * 5;
      var i;
      var b;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Deep lab backdrop with a breathing aura around the helix axis.
      var bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, rgba(mixRgb(cc.bg, accent2, 0.08), 1));
      bg.addColorStop(0.52, cc.bgCss);
      bg.addColorStop(1, rgba(mixRgb(cc.bg, accent, 0.07), 1));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      var aura = ctx.createRadialGradient(W / 2, CY, 24, W / 2, CY, 480);
      aura.addColorStop(0, rgba(accent, (0.07 + bass * 0.12 + mid * 0.03).toFixed(3)));
      aura.addColorStop(0.5, rgba(accent2, (0.03 + high * 0.05 + bass * 0.02).toFixed(3)));
      aura.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // Twinkling dust motes.
      for (i = 0; i < DUST; i++) {
        var tw = 0.5 + 0.5 * Math.sin(t * dustSpeed[i] + dustPhase[i]);
        var da = (0.08 + 0.28 * high + 0.18 * tw) * (0.45 + 0.55 * tw);
        if (da < 0.02) continue;
        ctx.fillStyle = rgba(dustTint[i] > 0.55 ? accent2 : accent, da.toFixed(3));
        ctx.beginPath();
        ctx.arc(dustX[i], dustY[i], dustR[i], 0, TAU);
        ctx.fill();
      }

      // Dashed central axis.
      ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.12).toFixed(3));
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 13]);
      ctx.lineDashOffset = -t * 26;
      ctx.beginPath();
      ctx.moveTo(X0 - 16, CY);
      ctx.lineTo(X1 + 16, CY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Soft horizontal bloom behind the helix.
      var bloom = ctx.createLinearGradient(0, CY - radius - 36, 0, CY + radius + 36);
      bloom.addColorStop(0, rgba(accent, 0));
      bloom.addColorStop(0.28, rgba(accent2, (0.025 + mid * 0.03).toFixed(3)));
      bloom.addColorStop(0.5, rgba(accent, (0.04 + bass * 0.05).toFixed(3)));
      bloom.addColorStop(0.72, rgba(accent2, (0.025 + mid * 0.03).toFixed(3)));
      bloom.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = bloom;
      ctx.fillRect(X0 - 40, CY - radius - 36, SPAN + 80, radius * 2 + 72);

      // Rungs: 28 base pairs connecting the strands.
      for (b = 0; b < N; b++) {
        var v = clamp01(data[b] || 0);
        var pk = clamp01((peak && peak[b]) || 0);
        var phase = rungPhase[b] + rotation;
        var sinP = Math.sin(phase);
        var cosP = Math.cos(phase);
        var x = rungX[b];
        var yA = CY + radius * sinP;
        var yB = CY - radius * sinP;
        var stretch = 1 + v * 0.14;
        var ryA = CY + (yA - CY) * stretch;
        var ryB = CY + (yB - CY) * stretch;
        var frontY = cosP >= 0 ? ryA : ryB;
        var backY = cosP >= 0 ? ryB : ryA;
        var midY = (frontY + backY) / 2;
        var rgb = mixRgb(cc.bandRgb[b], WHITE, 0.08 + v * 0.3);
        var width = 1.3 + v * 2.8 + pk * 1.1;

        // Glow underlay for energetic rungs.
        if (v > 0.06) {
          ctx.strokeStyle = rgba(cc.bandRgb[b], (0.06 + v * 0.15).toFixed(3));
          ctx.lineWidth = width * 2.7;
          ctx.beginPath();
          ctx.moveTo(x, backY);
          ctx.lineTo(x, frontY);
          ctx.stroke();
        }

        // Back half (cooler and dimmer), then front half (hot and bright).
        ctx.strokeStyle = rgba(cc.bandRgb[b], (0.14 + v * 0.42).toFixed(3));
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, backY);
        ctx.lineTo(x, midY);
        ctx.stroke();

        ctx.strokeStyle = rgba(rgb, (0.36 + v * 0.62).toFixed(3));
        ctx.lineWidth = width * 1.12;
        ctx.beginPath();
        ctx.moveTo(x, midY);
        ctx.lineTo(x, frontY);
        ctx.stroke();

        // Base-pair beads along the rung.
        if (v > 0.04 || pk > 0.04) {
          var beadHalf = frontY - backY;
          // Symmetric pair around the rung midpoint keeps the DNA ladder feel.
          var side = beadHalf >= 0 ? 1 : -1;
          var off = Math.min(28, Math.abs(beadHalf) * 0.22) * side;
          ctx.fillStyle = rgba(cc.bandRgb[b], (0.2 + v * 0.35).toFixed(3));
          ctx.beginPath();
          ctx.arc(x, midY - off, 5 + v * 6, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, midY + off, 5 + v * 6, 0, TAU);
          ctx.fill();
          ctx.fillStyle = rgba(rgb, 0.62 + v * 0.32);
          ctx.beginPath();
          ctx.arc(x, midY - off, 1.6 + v * 2.3, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, midY + off, 1.6 + v * 2.3, 0, TAU);
          ctx.fill();
          ctx.fillStyle = rgba(cc.peak, 0.4 + v * 0.5);
          ctx.beginPath();
          ctx.arc(x, midY, 1.2 + v * 2 + pk * 1.2, 0, TAU);
          ctx.fill();
        }

        // Peak flares at the strand contacts.
        if (pk > 0.04) {
          ctx.fillStyle = rgba(accent, (0.18 + pk * 0.24).toFixed(3));
          ctx.beginPath();
          ctx.arc(x, ryA, 7 + pk * 5, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, ryB, 7 + pk * 5, 0, TAU);
          ctx.fill();
          ctx.fillStyle = rgba(cc.peak, (0.35 + pk * 0.62).toFixed(3));
          ctx.beginPath();
          ctx.arc(x, ryA, 1.5 + pk * 1.9, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, ryB, 1.5 + pk * 1.9, 0, TAU);
          ctx.fill();
        }
      }

      // Back strand pass (dim, thin, behind the rungs).
      traceStrands(rotation, radius, false);
      ctx.strokeStyle = rgba(mixRgb(accent2, cc.muted, 0.25), 0.34);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Front strand pass: wide underglow, mid halo, crisp gradient core.
      traceStrands(rotation, radius, true);
      var strandGrad = ctx.createLinearGradient(X0, 0, X1, 0);
      strandGrad.addColorStop(0, cc.strandStart);
      strandGrad.addColorStop(0.5, cssRgb(cc.accentHot));
      strandGrad.addColorStop(1, cc.strandEnd);

      ctx.strokeStyle = rgba(accent, (0.07 + bass * 0.08).toFixed(3));
      ctx.lineWidth = 15;
      ctx.stroke();
      ctx.strokeStyle = rgba(accent2, (0.14 + high * 0.08).toFixed(3));
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = strandGrad;
      ctx.lineWidth = 3.2 + bass * 0.9;
      ctx.stroke();

      // Oscilloscope across the basin below the helix.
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

  M.define({ id: "helix", label: "DNA HELIX", create: createHelix });
})();
