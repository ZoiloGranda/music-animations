/* SMILEY RADIO
 * The Feel-Good FM poster as a live canvas mode: a butter-yellow smiley in tomato headphones
 * sings, bobs, squints and blushes with the music while a 56-bar radial spectrum, an
 * oscilloscope halo ring, cut-paper sparkles, twinkling blobs and a scrolling ticker react.
 * The floating "FEEL GOOD FM" headline, starburst badge and mini player card update every frame.
 *
 * Music mapping:
 *   - bass / kick transient: head bob + squash, halo pulse, earcup pump, sparkle pops, badge
 *     throb, ON AIR dot, GOOD lift, mouth opening, tongue, blush, blobs, progress bar
 *   - mids: head sway, smile width, gaze, cheek glow, player progress
 *   - highs: singing squint / blink, open-mouth depth, badge star kick, blob 2 shrink
 *   - 28 FFT bands + peak hold: 56 mirrored radial bars with cap beads
 *   - 64-pt waveform: circular oscilloscope ring around the halo (Waveform toggle / W key)
 *
 * Palette policy: the smiley mascot keeps its signature butter/tomato/coral colours; the stage,
 * halo, bars, caps, waveform, blobs, sparkles, headline, player card and ticker follow the
 * active theme through the shared canvasPalette() cache, so Theme switches recolour the scene.
 * Every time-based term is periodic over the 16 s live loop so the timeline wrap is seamless.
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

  var LOOP = 16; // live timeline loop (seconds) — every periodic term completes whole cycles
  var DEG = Math.PI / 180;

  // Mascot colours stay constant across themes.
  var TOMATO = [255, 92, 77];
  var TOMATO_CSS = "#FF5C4D";
  var CORAL_CSS = "#FF6B5B";
  var BUTTER_CSS = "#FFD447";

  var HEAD_GOLD = ["#FFE98B", "#FFD447", "#FFB724"];
  var HEAD_SHINE = "#FFF2B8";

  // Animation ticks for the 16 s loop.
  var BLINK_AT = [2.95, 6.1, 9.45, 11.8, 14.72];
  var TICKER = [
    "GOOD VIBES ONLY",
    "FEEL EVERY BEAT",
    "SMILE RADIO 98.4",
    "TURN IT UP",
    "HAPPY ON REPEAT",
    "NO BAD DAYS",
  ];

  // Layout in the 1200×724 logical canvas.
  var W = 1200;
  var H = 724;
  var HX = 370; // hero centre
  var HY = 332;
  var S = 0.68; // poster SVG units → canvas logical px
  var HALO_R = 300 * S;
  var RING_R0 = 380 * S;
  var RING_MIN = 10 * S;
  var RING_MAX = 66 * S;
  var RING_CAP = 13 * S;
  var RING_BANDS = 28;
  var RING_BARS = 56;
  var WAVE_R = 230;
  var WAVE_AMP = 13;

  var COPY_X = 742;
  var COPY_R = 1150;
  var COPY_W = COPY_R - COPY_X;
  var BRAND_Y = 62;
  var HEAD_TOP = 86;
  var HEAD_BASE = 156;
  var TRACK_EM = -0.06;
  var PLAYER_Y = 468;
  var PLAYER_H = 124;
  var TICKER_Y = 668;
  var TICKER_H = 56;
  var N_SEG = 32;

  var SPARKS = [
    { x: 67, y: 132, r: 21.6, base: -10, spin: 1, drive: "sing", fill: "line", stroke: false },
    { x: 662, y: 93, r: 14.4, base: 14, spin: -1, drive: "beat", fill: "butter", stroke: true },
    { x: 688, y: 523, r: 18.6, base: -7, spin: 1, drive: "beat", fill: "accent", stroke: true },
    { x: 76, y: 574, r: 16.8, base: 18, spin: -2, drive: "sing", fill: "accent2", stroke: true },
    { x: 23, y: 367, r: 9.6, base: -20, spin: 2, drive: "mid", fill: "line", stroke: false },
    { x: 705, y: 227, r: 10.8, base: 8, spin: -1, drive: "mid", fill: "paper", stroke: true },
  ];

  function luminance(rgb) {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // Four-point curved sparkle, same silhouette as the poster SVG.
  function starPath(ctx, cx, cy, R, rot) {
    var co = Math.cos(rot);
    var si = Math.sin(rot);
    function p(x, y) {
      return [cx + x * co - y * si, cy + x * si + y * co];
    }
    var a = p(0, -R);
    var c1 = p(0.09 * R, -0.32 * R);
    var c2 = p(0.32 * R, -0.09 * R);
    var b = p(R, 0);
    var c3 = p(0.32 * R, 0.09 * R);
    var c4 = p(0.09 * R, 0.32 * R);
    var c = p(0, R);
    var c5 = p(-0.09 * R, 0.32 * R);
    var c6 = p(-0.32 * R, 0.09 * R);
    var d = p(-R, 0);
    var c7 = p(-0.32 * R, -0.09 * R);
    var c8 = p(-0.09 * R, -0.32 * R);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], b[0], b[1]);
    ctx.bezierCurveTo(c3[0], c3[1], c4[0], c4[1], c[0], c[1]);
    ctx.bezierCurveTo(c5[0], c5[1], c6[0], c6[1], d[0], d[1]);
    ctx.bezierCurveTo(c7[0], c7[1], c8[0], c8[1], a[0], a[1]);
    ctx.closePath();
  }

  function spacedWidth(ctx, text, font, tracking) {
    ctx.font = font;
    var w = 0;
    for (var i = 0; i < text.length; i++) {
      w += ctx.measureText(text.charAt(i)).width + tracking;
    }
    return w - tracking;
  }

  function drawSpaced(ctx, text, x, y, font, tracking, color) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    var cursor = x;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      ctx.fillText(ch, cursor, y);
      cursor += ctx.measureText(ch).width + tracking;
    }
    return cursor - x - tracking;
  }

  function blinkPulse(t) {
    var b = 0;
    for (var i = 0; i < BLINK_AT.length; i++) {
      var d = Math.abs(t - BLINK_AT[i]);
      if (d < 0.12) b = Math.max(b, 1 - (d / 0.12) * (d / 0.12));
    }
    return clamp01(b);
  }

  function createSmiley(canvas) {
    var stage = createStage(canvas);
    var ctx = stage.ctx;

    // Transient kick envelope for arbitrary live music (baseline follows bass, fast attack).
    var prevBass = 0;
    var beatPulse = 0;

    // Reusable bar-end arrays (no per-frame allocation).
    var capX = new Array(RING_BARS);
    var capY = new Array(RING_BARS);

    var theme = null;
    var cc = null;

    function getColors() {
      var p = canvasPalette();
      if (p !== theme) {
        theme = p;
        var light = luminance(p.bg) > 150;
        var stageBg = light ? mixRgb(p.bg, p.accent2, 0.035) : mixRgb(p.bg, p.accent, 0.1);
        var line = light ? p.ink : p.bg;
        var paper = light ? mixRgb(p.bg, WHITE, 0.82) : p.ink;
        var blob2 = light ? p.accent2 : mixRgb(p.accent2, stageBg, 0.16);
        var meta = mixRgb(p.muted, p.ink, 0.38);
        cc = {
          accent: p.accent,
          accent2: p.accent2,
          accent3: p.accent3,
          ink: p.ink,
          muted: p.muted,
          panel: p.panel,
          border: p.border,
          stage: stageBg,
          line: line,
          paper: paper,
          blob2: blob2,
          meta: meta,
          light: light,
          accentCss: cssRgb(p.accent),
          accent2Css: cssRgb(p.accent2),
          accent3Css: cssRgb(p.accent3),
          inkCss: cssRgb(p.ink),
          stageCss: cssRgb(stageBg),
          lineCss: cssRgb(line),
          paperCss: cssRgb(paper),
          panelCss: cssRgb(p.panel),
          borderCss: cssRgb(p.border),
          blob2Css: cssRgb(blob2),
          metaCss: cssRgb(meta),
          pillTextCss: cssRgb(light ? paper : line),
          waveCol: p.accent2,
          glow: light ? 0.5 : 1,
        };
      }
      return cc;
    }

    function traceBand() {
      ctx.beginPath();
      ctx.moveTo(-248, 16);
      ctx.bezierCurveTo(-294, -198, -162, -302, 0, -302);
      ctx.bezierCurveTo(162, -302, 294, -198, 248, 16);
    }

    function drawCup(side, cupScale, c) {
      var cx = side * 306;
      ctx.save();
      ctx.translate(cx, 24);
      ctx.scale(cupScale, cupScale);
      ctx.translate(-cx, -24);

      if (side < 0) {
        roundRectPath(ctx, -354, -72, 96, 192, 48);
        ctx.fillStyle = TOMATO_CSS;
        ctx.fill();
        ctx.lineWidth = 12;
        ctx.strokeStyle = c.lineCss;
        ctx.stroke();

        roundRectPath(ctx, -331, -44, 50, 136, 25);
        ctx.fillStyle = c.paperCss;
        ctx.fill();
        ctx.lineWidth = 7;
        ctx.strokeStyle = c.lineCss;
        ctx.stroke();

        ctx.strokeStyle = c.lineCss;
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        for (var i = 0; i < 3; i++) {
          var y = i * 24;
          ctx.beginPath();
          ctx.moveTo(-319, y);
          ctx.lineTo(-293, y);
          ctx.stroke();
        }
      } else {
        roundRectPath(ctx, 258, -72, 96, 192, 48);
        ctx.fillStyle = TOMATO_CSS;
        ctx.fill();
        ctx.lineWidth = 12;
        ctx.strokeStyle = c.lineCss;
        ctx.stroke();

        roundRectPath(ctx, 281, -44, 50, 136, 25);
        ctx.fillStyle = c.paperCss;
        ctx.fill();
        ctx.lineWidth = 7;
        ctx.strokeStyle = c.lineCss;
        ctx.stroke();

        ctx.strokeStyle = c.lineCss;
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        for (var j = 0; j < 3; j++) {
          var yy = j * 24;
          ctx.beginPath();
          ctx.moveTo(293, yy);
          ctx.lineTo(319, yy);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    function render(frame, timeSec, opts) {
      var data = (frame && frame.data) || [];
      var peak = (frame && frame.peak) || [];
      var wave = (frame && frame.wave) || [];
      var bass = clamp01((frame && frame.bass) || 0);
      var mid = clamp01((frame && frame.mid) || 0);
      var high = clamp01((frame && frame.high) || 0);
      var showScope = scopeVisible(opts);

      // Live envelopes: adaptive bass drives energy, positive bass transients drive the kick.
      var rise = bass - prevBass;
      prevBass = bass;
      var target = clamp01(bass * 0.52 + Math.max(0, rise) * 5.5);
      if (target > beatPulse) beatPulse = target;
      else beatPulse += (target - beatPulse) * (bass < 0.02 ? 0.55 : 0.16);
      var beat = clamp01(beatPulse);
      var live = clamp01(bass * 1.05);
      var sing = clamp01((high - 0.32) * 1.9);
      var groove = clamp01(mid * 0.78 + live * 0.3);

      var tRaw = timeSec || 0;
      var t = ((tRaw % LOOP) + LOOP) % LOOP; // phase for timed events
      var w = (TAU * tRaw) / LOOP; // periodic phase, wraps cleanly across the loop

      var c = getColors();
      var accent = c.accent;
      var i;

      stage.begin();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.textBaseline = "alphabetic";

      /* ── stage backdrop ───────────────────────────────────────── */
      ctx.fillStyle = c.stageCss;
      ctx.fillRect(0, 0, W, H);

      var wash = ctx.createRadialGradient(HX, HY, 30, HX, HY, 540);
      wash.addColorStop(0, rgba(accent, ((0.11 + 0.08 * beat) * c.glow).toFixed(3)));
      wash.addColorStop(0.55, rgba(c.accent2, ((0.04 + 0.03 * mid) * c.glow).toFixed(3)));
      wash.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, W, H);

      // Tomato cut-paper blob, top-left (same mascot colour in every theme).
      ctx.beginPath();
      ctx.arc(
        46 + 7 * beat,
        2 + 5 * beat,
        208 * (1 + 0.085 * beat + 0.02 * live),
        0,
        TAU
      );
      ctx.fillStyle = TOMATO_CSS;
      ctx.fill();

      // Second blob, bottom-right behind the player card, in the theme's secondary accent.
      ctx.beginPath();
      ctx.arc(
        1130 - 5 * sing,
        634 - 6 * sing,
        190 * (1 + 0.075 * sing + 0.025 * mid),
        0,
        TAU
      );
      ctx.fillStyle = c.blob2Css;
      ctx.fill();

      // Big dashed orbit behind the copy column.
      ctx.save();
      ctx.translate(1004, 82);
      ctx.rotate(-w / 4);
      ctx.beginPath();
      ctx.arc(0, 0, 286, 0, TAU);
      ctx.setLineDash([4, 11]);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = rgba(c.ink, c.light ? 0.13 : 0.11);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Halftone blocks (bottom-left and top-centre).
      function dotsBlock(x, y, cols, rows, step, rad, rot) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.beginPath();
        for (var r = 0; r < rows; r++) {
          for (var q = 0; q < cols; q++) {
            var dx = q * step;
            var dy = r * step;
            ctx.moveTo(dx + rad, dy);
            ctx.arc(dx, dy, rad, 0, TAU);
          }
        }
        ctx.fillStyle = rgba(c.ink, c.light ? 0.2 : 0.17);
        ctx.fill();
        ctx.restore();
      }
      dotsBlock(32, 544, 9, 5, 13, 1.55, -0.11);
      dotsBlock(620, 30, 6, 4, 12, 1.45, 0);

      /* ── 56-bar radial spectrum (mirrored around the bass crown) ── */
      var ringRot = w / 8; // 45° over the loop, seamless at wrap
      ctx.save();
      ctx.translate(HX, HY);

      ctx.beginPath();
      ctx.arc(0, 0, RING_R0 - 10, 0, TAU);
      ctx.setLineDash([2, 10]);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = rgba(c.ink, 0.26);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      for (i = 0; i < RING_BARS; i++) {
        var band = i < RING_BANDS ? i : RING_BARS - 1 - i;
        var v = clamp01(data[band] || 0);
        var pv = clamp01(peak[band] || 0);
        var len = RING_MIN + Math.pow(v, 0.86) * RING_MAX;
        var peakLen = Math.max(len, RING_MIN + Math.pow(pv, 0.86) * RING_MAX);
        var ang = -Math.PI / 2 + (i / RING_BARS) * TAU + ringRot;
        var dirX = Math.cos(ang);
        var dirY = Math.sin(ang);
        ctx.moveTo(dirX * RING_R0, dirY * RING_R0);
        ctx.lineTo(dirX * (RING_R0 + len), dirY * (RING_R0 + len));
        var capR = RING_R0 + peakLen + RING_CAP;
        capX[i] = dirX * capR;
        capY[i] = dirY * capR;
      }
      ctx.lineWidth = 13;
      ctx.strokeStyle = rgba(accent, 0.16 + 0.08 * beat);
      ctx.stroke();
      ctx.lineWidth = 7.2;
      ctx.strokeStyle = c.accentCss;
      ctx.stroke();

      ctx.beginPath();
      for (i = 0; i < RING_BARS; i++) {
        ctx.moveTo(capX[i] + 3.7, capY[i]);
        ctx.arc(capX[i], capY[i], 3.7, 0, TAU);
      }
      ctx.fillStyle = c.accent3Css;
      ctx.fill();
      ctx.restore();

      /* ── circular oscilloscope ring (Waveform toggle / W key) ── */
      var wn = wave.length || 64;
      if (showScope) {
        ctx.save();
        ctx.translate(HX, HY);
        ctx.beginPath();
        for (i = 0; i < wn; i++) {
          var wa = -Math.PI / 2 + (i / wn) * TAU + w;
          var wr = WAVE_R + clampWave(wave[i] || 0) * WAVE_AMP;
          var wx = Math.cos(wa) * wr;
          var wy = Math.sin(wa) * wr;
          if (i === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.closePath();
        ctx.lineWidth = 9;
        ctx.strokeStyle = rgba(c.accent2, 0.16 + 0.1 * bass);
        ctx.stroke();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = c.accent2Css;
        ctx.stroke();
        ctx.restore();
      }

      /* ── cream halo with tomato cut-paper shadow ───────────────── */
      var haloScale = 1 + 0.03 * beat + 0.008 * live;
      ctx.save();
      ctx.translate(HX, HY - 3.4 * beat);
      ctx.scale(haloScale, haloScale);
      ctx.beginPath();
      ctx.arc(8, 9, HALO_R, 0, TAU);
      ctx.fillStyle = TOMATO_CSS;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, HALO_R, 0, TAU);
      ctx.fillStyle = c.paperCss;
      ctx.fill();
      ctx.lineWidth = 6.8;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      ctx.restore();

      /* ── smiley mascot rig (original poster coordinates × S) ───── */
      var phase1 = Math.sin(t * TAU);
      var phase2 = Math.sin(t * TAU * 2 + 0.55);
      var bobY = -18 * beat - 5 * live - 4 * mid - 2.5 * phase2;
      var rotDeg = (3.4 + 3.2 * clamp01(mid)) * phase1 + 1.7 * Math.sin(t * TAU * 2 + 0.8);
      var sx = 1 + 0.07 * beat + 0.012 * live + 0.008 * mid;
      var sy = 1 - 0.052 * beat + 0.01 * live + 0.006 * high + 0.009 * Math.sin(t * TAU * 2 + 0.9);

      ctx.save();
      ctx.translate(HX, HY + bobY * S);
      ctx.rotate(rotDeg * DEG);
      ctx.scale(S * sx, S * sy);

      // Headphone band, three passes: ink outline, tomato stripe, paper stitch dots.
      traceBand();
      ctx.lineWidth = 44;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      traceBand();
      ctx.lineWidth = 20;
      ctx.strokeStyle = TOMATO_CSS;
      ctx.stroke();
      traceBand();
      ctx.lineWidth = 6;
      ctx.strokeStyle = c.paperCss;
      ctx.setLineDash([0.1, 22]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ear cushions.
      roundRectPath(ctx, -273, -44, 52, 138, 26);
      ctx.fillStyle = c.lineCss;
      ctx.fill();
      roundRectPath(ctx, 221, -44, 52, 138, 26);
      ctx.fill();

      // Head.
      var headGrad = ctx.createRadialGradient(-72, -82, 12, 0, 10, 296);
      headGrad.addColorStop(0, HEAD_GOLD[0]);
      headGrad.addColorStop(0.44, HEAD_GOLD[1]);
      headGrad.addColorStop(1, HEAD_GOLD[2]);
      ctx.beginPath();
      ctx.arc(0, 0, 231, 0, TAU);
      ctx.fillStyle = headGrad;
      ctx.fill();
      ctx.lineWidth = 12;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();

      // Glossy arc highlight, top-left of the head.
      ctx.beginPath();
      ctx.arc(0, 0, 228, -2.5, -1.825);
      ctx.lineWidth = 14;
      ctx.strokeStyle = HEAD_SHINE;
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.82;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Cheeks.
      var cheekScale = 0.84 + 0.32 * beat + 0.14 * mid;
      var cheekAlpha = clamp01(0.2 + 0.55 * groove);
      for (var side = -1; side <= 1; side += 2) {
        ctx.save();
        ctx.translate(side * 158, 46);
        ctx.scale(cheekScale, cheekScale);
        ctx.beginPath();
        ctx.ellipse(0, 0, 35, 23, 0, 0, TAU);
        ctx.globalAlpha = cheekAlpha * 0.9;
        ctx.fillStyle = CORAL_CSS;
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;

      // Eyes: squint on highs + kicks, timed blinks, slow side-to-side gaze.
      var blink = blinkPulse(t);
      var squint = sing * (0.34 + 0.66 * live);
      var eyeOpen = 1.08 - 0.3 * squint - 0.235 * beat + 0.05 * mid - 0.92 * blink;
      eyeOpen = Math.max(0.16, Math.min(1.22, eyeOpen));
      var eyeW = 1 + 0.05 * beat;
      var eyeY = -48 + 2.5 * beat - 2 * sing;
      var gazeX = 3.2 * Math.sin(t * Math.PI + 0.4);
      for (var es = -1; es <= 1; es += 2) {
        ctx.save();
        ctx.translate(es * 88 + gazeX, eyeY);
        ctx.scale(eyeW, eyeOpen);
        ctx.beginPath();
        ctx.ellipse(0, 0, 23, 38, 0, 0, TAU);
        ctx.fillStyle = c.lineCss;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(-7, -15, 6.5, 9.5, 0, 0, TAU);
        ctx.fillStyle = c.paperCss;
        ctx.fill();
        ctx.restore();
      }

      // Singing mouth: shape changes with the mids/kick/highs, tongue and teeth clipped inside.
      var mw = 94 + 20 * mid + 8 * beat + 5 * sing;
      var depth = 56 + 44 * mid + 26 * beat + 16 * high;
      var my = 40 - 7 * sing + 1.5 * phase2;
      var topY = my + 8 - 15 * beat - 5 * sing;

      ctx.beginPath();
      ctx.moveTo(-mw, my);
      ctx.quadraticCurveTo(0, topY, mw, my);
      ctx.bezierCurveTo(mw * 0.8, my + depth * 1.15, -mw * 0.8, my + depth * 1.15, -mw, my);
      ctx.closePath();
      ctx.fillStyle = c.lineCss;
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();

      ctx.save();
      ctx.clip();
      // Tongue (coral) with ink outline.
      ctx.beginPath();
      ctx.ellipse(0, my + depth * 0.69, mw * 0.42, Math.max(9, depth * 0.34), 0, 0, TAU);
      ctx.fillStyle = CORAL_CSS;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      // Teeth strip peeks in as the mouth opens.
      roundRectPath(ctx, -mw * 0.68, my - 26, mw * 1.36, 4 + 34 * beat + 8 * sing, 14);
      ctx.fillStyle = c.paperCss;
      ctx.fill();
      ctx.restore();

      // Headphone cups, pumping on the kick.
      var cupScale = 1 + 0.09 * beat + 0.02 * sing;
      drawCup(-1, cupScale, c);
      drawCup(1, cupScale, c);

      ctx.restore(); // end mascot rig

      /* ── cut-paper sparkles ───────────────────────────────────── */
      var pulseMap = { beat: beat, sing: sing, mid: mid };
      for (i = 0; i < SPARKS.length; i++) {
        var sp = SPARKS[i];
        var drive = pulseMap[sp.drive] || sing;
        var osc = 0.5 + 0.5 * Math.sin(t * TAU + i * 1.37);
        var power = Math.max(0, Math.min(1.2, 0.22 + 0.8 * drive + 0.18 * osc));
        var sc = 0.72 + 0.42 * power;
        var srot = sp.base * DEG + sp.spin * w + (i % 2 === 0 ? 1 : -1) * 0.49 * drive;
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.scale(sc, sc);
        starPath(ctx, 0, 0, sp.r, srot);
        ctx.fillStyle =
          sp.fill === "butter"
            ? BUTTER_CSS
            : sp.fill === "accent"
              ? c.accentCss
              : sp.fill === "accent2"
                ? c.accent2Css
                : sp.fill === "paper"
                  ? c.paperCss
                  : c.lineCss;
        ctx.fill();
        if (sp.stroke) {
          ctx.lineWidth = Math.max(1.6, sp.r * 0.19);
          ctx.strokeStyle = c.lineCss;
          ctx.stroke();
        }
        ctx.restore();
      }

      /* ── brand row + "FEEL GOOD FM" headline ──────────────────── */
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";

      // Mini smiley mark.
      ctx.beginPath();
      ctx.arc(COPY_X + 14, BRAND_Y, 14, 0, TAU);
      ctx.fillStyle = BUTTER_CSS;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      ctx.fillStyle = c.lineCss;
      ctx.beginPath();
      ctx.arc(COPY_X + 9, BRAND_Y - 3.5, 2.1, 0, TAU);
      ctx.moveTo(COPY_X + 21.1, BRAND_Y - 3.5);
      ctx.arc(COPY_X + 19, BRAND_Y - 3.5, 2.1, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(COPY_X + 14, BRAND_Y - 1, 8, 0.16 * Math.PI, 0.84 * Math.PI);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();

      // SMILE RADIO.
      var brandFont = '700 19px "Space Grotesk", "DejaVu Sans", sans-serif';
      ctx.font = brandFont;
      ctx.fillStyle = c.inkCss;
      ctx.textAlign = "left";
      ctx.fillText("SMILE RADIO", COPY_X + 36, BRAND_Y + 7);
      var brandW = ctx.measureText("SMILE RADIO").width;

      // 98.4 pill.
      var freqFont = '700 12px "Silkscreen", "DejaVu Sans Mono", monospace';
      ctx.font = freqFont;
      var freqW = ctx.measureText("98.4").width;
      var pillX = COPY_X + 36 + brandW + 11;
      var pillW = freqW + 22;
      roundRectPath(ctx, pillX, BRAND_Y - 17, pillW, 25, 12.5);
      ctx.fillStyle = c.inkCss;
      ctx.fill();
      ctx.font = freqFont;
      ctx.fillStyle = c.pillTextCss;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("98.4", pillX + pillW / 2, BRAND_Y - 4);
      ctx.textBaseline = "alphabetic";

      // ON AIR pill, right-aligned to the copy column.
      var airFont = '700 13px "Silkscreen", "DejaVu Sans Mono", monospace';
      ctx.font = airFont;
      var airW = ctx.measureText("ON AIR").width;
      var airH = 28;
      var airWFull = airW + 11 + 10 + 6 + 22;
      var airX = COPY_R - airWFull;
      var airY = BRAND_Y - 19;
      roundRectPath(ctx, airX + 3.5, airY + 3.5, airWFull, airH, 14);
      ctx.fillStyle = c.lineCss;
      ctx.fill();
      roundRectPath(ctx, airX, airY, airWFull, airH, 14);
      ctx.fillStyle = c.paperCss;
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      var dotS = 1 + 0.55 * beat + 0.15 * sing;
      ctx.beginPath();
      ctx.arc(airX + 16, airY + airH / 2, 4.6 * dotS, 0, TAU);
      ctx.fillStyle = TOMATO_CSS;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      ctx.font = airFont;
      ctx.fillStyle = c.lineCss;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("ON AIR", airX + 11 + 10 + 6, airY + airH / 2 + 0.5);
      ctx.textBaseline = "alphabetic";

      // Headline, auto-fitted to the column width with per-glyph tracking.
      var probeFont = "700 " + HEAD_BASE + 'px "Space Grotesk", "DejaVu Sans", sans-serif';
      var trackProbe = HEAD_BASE * TRACK_EM;
      var widest = Math.max(
        spacedWidth(ctx, "FEEL", probeFont, trackProbe),
        spacedWidth(ctx, "GOOD", probeFont, trackProbe)
      );
      var hSize = widest > COPY_W ? (HEAD_BASE * COPY_W) / widest : HEAD_BASE;
      var hFont = "700 " + hSize.toFixed(2) + 'px "Space Grotesk", "DejaVu Sans", sans-serif';
      var hTrack = hSize * TRACK_EM;
      var lh = hSize * 0.78;
      var b1 = HEAD_TOP + hSize * 0.72;
      var b2 = b1 + lh;
      var b3 = b2 + lh;

      drawSpaced(ctx, "FEEL", COPY_X, b1, hFont, hTrack, c.inkCss);
      drawSpaced(ctx, "GOOD", COPY_X, b2 + -8 * beat - 3 * live, hFont, hTrack, c.inkCss);
      var fmW = drawSpaced(ctx, "FM", COPY_X, b3, hFont, hTrack, c.inkCss);

      // FM starburst badge.
      var badgeR = 45;
      var badgeX = COPY_X + fmW + 18 + badgeR;
      var badgeY = b3 - hSize * 0.34;
      var badgeS = 1 + 0.07 * beat + 0.02 * sing;
      ctx.save();
      ctx.translate(badgeX, badgeY);
      ctx.scale(badgeS, badgeS);
      ctx.beginPath();
      ctx.arc(6.5, 7.5, badgeR, 0, TAU);
      ctx.fillStyle = c.lineCss;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, badgeR, 0, TAU);
      ctx.fillStyle = c.accentCss;
      ctx.fill();
      ctx.lineWidth = 5.5;
      ctx.strokeStyle = c.lineCss;
      ctx.stroke();
      starPath(ctx, 0, 0, 24.5, w + 0.96 * beat);
      ctx.fillStyle = c.paperCss;
      ctx.fill();
      ctx.restore();

      /* ── mini player card ─────────────────────────────────────── */
      var px = COPY_X;
      var py = PLAYER_Y;
      var pw = COPY_W;
      var ph = PLAYER_H;
      roundRectPath(ctx, px + 7, py + 8, pw, ph, 20);
      ctx.fillStyle = TOMATO_CSS;
      ctx.fill();
      roundRectPath(ctx, px, py, pw, ph, 20);
      ctx.fillStyle = c.panelCss;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.borderCss;
      ctx.stroke();

      var padX = 18;
      // Kicker.
      ctx.font = '700 11.5px "Silkscreen", "DejaVu Sans Mono", monospace';
      ctx.fillStyle = c.accentCss;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText("NOW PLAYING", px + padX, py + 24);

      // Track title.
      ctx.font = '700 26px "Space Grotesk", "DejaVu Sans", sans-serif';
      ctx.fillStyle = c.inkCss;
      ctx.textAlign = "left";
      ctx.fillText("SYSTEM AUDIO", px + padX, py + 52);

      // Clock: current time + total.
      var totalTxt = "00:16";
      ctx.font = '700 13.5px "Space Grotesk", "DejaVu Sans", sans-serif';
      var totalW = ctx.measureText(totalTxt).width;
      ctx.fillStyle = c.metaCss;
      ctx.textAlign = "right";
      ctx.fillText(totalTxt, px + pw - padX, py + 52);
      var elapsed = Math.min(15, Math.floor(t + 0.0001));
      var nowTxt =
        String(Math.floor(elapsed / 60)).padStart(2, "0") +
        ":" +
        String(elapsed % 60).padStart(2, "0");
      ctx.font = '700 38px "Space Grotesk", "DejaVu Sans", sans-serif';
      ctx.fillStyle = c.accent2Css;
      ctx.textAlign = "right";
      ctx.fillText(nowTxt, px + pw - padX - totalW - 6, py + 53);

      // Segmented progress.
      var barX = px + padX;
      var barY = py + 66;
      var barW = pw - padX * 2;
      var barH = 8;
      var gap = 2.6;
      var segW = (barW - gap * (N_SEG - 1)) / N_SEG;
      var progress = clamp01(t / LOOP);
      var active = Math.floor(progress * N_SEG + 0.0001);
      for (i = 0; i < N_SEG; i++) {
        roundRectPath(ctx, barX + i * (segW + gap), barY, segW, barH, barH / 2);
        if (i < active) {
          ctx.fillStyle = i === active - 1 && active < N_SEG ? c.accent3Css : c.accentCss;
        } else {
          ctx.fillStyle = rgba(c.muted, c.light ? 0.28 : 0.24);
        }
        ctx.fill();
      }

      // Meta row.
      ctx.font = '700 12.5px "Space Grotesk", "DejaVu Sans", sans-serif';
      ctx.fillStyle = c.metaCss;
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
      ctx.fillText("28-BAND FFT", px + padX, py + 98);
      ctx.textAlign = "center";
      ctx.fillText("LIVE INPUT", px + pw / 2, py + 98);
      ctx.textAlign = "right";
      ctx.fillText(Math.round(progress * 100) + "%", px + pw - padX, py + 98);

      /* ── scrolling ticker strip ───────────────────────────────── */
      ctx.fillStyle = c.lineCss;
      ctx.fillRect(0, TICKER_Y, W, TICKER_H);

      var tFont = '700 21px "Space Grotesk", "DejaVu Sans", sans-serif';
      ctx.font = tFont;
      var gapT = 20;
      var sepD = 15;
      var copyW = 0;
      for (i = 0; i < TICKER.length; i++) {
        copyW += ctx.measureText(TICKER[i]).width + gapT + sepD + gapT;
      }
      var tOffset = -(t / LOOP) * copyW;
      var ty = TICKER_Y + TICKER_H / 2 + 1;
      for (var base = tOffset; base < W + copyW; base += copyW) {
        var cursor = base;
        for (var k = 0; k < TICKER.length; k++) {
          var phrase = TICKER[k];
          ctx.font = tFont;
          ctx.fillStyle = c.paperCss;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(phrase, cursor, ty);
          cursor += ctx.measureText(phrase).width + gapT;
          starPath(ctx, cursor + sepD / 2, TICKER_Y + TICKER_H / 2, sepD / 2, -w * 2 + k * 0.7);
          ctx.fillStyle = c.accent3Css;
          ctx.fill();
          cursor += sepD + gapT;
        }
      }
      ctx.textBaseline = "alphabetic";
    }

    return { render: render };
  }

  M.define({ id: "smiley", label: "SMILEY RADIO", create: createSmiley });
})();
