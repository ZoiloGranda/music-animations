/* ECHO WATERFALL
 * A scrolling spectrogram waterfall: the 28 frequency bands pour down from a glowing
 * emitter rail as a flowing heat-map of recent history, peaks flare on the top rail,
 * cool mist collects at the bottom and the oscilloscope runs through the basin below.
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
  var canvasPalette = M.canvasPalette;
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  function createWaterfall(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var ROWS = 36;
    var RATE = 18; // history rows per second (~2 s of trail)
    var LOOP = 16; // live timeline loop (seconds)
    var FIELD_X = 54;
    var FIELD_W = W - FIELD_X * 2;
    var COL_W = FIELD_W / N;
    var CELL_GAP = 3;
    var CELL_W = COL_W - CELL_GAP;
    var TOP_Y = 86;
    var RAIL_Y = 60;
    var FIELD_BOTTOM = H - 96;
    var ROW_H = (FIELD_BOTTOM - TOP_Y) / ROWS;
    var SCOPE_BASE = H - 48;
    var SCOPE_AMP = 19;

    var colX = [];
    for (var c = 0; c < N; c++) colX.push(FIELD_X + c * COL_W + CELL_GAP / 2);

    // Ring of recent frames: history[0] is newest (top), history[ROWS-1] oldest (bottom).
    var history = [];
    for (var r = 0; r < ROWS; r++) {
      var row = new Array(N);
      for (c = 0; c < N; c++) row[c] = 0;
      history.push(row);
    }
    var lastRaw = null;
    var initialized = false;

    // Deterministic drifting mist motes (seeded LCG — no Math.random in the live loop).
    var MOTES = 46;
    var moteCol = [];
    var motePhase = [];
    var moteSpeed = [];
    var moteSide = [];
    var rnd = seededRandom(0xec40fa11);
    for (var m = 0; m < MOTES; m++) {
      moteCol.push(Math.floor(rnd() * N));
      motePhase.push(rnd());
      moteSpeed.push(0.6 + rnd() * 1.1);
      moteSide.push(rnd() * 2 - 1);
    }

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          accent2Css: p.accent2Css,
          peakCss: p.peakCss,
          bgEnd: rgba(p.bg, 0),
          unlit: mixRgb(p.muted, WHITE, 0.28),
          accentSoft: mixRgb(p.accent, WHITE, 0.3),
          accentHot: mixRgb(p.accent, WHITE, 0.68),
          segLutCss: p.segLutCss,
          segLutRgb: p.segLutRgb,
          moteCss: cssRgb(mixRgb(p.peak, WHITE, 0.35)),
        };
      }
      return colors;
    }

    function initHistory(data) {
      for (var rr = ROWS - 1; rr >= 0; rr--) {
        var row = history[rr];
        var age = rr / ROWS;
        var fall = Math.pow(1 - age, 1.15);
        for (var b = 0; b < N; b++) {
          var base = clamp01(data[b] || 0);
          if (rr === 0) {
            row[b] = base;
          } else {
            // Deterministic decaying echo so the very first frame already reads as a trail.
            var wobble = 0.76 + 0.24 * Math.sin(b * 0.93 + rr * 0.57 + 1.4);
            var echo = (base * (0.94 - age * 0.62) + 0.1 * Math.sin(b * 1.37 + rr * 0.31) * fall) * wobble;
            row[b] = clamp01(echo);
          }
        }
      }
    }

    function pushRow(data) {
      for (var rr = ROWS - 1; rr > 0; rr--) {
        var dst = history[rr];
        var src = history[rr - 1];
        for (var b = 0; b < N; b++) dst[b] = src[b];
      }
      var top = history[0];
      for (var k = 0; k < N; k++) top[k] = clamp01(data[k] || 0);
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
      var raw = t * RATE;

      if (!initialized) {
        initHistory(data);
        initialized = true;
        lastRaw = raw;
      } else {
        // Handle the live timeline wrapping around its 16 s loop.
        if (raw < lastRaw - LOOP * RATE * 0.75) raw += LOOP * RATE;
        var delta = raw - lastRaw;
        if (delta < -0.5 || delta > ROWS * 2) {
          initHistory(data);
          lastRaw = t * RATE;
        } else if (delta >= 1) {
          var steps = Math.min(ROWS, Math.floor(delta));
          for (var s = 0; s < steps; s++) pushRow(data);
          lastRaw = raw;
        }
      }

      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;
      var i;
      var b;
      var rr;

      stage.begin();

      // Cool ambient wash from the emitter down to the basin.
      var wash = ctx.createLinearGradient(0, 0, 0, H);
      wash.addColorStop(0, rgba(accent, (0.06 + bass * 0.08).toFixed(3)));
      wash.addColorStop(0.55, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
      wash.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, W, H);

      // Pool glow under the falling field.
      var pool = ctx.createLinearGradient(0, FIELD_BOTTOM - 110, 0, H);
      pool.addColorStop(0, rgba(accent2, 0));
      pool.addColorStop(0.6, rgba(accent2, (0.025 + mid * 0.045).toFixed(3)));
      pool.addColorStop(1, rgba(accent, (0.045 + bass * 0.055).toFixed(3)));
      ctx.fillStyle = pool;
      ctx.fillRect(0, FIELD_BOTTOM - 110, W, H - FIELD_BOTTOM + 110);

      // Faint unlit cell lattice, always visible as the structure of the waterfall.
      ctx.fillStyle = rgba(cc.unlit, 0.075);
      ctx.beginPath();
      for (rr = 0; rr < ROWS; rr++) {
        var gy = TOP_Y + rr * ROW_H;
        for (b = 0; b < N; b++) {
          ctx.rect(colX[b], gy + 0.8, CELL_W, Math.max(1, ROW_H - 2.4));
        }
      }
      ctx.fill();

      // Soft shafts of current energy behind the top of each column.
      for (b = 0; b < N; b++) {
        var e = clamp01(data[b] || 0);
        if (e < 0.035) continue;
        var shaft = ctx.createLinearGradient(0, TOP_Y, 0, TOP_Y + 150);
        shaft.addColorStop(0, rgba(accent, (0.1 + e * 0.17 + bass * 0.04).toFixed(3)));
        shaft.addColorStop(0.5, rgba(accent2, (0.025 + e * 0.05).toFixed(3)));
        shaft.addColorStop(1, rgba(accent, 0));
        ctx.fillStyle = shaft;
        ctx.fillRect(colX[b] - 2, TOP_Y, CELL_W + 4, 150);
      }

      // The waterfall itself: newest rows on top, echoes cooling and fading downward.
      for (rr = ROWS - 1; rr >= 0; rr--) {
        var age = rr / ROWS;
        var rowAlpha = 1 - 0.8 * Math.pow(age, 0.88);
        var row = history[rr];
        var y = TOP_Y + rr * ROW_H;
        var cellH = Math.max(1.5, ROW_H - 2.4);
        for (b = 0; b < N; b++) {
          var v = clamp01(row[b] || 0);
          if (v < 0.025) continue;
          var ci = (0.13 + 0.87 * v) * 255;
          ctx.fillStyle = cc.segLutCss[ci < 0 ? 0 : ci > 255 ? 255 : ci | 0];
          ctx.globalAlpha = rowAlpha * (0.2 + 0.8 * v);
          ctx.fillRect(colX[b], y + 0.8, CELL_W, cellH);
        }
      }
      ctx.globalAlpha = 1;

      // Bright current row + peak flare on the leading edge.
      var topRow = history[0];
      for (b = 0; b < N; b++) {
        var cur = clamp01(topRow[b] || 0);
        if (cur > 0.025) {
          var hot = cc.segLutRgb[(0.32 + 0.68 * cur) * 255 | 0];
          ctx.fillStyle = rgba(mixRgb(hot, WHITE, 0.4 + 0.25 * high), 0.92);
          ctx.fillRect(colX[b] + 1, TOP_Y, CELL_W - 2, Math.max(2, ROW_H * 0.62));
        }
        var pk = clamp01((peak && peak[b]) || 0);
        if (pk > 0.04) {
          var capW = CELL_W * (0.24 + 0.62 * pk);
          var capX = colX[b] + (CELL_W - capW) / 2;
          ctx.fillStyle = rgba(cc.accentSoft, 0.24);
          ctx.fillRect(capX - 3, TOP_Y - 12, capW + 6, 9);
          ctx.fillStyle = cc.peakCss;
          ctx.fillRect(capX, TOP_Y - 9, capW, 3.4);
        }
      }

      // Drifting mist motes — fast where the band is energetic, calm when silent.
      var fieldH = FIELD_BOTTOM - TOP_Y;
      for (i = 0; i < MOTES; i++) {
        var mc = moteCol[i];
        var cyc = (t * moteSpeed[i] / LOOP + motePhase[i]) % 1;
        if (cyc < 0) cyc += 1;
        var energy = clamp01(data[mc] || 0);
        var alpha = (0.05 + energy * 0.45) * Math.sin(Math.PI * cyc);
        if (alpha < 0.015) continue;
        var mx = colX[mc] + CELL_W * (0.5 + moteSide[i] * 0.34) +
          Math.sin(t * 1.1 + motePhase[i] * TAU) * 3;
        var my = TOP_Y + cyc * fieldH;
        ctx.fillStyle = rgba(accent, (alpha * 0.25).toFixed(3));
        ctx.beginPath();
        ctx.arc(mx, my, 5.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba(cc.accentHot, alpha.toFixed(3));
        ctx.beginPath();
        ctx.arc(mx, my, 1.7, 0, TAU);
        ctx.fill();
      }

      // Warm up the leading edge (top row) with a soft light curtain.
      var curtain = ctx.createLinearGradient(0, TOP_Y, 0, TOP_Y + 90);
      curtain.addColorStop(0, rgba(accent, (0.06 + bass * 0.07 + high * 0.03).toFixed(3)));
      curtain.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = curtain;
      ctx.fillRect(FIELD_X, TOP_Y, FIELD_W, 90);

      // Bottom mist veil where the echoes dissolve.
      var veil = ctx.createLinearGradient(0, FIELD_BOTTOM - 118, 0, H);
      veil.addColorStop(0, cc.bgEnd);
      veil.addColorStop(0.62, rgba(accent2, (0.03 + mid * 0.05).toFixed(3)));
      veil.addColorStop(1, rgba(accent, (0.045 + bass * 0.055).toFixed(3)));
      ctx.fillStyle = veil;
      ctx.fillRect(0, FIELD_BOTTOM - 118, W, H - FIELD_BOTTOM + 118);

      // Emitter rail + band nodes along the top.
      var rail = ctx.createLinearGradient(FIELD_X, 0, FIELD_X + FIELD_W, 0);
      rail.addColorStop(0, rgba(accent, 0));
      rail.addColorStop(0.2, rgba(accent, (0.36 + bass * 0.3).toFixed(3)));
      rail.addColorStop(0.5, rgba(cc.accentSoft, (0.68 + bass * 0.28).toFixed(3)));
      rail.addColorStop(0.8, rgba(accent, (0.36 + bass * 0.3).toFixed(3)));
      rail.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = rail;
      ctx.lineWidth = 11;
      ctx.globalAlpha = 0.2 + bass * 0.24;
      ctx.beginPath();
      ctx.moveTo(FIELD_X, RAIL_Y);
      ctx.lineTo(FIELD_X + FIELD_W, RAIL_Y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(FIELD_X, RAIL_Y);
      ctx.lineTo(FIELD_X + FIELD_W, RAIL_Y);
      ctx.stroke();

      for (b = 0; b < N; b++) {
        var ev = clamp01(data[b] || 0);
        ctx.fillStyle = rgba(accent, (0.32 + ev * 0.6).toFixed(3));
        ctx.fillRect(colX[b] - 2, RAIL_Y - 2, CELL_W + 4, 4);
        ctx.fillStyle = rgba(cc.accentHot, (0.36 + ev * 0.64).toFixed(3));
        ctx.fillRect(colX[b] + 1, RAIL_Y - 3.2, CELL_W - 2, 2.6);
      }

      // Oscilloscope across the basin below the waterfall (hidden by the waveform toggle).
      if (showScope) {
        ctx.strokeStyle = rgba(accent, 0.1);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(FIELD_X, SCOPE_BASE);
        ctx.lineTo(FIELD_X + FIELD_W, SCOPE_BASE);
        ctx.stroke();
        if (drawWaveLine(ctx, wave, FIELD_X, FIELD_X + FIELD_W, SCOPE_BASE, SCOPE_AMP, 64)) {
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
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

  M.define({ id: "waterfall", label: "ECHO WATERFALL", create: createWaterfall });
})();
