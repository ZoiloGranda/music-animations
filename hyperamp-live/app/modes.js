/* HyperAmp Live — live-only animation modes.
 *
 * Injected into live/index.html by scripts/sync-live.mjs (never loaded by the offline
 * HyperFrames renderer, which keeps the composition deterministic). The first mode is the
 * composition's own DOM visualizer (the 28-band bars driven by the GSAP timeline); every
 * extra mode registers here and renders on a 2D canvas placed over the analyzer panel.
 *
 * Mode contract:
 *   { id, label, create? }
 *   - no `create`  → the default composition DOM is shown (spectrum bars)
 *   - `create(canvas)` → returns { render(frame, timeSec, opts), destroy?() }
 *       frame = { data[28], peak[28], wave[64], bass, mid, high } (all 0..1, wave −0.9..0.9)
 *       timeSec = current timeline time (0..16, loops)
 *       opts.scope = false hides the oscilloscope waveform (WAVEFORM button / W key)
 *
 * To add a mode: write a create() factory below and append `{ id, label, create }` to the
 * list returned at the bottom. The mode button and the M / 1..9 shortcuts pick it up
 * automatically.
 */
(function () {
  "use strict";

  var TAU = Math.PI * 2;

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function scopeVisible(opts) {
    return !opts || opts.scope !== false;
  }

  // Theme palette (app/themes.js). Modes read the current theme every frame, so the
  // theme selector recolors running canvas animations immediately.
  var FALLBACK = {
    accent: [198, 255, 61],
    accent2: [90, 185, 255],
    accent3: [255, 122, 92],
    bg: [5, 7, 12],
    panel: [5, 7, 11],
    border: [44, 52, 72],
    ink: [238, 241, 246],
    muted: [124, 134, 156],
    bar: [
      [255, 59, 59],
      [255, 106, 44],
      [255, 210, 63],
      [198, 255, 61],
      [47, 224, 106],
    ],
    seg: [
      [198, 255, 61],
      [236, 255, 80],
      [255, 210, 63],
      [255, 138, 61],
      [255, 74, 58],
    ],
    peak: [243, 255, 220],
  };

  function currentCanvas() {
    var api = window.__AMP_THEMES__;
    var th = api && typeof api.current === "function" ? api.current() : null;
    return (th && th.canvas) || FALLBACK;
  }

  function mixRgb(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  function cssRgb(rgb) {
    return "rgb(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + ")";
  }

  function rgba(rgb, a) {
    return (
      "rgba(" +
      Math.round(rgb[0]) + "," +
      Math.round(rgb[1]) + "," +
      Math.round(rgb[2]) + "," +
      a +
      ")"
    );
  }

  // Five-stop palette sampled across [0..1] (inner→outer segments, sun stripes, etc.)
  function paletteColor(t, stops) {
    var x = clamp01(t) * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(x));
    var k = x - i;
    var a = stops[i];
    var b = stops[i + 1];
    return (
      "rgb(" +
      Math.round(a[0] + (b[0] - a[0]) * k) +
      "," +
      Math.round(a[1] + (b[1] - a[1]) * k) +
      "," +
      Math.round(a[2] + (b[2] - a[2]) * k) +
      ")"
    );
  }

  // ------------------------------------------------------------------ RADIAL BLOOM
  // 28 segmented spokes radiate from a pulsing core: bass swells the inner halo, the raw
  // oscilloscope wave wraps around the core as a ring, peaks stay capped in white.
  function createRadial(canvas) {
    var W = 1200; // design space (matches the old analyzer-panel aspect)
    var H = 724;
    var CX = W / 2;
    var CY = H / 2;

    // Match the canvas bitmap to the panel's actual aspect so circles stay circular
    // (the full-bleed live layout makes the analyzer panel taller than the 1200×724 design).
    var cssW = canvas.clientWidth || 1200;
    var cssH = canvas.clientHeight || 724;
    var CH = Math.max(360, Math.round(W * cssH / cssW));
    canvas.width = W;
    canvas.height = CH;
    var N = 28;
    var SEGS = 16;
    var R0 = 122;
    var LEN = 218;
    var STEP = LEN / SEGS;
    var SEG_LEN = STEP - 4.2;
    var SEG_W = 9.6;
    var BANDS = 64;

    canvas.width = W;
    canvas.height = CH;
    var ctx = canvas.getContext("2d");

    // Precompute spoke coordinates: spokes[b][j] = [x1, y1, x2, y2]
    var spokes = [];
    var units = [];
    for (var b = 0; b < N; b++) {
      var ang = -Math.PI / 2 + (b / N) * TAU;
      var c = Math.cos(ang);
      var s = Math.sin(ang);
      units.push([c, s]);
      var list = [];
      for (var j = 0; j < SEGS; j++) {
        var r1 = R0 + j * STEP + 2.1;
        var r2 = r1 + SEG_LEN;
        list.push([CX + c * r1, CY + s * r1, CX + c * r2, CY + s * r2]);
      }
      spokes.push(list);
    }
    // Precompute wave-ring direction vectors
    var waveDirs = [];
    for (var w = 0; w < BANDS; w++) {
      var wa = -Math.PI / 2 + (w / BANDS) * TAU;
      waveDirs.push([Math.cos(wa), Math.sin(wa)]);
    }

    function strokeSpoke(x1, y1, x2, y2) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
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
      var litCount = [];
      var i;

      // Read the live theme each frame (cheap; makes theme switches instant).
      var th = currentCanvas();
      var accent = th.accent;
      var accent2 = th.accent2;
      var peakColor = th.peak;
      var coreTop = mixRgb(th.panel, th.border, 0.3);
      var heartHot = mixRgb(accent, [255, 255, 255], 0.72);
      var unlitColor = mixRgb(th.muted, [255, 255, 255], 0.25);
      var segColors = [];
      for (var sj = 0; sj < SEGS; sj++) segColors.push(paletteColor(sj / (SEGS - 1), th.seg));

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      // uniform contain-fit of the 1200×724 design into the actual bitmap, centred
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);
      ctx.lineCap = "round";

      // Halo — bass warms the centre, highs tint the rim
      var halo = ctx.createRadialGradient(CX, CY, R0 * 0.35, CX, CY, 360);
      halo.addColorStop(0, rgba(accent, (0.05 + bass * 0.12).toFixed(3)));
      halo.addColorStop(0.55, rgba(accent2, (0.03 + high * 0.07).toFixed(3)));
      halo.addColorStop(1, rgba(th.bg, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      // Guide rings
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent, 0.1);
      for (i = 0; i < 3; i++) {
        var gr = R0 - 10 + i * ((LEN + 22) / 2);
        ctx.beginPath();
        ctx.arc(CX, CY, gr, 0, TAU);
        ctx.stroke();
      }

      // Bass pulse ring around the spokes
      ctx.beginPath();
      ctx.arc(CX, CY, R0 - 12 + bass * 22, 0, TAU);
      ctx.lineWidth = 11;
      ctx.strokeStyle = rgba(accent, (0.08 + bass * 0.22).toFixed(3));
      ctx.stroke();

      // Unlit LED segments
      var anyUnlit = false;
      ctx.beginPath();
      for (var b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        var lit = Math.round(v * SEGS);
        litCount.push(lit);
        for (var j = lit; j < SEGS; j++) {
          var sp = spokes[b][j];
          strokeSpoke(sp[0], sp[1], sp[2], sp[3]);
          anyUnlit = true;
        }
      }
      if (anyUnlit) {
        ctx.lineWidth = SEG_W;
        ctx.strokeStyle = rgba(unlitColor, 0.1);
        ctx.stroke();
      }

      // Lit segments, batched by radius so every ring of LEDs shares one colour
      ctx.lineWidth = SEG_W;
      for (var j = 0; j < SEGS; j++) {
        ctx.beginPath();
        var drew = false;
        for (b = 0; b < n; b++) {
          if (j < litCount[b]) {
            sp = spokes[b][j];
            strokeSpoke(sp[0], sp[1], sp[2], sp[3]);
            drew = true;
          }
        }
        if (drew) {
          ctx.strokeStyle = segColors[j];
          ctx.stroke();
        }
      }

      // Peak caps: soft accent underglow + bright themed caps
      ctx.beginPath();
      var anyPeak = false;
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          var pr = R0 + p * LEN + 11;
          var u = units[b];
          strokeSpoke(CX + u[0] * pr, CY + u[1] * pr, CX + u[0] * (pr + 0.01), CY + u[1] * (pr + 0.01));
          anyPeak = true;
        }
      }
      if (anyPeak) {
        ctx.lineWidth = 17;
        ctx.strokeStyle = rgba(accent, 0.22);
        ctx.stroke();
        ctx.lineWidth = SEG_W;
        ctx.strokeStyle = cssRgb(peakColor);
        ctx.stroke();
      }

      // Core: dark disc + oscilloscope ring + bass-pulsing centre
      var coreR = 86;
      var core = ctx.createRadialGradient(CX, CY, 4, CX, CY, coreR);
      core.addColorStop(0, cssRgb(coreTop));
      core.addColorStop(1, cssRgb(th.bg));
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.fillStyle = core;
      ctx.fill();

      // mid drives the core rim, high adds a thin secondary ring outside it
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = rgba(accent, (0.22 + mid * 0.5).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.stroke();

      ctx.lineWidth = 2;
      ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.42).toFixed(3));
      ctx.beginPath();
      ctx.arc(CX, CY, coreR + 7 + high * 6, 0, TAU);
      ctx.stroke();

      // Oscilloscope ring (hidden when the waveform toggle is off)
      var wn = wave.length || BANDS;
      if (showScope && wn) {
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wv = Math.max(-1, Math.min(1, wave[i] || 0));
          var wr = 55 + wv * 16;
          var wd = waveDirs[i % BANDS];
          var wx = CX + wd[0] * wr;
          var wy = CY + wd[1] * wr;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.closePath();
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(accent, 0.13);
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = cssRgb(accent);
        ctx.stroke();
      }

      // Bass-pulsing heart
      var pulse = 10 + bass * 15;
      var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, pulse + 14);
      heart.addColorStop(0, rgba(heartHot, (0.55 + bass * 0.45).toFixed(3)));
      heart.addColorStop(0.45, rgba(accent, (0.28 + bass * 0.42).toFixed(3)));
      heart.addColorStop(1, rgba(accent, 0));
      ctx.beginPath();
      ctx.arc(CX, CY, pulse + 14, 0, TAU);
      ctx.fillStyle = heart;
      ctx.fill();
    }

    return { render: render };
  }

  // ------------------------------------------------------------------ NEON HORIZON
  // A synthwave skyline: 28 gradient bars rise from the horizon like a city, reflect in a
  // perspective grid floor, the bass swells a striped half-sun, and the oscilloscope wave
  // ripples along the horizon line.
  function createHorizon(canvas) {
    var W = 1200;
    var H = 724;
    var CX = W / 2;
    var HZ = 398; // horizon
    var FLOOR = H - HZ;
    var N = 28;
    var BAR_SPAN = 1084;
    var BAR_X0 = (W - BAR_SPAN) / 2;
    var MAX_H = 214;

    var cssW = canvas.clientWidth || 1200;
    var cssH = canvas.clientHeight || 724;
    var CH = Math.max(360, Math.round(W * cssH / cssW));
    canvas.width = W;
    canvas.height = CH;
    var ctx = canvas.getContext("2d");

    // deterministic star field (seeded LCG, no Math.random in the live loop)
    var stars = [];
    var seed = 0x5eed1337;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (var s = 0; s < 64; s++) {
      stars.push({
        x: rnd() * W,
        y: 18 + rnd() * (HZ - 120),
        size: rnd() < 0.72 ? 2 : 3,
        phase: rnd() * TAU,
        speed: 0.6 + rnd() * 1.6,
        warm: rnd() < 0.28,
      });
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

      // Read the live theme each frame so switching re-colors the skyline immediately.
      var th = currentCanvas();
      var accent = th.accent;
      var accent2 = th.accent2;
      var barStops = th.bar;
      var segStops = th.seg;
      var glowHot = barStops[1];
      var glowMid = barStops[2];
      var coolStar = mixRgb(accent2, [255, 255, 255], 0.55);
      var warmStar = mixRgb(barStops[2], [255, 255, 255], 0.45);
      var sunGlowColor = mixRgb(barStops[2], [255, 255, 255], 0.25);
      var skyTop = th.bg;
      var skyMid = mixRgb(th.panel, th.winBg, 0.5);
      var skyLow = mixRgb(mixRgb(th.panel, th.border, 0.45), th.winBg, 0.3);
      var floorTop = mixRgb(th.panel, th.border, 0.35);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);

      // --- sky
      var sky = ctx.createLinearGradient(0, 0, 0, HZ);
      sky.addColorStop(0, cssRgb(skyTop));
      sky.addColorStop(0.55, cssRgb(skyMid));
      sky.addColorStop(1, cssRgb(skyLow));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, HZ);

      // warm horizon glow (bass-reactive)
      var glow = ctx.createRadialGradient(CX, HZ, 10, CX, HZ, 470);
      glow.addColorStop(0, rgba(glowHot, (0.24 + bass * 0.24).toFixed(3)));
      glow.addColorStop(0.42, rgba(glowMid, (0.09 + mid * 0.1).toFixed(3)));
      glow.addColorStop(1, rgba(accent2, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, HZ);

      // stars
      for (i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = 0.22 + 0.78 * Math.abs(Math.sin(t * st.speed * 0.55 + st.phase));
        ctx.globalAlpha = clamp01(0.2 + tw * (0.35 + high * 0.55));
        ctx.fillStyle = st.warm ? cssRgb(warmStar) : cssRgb(coolStar);
        ctx.fillRect(st.x, st.y, st.size, st.size);
      }
      ctx.globalAlpha = 1;

      // --- striped half-sun sitting on the horizon (bass swells its radius)
      var sunR = 132 + bass * 26;
      var sunGlow = ctx.createRadialGradient(CX, HZ, sunR * 0.25, CX, HZ, sunR * 2.1);
      sunGlow.addColorStop(0, rgba(sunGlowColor, (0.24 + bass * 0.2).toFixed(3)));
      sunGlow.addColorStop(1, rgba(glowHot, 0));
      ctx.fillStyle = sunGlow;
      ctx.fillRect(CX - sunR * 2.2, HZ - sunR * 2.2, sunR * 4.4, sunR * 2.2);

      var sunTop = HZ - sunR;
      var gapStart = HZ - sunR * 0.56;
      for (var sy = sunTop; sy < HZ; sy += 4.5) {
        if (sy > gapStart && Math.floor((sy - gapStart) / 7.5) % 2 === 1) continue;
        var up = HZ - sy;
        var half = Math.sqrt(Math.max(0, sunR * sunR - up * up));
        var frac = (sy - sunTop) / sunR;
        ctx.fillStyle = paletteColor(0.46 + 0.54 * frac, segStops);
        ctx.fillRect(CX - half, sy, half * 2, 3.8);
      }

      // --- skyline bars rising from the horizon
      var slot = BAR_SPAN / N;
      var barW = slot * 0.6;
      var barGrad = ctx.createLinearGradient(0, HZ - MAX_H - 6, 0, HZ);
      barGrad.addColorStop(0, cssRgb(barStops[0]));
      barGrad.addColorStop(0.28, cssRgb(barStops[1]));
      barGrad.addColorStop(0.55, cssRgb(barStops[2]));
      barGrad.addColorStop(0.8, cssRgb(barStops[3]));
      barGrad.addColorStop(1, cssRgb(barStops[4]));
      ctx.fillStyle = barGrad;
      var heights = [];
      for (var b = 0; b < n; b++) {
        var h = 12 + clamp01(data[b] || 0) * MAX_H;
        heights.push(h);
        var x0 = BAR_X0 + b * slot + (slot - barW) / 2;
        ctx.fillRect(x0, HZ - h, barW, h);
      }

      // peak caps: accent underglow + bright themed cap
      ctx.fillStyle = rgba(accent, 0.3);
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          var cy = HZ - (p * MAX_H + 14);
          var cx0 = BAR_X0 + b * slot + (slot - barW) / 2;
          ctx.fillRect(cx0 - 3, cy - 4, barW + 6, 14);
        }
      }
      for (b = 0; b < n; b++) {
        var pv = clamp01((peak && peak[b]) || 0);
        if (pv > 0.035) {
          var cy2 = HZ - (pv * MAX_H + 14);
          var cx2 = BAR_X0 + b * slot + (slot - barW) / 2;
          ctx.fillStyle = cssRgb(th.peak);
          ctx.fillRect(cx2, cy2, barW, 5);
        }
      }

      // --- floor base + mirrored bar reflections
      var floor = ctx.createLinearGradient(0, HZ, 0, H);
      floor.addColorStop(0, cssRgb(floorTop));
      floor.addColorStop(1, cssRgb(th.bg));
      ctx.fillStyle = floor;
      ctx.fillRect(0, HZ, W, FLOOR);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, HZ, W, FLOOR);
      ctx.clip();
      ctx.translate(0, HZ * 2);
      ctx.scale(1, -1);
      ctx.globalAlpha = 0.27 + bass * 0.1;
      ctx.fillStyle = barGrad;
      for (b = 0; b < n; b++) {
        var xr = BAR_X0 + b * slot + (slot - barW) / 2;
        ctx.fillRect(xr, HZ - heights[b] * 0.75, barW, heights[b] * 0.75);
      }
      ctx.restore();

      // depth fade over the reflections
      var fade = ctx.createLinearGradient(0, HZ, 0, H);
      fade.addColorStop(0, rgba(th.bg, 0));
      fade.addColorStop(1, rgba(th.bg, 0.88));
      ctx.fillStyle = fade;
      ctx.fillRect(0, HZ, W, FLOOR);

      // --- perspective grid floor
      var gridA = 0.13 + high * 0.3;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = rgba(accent2, gridA.toFixed(3));
      ctx.beginPath();
      for (i = 1; i <= 7; i++) {
        var gy = HZ + FLOOR * Math.pow(i / 7, 2.05);
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      for (var k = -8; k <= 8; k++) {
        var bx = CX + k * 185;
        ctx.moveTo(CX, HZ);
        ctx.lineTo(bx, H);
      }
      ctx.stroke();

      // --- neon horizon line (pulses with bass)
      var hline = ctx.createLinearGradient(0, 0, W, 0);
      hline.addColorStop(0, rgba(accent, 0));
      hline.addColorStop(0.5, rgba(accent, (0.55 + bass * 0.4).toFixed(3)));
      hline.addColorStop(1, rgba(accent, 0));
      ctx.strokeStyle = hline;
      ctx.lineWidth = 9;
      ctx.globalAlpha = 0.2 + bass * 0.25;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, HZ);
      ctx.lineTo(W, HZ);
      ctx.stroke();

      // --- oscilloscope wave rippling along the horizon (hidden when toggled off)
      var wn = wave.length || 64;
      if (showScope && wn) {
        var amp = 13 + bass * 14;
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wv = Math.max(-1, Math.min(1, wave[i] || 0));
          var wx = 24 + (i / (wn - 1)) * (W - 48);
          var wy = HZ + wv * amp;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(accent, 0.14);
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = cssRgb(accent);
        ctx.stroke();
      }
    }

    return { render: render };
  }

  // ------------------------------------------------------------------ WAVE FIELD
  // Luminous oscilloscope ribbons instead of bars: the 64-sample wave sweeps across the
  // panel once per ribbon, each ribbon's amplitude driven by the average energy of its
  // frequency slice (high bands on top → bass at the bottom) and colored across the
  // active theme palette.
  function createWaves(canvas) {
    var W = 1200;
    var H = 724;

    var cssW = canvas.clientWidth || 1200;
    var cssH = canvas.clientHeight || 724;
    var CH = Math.max(360, Math.round(W * cssH / cssW));
    canvas.width = W;
    canvas.height = CH;
    var ctx = canvas.getContext("2d");

    var RIBBONS = 6;
    var SAMPLES = 96;
    var PAD_X = 54;
    var TOP_Y = H * 0.22;
    var BOTTOM_Y = H * 0.8;
    var SPACING = (BOTTOM_Y - TOP_Y) / (RIBBONS - 1);

    function waveAt(wave, u) {
      var n = wave.length || 0;
      if (!n) return 0;
      if (n === 1) return Math.max(-1, Math.min(1, wave[0] || 0));
      var x = u * (n - 1);
      var i0 = Math.floor(x);
      var i1 = Math.min(n - 1, i0 + 1);
      var k = x - i0;
      return Math.max(-1, Math.min(1, (wave[i0] || 0) * (1 - k) + (wave[i1] || 0) * k));
    }

    function sliceEnergy(data, r) {
      var n = data.length || 0;
      if (!n) return 0;
      // r = 0 is the top ribbon (highest frequency slice), bottom ribbon = bass
      var frac = r / (RIBBONS - 1);
      var center = Math.round((1 - frac) * (n - 1));
      var sum = 0;
      var count = 0;
      for (var d = -2; d <= 2; d++) {
        var idx = center + d;
        if (idx >= 0 && idx < n) {
          sum += clamp01(data[idx] || 0);
          count++;
        }
      }
      return count ? sum / count : 0;
    }

    function colorAt(t, stops) {
      var x = clamp01(t) * (stops.length - 1);
      var i = Math.min(stops.length - 2, Math.floor(x));
      var k = x - i;
      var a = stops[i];
      var b = stops[i + 1];
      return [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
      ];
    }

    function traceRibbon(baseY, amp, r, energy, t, wave, phase) {
      ctx.beginPath();
      var prevX = 0;
      var prevY = 0;
      for (var i = 0; i <= SAMPLES; i++) {
        var u = i / SAMPLES;
        var edge = Math.pow(Math.sin(Math.PI * u), 0.6);
        var wv = waveAt(wave, u);
        // A per-ribbon travelling harmonic keeps the stacked traces from looking identical;
        // kept slow and low-amplitude so calm music stays calm.
        var harmonic =
          Math.sin(u * Math.PI * (1.8 + r * 0.37) + t * (0.4 + r * 0.08) + phase);
        var ripple =
          Math.sin(u * Math.PI * (2.2 + r * 0.18) + t * (0.65 + r * 0.06) + phase) *
          (0.5 + energy * 2.2);
        var drift = Math.sin(t * (0.35 + r * 0.045) + r * 0.85) * (0.7 + energy * 1.8);
        var x = PAD_X + u * (W - PAD_X * 2);
        var y = baseY + (wv * amp + harmonic * (2 + energy * 6) + ripple) * edge + drift;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          var mx = (prevX + x) / 2;
          var my = (prevY + y) / 2;
          ctx.quadraticCurveTo(prevX, prevY, mx, my);
        }
        prevX = x;
        prevY = y;
      }
      ctx.lineTo(prevX, prevY);
    }

    function render(frame, timeSec, opts) {
      var data = (frame && frame.data) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var showScope = scopeVisible(opts);
      var t = timeSec || 0;

      var th = currentCanvas();
      var accent = th.accent;
      var accent2 = th.accent2;
      var stops = th.seg;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // soft breathing aura behind the field
      var aura = ctx.createRadialGradient(W / 2, H * 0.48, 30, W / 2, H * 0.48, W * 0.58);
      aura.addColorStop(0, rgba(accent, (0.05 + bass * 0.07).toFixed(3)));
      aura.addColorStop(0.5, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
      aura.addColorStop(1, rgba(th.bg, 0));
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, W, H);

      // bass pulse rising from the bottom edge (no shadow filters — cheap in WebKit)
      var floorGlow = ctx.createLinearGradient(0, H * 0.58, 0, H);
      floorGlow.addColorStop(0, rgba(accent, 0));
      floorGlow.addColorStop(1, rgba(accent, (0.03 + bass * 0.08 + high * 0.02).toFixed(3)));
      ctx.fillStyle = floorGlow;
      ctx.fillRect(0, H * 0.58, W, H * 0.42);

      var r;
      // faint guide lanes
      ctx.lineWidth = 1;
      for (r = 0; r < RIBBONS; r++) {
        var laneY = TOP_Y + r * SPACING;
        var laneColor = colorAt(1 - r / (RIBBONS - 1), stops);
        ctx.strokeStyle = rgba(laneColor, 0.1);
        ctx.beginPath();
        ctx.moveTo(PAD_X, laneY);
        ctx.lineTo(W - PAD_X, laneY);
        ctx.stroke();
      }

      // luminous ribbons: soft wide underglow, medium halo, crisp themed core
      if (!showScope) return;
      for (r = 0; r < RIBBONS; r++) {
        var frac = r / (RIBBONS - 1);
        var energy = sliceEnergy(data, r);
        var baseY = TOP_Y + r * SPACING;
        var amp = 8 + energy * 34 + (r === RIBBONS - 1 ? bass * 5 : 0);
        var color = colorAt(1 - frac, stops);
        var phase = r * 0.95;

        ctx.strokeStyle = rgba(color, (0.05 + energy * 0.07).toFixed(3));
        ctx.lineWidth = 18;
        traceRibbon(baseY, amp, r, energy, t, wave, phase);
        ctx.stroke();

        ctx.strokeStyle = rgba(color, (0.15 + energy * 0.14).toFixed(3));
        ctx.lineWidth = 7;
        traceRibbon(baseY, amp, r, energy, t, wave, phase);
        ctx.stroke();

        ctx.strokeStyle = cssRgb(mixRgb(color, [255, 255, 255], 0.12));
        ctx.lineWidth = 2.1 + energy * 1.1;
        traceRibbon(baseY, amp, r, energy, t, wave, phase);
        ctx.stroke();
      }
    }

    return { render: render };
  }

  // ------------------------------------------------------------------ RAIN CASCADE
  // The spectrum falls from the ceiling: 28 segmented LED chains hang from a glowing top
  // rail and pour downward as the energy rises, bright heads mark the current depth, peak
  // caps sit below them, droplets race top→bottom along each lane, and the oscilloscope
  // ripples in a basin at the bottom where the cascade lands.
  function createCascade(canvas) {
    var W = 1200;
    var H = 724;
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

    var cssW = canvas.clientWidth || 1200;
    var cssH = canvas.clientHeight || 724;
    var CH = Math.max(360, Math.round(W * cssH / cssW));
    canvas.width = W;
    canvas.height = CH;
    var ctx = canvas.getContext("2d");

    // Precompute column geometry and deterministic droplet phases (seeded LCG).
    var colX = [];
    var dropPhase = [];
    var dropCycles = [];
    for (var c = 0; c < N; c++) {
      colX.push(BAR_X0 + c * SLOT + (SLOT - BAR_W) / 2);
    }
    var seed = 0xca5cade5;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (c = 0; c < N; c++) {
      dropPhase.push(rnd());
      // whole number of falls per 16 s timeline loop so the motion wraps seamlessly;
      // 2–4 falls per loop keeps the cascade gentle on slow music
      dropCycles.push(2 + Math.floor(rnd() * 3));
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

      // Theme is read every frame so switching recolors the cascade immediately.
      var th = currentCanvas();
      var accent = th.accent;
      var accent2 = th.accent2;
      var segStops = th.seg;
      var white = [255, 255, 255];
      var unlitColor = mixRgb(th.muted, [255, 255, 255], 0.25);
      var segColors = [];
      for (var sj = 0; sj < SEGS; sj++) {
        segColors.push(colorAtStyle(sj / (SEGS - 1), segStops));
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);

      // Light pouring in from the top edge (bass opens the curtain, highs brighten it)
      var curtain = ctx.createLinearGradient(0, 0, 0, BASIN_Y);
      curtain.addColorStop(0, rgba(accent, (0.07 + bass * 0.08 + high * 0.03).toFixed(3)));
      curtain.addColorStop(0.45, rgba(accent2, (0.025 + mid * 0.04).toFixed(3)));
      curtain.addColorStop(1, rgba(th.bg, 0));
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
      ctx.fillStyle = rgba(unlitColor, 0.075);
      ctx.beginPath();
      for (var b = 0; b < n; b++) {
        var ux = colX[b];
        for (var j = 0; j < SEGS; j++) {
          ctx.rect(ux, TOP_Y + j * STEP, BAR_W, SEG_H);
        }
      }
      ctx.fill();

      // Energy columns: level + lit segment counts
      var litCount = [];
      var litHeights = [];
      for (b = 0; b < n; b++) {
        var v = clamp01(data[b] || 0);
        var lit = Math.round(v * SEGS);
        litCount.push(lit);
        litHeights.push(lit * STEP);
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
          ctx.fillStyle = segColors[j];
          ctx.fill();
        }
      }

      // Bright leading segment at the bottom of each chain (the falling head)
      for (b = 0; b < n; b++) {
        if (!litCount[b]) continue;
        var hj = litCount[b] - 1;
        var hy = TOP_Y + hj * STEP;
        var headRgb = colorAtRgb(hj / (SEGS - 1), segStops);
        ctx.fillStyle = rgba(headRgb, 0.26);
        ctx.fillRect(colX[b] - 3, hy - 2.5, BAR_W + 6, SEG_H + 5);
        ctx.fillStyle = cssRgb(mixRgb(headRgb, white, 0.58));
        ctx.fillRect(colX[b], hy, BAR_W, SEG_H);
      }

      // Peak caps clinging below the chains: accent underglow + bright themed cap
      ctx.fillStyle = rgba(accent, 0.3);
      for (b = 0; b < n; b++) {
        var p = clamp01((peak && peak[b]) || 0);
        if (p > 0.035) {
          ctx.fillRect(colX[b] - 3, TOP_Y + p * MAX_LEN + 2, BAR_W + 6, 14);
        }
      }
      ctx.fillStyle = cssRgb(th.peak);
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
        var dropRgb = mixRgb(colorAtRgb(cyc, segStops), white, 0.55);
        ctx.fillStyle = rgba(accent, (alpha * 0.16).toFixed(3));
        ctx.fillRect(dx - 4, dy - tail, dropW + 8, tail);
        ctx.fillStyle = rgba(dropRgb, alpha.toFixed(3));
        ctx.fillRect(dx, dy - tail, dropW, tail);
        ctx.fillStyle = rgba(mixRgb(dropRgb, white, 0.5), Math.min(1, alpha * 1.25).toFixed(3));
        ctx.fillRect(dx - 1, dy - 5, dropW + 2, 6);
      }

      // Top rail + emitter nodes (the source the animation pours from)
      var rail = ctx.createLinearGradient(0, 0, W, 0);
      rail.addColorStop(0, rgba(accent, 0));
      rail.addColorStop(0.22, rgba(accent, (0.35 + bass * 0.3).toFixed(3)));
      rail.addColorStop(0.5, rgba(mixRgb(accent, white, 0.3), (0.65 + bass * 0.3).toFixed(3)));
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
        ctx.fillStyle = rgba(mixRgb(accent, white, 0.55), (0.4 + ev * 0.6).toFixed(3));
        ctx.fillRect(colX[b], railY - 3, BAR_W, 2.5);
      }

      // Basin at the bottom: guide line + oscilloscope ripples where the cascade lands
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(accent2, 0.12);
      ctx.beginPath();
      ctx.moveTo(32, BASIN_Y);
      ctx.lineTo(W - 32, BASIN_Y);
      ctx.stroke();

      var wn = wave.length || 64;
      if (showScope && wn) {
        var amp = 10 + bass * 17 + mid * 7;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wv = Math.max(-1, Math.min(1, wave[i] || 0));
          var wx = 32 + (i / (wn - 1)) * (W - 64);
          var wy = BASIN_Y + wv * amp;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.lineWidth = 10;
        ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.1).toFixed(3));
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = cssRgb(accent);
        ctx.stroke();
      }
    }

    return { render: render };
  }

  // ------------------------------------------------------------------ BOUNCING BALLS
  // 28 glossy rubber balls bounce on a lit stage floor: one per frequency band, left→right
  // from heavy bass boulders (big, slow, deep bounces) to tiny treble beads (small, quick
  // hops). Each ball's bounce height follows its band level, impact rings ripple across the
  // floor, motion trails follow fast bounces, and the oscilloscope rolls along a basin below
  // the stage (hidden when the waveform toggle is off).
  function createBounce(canvas) {
    var W = 1200;
    var H = 724;
    var N = 28;
    var PAD_X = 74;
    var SPAN = W - PAD_X * 2;
    var SLOT = SPAN / N;
    var FLOOR_Y = 606;
    var BASIN_Y = H - 58;
    var MAX_BOUNCE = 408;
    var LOOP = 16; // live timeline loop (seconds) — all periodic terms use whole cycles

    var cssW = canvas.clientWidth || 1200;
    var cssH = canvas.clientHeight || 724;
    var CH = Math.max(360, Math.round(W * cssH / cssW));
    canvas.width = W;
    canvas.height = CH;
    var ctx = canvas.getContext("2d");

    // Deterministic ball layout (seeded LCG, no Math.random in the live loop)
    var balls = [];
    var seed = 0xb0a1c3;
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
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

    function ballState(ball, energy, tt) {
      var p = (tt * ball.cycles) / LOOP + ball.phase;
      p = p - Math.floor(p);
      var arc = 4 * p * (1 - p); // parabolic bounce: 0 at the floor, 1 at the apex
      var x =
        ball.laneX +
        Math.sin(((tt * ball.swayCycles) / LOOP) * TAU + ball.swayPhase) * ball.swayAmp;
      var y = FLOOR_Y - ball.r - energy * ball.kick * MAX_BOUNCE * arc;
      return { p: p, arc: arc, x: x, y: y };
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

      // Theme is read every frame so switching recolors the balls immediately.
      var th = currentCanvas();
      var accent = th.accent;
      var accent2 = th.accent2;
      var segStops = th.seg;
      var white = [255, 255, 255];
      var ballColors = [];
      for (i = 0; i < N; i++) {
        ballColors.push(colorAtRgb(N > 1 ? i / (N - 1) : 0, segStops));
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Stage backlight rising from the floor (bass opens the stage, highs shimmer above)
      var stageGlow = ctx.createLinearGradient(0, FLOOR_Y, 0, 80);
      stageGlow.addColorStop(0, rgba(accent, (0.1 + bass * 0.13).toFixed(3)));
      stageGlow.addColorStop(0.5, rgba(accent2, (0.025 + mid * 0.035).toFixed(3)));
      stageGlow.addColorStop(1, rgba(th.bg, 0));
      ctx.fillStyle = stageGlow;
      ctx.fillRect(0, 80, W, FLOOR_Y - 80);

      var spot = ctx.createRadialGradient(W / 2, FLOOR_Y, 20, W / 2, FLOOR_Y, 540);
      spot.addColorStop(0, rgba(accent, (0.05 + bass * 0.09).toFixed(3)));
      spot.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = spot;
      ctx.fillRect(0, 80, W, FLOOR_Y - 80);

      // Stage floor surface
      var floor = ctx.createLinearGradient(0, FLOOR_Y, 0, H);
      floor.addColorStop(0, cssRgb(mixRgb(th.panel, th.border, 0.3)));
      floor.addColorStop(0.35, cssRgb(mixRgb(th.panel, th.bg, 0.55)));
      floor.addColorStop(1, cssRgb(th.bg));
      ctx.fillStyle = floor;
      ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);

      // Lit stage edge: soft accent glow + crisp fading line
      var edge = ctx.createLinearGradient(0, 0, W, 0);
      edge.addColorStop(0, rgba(accent, 0));
      edge.addColorStop(0.18, rgba(accent, (0.34 + bass * 0.24).toFixed(3)));
      edge.addColorStop(0.5, rgba(mixRgb(accent, white, 0.35), (0.7 + bass * 0.3).toFixed(3)));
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
      var states = [];
      for (var b = 0; b < n; b++) {
        states.push(ballState(balls[b], clamp01(data[b] || 0), t));
      }

      // Soft floor shadows directly under each ball (shrink/fade as it rises)
      for (b = 0; b < n; b++) {
        var en = clamp01(data[b] || 0);
        var sb = balls[b];
        var sts = states[b];
        var lift = en * sts.arc;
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
        ctx.fillStyle = rgba(mixRgb(th.bg, [0, 0, 0], 0.6), (0.42 - lift * 0.22).toFixed(3));
        ctx.fill();
      }

      // Impact ripples spreading across the floor just after each bounce (p ≈ 0)
      for (b = 0; b < n; b++) {
        var eRing = clamp01(data[b] || 0);
        var ringActive = clamp01(eRing * 4);
        if (ringActive < 0.05) continue;
        var sr = states[b];
        if (sr.p < 0.26) {
          var k = sr.p / 0.26;
          var rx = balls[b].r * (1.15 + 4.6 * k);
          ctx.beginPath();
          ctx.ellipse(sr.x, FLOOR_Y + 2, rx, rx * 0.3, 0, 0, TAU);
          ctx.lineWidth = 2.2 * (1 - k) + 0.6;
          ctx.strokeStyle = rgba(ballColors[b], ((1 - k) * ringActive * 0.5).toFixed(3));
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

      var wn = wave.length || 64;
      if (showScope && wn) {
        var amp = 10 + bass * 16 + mid * 6;
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wv = Math.max(-1, Math.min(1, wave[i] || 0));
          var wx = 44 + (i / (wn - 1)) * (W - 88);
          var wy = BASIN_Y + wv * amp;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(accent2, (0.1 + high * 0.1).toFixed(3));
        ctx.stroke();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = cssRgb(accent);
        ctx.stroke();
      }

      // Balls: motion-trail ghosts, soft halo, squashed body, rim, peak ring, highlight
      for (b = 0; b < n; b++) {
        var ball = balls[b];
        var energy = clamp01(data[b] || 0);
        var active = clamp01(energy * 4);
        var st = states[b];
        var rgbc = ballColors[b];
        var travel = Math.abs(1 - 2 * st.p) * active; // fastest near the floor, zero at apex

        if (travel > 0.08) {
          for (var tr = 1; tr <= 2; tr++) {
            var back = t - tr * 0.032;
            if (back < 0) back += LOOP;
            var ghost = ballState(ball, energy, back);
            ctx.beginPath();
            ctx.arc(ghost.x, ghost.y, ball.r * (1 - tr * 0.16), 0, TAU);
            ctx.fillStyle = rgba(rgbc, ((0.16 * travel) / tr).toFixed(3));
            ctx.fill();
          }
        }

        // Soft halo
        ctx.beginPath();
        ctx.arc(st.x, st.y, ball.r * 1.55, 0, TAU);
        ctx.fillStyle = rgba(rgbc, (0.06 + energy * 0.16).toFixed(3));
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
        ctx.fillStyle = cssRgb(mixRgb(rgbc, white, 0.05 + energy * 0.14));
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = rgba(mixRgb(rgbc, white, 0.5), 0.45);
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
          ctx.strokeStyle = rgba(th.peak, (pk * 0.55).toFixed(3));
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
        ctx.fillStyle = rgba(white, (0.42 + energy * 0.28).toFixed(3));
        ctx.fill();
      }
    }

    return { render: render };
  }

  // RGB variant of paletteColor for per-column mixing (head / droplets).
  function colorAtRgb(t, stops) {
    var x = clamp01(t) * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(x));
    var k = x - i;
    var a = stops[i];
    var b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }

  function colorAtStyle(t, stops) {
    return cssRgb(colorAtRgb(t, stops));
  }

  window.__AMP_MODES__ = {
    list: [
      { id: "spectrum", label: "SPECTRUM BARS", create: null },
      { id: "radial", label: "RADIAL BLOOM", create: createRadial },
      { id: "horizon", label: "NEON HORIZON", create: createHorizon },
      { id: "waves", label: "WAVE FIELD", create: createWaves },
      { id: "cascade", label: "RAIN CASCADE", create: createCascade },
      { id: "bounce", label: "BOUNCING BALLS", create: createBounce },
    ],
  };
})();
