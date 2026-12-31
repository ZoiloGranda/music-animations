/* NEON CORRIDOR
 * A black mirror corridor seen from the centre line: on both walls, seven-bar vertical neon
 * skylines (each chunky bar climbs from a cool cyan foot through violet to a warm lit rooftop)
 * stand on soft light sheets, so the walls read as glowing high-rises lining a city canyon.
 * Five dotted light lanes run down each side of the floor, and the oscilloscope (Waveform
 * toggle / W) sits as a slim neon trace along the bottom of the corridor.
 *
 * The camera walks forward: the skylines sit on an endless geometric chain of depths that
 * slides toward the viewer, so each block grows out of the vanishing point, sweeps past the
 * edge of the frame and is replaced behind the camera, while the floor-light lanes stream
 * outward and the whole scene carries a faint walking bob.
 *
 * Audio mapping: the seven bands [27,22,17,12,8,4,0] drive the seven tower bars from
 * the outer edge to the inner edge; louder bands lift their rooftops higher. Floor-lane
 * pulses travel outward on mid/high, and the soft atmosphere glow follows overall energy.
 *
 * Palette policy: the wall/floor colours follow the active theme's canvas palette.
 * The reference magenta-and-cyan duotone appears on themes with a warm and a cool accent
 * (Laser Magenta, Cyber Ice); the warm/cool roles are assigned automatically. The stage
 * itself stays dark on every theme so the neon always reads.
 *
 * Every time-based term completes an integer number of cycles over the 16 s live loop.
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
  var canvasPalette = M.canvasPalette;
  var createStage = M.createStage;
  var drawWaveLine = M.drawWaveLine;

  var W = M.DESIGN_W;
  var H = M.DESIGN_H;
  var CX = W / 2;
  var CY = H / 2;
  var LOOP = 16;

  // Wall panels: world wall at x = ±1. With the side LED columns gone, the corridor is
  // widened horizontally (SX) so it takes over the freed side margins; the vertical
  // projection (SY) keeps the tower facade well proportioned.
  var SX = 295.3;
  var SY = 235.4;
  var FLOOR_X = 1.38;
  var FLOOR_Y = 1.05;

  // Endless corridor: every stack sits at z = Z_NEAR * STACK_RATIO^(slot − flow), so as
  // flow advances 0→1 each stack moves toward the camera by one spacing. Z_NEAR is the
  // depth at which a stack has just slid fully off-screen, so the flow wrap (which happens
  // STACK_CYCLES times per 16 s loop, i.e. one stack passes every 2 s) is hidden.
  // STACK_SPAN is z1/z0 for one stack; sheet columns are cached for their slot depths and
  // re-scaled horizontally about the vanishing line each frame.
  var Z_NEAR = 0.32;
  var STACK_RATIO = 1.6;
  var STACK_SPAN = 1.39;
  var STACK_COUNT = 9; // depth slots: 0.32 … 13.7 at flow 0 (… 22 at flow → 1)
  var SHEET_SLOTS = 9;
  var STACK_CYCLES = 8; // stacks passing the camera per 16 s loop (one every 2 s)
  var FLOOR_CYCLES = 20; // floor-light wavefronts reaching the viewer (one every 0.8 s)
  // Each wall stack is a row of seven wide vertical neon skyscraper bars: columns run
  // from the near (outer) edge to the inner edge, share a foot line just below the
  // horizon and rise to amplitude-driven rooftops (high bands at the outer edge → bass at
  // the inner edge).
  var BAR_COUNT = 7;
  var BAR_BANDS = [27, 22, 17, 12, 8, 4, 0];
  var BAR_GAP = 0.16; // dark fraction of each column slot
  var BUILDING_BASE = 0.58; // world-space foot line below the horizon
  var BUILDING_MIN_TOP = 0.85; // quiet-passage rooftop height above the horizon
  var BUILDING_TOP_RANGE = 1.35; // extra rooftop height at full band level

  // Depth-driven visibility: a stack reaches full strength by z≈1.3 and fades smoothly
  // toward the vanishing point, reaching zero around z≈13 so the far end of the moving
  // chain (where a fresh stack would pop in) is always invisible.
  function sheetAmount(z0) {
    return clamp01(1.1 - 0.46 * Math.log(z0 / 0.8));
  }

  // Floor light lanes: p0 is the far (vanishing-point) end, p1 the near (viewer) end.
  var RAY_DOTS = 19;
  var RAY_LANES = 5;
  var RAYS = [];
  for (var sideI = 0; sideI < 2; sideI++) {
    var sideS = sideI === 0 ? -1 : 1;
    for (var lane = 0; lane < RAY_LANES; lane++) {
      RAYS.push({
        side: sideS,
        lane: lane,
        p0x: CX + sideS * (62.5 + lane * 2.5) * FLOOR_X,
        p0y: CY + (41 + lane * 17.5) * FLOOR_Y,
        p1x: CX + sideS * (347.5 + lane * 13.75) * FLOOR_X,
        p1y: CY + (196 + lane * 20.1) * FLOOR_Y,
      });
    }
  }

  // Suspended dust motes (deterministic, seeded).
  var DUST = (function () {
    var state = 0x51c0ffee;
    function rnd() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    }
    var arr = [];
    for (var i = 0; i < 16; i++) {
      arr.push({
        x: 150 + rnd() * 900,
        y: 48 + rnd() * 620,
        r: 0.65 + rnd() * 1.0,
        a: 0.05 + rnd() * 0.11,
        ph: rnd() * TAU,
        k: 1 + Math.floor(rnd() * 3),
        col: i % 2,
      });
    }
    return arr;
  })();

  var SCOPE_X0 = CX - 360;
  var SCOPE_X1 = CX + 360;
  var SCOPE_Y = H - 36;
  var SCOPE_AMP = 16;

  /* ───────────────────────── glow dots ───────────────────────── */
  // Each dot is one radial-gradient disc (white-hot centre → saturated rim → soft halo).
  // Offscreen sprite drawImage() calls were ~7× slower on software canvas (14 ms for 300
  // dots) and a canvas-to-canvas bloom copy another ~35 ms, so the live mode paints
  // gradients directly. Alpha/colour strings are precomputed once per theme.

  function dotStyle(rgb) {
    return {
      hot1: rgba(mixRgb(rgb, WHITE, 0.38), 1),
      col1: rgba(rgb, 1),
      col64: rgba(rgb, 0.64),
      col28: rgba(rgb, 0.28),
      col10: rgba(rgb, 0.1),
      col03: rgba(rgb, 0.03),
      col0: rgba(rgb, 0),
    };
  }

  function drawGlowDot(target, st, x, y, r, alpha) {
    if (alpha <= 0.005) return;
    var R = r * 3.85;
    var g = target.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.044, "rgba(255,255,255,0.98)");
    g.addColorStop(0.151, st.hot1);
    g.addColorStop(0.26, st.col1);
    g.addColorStop(0.302, st.col64);
    g.addColorStop(0.403, st.col28);
    g.addColorStop(0.559, st.col10);
    g.addColorStop(0.754, st.col03);
    g.addColorStop(1, st.col0);
    target.globalAlpha = Math.min(1, alpha);
    target.fillStyle = g;
    target.beginPath();
    target.arc(x, y, R, 0, TAU);
    target.fill();
  }

  /* ───────────────────────── wall sheet caches ───────────────────────── */

  // Soft vertical light sheet for one panel on one side. Instead of blurring a rasterized
  // trapezoid (jagged at low resolution, and ctx.filter is slow on WebKitGTK), the column
  // is built analytically: vertical colour wash, horizontal bell-shaped alpha mask peaking
  // at the near (outer) edge and melting toward the vanishing point, then a top/bottom fade.
  function makeSheetCache(col, side, z0, z1) {
    var x0 = CX + side * (SX / z0); // near edge (outer)
    var x1 = CX + side * (SX / z1); // far edge (inner)
    var width = Math.abs(x1 - x0);
    var bleedNear = 0.16 * width + 2;
    var bleedFar = 0.28 * width + 3;
    var total = bleedNear + width + bleedFar;
    var dir = side < 0 ? 1 : -1; // local x direction from near edge toward far edge

    var ox = Math.floor(Math.min(x0, x1) - (side < 0 ? bleedNear : bleedFar));
    var cw = Math.ceil(total);
    var nearLocal = x0 - ox;
    var farLocal = x1 - ox;
    var gStart = nearLocal - dir * bleedNear;
    var gEnd = farLocal + dir * bleedFar;

    var c = document.createElement("canvas");
    c.width = cw;
    c.height = H;
    var g = c.getContext("2d");

    // 1 · horizontal alpha mask (white)
    var posNear = bleedNear / total;
    var posFar = (bleedNear + width) / total;
    var hgrad = g.createLinearGradient(gStart, 0, gEnd, 0);
    hgrad.addColorStop(0, "rgba(255,255,255,0)");
    hgrad.addColorStop(posNear * 0.5, "rgba(255,255,255,0.15)");
    hgrad.addColorStop(posNear, "rgba(255,255,255,0.88)");
    hgrad.addColorStop(posNear + (posFar - posNear) * 0.3, "rgba(255,255,255,1)");
    hgrad.addColorStop(posFar, "rgba(255,255,255,0.72)");
    hgrad.addColorStop(posFar + (1 - posFar) * 0.5, "rgba(255,255,255,0.22)");
    hgrad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = hgrad;
    g.fillRect(0, 0, cw, H);

    // 2 · vertical colour wash, kept only where the mask is
    var vgrad = g.createLinearGradient(0, 0, 0, H);
    vgrad.addColorStop(0.0, rgba(col.sheetTop, 0.11));
    vgrad.addColorStop(0.1, rgba(col.sheetTop, 0.44));
    vgrad.addColorStop(0.28, rgba(col.sheetTop, 0.35));
    vgrad.addColorStop(0.43, rgba(mixRgb(col.sheetTop, col.sheetBottom, 0.4), 0.17));
    vgrad.addColorStop(0.54, rgba(col.sheetBottom, 0.09));
    vgrad.addColorStop(0.65, rgba(col.sheetBottom, 0.17));
    vgrad.addColorStop(0.8, rgba(col.sheetBottom, 0.42));
    vgrad.addColorStop(0.92, rgba(col.sheetBottom, 0.25));
    vgrad.addColorStop(1.0, rgba(col.sheetBottom, 0.025));
    g.globalCompositeOperation = "source-in";
    g.fillStyle = vgrad;
    g.fillRect(0, 0, cw, H);

    // 3 · feather the top and bottom of the column
    g.globalCompositeOperation = "destination-in";
    var vfade = g.createLinearGradient(0, 0, 0, H);
    vfade.addColorStop(0, "rgba(0,0,0,0)");
    vfade.addColorStop(0.11, "rgba(0,0,0,0.85)");
    vfade.addColorStop(0.24, "rgba(0,0,0,1)");
    vfade.addColorStop(0.88, "rgba(0,0,0,1)");
    vfade.addColorStop(1, "rgba(0,0,0,0.25)");
    g.fillStyle = vfade;
    g.fillRect(0, 0, cw, H);
    g.globalCompositeOperation = "source-over";

    return { canvas: c, ox: ox };
  }

  /* ───────────────────────── theme palette ───────────────────────── */

  function luminance(rgb) {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  // Magenta/pink/red accents score high (R+B−2G); cyan/blue/green score low.
  function warmScore(rgb) {
    return rgb[0] + rgb[2] - 2 * rgb[1];
  }

  function buildColors(p) {
    var cand = [p.accent, p.accent2, p.accent3];
    var scores = [warmScore(cand[0]), warmScore(cand[1]), warmScore(cand[2])];
    var warmIdx = 0;
    var i;
    for (i = 1; i < 3; i++) if (scores[i] > scores[warmIdx]) warmIdx = i;
    var coolIdx = -1;
    for (i = 0; i < 3; i++) {
      if (i === warmIdx) continue;
      if (coolIdx < 0 || scores[i] < scores[coolIdx]) coolIdx = i;
    }

    var warm = cand[warmIdx];
    var cool = cand[coolIdx];
    var accent2 = p.accent2;
    var light = luminance(p.bg) > 150;
    var stageBg = light ? mixRgb(p.bg, [2, 2, 6], 0.94) : mixRgb(p.bg, BLACK, 0.35);

    // Seven wide tower bars per wall stack. Outer columns run pink-roofed → periwinkle
    // foot; inner columns run violet-roofed → cyan foot. Each column's gradient is fixed
    // top (roof) → bottom (foot), whatever height the audio gives that tower.
    var barGradCss = [];
    var barEdgeCss = [];
    var barTopCss = [];
    for (i = 0; i < BAR_COUNT; i++) {
      var t = i / (BAR_COUNT - 1);
      var topRgb = mixRgb(mixRgb(warm, WHITE, 0.2 - 0.08 * t), accent2, 0.48 * t);
      var botRgb = mixRgb(cool, accent2, 0.32 * (1 - t));
      var topHot = mixRgb(topRgb, WHITE, 0.28);
      barGradCss.push([
        cssRgb(topHot),
        cssRgb(topRgb),
        cssRgb(mixRgb(topRgb, accent2, 0.72)),
        cssRgb(mixRgb(botRgb, accent2, 0.38)),
        cssRgb(botRgb),
        cssRgb(mixRgb(botRgb, BLACK, 0.14)),
      ]);
      barEdgeCss.push(cssRgb(mixRgb(topHot, WHITE, 0.35)));
      barTopCss.push(cssRgb(mixRgb(topRgb, WHITE, 0.58)));
    }

    var rayRgb = [];
    for (i = 0; i < 4; i++) {
      rayRgb.push(mixRgb(mixRgb(warm, accent2, 0.34 - 0.08 * i), WHITE, 0.04 * i));
    }

    var sheetTop = mixRgb(cool, accent2, 0.35);
    var sheetBottom = mixRgb(warm, accent2, 0.1);

    var col = {
      stageBg: stageBg,
      warm: warm,
      cool: cool,
      accent2: accent2,
      barGradCss: barGradCss,
      barEdgeCss: barEdgeCss,
      barTopCss: barTopCss,
      rays: rayRgb.map(dotStyle),
      dust: [dotStyle(accent2), dotStyle(warm)],
      sheetTop: sheetTop,
      sheetBottom: sheetBottom,
      sheets: [],
      scopeGlow: mixRgb(p.accent, WHITE, 0.12),
      scopeCore: mixRgb(p.peak, WHITE, 0.35),
    };
    for (i = 0; i < SHEET_SLOTS; i++) {
      var slotZ0 = Z_NEAR * Math.pow(STACK_RATIO, i);
      var slotZ1 = slotZ0 * STACK_SPAN;
      col.sheets.push([
        makeSheetCache(col, -1, slotZ0, slotZ1),
        makeSheetCache(col, 1, slotZ0, slotZ1),
      ]);
    }
    return col;
  }

  /* ───────────────────────── mode instance ───────────────────────── */

  function createCorridor(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var themeRef = null;
    var cc = null;

    // Soft additive atmosphere. A canvas-to-canvas bloom copy would cost ~35 ms/frame in
    // software canvas, so the glow is painted directly as a handful of radial gradients
    // under the crisp neon elements.
    function drawAtmosphere(a) {
      var energy = 0.55 * a.bass + 0.3 * a.mid + 0.15 * a.high;
      ctx.globalCompositeOperation = "lighter";

      var g = ctx.createRadialGradient(CX, CY, 4, CX, CY, 185);
      g.addColorStop(0, rgba(cc.accent2, (0.05 + 0.08 * energy).toFixed(3)));
      g.addColorStop(0.5, rgba(cc.accent2, (0.02 + 0.04 * energy).toFixed(3)));
      g.addColorStop(1, rgba(cc.accent2, 0));
      ctx.fillStyle = g;
      ctx.fillRect(CX - 185, CY - 185, 370, 370);

      for (var s = 0; s < 2; s++) {
        var side = s === 0 ? -1 : 1;
        var tx = CX + side * 238;
        var tg = ctx.createRadialGradient(tx, 170, 4, tx, 170, 145);
        tg.addColorStop(0, rgba(cc.sheetTop, (0.035 + 0.055 * a.high).toFixed(3)));
        tg.addColorStop(0.55, rgba(cc.sheetTop, (0.015 + 0.025 * a.high).toFixed(3)));
        tg.addColorStop(1, rgba(cc.sheetTop, 0));
        ctx.fillStyle = tg;
        ctx.fillRect(tx - 145, 25, 290, 290);

        var bx = CX + side * 243;
        var bgd = ctx.createRadialGradient(bx, 560, 4, bx, 560, 170);
        bgd.addColorStop(0, rgba(cc.sheetBottom, (0.04 + 0.065 * a.bass).toFixed(3)));
        bgd.addColorStop(0.55, rgba(cc.sheetBottom, (0.018 + 0.03 * a.bass).toFixed(3)));
        bgd.addColorStop(1, rgba(cc.sheetBottom, 0));
        ctx.fillStyle = bgd;
        ctx.fillRect(bx - 170, 390, 340, 340);
      }

      ctx.globalCompositeOperation = "source-over";
    }

    function getColors() {
      var p = canvasPalette();
      if (p !== themeRef) {
        themeRef = p;
        cc = buildColors(p);
      }
      return cc;
    }

    function drawBackground(a, w) {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;

      var bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, cssRgb(mixRgb(cc.stageBg, cc.sheetTop, 0.05)));
      bg.addColorStop(0.55, cssRgb(cc.stageBg));
      bg.addColorStop(1, cssRgb(mixRgb(cc.stageBg, cc.sheetBottom, 0.04)));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      ctx.globalCompositeOperation = "lighter";

      // deep air at the vanishing point
      var g = ctx.createRadialGradient(CX, CY, 8, CX, CY, 360);
      g.addColorStop(0, rgba(mixRgb(cc.accent2, cc.stageBg, 0.38), 0.4));
      g.addColorStop(0.45, rgba(mixRgb(cc.accent2, cc.stageBg, 0.62), 0.16));
      g.addColorStop(1, rgba(cc.stageBg, 0));
      ctx.fillStyle = g;
      ctx.fillRect(CX - 360, CY - 360, 720, 720);

      // breathing fog at the top (cool) and feet (warm) of both walls
      for (var s = 0; s < 2; s++) {
        var side = s === 0 ? -1 : 1;
        var tx = CX + side * 177;
        var tg = ctx.createRadialGradient(tx, 66, 6, tx, 66, 330);
        tg.addColorStop(0, rgba(cc.sheetTop, (0.05 + 0.07 * a.high).toFixed(3)));
        tg.addColorStop(0.5, rgba(cc.sheetTop, (0.02 + 0.03 * a.high).toFixed(3)));
        tg.addColorStop(1, rgba(cc.sheetTop, 0));
        ctx.fillStyle = tg;
        ctx.fillRect(tx - 330, 0, 660, 396);

        var bx = CX + side * 204;
        var bgd = ctx.createRadialGradient(bx, 604, 6, bx, 604, 310);
        bgd.addColorStop(0, rgba(cc.sheetBottom, (0.05 + 0.085 * a.bass).toFixed(3)));
        bgd.addColorStop(0.5, rgba(cc.sheetBottom, (0.02 + 0.035 * a.bass).toFixed(3)));
        bgd.addColorStop(1, rgba(cc.sheetBottom, 0));
        ctx.fillStyle = bgd;
        ctx.fillRect(bx - 310, 390, 620, 334);
      }

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawSheets(a, w, flow) {
      var pulse = 0.72 + 0.28 * (0.6 * a.bass + 0.4 * a.high);
      var shimmer = 1 + 0.04 * Math.sin(w * 3);
      // Stack j sits at z = Z_NEAR * R^(j − flow) but borrows the cached column for slot
      // j − 1 (z_base = Z_NEAR * R^(j − 1)), so scaling its width by R^(flow − 1) about the
      // vanishing line lands the glow exactly on the bars' depth. It grows from 1/R to 1,
      // moving outward with the bars instead of backwards.
      var grow = Math.pow(STACK_RATIO, flow - 1);
      ctx.globalCompositeOperation = "lighter";
      for (var j = STACK_COUNT - 1; j >= 1; j--) {
        var z0 = Z_NEAR * Math.pow(STACK_RATIO, j - flow);
        var base = sheetAmount(z0);
        if (base <= 0.012) continue;
        var alpha = clamp01(base * pulse * shimmer);
        for (var s = 0; s < 2; s++) {
          var sh = cc.sheets[j - 1][s];
          ctx.save();
          ctx.translate(CX, 0);
          ctx.scale(grow, 1);
          ctx.translate(-CX, 0);
          ctx.globalAlpha = alpha;
          ctx.drawImage(sh.canvas, sh.ox, 0);
          ctx.restore();
        }
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawDust(w) {
      if (!DUST.length) return;
      ctx.globalCompositeOperation = "lighter";
      for (var i = 0; i < DUST.length; i++) {
        var d = DUST[i];
        var x = d.x + 6 * Math.sin(w * d.k + d.ph);
        var y = d.y + 8 * Math.cos(w * d.k + d.ph * 1.7);
        var tw = 0.5 + 0.5 * Math.sin(w * 4 + d.ph);
        drawGlowDot(ctx, cc.dust[d.col], x, y, d.r * (0.8 + 0.3 * tw), d.a * (0.45 + 0.55 * tw));
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawRays(a, w, floorPhase) {
      var energy = 0.55 * a.high + 0.45 * a.mid;
      var gain = 0.82 + 0.28 * energy;
      ctx.globalCompositeOperation = "lighter";
      for (var r = 0; r < RAYS.length; r++) {
        var ray = RAYS[r];
        var basePhase = ray.lane * 0.5 + (ray.side > 0 ? 0.9 : 0) - w * 8;
        for (var j = 0; j < RAY_DOTS; j++) {
          // Uniform spacing in q = u^(1/1.2) reproduces the perspective density; adding the
          // frame's phase slides every dot a little toward the viewer (u ↑), and a dot that
          // reaches the near end wraps back to the tiny, dim far end.
          var q = (j + floorPhase) / RAY_DOTS;
          var u = Math.pow(q, 1.2);
          var x = ray.p0x + (ray.p1x - ray.p0x) * u;
          var y = ray.p0y + (ray.p1y - ray.p0y) * u;
          var wave = 0.5 + 0.5 * Math.sin(u * TAU * 2.1 + basePhase);
          var scale = 0.9 + 0.16 * wave + 0.12 * energy;
          var rad = (1.45 + 2.15 * Math.pow(u, 0.8)) * scale;
          var alpha = clamp01((0.42 + 0.54 * Math.pow(u, 0.65)) * (0.76 + 0.26 * wave) * gain);
          var ci = Math.min(3, Math.floor(u * 4));
          drawGlowDot(ctx, cc.rays[ci], x, y, rad, alpha);
        }
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawBars(a, w, flow) {
      // Each stack is a facade of seven wide vertical neon bars (roofs rise with their band).
      // far → near so nearer facades overlap the hazy ones behind them.
      for (var j = STACK_COUNT - 1; j >= 0; j--) {
        var z0 = Z_NEAR * Math.pow(STACK_RATIO, j - flow);
        var base = sheetAmount(z0);
        if (base <= 0.012) continue;
        var depthFade = Math.pow(base, 0.8);
        var zA = z0 * 1.007;
        var zBFull = z0 * STACK_SPAN * 0.9935;
        var step = (zBFull - zA) / BAR_COUNT;
        var gap = step * BAR_GAP;
        var nearEnoughForRim = z0 < 4.5;
        var edgeW = Math.min(3.0, Math.max(0.8, 1.9 / z0));
        var topW = Math.min(2.6, Math.max(0.7, 1.7 / z0));

        for (var c = 0; c < BAR_COUNT; c++) {
          var bandIdx = BAR_BANDS[c];
          var v = clamp01(a.data[bandIdx] || 0);
          var micro = 0.032 * Math.sin(w * 6 + c * 0.9);
          var zC0 = zA + c * step + gap * 0.5;
          var zC1 = zA + (c + 1) * step - gap * 0.5;
          var stopCss = cc.barGradCss[c];
          var edgeCss = cc.barEdgeCss[c];
          var topCss = cc.barTopCss[c];

          for (var s = 0; s < 2; s++) {
            var side = s === 0 ? -1 : 1;
            var vSide = clamp01(v + 0.04 * Math.sin(w * 4 + c * 0.6 + side * 0.6));
            var topH = BUILDING_MIN_TOP + BUILDING_TOP_RANGE * vSide + micro;
            if (topH < 0.6) topH = 0.6;
            var alpha = clamp01(depthFade * (0.8 + 0.2 * vSide));

            var xA = CX + side * (SX / zC0);
            var xB = CX + side * (SX / zC1);
            var yAT = CY - topH * (SY / zC0);
            var yBT = CY - topH * (SY / zC1);
            var yBB = CY + BUILDING_BASE * (SY / zC1);
            var yAB = CY + BUILDING_BASE * (SY / zC0);

            // vertical wash: lit rooftop (warm) → violet waist → cool foot
            var grad = ctx.createLinearGradient(0, yAT, 0, yAB);
            grad.addColorStop(0, stopCss[0]);
            grad.addColorStop(0.22, stopCss[1]);
            grad.addColorStop(0.48, stopCss[2]);
            grad.addColorStop(0.72, stopCss[3]);
            grad.addColorStop(0.9, stopCss[4]);
            grad.addColorStop(1, stopCss[5]);

            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = alpha;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(xA, yAT);
            ctx.lineTo(xB, yBT);
            ctx.lineTo(xB, yBB);
            ctx.lineTo(xA, yAB);
            ctx.closePath();
            ctx.fill();

            if (nearEnoughForRim) {
              // bright camera-facing vertical edge + lit rooftop edge
              ctx.globalAlpha = Math.min(1, alpha * 0.72);
              ctx.strokeStyle = edgeCss;
              ctx.lineWidth = edgeW;
              ctx.beginPath();
              ctx.moveTo(xA, yAT);
              ctx.lineTo(xA, yAB);
              ctx.stroke();

              ctx.globalAlpha = Math.min(0.8, alpha * 0.6);
              ctx.strokeStyle = topCss;
              ctx.lineWidth = topW;
              ctx.beginPath();
              ctx.moveTo(xA, yAT);
              ctx.lineTo(xB, yBT);
              ctx.stroke();
            }
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawScope(wave) {
      var mg = ctx.createLinearGradient(SCOPE_X0, 0, SCOPE_X1, 0);
      mg.addColorStop(0, rgba(cc.scopeCore, 0));
      mg.addColorStop(0.14, rgba(cc.scopeCore, 0.92));
      mg.addColorStop(0.86, rgba(cc.scopeCore, 0.92));
      mg.addColorStop(1, rgba(cc.scopeCore, 0));

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (drawWaveLine(ctx, wave, SCOPE_X0, SCOPE_X1, SCOPE_Y, SCOPE_AMP, 64)) {
        ctx.strokeStyle = mg;
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.globalAlpha = 0.94;
        ctx.lineWidth = 1.9;
        ctx.stroke();
      }
      ctx.restore();
    }

    function render(frame, timeSec, opts) {
      frame = frame || {};
      var data = frame.data || [];
      var wave = frame.wave || [];
      var a = {
        data: data,
        bass: clamp01(frame.bass || 0),
        mid: clamp01(frame.mid || 0),
        high: clamp01(frame.high || 0),
      };
      var showScope = scopeVisible(opts);
      var t = timeSec || 0;
      var w = (((t / LOOP) % 1) + 1) % 1 * TAU;
      var flow = ((((t / LOOP) * STACK_CYCLES) % 1) + 1) % 1;
      var floorPhase = ((((t / LOOP) * FLOOR_CYCLES) % 1) + 1) % 1;
      // gentle walk cycle: soft vertical step bob (1.5 Hz) + slower side-to-side sway
      var bobX = 1.0 * Math.sin(w * 12 + 0.2);
      var bobY = 1.8 * Math.sin(w * 24 + 0.7);

      getColors();
      stage.begin();

      drawBackground(a, w);
      ctx.save();
      ctx.translate(bobX, bobY);
      drawSheets(a, w, flow);
      drawAtmosphere(a);
      drawDust(w);
      drawRays(a, w, floorPhase);
      drawBars(a, w, flow);
      ctx.restore();
      if (showScope) drawScope(wave);
    }

    return { render: render };
  }

  M.define({ id: "corridor", label: "NEON CORRIDOR", create: createCorridor });
})();
