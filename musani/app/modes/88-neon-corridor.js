/* NEON CORRIDOR
 * A black mirror corridor seen from the centre line: on both walls a ten-slat neon
 * equalizer (five warm slats above the horizon, five cool slats below) is mounted on soft
 * light sheets that wash from the cool accent at the top to the warm accent at the feet.
 * Magenta/violet and cyan/blue LED columns frame the left and right edges, five dotted
 * light lanes run down each side of the floor, and the oscilloscope (Waveform toggle / W)
 * sits as a slim neon trace along the bottom of the corridor.
 *
 * Audio mapping: bands [26,23,19,16,12] drive the upper slats, [10,8,6,3,0] the lower ones;
 * the deeper wall panels repeat the bands with small shifts so the tunnel has depth. The
 * top LED bank breathes with mid/high, the bottom bank with bass/low, floor-lane pulses
 * travel outward on mid/high, and the soft atmosphere glow follows overall energy.
 *
 * Palette policy: the wall/edge/floor colours follow the active theme's canvas palette.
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

  // Wall panels: world wall at x = ±1; S projects it to screen offsets S/z.
  var S = 214;
  var PANELS = [
    { z0: 1.1, z1: 1.53, sheet: 1.0 },
    { z0: 1.85, z1: 2.58, sheet: 0.9 },
    { z0: 3.2, z1: 4.5, sheet: 0.78 },
    { z0: 5.65, z1: 7.95, sheet: 0.62 },
    { z0: 9.6, z1: 13.5, sheet: 0.48 },
    { z0: 15.8, z1: 22.0, sheet: 0.36 },
  ];
  // only the four nearest panels carry a light sheet; deeper bars sit in the haze
  var SHEET_PANELS = 4;
  var SHEET_ALPHA = [1.0, 0.82, 0.62, 0.42];
  var ROW_STEP = 0.108;
  var BAR_THICK = 0.061;
  var ROW_OFFSETS = [];
  for (var ri = 0; ri < 10; ri++) ROW_OFFSETS.push((ri - 4.5) * ROW_STEP);
  // top row (highest band) → bottom row (bass)
  var BAR_BANDS = [26, 23, 19, 16, 12, 10, 8, 6, 3, 0];
  var PANEL_SHIFT = [0, 2, -2, 3, 1, -3];

  // Edge LED banks.
  var EDGE_COLS = [23, 63, 103];
  var EDGE_ROW_H = 45.6;
  var EDGE_TOP_Y0 = 26;
  var EDGE_BOT_Y0 = 385;
  var EDGE_TOP_ROWS = 7;
  var EDGE_BOT_ROWS = 8;
  var EDGE_R = 9.2;

  // Floor light lanes.
  var RAY_DOTS = 19;
  var RAY_LANES = 5;
  var RAYS = [];
  for (var sideI = 0; sideI < 2; sideI++) {
    var sideS = sideI === 0 ? -1 : 1;
    for (var lane = 0; lane < RAY_LANES; lane++) {
      var p0x = CX + sideS * (62.5 + lane * 2.5);
      var p0y = CY + (41 + lane * 17.5);
      var p1x = CX + sideS * (347.5 + lane * 13.75);
      var p1y = CY + (196 + lane * 20.1);
      var dots = [];
      for (var dj = 0; dj < RAY_DOTS; dj++) {
        var q = dj / (RAY_DOTS - 1);
        var u = Math.pow(q, 1.2);
        dots.push({
          x: p0x + (p1x - p0x) * u,
          y: p0y + (p1y - p0y) * u,
          u: u,
          r: 1.45 + 2.15 * Math.pow(u, 0.8),
          a: 0.42 + 0.54 * Math.pow(u, 0.65),
          ci: Math.min(3, Math.floor(u * 4)),
        });
      }
      RAYS.push({ side: sideS, lane: lane, dots: dots });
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

  var SCOPE_X0 = CX - 270;
  var SCOPE_X1 = CX + 270;
  var SCOPE_Y = H - 43;
  var SCOPE_AMP = 15;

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
    var x0 = CX + side * (S / z0); // near edge (outer)
    var x1 = CX + side * (S / z1); // far edge (inner)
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

    // ten slats: five warm above the horizon, five cool below, blending toward accent2
    var barRgb = [];
    for (i = 0; i < 5; i++) {
      var t = i / 4;
      barRgb.push(mixRgb(mixRgb(warm, WHITE, 0.24 * (1 - t)), accent2, 0.42 * t));
    }
    barRgb.push(mixRgb(cool, accent2, 0.52));
    barRgb.push(mixRgb(cool, accent2, 0.24));
    barRgb.push(mixRgb(cool, WHITE, 0.06));
    barRgb.push(cool);
    barRgb.push(mixRgb(cool, accent2, 0.1));

    var edgeTopRgb = [];
    for (i = 0; i < EDGE_TOP_ROWS; i++) {
      edgeTopRgb.push(
        mixRgb(mixRgb(warm, WHITE, 0.08), accent2, 0.52 * (i / (EDGE_TOP_ROWS - 1)))
      );
    }
    var edgeBottomRgb = [];
    for (i = 0; i < EDGE_BOT_ROWS; i++) {
      edgeBottomRgb.push(mixRgb(cool, accent2, 0.3 - 0.22 * (i / (EDGE_BOT_ROWS - 1))));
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
      barRgb: barRgb,
      barHotCss: [],
      barCss: [],
      barDeepCss: [],
      barRimCss: [],
      edgeTop: edgeTopRgb.map(dotStyle),
      edgeBottom: edgeBottomRgb.map(dotStyle),
      rays: rayRgb.map(dotStyle),
      dust: [dotStyle(accent2), dotStyle(warm)],
      sheetTop: sheetTop,
      sheetBottom: sheetBottom,
      sheets: [],
      scopeGlow: mixRgb(p.accent, WHITE, 0.12),
      scopeCore: mixRgb(p.peak, WHITE, 0.35),
    };
    for (i = 0; i < barRgb.length; i++) {
      col.barHotCss.push(cssRgb(mixRgb(barRgb[i], WHITE, 0.22)));
      col.barCss.push(cssRgb(barRgb[i]));
      col.barDeepCss.push(cssRgb(mixRgb(barRgb[i], BLACK, 0.18)));
      col.barRimCss.push(cssRgb(mixRgb(barRgb[i], WHITE, 0.62)));
    }
    for (i = 0; i < SHEET_PANELS; i++) {
      var panel = PANELS[i];
      col.sheets.push([
        makeSheetCache(col, -1, panel.z0, panel.z1),
        makeSheetCache(col, 1, panel.z0, panel.z1),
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
        var tx = CX + side * 172;
        var tg = ctx.createRadialGradient(tx, 170, 4, tx, 170, 115);
        tg.addColorStop(0, rgba(cc.sheetTop, (0.035 + 0.055 * a.high).toFixed(3)));
        tg.addColorStop(0.55, rgba(cc.sheetTop, (0.015 + 0.025 * a.high).toFixed(3)));
        tg.addColorStop(1, rgba(cc.sheetTop, 0));
        ctx.fillStyle = tg;
        ctx.fillRect(tx - 115, 55, 230, 230);

        var bx = CX + side * 176;
        var bgd = ctx.createRadialGradient(bx, 560, 4, bx, 560, 135);
        bgd.addColorStop(0, rgba(cc.sheetBottom, (0.04 + 0.065 * a.bass).toFixed(3)));
        bgd.addColorStop(0.55, rgba(cc.sheetBottom, (0.018 + 0.03 * a.bass).toFixed(3)));
        bgd.addColorStop(1, rgba(cc.sheetBottom, 0));
        ctx.fillStyle = bgd;
        ctx.fillRect(bx - 135, 425, 270, 270);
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
        var tx = CX + side * 128;
        var tg = ctx.createRadialGradient(tx, 66, 6, tx, 66, 270);
        tg.addColorStop(0, rgba(cc.sheetTop, (0.05 + 0.07 * a.high).toFixed(3)));
        tg.addColorStop(0.5, rgba(cc.sheetTop, (0.02 + 0.03 * a.high).toFixed(3)));
        tg.addColorStop(1, rgba(cc.sheetTop, 0));
        ctx.fillStyle = tg;
        ctx.fillRect(tx - 270, 0, 540, 340);

        var bx = CX + side * 148;
        var bgd = ctx.createRadialGradient(bx, 604, 6, bx, 604, 250);
        bgd.addColorStop(0, rgba(cc.sheetBottom, (0.05 + 0.085 * a.bass).toFixed(3)));
        bgd.addColorStop(0.5, rgba(cc.sheetBottom, (0.02 + 0.035 * a.bass).toFixed(3)));
        bgd.addColorStop(1, rgba(cc.sheetBottom, 0));
        ctx.fillStyle = bgd;
        ctx.fillRect(bx - 250, 420, 500, 304);
      }

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawSheets(a, w) {
      var pulse = 0.72 + 0.28 * (0.6 * a.bass + 0.4 * a.high);
      ctx.globalCompositeOperation = "lighter";
      for (var p = SHEET_PANELS - 1; p >= 0; p--) {
        var shimmer = 1 + 0.04 * Math.sin(w * 3 + p * 1.7);
        var alpha = clamp01(SHEET_ALPHA[p] * pulse * shimmer);
        for (var s = 0; s < 2; s++) {
          var sh = cc.sheets[p][s];
          ctx.globalAlpha = alpha;
          ctx.drawImage(sh.canvas, sh.ox, 0);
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

    function drawRays(a, w) {
      var energy = 0.55 * a.high + 0.45 * a.mid;
      var gain = 0.82 + 0.28 * energy;
      ctx.globalCompositeOperation = "lighter";
      for (var r = 0; r < RAYS.length; r++) {
        var ray = RAYS[r];
        var basePhase = ray.lane * 0.5 + (ray.side > 0 ? 0.9 : 0) - w * 8;
        for (var j = 0; j < ray.dots.length; j++) {
          var d = ray.dots[j];
          var wave = 0.5 + 0.5 * Math.sin(d.u * TAU * 2.1 + basePhase);
          var scale = 0.9 + 0.16 * wave + 0.12 * energy;
          var alpha = clamp01(d.a * (0.76 + 0.26 * wave) * gain);
          drawGlowDot(ctx, cc.rays[d.ci], d.x, d.y, d.r * scale, alpha);
        }
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawBars(a, w) {
      for (var p = PANELS.length - 1; p >= 0; p--) {
        var panel = PANELS[p];
        var depthFade = Math.pow(panel.sheet, 0.8);
        var zA = panel.z0 + 0.008;
        var zBFull = panel.z1 - 0.01;
        var scaleA = S / zA;

        for (var r = 0; r < 10; r++) {
          var bandIdx = BAR_BANDS[r] + PANEL_SHIFT[p];
          if (bandIdx < 0) bandIdx = 0;
          else if (bandIdx > 27) bandIdx = 27;
          var v = clamp01(a.data[bandIdx] || 0);
          var micro = 0.028 * Math.sin(w * 6 + r * 0.85 + p * 1.3);
          var lenFrac = clamp01(0.64 + 0.36 * (0.28 + 0.72 * v) + micro * 0.3);
          var alpha = clamp01(depthFade * (0.8 + 0.22 * v));

          var yC = ROW_OFFSETS[r];
          var hy = BAR_THICK / 2;
          var yAT = CY + (yC - hy) * scaleA;
          var yAB = CY + (yC + hy) * scaleA;
          var hotCss = cc.barHotCss[r];
          var midCss = cc.barCss[r];
          var deepCss = cc.barDeepCss[r];
          var rimCss = cc.barRimCss[r];

          for (var s = 0; s < 2; s++) {
            var side = s === 0 ? -1 : 1;
            var vSide = clamp01(v + 0.04 * Math.sin(w * 4 + r * 0.6 + side * 0.6 + p));
            var lenSide = clamp01(lenFrac + 0.035 * (vSide - v));
            if (lenSide < 0.55) lenSide = 0.55;
            var zB = zA + lenSide * (zBFull - zA);
            var scB = S / zB;

            var xA = CX + side * scaleA;
            var xB = CX + side * scB;
            var yBT = CY + (yC - hy) * scB;
            var yBB = CY + (yC + hy) * scB;

            var grad = ctx.createLinearGradient(Math.min(xA, xB), 0, Math.max(xA, xB), 0);
            if (side < 0) {
              grad.addColorStop(0, hotCss);
              grad.addColorStop(0.35, midCss);
              grad.addColorStop(1, deepCss);
            } else {
              grad.addColorStop(0, deepCss);
              grad.addColorStop(0.65, midCss);
              grad.addColorStop(1, hotCss);
            }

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

            // glossy rim on the camera-facing end (near panels only — deeper ones are slivers)
            if (p < 3) {
              ctx.globalAlpha = Math.min(1, alpha * 0.85);
              ctx.strokeStyle = rimCss;
              ctx.lineWidth = Math.max(0.8, 1.8 * panel.sheet);
              ctx.beginPath();
              ctx.moveTo(xA, yAT);
              ctx.lineTo(xA, yAB);
              ctx.stroke();
            }
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }

    function drawEdgeColumns(a, w) {
      var topE = 0.55 * a.high + 0.45 * a.mid;
      var botE = 0.75 * a.bass + 0.25 * a.mid;
      ctx.globalCompositeOperation = "lighter";

      for (var s = 0; s < 2; s++) {
        var side = s === 0 ? -1 : 1;
        for (var col = 0; col < EDGE_COLS.length; col++) {
          var x = side < 0 ? EDGE_COLS[col] : W - EDGE_COLS[col];

          for (var row = 0; row < EDGE_TOP_ROWS; row++) {
            var ty = EDGE_TOP_Y0 + row * EDGE_ROW_H;
            var tw = Math.sin(w * 6 + row * 0.62 - col * 0.45 + (side > 0 ? 1.45 : 0));
            var tk = 0.5 + 0.5 * Math.sin(w * 3 + row * 1.1 + col * 0.8 + (side > 0 ? 0.6 : 0));
            var ts = 0.9 + 0.16 * topE + 0.045 * tw + 0.03 * tk;
            var ta = clamp01(0.86 + 0.14 * topE + 0.05 * tw);
            drawGlowDot(ctx, cc.edgeTop[row], x, ty, EDGE_R * ts, ta);
          }

          for (var br = 0; br < EDGE_BOT_ROWS; br++) {
            var by = EDGE_BOT_Y0 + br * EDGE_ROW_H;
            var bw = Math.sin(w * 6 + (br + 3) * 0.62 - col * 0.45 + (side > 0 ? 1.45 : 0));
            var bk = 0.5 + 0.5 * Math.sin(w * 3 + (br + 5) * 1.1 + col * 0.8 + (side > 0 ? 0.6 : 0));
            var bs = 0.9 + 0.17 * botE + 0.045 * bw + 0.03 * bk;
            var ba = clamp01(0.86 + 0.14 * botE + 0.05 * bw);
            drawGlowDot(ctx, cc.edgeBottom[br], x, by, EDGE_R * bs, ba);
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
      var w = ((t / LOOP) % 1) * TAU;

      getColors();
      stage.begin();

      drawBackground(a, w);
      drawSheets(a, w);
      drawAtmosphere(a);
      drawDust(w);
      drawRays(a, w);
      drawBars(a, w);
      drawEdgeColumns(a, w);
      if (showScope) drawScope(wave);
    }

    return { render: render };
  }

  M.define({ id: "corridor", label: "NEON CORRIDOR", create: createCorridor });
})();
