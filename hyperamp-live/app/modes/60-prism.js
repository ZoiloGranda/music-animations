/* PRISM RINGS
 * A minimal synthwave scene: three concentric spectrum rings (hot outer, cool middle,
 * hot inner) orbit an empty core with a circular oscilloscope inside, two faint dashed
 * rings drift behind them, and eight glass prism towers rise from a perspective grid
 * floor that fades from the first accent colour to the second. Towers mirror into the
 * floor, peak caps hover above them, and bass swells the core glow and horizon line.
 * Intentionally sparse — fewer rings, towers and grid lines than a busy wallpaper.
 */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  var TAU = M.TAU;
  var WHITE = M.WHITE;
  var BLACK = M.BLACK;
  var clamp01 = M.clamp01;
  var clampWave = M.clampWave;
  var scopeVisible = M.scopeVisible;
  var mixRgb = M.mixRgb;
  var cssRgb = M.cssRgb;
  var rgba = M.rgba;
  var canvasPalette = M.canvasPalette;
  var createStage = M.createStage;

  function createPrism(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;
    var W = M.DESIGN_W;
    var H = M.DESIGN_H;
    var CX = W / 2;
    var CY = 288;
    var HZ = 560; // horizon / floor line
    var FLOOR = H - HZ;
    var BANDS = 28;
    var LOOP = 16; // live timeline loop (seconds) — periodic terms use whole cycles

    // Concentric spectrum rings, outer → inner. kind 0 = accent, kind 1 = accent2.
    var RINGS = [
      { count: 44, baseR: 158, maxLen: 104, fill: 0.56, shift: 0, minLen: 5, kind: 0 },
      { count: 32, baseR: 112, maxLen: 34, fill: 0.56, shift: 7, minLen: 4, kind: 1 },
      { count: 24, baseR: 82, maxLen: 21, fill: 0.58, shift: 14, minLen: 3, kind: 0 },
    ];
    var CORE_R = 72;
    var r;
    for (r = 0; r < RINGS.length; r++) {
      var ring = RINGS[r];
      ring.tanHalf = Math.sin((Math.PI * ring.fill) / ring.count);
      ring.ends = new Array(ring.count);
      ring.bars = [];
      for (var i = 0; i < ring.count; i++) {
        var ang = -Math.PI / 2 + ((i + 0.5) / ring.count) * TAU;
        ring.bars.push({
          c: Math.cos(ang),
          s: Math.sin(ang),
          u: (i / ring.count + ring.shift / BANDS) % 1,
        });
      }
    }

    // Dashed orbit rings behind the spectrum (very few, low alpha — never crowded).
    var ORBITS = [
      { radius: 322, dash: [24, 16], lineWidth: 2.6, kind: 1, alpha: 0.4, cycles: 1 },
      { radius: 384, dash: [16, 22], lineWidth: 2.6, kind: 0, alpha: 0.3, cycles: -1 },
    ];

    // Crystal towers flanking the ring (4 left, 4 right, mirrored). Each has a home
    // frequency band so bass-heavy columns grow tallest on real music.
    var towers = [
      { x: 58, w: 30, minH: 20, maxH: 112, band: 4, kind: 1 },
      { x: 116, w: 46, minH: 26, maxH: 286, band: 1, kind: 0 },
      { x: 188, w: 34, minH: 22, maxH: 196, band: 6, kind: 1 },
      { x: 246, w: 40, minH: 20, maxH: 124, band: 9, kind: 0 },
      { x: 914, w: 40, minH: 20, maxH: 124, band: 8, kind: 1 },
      { x: 978, w: 34, minH: 22, maxH: 196, band: 5, kind: 0 },
      { x: 1038, w: 46, minH: 26, maxH: 286, band: 2, kind: 1 },
      { x: 1112, w: 30, minH: 20, maxH: 112, band: 7, kind: 0 },
    ];
    var towerHeights = new Array(towers.length);

    var theme = null;
    var colors = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        // Pair the primary accent with accent3 — the two most contrasting theme hues
        // (cyan + magenta on Cyber Ice, magenta + cyan on Laser Magenta) for the duotone
        // synthwave look.
        var alt = p.accent3;
        var altCss = p.accent3Css;
        colors = {
          accent: p.accent,
          accent2: alt,
          bg: p.bg,
          bgCss: p.bgCss,
          accentCss: p.accentCss,
          accent2Css: altCss,
          ringCss: [p.accentCss, altCss],
          ringTipCss: [
            cssRgb(mixRgb(p.accent, WHITE, 0.58)),
            cssRgb(mixRgb(alt, WHITE, 0.58)),
          ],
          peakCss: p.peakCss,
          floorTopCss: cssRgb(mixRgb(p.panel, p.border, 0.28)),
          mixCss: cssRgb(mixRgb(p.accent, alt, 0.5)),
          hotWhite: mixRgb(p.accent, WHITE, 0.35),
          coreTopCss: cssRgb(mixRgb(p.panel, p.border, 0.35)),
          bgFade25: rgba(p.bg, 0.25),
          bgFade82: rgba(p.bg, 0.82),
        };
      }
      return colors;
    }

    function sampleCircular(arr, n, u) {
      if (!arr || !arr.length) return 0;
      var x = u * n;
      var base = Math.floor(x);
      var k = x - base;
      var i0 = base % n;
      if (i0 < 0) i0 += n;
      var i1 = (i0 + 1) % n;
      return (arr[i0] || 0) * (1 - k) + (arr[i1] || 0) * k;
    }

    function drawRings(c, data, peak, n, bass) {
      var pulse = 1 + bass * 0.014;
      for (var k = 0; k < RINGS.length; k++) {
        var ring = RINGS[k];
        var baseR = ring.baseR * pulse;
        var bars = ring.bars;
        var b;
        var bar;

        // Main bar bodies (batched into one path per ring).
        ctx.beginPath();
        for (b = 0; b < bars.length; b++) {
          bar = bars[b];
          var v = clamp01(sampleCircular(data, n, bar.u));
          var len = ring.minLen + v * ring.maxLen;
          var r1 = baseR + len;
          var h0 = Math.max(1.1, baseR * ring.tanHalf);
          var h1 = Math.max(1.1, r1 * ring.tanHalf);
          ctx.moveTo(CX + bar.c * baseR - bar.s * h0, CY + bar.s * baseR + bar.c * h0);
          ctx.lineTo(CX + bar.c * r1 - bar.s * h1, CY + bar.s * r1 + bar.c * h1);
          ctx.lineTo(CX + bar.c * r1 + bar.s * h1, CY + bar.s * r1 - bar.c * h1);
          ctx.lineTo(CX + bar.c * baseR + bar.s * h0, CY + bar.s * baseR - bar.c * h0);
          ctx.closePath();
          ring.ends[b] = r1;
        }
        ctx.fillStyle = c.ringCss[ring.kind];
        ctx.fill();

        // Bright glassy tip on the outer stretch of each bar.
        ctx.beginPath();
        for (b = 0; b < bars.length; b++) {
          bar = bars[b];
          var rEnd = ring.ends[b];
          var rStart = baseR + (rEnd - baseR) * 0.74;
          if (rEnd - rStart < 1.2) continue;
          var t0 = Math.max(1.1, rStart * ring.tanHalf);
          var t1 = Math.max(1.1, rEnd * ring.tanHalf);
          ctx.moveTo(CX + bar.c * rStart - bar.s * t0, CY + bar.s * rStart + bar.c * t0);
          ctx.lineTo(CX + bar.c * rEnd - bar.s * t1, CY + bar.s * rEnd + bar.c * t1);
          ctx.lineTo(CX + bar.c * rEnd + bar.s * t1, CY + bar.s * rEnd - bar.c * t1);
          ctx.lineTo(CX + bar.c * rStart + bar.s * t0, CY + bar.s * rStart - bar.c * t0);
          ctx.closePath();
        }
        ctx.fillStyle = c.ringTipCss[ring.kind];
        ctx.fill();

        // Peak dots hovering just past the current bar.
        ctx.beginPath();
        var anyPeak = false;
        for (b = 0; b < bars.length; b++) {
          bar = bars[b];
          var pv = clamp01(sampleCircular(peak, n, bar.u));
          if (pv <= 0.05) continue;
          var pr = baseR + ring.minLen + pv * ring.maxLen + 6.5;
          var px = CX + bar.c * pr;
          var py = CY + bar.s * pr;
          ctx.moveTo(px + 2.1, py);
          ctx.arc(px, py, 2.1, 0, TAU);
          anyPeak = true;
        }
        if (anyPeak) {
          ctx.fillStyle = c.peakCss;
          ctx.fill();
        }
      }
    }

    function drawTower(tw, height, peak, alphaMul, showPeak) {
      var c = towerColors;
      var x = tw.x;
      var w = tw.w;
      var y0 = HZ - height;
      var col = tw.kind === 0 ? c.accent : c.accent2;
      var col2 = tw.kind === 0 ? c.accent2 : c.accent;
      var colCss = tw.kind === 0 ? c.accentCss : c.accent2Css;
      var bevel = Math.min(9, w * 0.24, height * 0.4);

      ctx.globalAlpha = alphaMul;

      // Body: lighter glassy top → saturated middle → darker base.
      var body = ctx.createLinearGradient(0, y0, 0, HZ);
      body.addColorStop(0, cssRgb(mixRgb(col, WHITE, 0.52)));
      body.addColorStop(0.24, colCss);
      body.addColorStop(1, cssRgb(mixRgb(col, c.bg, 0.44)));
      ctx.fillStyle = body;
      ctx.fillRect(x, y0 + bevel, w, height - bevel);

      // Beveled crystal cap.
      ctx.fillStyle = rgba(mixRgb(col, WHITE, 0.74), 0.92);
      ctx.beginPath();
      ctx.moveTo(x, y0 + bevel);
      ctx.lineTo(x + bevel, y0);
      ctx.lineTo(x + w, y0);
      ctx.lineTo(x + w - bevel, y0 + bevel);
      ctx.closePath();
      ctx.fill();

      // Left highlight facet.
      ctx.fillStyle = rgba(WHITE, 0.16);
      ctx.beginPath();
      ctx.moveTo(x, y0 + bevel);
      ctx.lineTo(x + w * 0.26, y0 + bevel);
      ctx.lineTo(x + w * 0.26, HZ);
      ctx.lineTo(x, HZ);
      ctx.closePath();
      ctx.fill();

      // Right face picks up the complementary theme colour.
      ctx.fillStyle = rgba(col2, 0.34);
      ctx.fillRect(x + w * 0.7, y0 + bevel, w * 0.3, height - bevel);
      ctx.fillStyle = rgba(BLACK, 0.22);
      ctx.fillRect(x + w * 0.86, y0 + bevel, w * 0.14, height - bevel);

      // Specular streak running down the glass.
      var spec = ctx.createLinearGradient(0, y0 + bevel, 0, HZ);
      spec.addColorStop(0, rgba(WHITE, 0.55));
      spec.addColorStop(0.55, rgba(WHITE, 0.12));
      spec.addColorStop(1, rgba(WHITE, 0));
      ctx.fillStyle = spec;
      ctx.fillRect(x + w * 0.34, y0 + bevel, Math.max(2, w * 0.085), height - bevel);

      // Crisp crystal outline.
      ctx.strokeStyle = rgba(mixRgb(col, WHITE, 0.55), 0.62);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y0 + bevel);
      ctx.lineTo(x + bevel, y0);
      ctx.lineTo(x + w, y0);
      ctx.lineTo(x + w, HZ);
      ctx.lineTo(x, HZ);
      ctx.closePath();
      ctx.stroke();

      ctx.globalAlpha = 1;

      // Peak cap hovering at the band's peak height.
      if (showPeak) {
        var pv = clamp01((peak && peak[tw.band]) || 0);
        if (pv > 0.045) {
          var py = HZ - (tw.minH + pv * tw.maxH) - 8;
          ctx.fillStyle = rgba(col, 0.3);
          ctx.fillRect(x - 3, py - 3, w + 6, 8);
          ctx.fillStyle = c.peakCss;
          ctx.fillRect(x, py - 1.5, w, 3);
        }
      }
    }

    var towerColors = null;

    function render(frame, timeSec, opts) {
      var data = (frame && frame.data) || [];
      var peak = (frame && frame.peak) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var showScope = scopeVisible(opts);
      var n = Math.min(BANDS, data.length || BANDS);
      var t = timeSec || 0;
      var i;

      var c = getColors();
      towerColors = c;
      var accent = c.accent;
      var accent2 = c.accent2;

      stage.begin();

      // --- backdrop + soft central aura
      ctx.fillStyle = c.bgCss;
      ctx.fillRect(0, 0, W, H);

      var aura = ctx.createRadialGradient(CX, CY, 24, CX, CY, 360);
      aura.addColorStop(0, rgba(accent, (0.06 + bass * 0.1).toFixed(3)));
      aura.addColorStop(0.55, rgba(accent2, (0.03 + mid * 0.055).toFixed(3)));
      aura.addColorStop(1, rgba(c.bg, 0));
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, HZ);

      // --- dashed orbit rings drifting behind the spectrum
      for (i = 0; i < ORBITS.length; i++) {
        var orb = ORBITS[i];
        var orbRgb = orb.kind === 0 ? accent : accent2;
        ctx.save();
        ctx.translate(CX, CY);
        ctx.rotate(((t * orb.cycles) / LOOP) * TAU);
        ctx.translate(-CX, -CY);
        ctx.beginPath();
        ctx.arc(CX, CY, orb.radius, 0, TAU);
        ctx.setLineDash(orb.dash);
        ctx.lineWidth = orb.lineWidth;
        ctx.strokeStyle = rgba(orbRgb, orb.alpha.toFixed(3));
        ctx.stroke();
        ctx.restore();
      }
      ctx.setLineDash([]);

      // --- concentric spectrum rings
      drawRings(c, data, peak, n, bass);

      // --- core void: dark disc, circular oscilloscope, bass-pulsing heart
      var core = ctx.createRadialGradient(CX, CY, 4, CX, CY, CORE_R);
      core.addColorStop(0, c.coreTopCss);
      core.addColorStop(1, c.bgCss);
      ctx.beginPath();
      ctx.arc(CX, CY, CORE_R, 0, TAU);
      ctx.fillStyle = core;
      ctx.fill();

      ctx.lineWidth = 1.6;
      ctx.strokeStyle = rgba(accent2, (0.22 + mid * 0.3).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, CORE_R, 0, TAU);
      ctx.stroke();

      if (showScope && wave.length) {
        ctx.beginPath();
        for (i = 0; i < wave.length; i++) {
          var wAng = -Math.PI / 2 + (i / wave.length) * TAU;
          var wRad = 50 + clampWave(wave[i] || 0) * (7 + bass * 4);
          var wx = CX + Math.cos(wAng) * wRad;
          var wy = CY + Math.sin(wAng) * wRad;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.closePath();
        ctx.lineWidth = 7;
        ctx.strokeStyle = rgba(accent2, 0.16);
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = c.accent2Css;
        ctx.stroke();
      }

      var heartR = 16 + bass * 14;
      var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, heartR + 12);
      heart.addColorStop(0, rgba(mixRgb(accent, WHITE, 0.55), (0.35 + bass * 0.4).toFixed(3)));
      heart.addColorStop(0.5, rgba(accent, (0.14 + bass * 0.24).toFixed(3)));
      heart.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = heart;
      ctx.beginPath();
      ctx.arc(CX, CY, heartR + 12, 0, TAU);
      ctx.fill();

      // --- floor base
      var floor = ctx.createLinearGradient(0, HZ, 0, H);
      floor.addColorStop(0, c.floorTopCss);
      floor.addColorStop(1, c.bgCss);
      ctx.fillStyle = floor;
      ctx.fillRect(0, HZ, W, FLOOR);

      // Tower heights from their home bands (computed once for reflections + towers).
      for (i = 0; i < towers.length; i++) {
        var tw = towers[i];
        towerHeights[i] = tw.minH + clamp01(data[tw.band] || 0) * tw.maxH;
      }

      // --- mirrored crystal reflections on the floor
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, HZ, W, FLOOR);
      ctx.clip();
      ctx.translate(0, HZ * 2);
      ctx.scale(1, -1);
      for (i = 0; i < towers.length; i++) {
        drawTower(towers[i], towerHeights[i], peak, 0.28, false);
      }
      ctx.restore();

      // depth fade over the reflections
      var fade = ctx.createLinearGradient(0, HZ, 0, H);
      fade.addColorStop(0, c.bgFade25);
      fade.addColorStop(1, c.bgFade82);
      ctx.fillStyle = fade;
      ctx.fillRect(0, HZ, W, FLOOR);

      // --- perspective grid floor (left accent → right accent2)
      var gridA = 0.26 + high * 0.26;
      var gridGrad = ctx.createLinearGradient(0, 0, W, 0);
      gridGrad.addColorStop(0, rgba(accent, gridA.toFixed(3)));
      gridGrad.addColorStop(0.5, rgba(mixRgb(accent, accent2, 0.5), gridA.toFixed(3)));
      gridGrad.addColorStop(1, rgba(accent2, gridA.toFixed(3)));

      ctx.beginPath();
      for (i = 1; i <= 5; i++) {
        var gy = HZ + FLOOR * Math.pow(i / 5.4, 2.05);
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      for (i = -5; i <= 5; i++) {
        var bx = CX + i * 172;
        ctx.moveTo(CX, HZ);
        ctx.lineTo(bx, H);
      }
      ctx.lineWidth = 5;
      ctx.strokeStyle = gridGrad;
      ctx.globalAlpha = 0.18;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // --- horizon neon line (gradient across the two accents, bass-pulsed)
      var hline = ctx.createLinearGradient(0, 0, W, 0);
      hline.addColorStop(0, rgba(accent, 0));
      hline.addColorStop(0.16, rgba(accent, 0.72));
      hline.addColorStop(0.5, rgba(c.hotWhite, (0.82 + bass * 0.16).toFixed(3)));
      hline.addColorStop(0.84, rgba(accent2, 0.72));
      hline.addColorStop(1, rgba(accent2, 0));
      ctx.strokeStyle = hline;
      ctx.lineWidth = 8;
      ctx.globalAlpha = 0.2 + bass * 0.24;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();

      // --- crystal prism towers sitting on the horizon
      for (i = 0; i < towers.length; i++) {
        drawTower(towers[i], towerHeights[i], peak, 1, true);
      }
    }

    return { render: render };
  }

  M.define({ id: "prism", label: "PRISM RINGS", create: createPrism });
})();
