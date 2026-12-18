/* SIGNAL SWEEP
 * Everything runs left → right: 28 horizontal LED bars (bass at the bottom, treble at
 * the top) grow from a glowing emitter rail on the left edge, their colour heating up
 * along each bar as it extends; light comets race left→right along every lane; a bright
 * scan head sweeps across the panel and flashes the cells it passes; and the
 * oscilloscope trace is drawn progressively behind the scan line in a basin below.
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
  var colorAtRgb = M.colorAtRgb;
  var canvasPalette = M.canvasPalette;
  var seededRandom = M.seededRandom;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  function createSweep(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var SEGS = 56;
    var LOOP = 16; // live timeline loop (seconds) — periodic terms use whole cycles
    var SWEEPS = 4; // scan passes per 16 s loop
    var TRACK_X0 = 66;
    var TRACK_X1 = 1134;
    var TRACK_W = TRACK_X1 - TRACK_X0;
    var PITCH = TRACK_W / SEGS;
    var CELL_GAP = 2.8;
    var CELL_W = PITCH - CELL_GAP;
    var LANE_TOP = 46;
    var LANE_BOTTOM = 590;
    var LANE_SPAN = LANE_BOTTOM - LANE_TOP;
    var SLOT = LANE_SPAN / N;
    var BAR_H = 11.2;
    var RAIL_X = TRACK_X0 - 12;
    var END_X = TRACK_X1 + 12;
    var BASIN_Y = H - 64;

    // Deterministic comet timing per lane (seeded LCG — no Math.random in live loop).
    var cometCycles = [];
    var cometPhase = [];
    var rnd = seededRandom(0x51a1e55);
    for (var c = 0; c < N; c++) {
      cometCycles.push(3 + Math.floor(rnd() * 3)); // 3–5 passes per 16 s
      cometPhase.push(rnd());
    }

    // Band 0 (bass) sits on the bottom lane, band 27 (treble) on the top lane.
    var laneY = [];
    var laneMid = [];
    for (c = 0; c < N; c++) {
      var y = LANE_TOP + (N - 1 - c) * SLOT + (SLOT - BAR_H) / 2;
      laneY.push(y);
      laneMid.push(LANE_TOP + (N - 1 - c) * SLOT + SLOT / 2);
    }

    var litCount = new Array(N);
    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var colRgb = [];
        var colCss = [];
        var colFlashCss = [];
        var tipBodyCss = [];
        var tipGlowCss = [];
        for (var j = 0; j < SEGS; j++) {
          var u = SEGS > 1 ? j / (SEGS - 1) : 0;
          var col = colorAtRgb(u, p.seg);
          // Lift very dark stops (e.g. Obsidian Black's near-black start) so the left
          // end of every bar stays readable on a dark background.
          var luma = 0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2];
          if (luma < 96) {
            var k = Math.min(1, (96 - luma) / Math.max(1, 255 - luma));
            col = mixRgb(col, p.accent, k * 0.75);
          }
          colRgb.push(col);
          colCss.push(cssRgb(col));
          colFlashCss.push(cssRgb(mixRgb(col, WHITE, 0.55)));
          tipBodyCss.push(cssRgb(mixRgb(col, WHITE, 0.62)));
          tipGlowCss.push(rgba(mixRgb(col, WHITE, 0.45), 0.34));
        }
        var unlit = mixRgb(p.muted, WHITE, 0.22);
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          accent2Css: p.accent2Css,
          peakCss: p.peakCss,
          beamCoreCss: cssRgb(mixRgb(p.accent, WHITE, 0.7)),
          peakGlow: rgba(p.accent, 0.3),
          unlitFill: rgba(unlit, 0.075),
          colRgb: colRgb,
          colCss: colCss,
          colFlashCss: colFlashCss,
          tipBodyCss: tipBodyCss,
          tipGlowCss: tipGlowCss,
        };
      }
      return colors;
    }

    function colIndexAtX(x) {
      var u = clamp01((x - TRACK_X0) / TRACK_W);
      return Math.max(0, Math.min(SEGS - 1, Math.round(u * (SEGS - 1))));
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
      var b;
      var j;

      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;

      stage.begin();

      // Left→right energy wash: accent on the emitter side, accent2 on the exit side.
      var wash = ctx.createLinearGradient(TRACK_X0, 0, TRACK_X1, 0);
      wash.addColorStop(0, rgba(accent, (0.075 + bass * 0.075 + mid * 0.02).toFixed(3)));
      wash.addColorStop(0.5, rgba(accent2, (0.02 + mid * 0.025).toFixed(3)));
      wash.addColorStop(1, rgba(accent2, (0.05 + high * 0.055).toFixed(3)));
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, W, H);

      // Soft bloom around the emitter rail (bass opens it up).
      var bloom = ctx.createRadialGradient(RAIL_X, (LANE_TOP + LANE_BOTTOM) / 2, 8, RAIL_X, (LANE_TOP + LANE_BOTTOM) / 2, 430);
      bloom.addColorStop(0, rgba(accent, (0.07 + bass * 0.09).toFixed(3)));
      bloom.addColorStop(0.55, rgba(accent, (0.02 + bass * 0.025).toFixed(3)));
      bloom.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, 540, H);

      // Scan head phase (left→right, four passes per loop).
      var bp = ((t * SWEEPS) / LOOP) % 1;
      if (bp < 0) bp += 1;
      var beamX = -70 + bp * (W + 140);
      var beamEnv = Math.pow(Math.sin(Math.PI * bp), 0.35);
      var beamAlpha = beamEnv * (0.34 + bass * 0.22 + mid * 0.08);
      var flashAlpha = beamEnv * (0.42 + bass * 0.28);

      // Unlit LED lanes: the full 56-cell track is faintly visible in every row.
      ctx.fillStyle = cc.unlitFill;
      ctx.beginPath();
      for (b = 0; b < n; b++) {
        var uy = laneY[b];
        for (j = 0; j < SEGS; j++) {
          ctx.rect(TRACK_X0 + j * PITCH, uy, CELL_W, BAR_H);
        }
      }
      ctx.fill();

      // Lit cells from the current band levels.
      for (b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        litCount[b] = Math.round(v * SEGS);
      }

      // Lit LED cells, batched by column so every column shares one palette colour
      // (cool on the left → hot on the right). Columns under the scan head flash bright.
      for (j = 0; j < SEGS; j++) {
        var x0 = TRACK_X0 + j * PITCH;
        ctx.beginPath();
        var drew = false;
        for (b = 0; b < n; b++) {
          if (j < litCount[b]) {
            ctx.rect(x0, laneY[b], CELL_W, BAR_H);
            drew = true;
          }
        }
        if (!drew) continue;
        ctx.fillStyle = cc.colCss[j];
        ctx.fill();

        var prox = 1 - Math.abs(x0 + CELL_W / 2 - beamX) / 170;
        if (prox > 0.02) {
          var fa = Math.min(0.82, prox * flashAlpha);
          ctx.fillStyle = rgba(mixRgb(cc.colRgb[j], WHITE, 0.55), fa.toFixed(3));
          ctx.fill();
        }
      }

      // Bright leading cell at the right tip of each bar.
      for (b = 0; b < n; b++) {
        var lit = litCount[b];
        if (!lit) continue;
        var tj = lit - 1;
        var tx = TRACK_X0 + tj * PITCH;
        ctx.fillStyle = cc.tipGlowCss[tj];
        ctx.fillRect(tx - 4, laneY[b] - 3, CELL_W + 8, BAR_H + 6);
        ctx.fillStyle = cc.tipBodyCss[tj];
        ctx.fillRect(tx, laneY[b], CELL_W, BAR_H);
      }

      // Peak caps waiting ahead of the right tips: accent underglow + bright cap.
      ctx.fillStyle = cc.peakGlow;
      for (b = 0; b < n; b++) {
        var pp = clamp01((peak && peak[b]) || 0);
        if (pp > 0.035) {
          ctx.fillRect(TRACK_X0 + pp * TRACK_W - 4.5, laneY[b] - 3, 9, BAR_H + 6);
        }
      }
      ctx.fillStyle = cc.peakCss;
      for (b = 0; b < n; b++) {
        var pv = clamp01((peak && peak[b]) || 0);
        if (pv > 0.035) {
          ctx.fillRect(TRACK_X0 + pv * TRACK_W - 1.5, laneY[b] - 2.5, 3, BAR_H + 5);
        }
      }

      // Light comets racing left→right along each lane (energy sets length/brightness).
      for (b = 0; b < n; b++) {
        var energy = clamp01(data[b] || 0);
        var cy = (t * cometCycles[b]) / LOOP + cometPhase[b];
        cy -= Math.floor(cy);
        var env = Math.pow(Math.sin(Math.PI * cy), 0.5);
        var alpha = env * (0.11 + energy * 0.6);
        if (alpha < 0.015) continue;
        var headX = -100 + cy * (W + 200);
        var tailLen = 34 + energy * 130;
        var tailX = headX - tailLen;
        var tailCol = cc.colRgb[colIndexAtX(tailX)];
        var headCol = cc.colRgb[colIndexAtX(headX)];
        var midY = laneMid[b];
        var grad = ctx.createLinearGradient(tailX, 0, headX, 0);
        grad.addColorStop(0, rgba(tailCol, 0));
        grad.addColorStop(0.55, rgba(tailCol, (alpha * 0.38).toFixed(3)));
        grad.addColorStop(1, rgba(mixRgb(headCol, WHITE, 0.45), alpha.toFixed(3)));
        ctx.fillStyle = grad;
        ctx.fillRect(tailX, midY - 2, tailLen, 4);
        ctx.fillStyle = rgba(mixRgb(headCol, WHITE, 0.72), Math.min(1, alpha * 1.15).toFixed(3));
        ctx.fillRect(headX - 18, midY - 1.3, 18, 2.6);
        ctx.beginPath();
        ctx.arc(headX, midY, 3.2, 0, TAU);
        ctx.fillStyle = rgba(mixRgb(headCol, WHITE, 0.85), Math.min(1, alpha * 1.3).toFixed(3));
        ctx.fill();
      }

      // Scan head: trailing light wash + crisp vertical beam sweeping across the bars.
      if (beamEnv > 0.01) {
        var bgrad = ctx.createLinearGradient(beamX - 210, 0, beamX + 14, 0);
        bgrad.addColorStop(0, rgba(accent2, 0));
        bgrad.addColorStop(0.35, rgba(accent2, (0.08 + beamAlpha * 0.16).toFixed(3)));
        bgrad.addColorStop(0.82, rgba(accent, (0.2 + beamAlpha * 0.34).toFixed(3)));
        bgrad.addColorStop(0.95, rgba(cc.accent, beamAlpha.toFixed(3)));
        bgrad.addColorStop(1, rgba(cc.accent, 0));
        ctx.fillStyle = bgrad;
        ctx.fillRect(beamX - 210, 0, 224, H);

        ctx.fillStyle = rgba(accent, (0.22 + beamEnv * 0.28).toFixed(3));
        ctx.fillRect(beamX - 5, LANE_TOP - 20, 10, LANE_SPAN + 40);
        ctx.fillStyle = rgba(mixRgb(accent, WHITE, 0.65), (0.55 + beamEnv * 0.45).toFixed(3));
        ctx.fillRect(beamX - 1.25, LANE_TOP - 16, 2.5, LANE_SPAN + 32);
      }

      // Left emitter rail + per-lane source nodes (where every bar starts).
      var railY0 = LANE_TOP - 10;
      var railY1 = LANE_BOTTOM + 10;
      var rail = ctx.createLinearGradient(0, railY0, 0, railY1);
      rail.addColorStop(0, rgba(accent, 0));
      rail.addColorStop(0.16, rgba(accent, (0.4 + bass * 0.28).toFixed(3)));
      rail.addColorStop(0.5, rgba(mixRgb(accent, WHITE, 0.35), (0.8 + bass * 0.2).toFixed(3)));
      rail.addColorStop(0.84, rgba(accent, (0.4 + bass * 0.28).toFixed(3)));
      rail.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = rail;
      ctx.lineWidth = 9;
      ctx.globalAlpha = 0.18 + bass * 0.2;
      ctx.beginPath();
      ctx.moveTo(RAIL_X, railY0);
      ctx.lineTo(RAIL_X, railY1);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      for (b = 0; b < n; b++) {
        var ev = clamp01(data[b] || 0);
        ctx.fillStyle = rgba(accent, (0.26 + ev * 0.64).toFixed(3));
        ctx.fillRect(RAIL_X - 2.5, laneMid[b] - 2.5, 5, 5);
      }

      // Faint exit rail on the right edge (accent2) closes the corridor.
      var endRail = ctx.createLinearGradient(0, railY0, 0, railY1);
      endRail.addColorStop(0, rgba(accent2, 0));
      endRail.addColorStop(0.3, rgba(accent2, (0.14 + high * 0.16).toFixed(3)));
      endRail.addColorStop(0.5, rgba(accent2, (0.26 + high * 0.2).toFixed(3)));
      endRail.addColorStop(0.7, rgba(accent2, (0.14 + high * 0.16).toFixed(3)));
      endRail.addColorStop(1, rgba(accent2, 0));
      ctx.strokeStyle = endRail;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(END_X, railY0);
      ctx.lineTo(END_X, railY1);
      ctx.stroke();

      // Basin below the lanes: guide line + oscilloscope trace drawn left→right
      // behind the scan head (hidden entirely when the waveform toggle is off).
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent2, 0.12);
      ctx.beginPath();
      ctx.moveTo(TRACK_X0, BASIN_Y);
      ctx.lineTo(TRACK_X1, BASIN_Y);
      ctx.stroke();

      if (showScope) {
        var amp = 11 + bass * 17 + mid * 7;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (drawWaveLine(ctx, wave, TRACK_X0, TRACK_X1, BASIN_Y, amp, 64)) {
          // Ghost of the full trace ahead of the beam.
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = rgba(accent2, (0.16 + high * 0.1).toFixed(3));
          ctx.stroke();

          var clipX = Math.max(TRACK_X0, Math.min(TRACK_X1, beamX));
          if (clipX > TRACK_X0 + 1) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, BASIN_Y - 80, clipX, 160);
            ctx.clip();
            drawWaveLine(ctx, wave, TRACK_X0, TRACK_X1, BASIN_Y, amp, 64);
            ctx.lineWidth = 10;
            ctx.strokeStyle = rgba(accent2, (0.12 + high * 0.08).toFixed(3));
            ctx.stroke();
            ctx.lineWidth = 2.4;
            ctx.strokeStyle = cc.accentCss;
            ctx.stroke();
            ctx.restore();
          }

          // Bright tracer dot where the scan head meets the waveform.
          if (clipX > TRACK_X0 + 0.5 && clipX < TRACK_X1 - 0.5 && wave.length) {
            var wf = ((clipX - TRACK_X0) / TRACK_W) * (wave.length - 1);
            var wi = Math.floor(wf);
            var wk = wf - wi;
            var w0 = clampWave(wave[wi] || 0);
            var w1 = clampWave(wave[Math.min(wave.length - 1, wi + 1)] || 0);
            var wy = BASIN_Y + (w0 * (1 - wk) + w1 * wk) * amp;
            var dotR = 3.6 + beamEnv * 2.2;
            ctx.fillStyle = rgba(accent, (0.22 + beamEnv * 0.16).toFixed(3));
            ctx.beginPath();
            ctx.arc(clipX, wy, dotR * 2.4, 0, TAU);
            ctx.fill();
            ctx.fillStyle = cc.peakCss;
            ctx.beginPath();
            ctx.arc(clipX, wy, dotR, 0, TAU);
            ctx.fill();
          }
        }
      }
    }

    return { render: render };
  }

  M.define({ id: "sweep", label: "SIGNAL SWEEP", create: createSweep });
})();
