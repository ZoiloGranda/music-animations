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
 *   - `create(canvas)` → returns { render(frame, timeSec), destroy?() }
 *       frame = { data[28], peak[28], wave[64], bass, mid, high } (all 0..1, wave −0.9..0.9)
 *       timeSec = current timeline time (0..16, loops)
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

  // lime → yellow → orange → coral, matching the composition's bar gradient
  var STOPS = [
    [198, 255, 61],
    [236, 255, 80],
    [255, 210, 63],
    [255, 138, 61],
    [255, 74, 58],
  ];

  function paletteColor(t) {
    var x = clamp01(t) * (STOPS.length - 1);
    var i = Math.min(STOPS.length - 2, Math.floor(x));
    var k = x - i;
    var a = STOPS[i];
    var b = STOPS[i + 1];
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
    var SEG_COLORS = [];
    for (var j = 0; j < SEGS; j++) SEG_COLORS.push(paletteColor(j / (SEGS - 1)));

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

    function render(frame, timeSec) {
      var data = (frame && frame.data) || [];
      var peak = (frame && frame.peak) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var n = Math.min(N, data.length || N);
      var litCount = [];
      var i;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, CH);
      // uniform contain-fit of the 1200×724 design into the actual bitmap, centred
      var fit = Math.min(W / 1200, CH / H);
      ctx.setTransform(fit, 0, 0, fit, (W - 1200 * fit) / 2, (CH - H * fit) / 2);
      ctx.lineCap = "round";

      // Halo — bass warms the centre, highs tint the rim
      var halo = ctx.createRadialGradient(CX, CY, R0 * 0.35, CX, CY, 360);
      halo.addColorStop(0, "rgba(198,255,61," + (0.05 + bass * 0.12).toFixed(3) + ")");
      halo.addColorStop(0.55, "rgba(90,185,255," + (0.03 + high * 0.07).toFixed(3) + ")");
      halo.addColorStop(1, "rgba(5,7,12,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, W, H);

      // Guide rings
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(198,255,61,0.10)";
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
      ctx.strokeStyle = "rgba(198,255,61," + (0.08 + bass * 0.22).toFixed(3) + ")";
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
        ctx.strokeStyle = "rgba(150,170,205,0.10)";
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
          ctx.strokeStyle = SEG_COLORS[j];
          ctx.stroke();
        }
      }

      // Peak caps: soft lime underglow + bright white caps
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
        ctx.strokeStyle = "rgba(198,255,61,0.22)";
        ctx.stroke();
        ctx.lineWidth = SEG_W;
        ctx.strokeStyle = "#f3ffdc";
        ctx.stroke();
      }

      // Core: dark disc + oscilloscope ring + bass-pulsing centre
      var coreR = 86;
      var core = ctx.createRadialGradient(CX, CY, 4, CX, CY, coreR);
      core.addColorStop(0, "#111a26");
      core.addColorStop(1, "#05080e");
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.fillStyle = core;
      ctx.fill();

      // mid drives the core rim, high adds a thin sky ring outside it
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "rgba(198,255,61," + (0.22 + mid * 0.5).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(CX, CY, coreR, 0, TAU);
      ctx.stroke();

      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(90,185,255," + (0.10 + high * 0.42).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(CX, CY, coreR + 7 + high * 6, 0, TAU);
      ctx.stroke();

      // Oscilloscope ring
      var wn = wave.length || BANDS;
      if (wn) {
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
        ctx.strokeStyle = "rgba(198,255,61,0.13)";
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "#c6ff3d";
        ctx.stroke();
      }

      // Bass-pulsing heart
      var pulse = 10 + bass * 15;
      var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, pulse + 14);
      heart.addColorStop(0, "rgba(238,255,190," + (0.55 + bass * 0.45).toFixed(3) + ")");
      heart.addColorStop(0.45, "rgba(198,255,61," + (0.28 + bass * 0.42).toFixed(3) + ")");
      heart.addColorStop(1, "rgba(198,255,61,0)");
      ctx.beginPath();
      ctx.arc(CX, CY, pulse + 14, 0, TAU);
      ctx.fillStyle = heart;
      ctx.fill();
    }

    return { render: render };
  }

  window.__AMP_MODES__ = {
    list: [
      { id: "spectrum", label: "SPECTRUM BARS", create: null },
      { id: "radial", label: "RADIAL BLOOM", create: createRadial },
    ],
  };
})();
