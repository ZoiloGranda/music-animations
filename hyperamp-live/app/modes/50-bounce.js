/* BOUNCING BALLS
 * 28 glossy rubber balls bounce on a lit stage floor: one per frequency band, left→right
 * from heavy bass boulders (big, slow, deep bounces) to tiny treble beads (small, quick
 * hops). Each ball's bounce height follows its band level, impact rings ripple across the
 * floor, motion trails follow fast bounces, and the oscilloscope rolls along a basin below
 * the stage (hidden when the waveform toggle is off).
 */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  var TAU = M.TAU;
  var WHITE = M.WHITE;
  var BLACK = M.BLACK;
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

  function createBounce(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var PAD_X = 74;
    var SPAN = W - PAD_X * 2;
    var SLOT = SPAN / N;
    var FLOOR_Y = 606;
    var BASIN_Y = H - 58;
    var MAX_BOUNCE = 408;
    var LOOP = 16; // live timeline loop (seconds) — all periodic terms use whole cycles

    // Deterministic ball layout (seeded LCG, no Math.random in the live loop)
    var balls = [];
    var rnd = seededRandom(0xb0a1c3);
    for (var i = 0; i < N; i++) {
      var frac = N > 1 ? i / (N - 1) : 0;
      balls.push({
        laneX: PAD_X + (i + 0.5) * SLOT,
        r: 15 - frac * 5 + rnd() * 1.6, // bass left: big boulders → treble right: small beads
        kick: 0.82 + rnd() * 0.32,
        cycles: 22 - Math.round(frac * 13) + Math.floor(rnd() * 3), // whole bounces per loop
        phase: rnd(),
        swayCycles: 1 + Math.floor(rnd() * 2),
        swayPhase: rnd() * TAU,
        swayAmp: SLOT * (0.05 + rnd() * 0.07),
      });
    }

    // Reusable state objects so the per-frame bounce math allocates nothing.
    var states = [];
    for (i = 0; i < N; i++) states.push({ p: 0, arc: 0, x: 0, y: 0, energy: 0 });
    var ghostState = { p: 0, arc: 0, x: 0, y: 0, energy: 0 };

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var ballColors = ramp(p, p.seg, N).rgb;
        var rimStyles = [];
        for (var b = 0; b < N; b++) {
          rimStyles.push(rgba(mixRgb(ballColors[b], WHITE, 0.5), 0.45));
        }
        colors = {
          accent: p.accent,
          accent2: p.accent2,
          accentCss: p.accentCss,
          peak: p.peak,
          ballColors: ballColors,
          rimStyles: rimStyles,
          floorCss: [
            cssRgb(mixRgb(p.panel, p.border, 0.3)),
            cssRgb(mixRgb(p.panel, p.bg, 0.55)),
            p.bgCss,
          ],
          edgeMid: mixRgb(p.accent, WHITE, 0.35),
          shadowRgb: mixRgb(p.bg, BLACK, 0.6),
        };
      }
      return colors;
    }

    function ballState(ball, energy, tt, out) {
      var p = (tt * ball.cycles) / LOOP + ball.phase;
      p = p - Math.floor(p);
      var arc = 4 * p * (1 - p); // parabolic bounce: 0 at the floor, 1 at the apex
      var x =
        ball.laneX +
        Math.sin(((tt * ball.swayCycles) / LOOP) * TAU + ball.swayPhase) * ball.swayAmp;
      var y = FLOOR_Y - ball.r - energy * ball.kick * MAX_BOUNCE * arc;
      out.p = p;
      out.arc = arc;
      out.x = x;
      out.y = y;
      return out;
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

      var cc = getColors();
      var accent = cc.accent;
      var accent2 = cc.accent2;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Stage backlight rising from the floor (bass opens the stage, highs shimmer above)
      var stageGlow = ctx.createLinearGradient(0, FLOOR_Y, 0, 80);
      stageGlow.addColorStop(0, rgba(accent, (0.1 + bass * 0.13).toFixed(3)));
      stageGlow.addColorStop(0.5, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
      stageGlow.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = stageGlow;
      ctx.fillRect(0, 80, W, FLOOR_Y - 80);

      var spot = ctx.createRadialGradient(W / 2, FLOOR_Y, 20, W / 2, FLOOR_Y, 540);
      spot.addColorStop(0, rgba(accent, (0.05 + bass * 0.09).toFixed(3)));
      spot.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = spot;
      ctx.fillRect(0, 80, W, FLOOR_Y - 80);

      // Stage floor surface
      var floor = ctx.createLinearGradient(0, FLOOR_Y, 0, H);
      floor.addColorStop(0, cc.floorCss[0]);
      floor.addColorStop(0.35, cc.floorCss[1]);
      floor.addColorStop(1, cc.floorCss[2]);
      ctx.fillStyle = floor;
      ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);

      // Lit stage edge: soft accent glow + crisp fading line
      var edge = ctx.createLinearGradient(0, 0, W, 0);
      edge.addColorStop(0, rgba(accent, 0));
      edge.addColorStop(0.18, rgba(accent, (0.34 + bass * 0.24).toFixed(3)));
      edge.addColorStop(0.5, rgba(cc.edgeMid, (0.7 + bass * 0.3).toFixed(3)));
      edge.addColorStop(0.82, rgba(accent, (0.34 + bass * 0.24).toFixed(3)));
      edge.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = edge;
      ctx.lineWidth = 10;
      ctx.globalAlpha = 0.22 + bass * 0.22;
      ctx.beginPath();
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(W, FLOOR_Y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, FLOOR_Y);
      ctx.lineTo(W, FLOOR_Y);
      ctx.stroke();

      // Per-ball state for this frame: energy arms the bounce, arc drives height
      for (b = 0; b < n; b++) {
        var energy = clamp01(data[b] || 0);
        states[b].energy = energy;
        ballState(balls[b], energy, t, states[b]);
      }

      // Soft floor shadows directly under each ball (shrink/fade as it rises)
      for (b = 0; b < n; b++) {
        var sb = balls[b];
        var sts = states[b];
        var lift = sts.energy * sts.arc;
        ctx.beginPath();
        ctx.ellipse(
          sts.x,
          FLOOR_Y + 4,
          sb.r * (1.08 - lift * 0.45),
          sb.r * 0.3 * (1.05 - lift * 0.35),
          0,
          0,
          TAU
        );
        ctx.fillStyle = rgba(cc.shadowRgb, (0.42 - lift * 0.22).toFixed(3));
        ctx.fill();
      }

      // Impact ripples spreading across the floor just after each bounce (p ≈ 0)
      for (b = 0; b < n; b++) {
        var ringActive = clamp01(states[b].energy * 4);
        if (ringActive < 0.05) continue;
        var sr = states[b];
        if (sr.p < 0.26) {
          var k = sr.p / 0.26;
          var rx = balls[b].r * (1.15 + 4.6 * k);
          ctx.beginPath();
          ctx.ellipse(sr.x, FLOOR_Y + 2, rx, rx * 0.3, 0, 0, TAU);
          ctx.lineWidth = 2.2 * (1 - k) + 0.6;
          ctx.strokeStyle = rgba(cc.ballColors[b], ((1 - k) * ringActive * 0.5).toFixed(3));
          ctx.stroke();
        }
      }

      // Basin below the stage: baseline guide + oscilloscope wave (hidden when toggled off)
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent2, 0.1);
      ctx.beginPath();
      ctx.moveTo(40, BASIN_Y);
      ctx.lineTo(W - 40, BASIN_Y);
      ctx.stroke();

      if (showScope) {
        var amp = 10 + bass * 16 + mid * 6;
        if (drawWaveLine(ctx, wave, 44, W - 44, BASIN_Y, amp, 64)) {
          ctx.lineWidth = 9;
          ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.1).toFixed(3));
          ctx.stroke();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = cc.accentCss;
          ctx.stroke();
        }
      }

      // Balls: motion-trail ghosts, soft halo, squashed body, rim, peak ring, highlight
      for (b = 0; b < n; b++) {
        var ball = balls[b];
        var st = states[b];
        var e = st.energy;
        var active = clamp01(e * 4);
        var rgbc = cc.ballColors[b];
        var travel = Math.abs(1 - 2 * st.p) * active; // fastest near the floor, zero at apex

        if (travel > 0.08) {
          for (var tr = 1; tr <= 2; tr++) {
            var back = t - tr * 0.032;
            if (back < 0) back += LOOP;
            var ghost = ballState(ball, e, back, ghostState);
            ctx.beginPath();
            ctx.arc(ghost.x, ghost.y, ball.r * (1 - tr * 0.16), 0, TAU);
            ctx.fillStyle = rgba(rgbc, ((0.16 * travel) / tr).toFixed(3));
            ctx.fill();
          }
        }

        // Soft halo
        ctx.beginPath();
        ctx.arc(st.x, st.y, ball.r * 1.55, 0, TAU);
        ctx.fillStyle = rgba(rgbc, (0.06 + e * 0.16).toFixed(3));
        ctx.fill();

        // Squash on contact, stretch in fast flight (idle balls stay round)
        var absV = Math.abs(1 - 2 * st.p);
        var nearFloor = Math.min(st.p, 1 - st.p);
        var contact = Math.max(0, 1 - nearFloor / 0.075) * active;
        var sy = (1 + 0.08 * absV * active) * (1 - 0.26 * contact);
        var sx = (1 - 0.05 * absV * active) * (1 + 0.22 * contact);

        // Glossy body
        ctx.beginPath();
        ctx.ellipse(st.x, st.y, ball.r * sx, ball.r * sy, 0, 0, TAU);
        ctx.fillStyle = cssRgb(mixRgb(rgbc, WHITE, 0.05 + e * 0.14));
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = cc.rimStyles[b];
        ctx.stroke();

        // Peak-hold ring flash
        var pk = clamp01((peak && peak[b]) || 0);
        if (pk > 0.06) {
          ctx.beginPath();
          ctx.ellipse(
            st.x,
            st.y,
            ball.r * sx + 3 + pk * 5,
            ball.r * sy + 3 + pk * 5,
            0,
            0,
            TAU
          );
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = rgba(cc.peak, (pk * 0.55).toFixed(3));
          ctx.stroke();
        }

        // Specular highlight
        ctx.beginPath();
        ctx.ellipse(
          st.x - ball.r * sx * 0.3,
          st.y - ball.r * sy * 0.34,
          ball.r * 0.24,
          ball.r * 0.18,
          -0.5,
          0,
          TAU
        );
        ctx.fillStyle = rgba(WHITE, (0.42 + e * 0.28).toFixed(3));
        ctx.fill();
      }
    }

    return { render: render };
  }

  M.define({ id: "bounce", label: "BOUNCING BALLS", create: createBounce });
})();
