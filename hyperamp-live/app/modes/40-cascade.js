/* RAIN CASCADE
 * The spectrum falls from the ceiling: 28 segmented LED chains hang from a glowing top
 * rail and pour downward as the energy rises, bright heads mark the current depth, peak
 * caps sit below them, droplets race top→bottom along each lane, and the oscilloscope
 * ripples in a basin at the bottom where the cascade lands.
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
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  function createCascade(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var BAR_SPAN = 1084;
    var BAR_X0 = (W - BAR_SPAN) / 2;
    var TOP_Y = 78;
    var MAX_LEN = 446;
    var SEGS = 30;
    var STEP = MAX_LEN / SEGS;
    var SEG_H = 9.4;
    var SLOT = BAR_SPAN / N;
    var BAR_W = SLOT * 0.52;
    var BASIN_Y = H - 68;

    // Precompute column geometry and deterministic droplet phases (seeded LCG).
    var colX = [];
    var dropPhase = [];
    var dropCycles = [];
    for (var c = 0; c < N; c++) {
      colX.push(BAR_X0 + c * SLOT + (SLOT - BAR_W) / 2);
    }
    var rnd = seededRandom(0xca5cade5);
    for (c = 0; c < N; c++) {
      dropPhase.push(rnd());
      // whole number of falls per 16 s timeline loop so the motion wraps seamlessly;
      // 2–4 falls per loop keeps the cascade gentle on slow music
      dropCycles.push(2 + Math.floor(rnd() * 3));
    }

    var litCount = new Array(N);
    var litHeights = new Array(N);
    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var segRamp = ramp(p, p.seg, SEGS);
        var segRgb = segRamp.rgb;
        var headGlowCss = [];
        var headBodyCss = [];
        for (var j = 0; j < SEGS; j++) {
          headGlowCss.push(rgba(segRgb[j], 0.26));
          headBodyCss.push(cssRgb(mixRgb(segRgb[j], WHITE, 0.58)));
        }
        var segLutRgb = p.segLutRgb;
        var dropRgb = [];
        var dropCoreRgb = [];
        for (var li = 0; li < 256; li++) {
          var d = mixRgb(segLutRgb[li], WHITE, 0.55);
          dropRgb.push(d);
          dropCoreRgb.push(mixRgb(d, WHITE, 0.5));
        }
        var unlit = mixRgb(p.muted, WHITE, 0.25);
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          accent2Css: p.accent2Css,
          peakCss: p.peakCss,
          unlitFill: rgba(unlit, 0.075),
          accentPeak: rgba(p.accent, 0.3),
          accentWhite30: mixRgb(p.accent, WHITE, 0.3),
          accentWhite55: mixRgb(p.accent, WHITE, 0.55),
          segColors: segRamp.css,
          headGlowCss: headGlowCss,
          headBodyCss: headBodyCss,
          dropRgb: dropRgb,
          dropCoreRgb: dropCoreRgb,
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
      var j;

      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;

      stage.begin();

      // Light pouring in from the top edge (bass opens the curtain, highs brighten it)
      var curtain = ctx.createLinearGradient(0, 0, 0, BASIN_Y);
      curtain.addColorStop(0, rgba(accent, (0.07 + bass * 0.08 + high * 0.03).toFixed(3)));
      curtain.addColorStop(0.45, rgba(accent2, (0.025 + mid * 0.04).toFixed(3)));
      curtain.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = curtain;
      ctx.fillRect(0, 0, W, BASIN_Y);

      // Pool glow at the bottom where the falling light collects
      var pool = ctx.createLinearGradient(0, BASIN_Y - 96, 0, H);
      pool.addColorStop(0, rgba(accent2, 0));
      pool.addColorStop(0.62, rgba(accent2, (0.025 + mid * 0.04).toFixed(3)));
      pool.addColorStop(1, rgba(accent, (0.04 + bass * 0.06).toFixed(3)));
      ctx.fillStyle = pool;
      ctx.fillRect(0, BASIN_Y - 96, W, H - BASIN_Y + 96);

      // Unlit LED lanes: the full 30-segment drop is faintly visible in every column
      ctx.fillStyle = cc.unlitFill;
      ctx.beginPath();
      for (b = 0; b < n; b++) {
        var ux = colX[b];
        for (j = 0; j < SEGS; j++) {
          ctx.rect(ux, TOP_Y + j * STEP, BAR_W, SEG_H);
        }
      }
      ctx.fill();

      // Energy columns: level + lit segment counts
      for (b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        var lit = Math.round(v * SEGS);
        litCount[b] = lit;
        litHeights[b] = lit * STEP;
      }

      // Soft shaft of light behind each active chain
      var shaft = ctx.createLinearGradient(0, TOP_Y, 0, TOP_Y + MAX_LEN);
      shaft.addColorStop(0, rgba(accent, (0.12 + bass * 0.1).toFixed(3)));
      shaft.addColorStop(0.5, rgba(accent2, (0.045 + mid * 0.03).toFixed(3)));
      shaft.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = shaft;
      for (b = 0; b < n; b++) {
        if (litCount[b] > 0) ctx.fillRect(colX[b] - 4, TOP_Y, BAR_W + 8, litHeights[b] + 6);
      }

      // Lit LED segments, batched by depth so each ring shares one palette colour
      for (j = 0; j < SEGS; j++) {
        ctx.beginPath();
        var drew = false;
        for (b = 0; b < n; b++) {
          if (j < litCount[b]) {
            ctx.rect(colX[b], TOP_Y + j * STEP, BAR_W, SEG_H);
            drew = true;
          }
        }
        if (drew) {
          ctx.fillStyle = cc.segColors[j];
          ctx.fill();
        }
      }

      // Bright leading segment at the bottom of each chain (the falling head)
      for (b = 0; b < n; b++) {
        if (!litCount[b]) continue;
        var hj = litCount[b] - 1;
        var hy = TOP_Y + hj * STEP;
        ctx.fillStyle = cc.headGlowCss[hj];
        ctx.fillRect(colX[b] - 3, hy - 2.5, BAR_W + 6, SEG_H + 5);
        ctx.fillStyle = cc.headBodyCss[hj];
        ctx.fillRect(colX[b], hy, BAR_W, SEG_H);
      }

      // Peak caps clinging below the chains: accent underglow + bright themed cap
      ctx.fillStyle = cc.accentPeak;
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          ctx.fillRect(colX[b] - 3, TOP_Y + p * MAX_LEN + 2, BAR_W + 6, 14);
        }
      }
      ctx.fillStyle = cc.peakCss;
      for (b = 0; b < n; b++) {
        var pv = clamp01((peak && peak[b]) || 0);
        if (pv > 0.035) {
          ctx.fillRect(colX[b], TOP_Y + pv * MAX_LEN + 7, BAR_W, 4.5);
        }
      }

      // Falling droplets: one per lane, racing top→bottom, visible in proportion to energy
      var dropW = Math.max(4, BAR_W * 0.3);
      var travel = BASIN_Y - TOP_Y - 8;
      for (b = 0; b < n; b++) {
        var energy = clamp01(data[b] || 0);
        var cyc = (t * dropCycles[b] / 16 + dropPhase[b]) % 1;
        if (cyc < 0) cyc += 1;
        var arc = Math.sin(Math.PI * cyc);
        var alpha = (0.06 + energy * 0.66) * arc;
        if (alpha < 0.015) continue;
        var tail = 10 + energy * 34;
        var dy = TOP_Y + 6 + cyc * travel;
        var dx = colX[b] + (BAR_W - dropW) / 2;
        var di = Math.max(0, Math.min(255, Math.round(cyc * 255)));
        var dropRgb = cc.dropRgb[di];
        var dropCoreRgb = cc.dropCoreRgb[di];
        ctx.fillStyle = rgba(accent, (alpha * 0.16).toFixed(3));
        ctx.fillRect(dx - 4, dy - tail, dropW + 8, tail);
        ctx.fillStyle = rgba(dropRgb, alpha.toFixed(3));
        ctx.fillRect(dx, dy - tail, dropW, tail);
        ctx.fillStyle = rgba(dropCoreRgb, Math.min(1, alpha * 1.25).toFixed(3));
        ctx.fillRect(dx - 1, dy - 5, dropW + 2, 6);
      }

      // Top rail + emitter nodes (the source the animation pours from)
      var rail = ctx.createLinearGradient(0, 0, W, 0);
      rail.addColorStop(0, rgba(accent, 0));
      rail.addColorStop(0.22, rgba(accent, (0.35 + bass * 0.3).toFixed(3)));
      rail.addColorStop(0.5, rgba(cc.accentWhite30, (0.65 + bass * 0.3).toFixed(3)));
      rail.addColorStop(0.78, rgba(accent, (0.35 + bass * 0.3).toFixed(3)));
      rail.addColorStop(1, rgba(accent, 0));
      var railY = TOP_Y - 14;
      ctx.strokeStyle = rail;
      ctx.lineWidth = 10;
      ctx.globalAlpha = 0.22 + bass * 0.24;
      ctx.beginPath();
      ctx.moveTo(0, railY);
      ctx.lineTo(W, railY);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, railY);
      ctx.lineTo(W, railY);
      ctx.stroke();

      for (b = 0; b < n; b++) {
        var ev = clamp01(data[b] || 0);
        ctx.fillStyle = rgba(accent, (0.3 + ev * 0.6).toFixed(3));
        ctx.fillRect(colX[b] - 3, railY - 2, BAR_W + 6, 4);
        ctx.fillStyle = rgba(cc.accentWhite55, (0.4 + ev * 0.6).toFixed(3));
        ctx.fillRect(colX[b], railY - 3, BAR_W, 2.5);
      }

      // Basin at the bottom: guide line + oscilloscope ripples where the cascade lands
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent2, 0.12);
      ctx.beginPath();
      ctx.moveTo(32, BASIN_Y);
      ctx.lineTo(W - 32, BASIN_Y);
      ctx.stroke();

      if (showScope) {
        var amp = 10 + bass * 17 + mid * 7;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (drawWaveLine(ctx, wave, 32, W - 32, BASIN_Y, amp, 64)) {
          ctx.lineWidth = 10;
          ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.1).toFixed(3));
          ctx.stroke();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = cc.accentCss;
          ctx.stroke();
        }
      }
    }

    return { render: render };
  }

  M.define({ id: "cascade", label: "RAIN CASCADE", create: createCascade });
})();
