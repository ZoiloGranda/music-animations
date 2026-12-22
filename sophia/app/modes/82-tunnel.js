/* SPECTRUM TUNNEL
 * A neon corridor in perspective: the 28 bands become chamfered rectangular frames flying
 * outward from a pulsing vanishing point, each ring brightness and thickness driven by its
 * band, peak brackets flaring white, warp streaks racing along the tunnel walls and the
 * oscilloscope running in the basin below.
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

  function createTunnel(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var N = 28;
    var LOOP = 16;
    var CX = W / 2;
    var CY = 326;
    var BASE_W = 980;
    var BASE_H = 486;
    var FAR_SCALE = 0.13;
    var NEAR_SCALE = 1.2;
    var SCOPE_BASE = H - 46;
    var SCOPE_AMP = 18;
    var STREAKS = 46;

    var streakSide = [];
    var streakPos = [];
    var streakPhase = [];
    var streakCycles = [];
    var streakLen = [];
    var streakW = [];
    var rnd = seededRandom(0x7a55e1);
    for (var si = 0; si < STREAKS; si++) {
      streakSide.push(Math.floor(rnd() * 4));
      streakPos.push(rnd() * 2 - 1);
      streakPhase.push(rnd());
      streakCycles.push(1 + Math.floor(rnd() * 2));
      streakLen.push(0.035 + rnd() * 0.055);
      streakW.push(1 + rnd() * 1.6);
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
          peakCss: p.peakCss,
          bgEnd: rgba(p.bg, 0),
          muted: p.muted,
          accentSoft: mixRgb(p.accent, WHITE, 0.34),
          accentHot: mixRgb(p.accent, WHITE, 0.72),
          bandRgb: band.rgb,
          bandCss: band.css,
          bandGlow: band.rgb.map(function (c) {
            return rgba(c, 0.16);
          }),
          streakCss: cssRgb(mixRgb(p.accent2, WHITE, 0.42)),
        };
      }
      return colors;
    }

    function frameScale(u) {
      return FAR_SCALE + (NEAR_SCALE - FAR_SCALE) * Math.pow(u, 2.18);
    }

    function chamferPath(cx, cy, sw, sh, sc) {
      var hw = (BASE_W * sc) / 2;
      var hh = (BASE_H * sc) / 2;
      var cut = 26 * sc;
      var x0 = cx - hw;
      var y0 = cy - hh;
      var x1 = cx + hw;
      var y1 = cy + hh;
      ctx.beginPath();
      ctx.moveTo(x0 + cut, y0);
      ctx.lineTo(x1 - cut, y0);
      ctx.lineTo(x1, y0 + cut);
      ctx.lineTo(x1, y1 - cut);
      ctx.lineTo(x1 - cut, y1);
      ctx.lineTo(x0 + cut, y1);
      ctx.lineTo(x0, y1 - cut);
      ctx.lineTo(x0, y0 + cut);
      ctx.closePath();
    }

    function cornerBrackets(sc, scaleBoost) {
      var hw = (BASE_W * sc) / 2;
      var hh = (BASE_H * sc) / 2;
      var cut = 26 * sc;
      var len = cut * (1.15 + scaleBoost);
      var x0 = CX - hw;
      var y0 = CY - hh;
      var x1 = CX + hw;
      var y1 = CY + hh;
      ctx.beginPath();
      // top-left
      ctx.moveTo(x0, y0 + cut + len);
      ctx.lineTo(x0, y0 + cut);
      ctx.lineTo(x0 + cut, y0);
      ctx.lineTo(x0 + cut + len, y0);
      // top-right
      ctx.moveTo(x1 - cut - len, y0);
      ctx.lineTo(x1 - cut, y0);
      ctx.lineTo(x1, y0 + cut);
      ctx.lineTo(x1, y0 + cut + len);
      // bottom-right
      ctx.moveTo(x1, y1 - cut - len);
      ctx.lineTo(x1, y1 - cut);
      ctx.lineTo(x1 - cut, y1);
      ctx.lineTo(x1 - cut - len, y1);
      // bottom-left
      ctx.moveTo(x0 + cut + len, y1);
      ctx.lineTo(x0 + cut, y1);
      ctx.lineTo(x0, y1 - cut);
      ctx.lineTo(x0, y1 - cut - len);
      ctx.stroke();
    }

    function wallPoint(sc, side, pos) {
      var hw = (BASE_W * sc) / 2 + 6 * sc;
      var hh = (BASE_H * sc) / 2 + 6 * sc;
      if (side === 0) return [CX + pos * hw, CY - hh];
      if (side === 1) return [CX + hw, CY + pos * hh];
      if (side === 2) return [CX - pos * hw, CY + hh];
      return [CX - hw, CY - pos * hh];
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
      var flow = (((t / LOOP) * 2) % 1 + 1) % 1;
      var i;
      var b;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Deep tunnel backdrop + breathing vanishing-point halo.
      var bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, rgba(accent2, (0.025 + high * 0.025).toFixed(3)));
      bg.addColorStop(0.55, rgba(cc.muted, 0.025));
      bg.addColorStop(1, rgba(accent, (0.025 + bass * 0.04).toFixed(3)));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      var halo = ctx.createRadialGradient(CX, CY, 4, CX, CY, 280);
      halo.addColorStop(0, rgba(cc.accentHot, (0.2 + bass * 0.32).toFixed(3)));
      halo.addColorStop(0.22, rgba(accent, (0.1 + bass * 0.17 + mid * 0.04).toFixed(3)));
      halo.addColorStop(0.58, rgba(accent2, (0.035 + high * 0.05).toFixed(3)));
      halo.addColorStop(1, cc.bgEnd);
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      // Perspective rails from the far frame corners out toward the near corners.
      var farS = FAR_SCALE;
      var nearS = NEAR_SCALE;
      ctx.strokeStyle = rgba(accent2, (0.07 + high * 0.08).toFixed(3));
      ctx.lineWidth = 1.3;
      for (i = 0; i < 4; i++) {
        var fx = i === 0 || i === 3 ? CX - (BASE_W * farS) / 2 : CX + (BASE_W * farS) / 2;
        var fy = i < 2 ? CY - (BASE_H * farS) / 2 : CY + (BASE_H * farS) / 2;
        var nx = i === 0 || i === 3 ? CX - (BASE_W * nearS) / 2 : CX + (BASE_W * nearS) / 2;
        var ny = i < 2 ? CY - (BASE_H * nearS) / 2 : CY + (BASE_H * nearS) / 2;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }

      // Warp streaks racing along the four tunnel walls.
      for (i = 0; i < STREAKS; i++) {
        var u = (streakPhase[i] + (t / LOOP) * streakCycles[i]) % 1;
        if (u < 0) u += 1;
        var sc = frameScale(u);
        var p1 = wallPoint(sc, streakSide[i], streakPos[i]);
        var p2 = wallPoint(sc * (1 - streakLen[i]), streakSide[i], streakPos[i]);
        var arc = Math.sin(Math.PI * u);
        var sa = (0.05 + high * 0.34 + mid * 0.1 + bass * 0.08) * arc;
        if (sa < 0.015) continue;
        ctx.strokeStyle = rgba(cc.accentHot, Math.min(0.75, sa * 1.15).toFixed(3));
        ctx.lineWidth = streakW[i] * (0.55 + u * 0.8);
        ctx.beginPath();
        ctx.moveTo(p2[0], p2[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }

      // Far-depth core glow at the vanishing point.
      ctx.fillStyle = rgba(accent, (0.16 + bass * 0.24).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, 5 + bass * 7, 0, TAU);
      ctx.fill();

      // Build and sort the 28 rings from far to near so nearer frames overdraw older ones.
      var rings = [];
      for (b = 0; b < N; b++) {
        var ru = (b / N + flow) % 1;
        rings.push({ b: b, u: ru });
      }
      rings.sort(function (a, c) {
        return a.u - c.u;
      });

      for (i = 0; i < rings.length; i++) {
        var ring = rings[i];
        b = ring.b;
        var r = ring.u;
        var bandV = clamp01(data[b] || 0);
        var pk = clamp01((peak && peak[b]) || 0);
        var ringScale = frameScale(r) * (0.985 + bandV * 0.052);
        var depthFade = 0.2 + 0.8 * Math.pow(r, 0.72);
        var alpha = depthFade * (0.24 + bandV * 0.76);
        var rgb = cc.bandRgb[b];
        var activeRgb = mixRgb(rgb, WHITE, 0.12 + bandV * 0.42);

        // Wide glow stroke behind the active frame.
        chamferPath(CX, CY, 0, 0, ringScale);
        ctx.strokeStyle = rgba(rgb, (alpha * 0.28).toFixed(3));
        ctx.lineWidth = (3 + r * 14) * (0.55 + bandV * 0.95) + pk * 2.5;
        ctx.stroke();

        // Crisp themed frame.
        ctx.strokeStyle = rgba(activeRgb, Math.min(1, alpha * 0.92).toFixed(3));
        ctx.lineWidth = (1.1 + r * 4.6) * (0.5 + bandV * 1.05);
        ctx.stroke();

        // Inner hairline for depth separation on energetic rings.
        if (bandV > 0.18) {
          chamferPath(CX, CY, 0, 0, ringScale * 0.965);
          ctx.strokeStyle = rgba(activeRgb, (0.1 + bandV * 0.24).toFixed(3));
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Peak brackets flare bright white at the four corners.
        if (pk > 0.04) {
          ctx.strokeStyle = cc.peakCss;
          ctx.globalAlpha = (0.28 + pk * 0.68) * Math.min(1, 0.45 + r);
          ctx.lineWidth = 1.3 + pk * 2.4 * (0.5 + r * 0.6);
          cornerBrackets(ringScale, pk * 0.5);
          ctx.globalAlpha = 1;
        }

        // Bright emitter nodes at the frame's corner chamfers on near rings.
        if (r > 0.62 && bandV > 0.08) {
          var hw = (BASE_W * ringScale) / 2;
          var hh = (BASE_H * ringScale) / 2;
          var cut = 26 * ringScale;
          ctx.fillStyle = rgba(cc.accentHot, (bandV * 0.55 * depthFade).toFixed(3));
          var corners = [
            [CX - hw + cut, CY - hh],
            [CX + hw - cut, CY - hh],
            [CX + hw - cut, CY + hh],
            [CX - hw + cut, CY + hh],
          ];
          for (var ci = 0; ci < 4; ci++) {
            ctx.beginPath();
            ctx.arc(corners[ci][0], corners[ci][1], 1.4 + bandV * 1.8, 0, TAU);
            ctx.fill();
          }
        }
      }

      // Oscilloscope across the basin below the tunnel.
      if (showScope) {
        ctx.strokeStyle = rgba(accent, 0.1);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(70, SCOPE_BASE);
        ctx.lineTo(W - 70, SCOPE_BASE);
        ctx.stroke();
        if (drawWaveLine(ctx, wave, 70, W - 70, SCOPE_BASE, SCOPE_AMP, 64)) {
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

  M.define({ id: "tunnel", label: "SPECTRUM TUNNEL", create: createTunnel });
})();
