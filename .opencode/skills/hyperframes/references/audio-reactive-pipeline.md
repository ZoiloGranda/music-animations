# Audio-reactive visualizer pipeline (baked FFT → HyperFrames)

HyperFrames renders offline in headless Chrome, so "reactive" means **precomputed analysis + deterministic per-frame DOM updates**, not live Web Audio. The result is still frame-accurate: every frame's bars are computed from the audio samples at that exact timestamp, and the `<audio>` clip is mixed into the MP4.

```
audio.mp3 ──ffmpeg──▶ mono 44.1 kHz float PCM ──FFT per video frame──▶ assets/viz-data.js (window.__VIZ)
                                                                              │
index.html (GSAP timeline, onUpdate: render) ◀── reads data by timeline time ┘
       ▲
<audio src="./assets/music/track.mp3" data-start="0" data-duration="D"> ──▶ mixed into MP4 at render
```

## 1. Analyzer — `scripts/analyze-audio.mjs`

```bash
source <workspace>/.tools/env.sh
node <skill>/scripts/analyze-audio.mjs song.mp3 \
  --out assets/viz-data.js --duration 30 --fps 30 --bars 28
```

| Option | Default | Notes |
| --- | --- | --- |
| `--out FILE` | `assets/viz-data.js` | JS file assigning `window.__VIZ = {...};` |
| `--duration SEC` | full audio | Analyze only the first N seconds; pass the composition's exact duration. |
| `--fps N` | 30 | Must match the composition's `data-fps` / render fps. |
| `--bars N` | 28 | Log-spaced bands from `--fmin` to `--fmax`. Template has 28 slots; if N < 28 extra slots stay at zero, if N > 28 edit the template's `.bars` markup/JS. |
| `--fmin/--fmax` | 45 / 13000 Hz | Raise `--fmin` to ~80 Hz to favor melody/vocals over sub-bass. |
| `--wave-points N` | 64 | Oscilloscope samples per frame. |
| `--var NAME` | `__VIZ` | Global name (change `<script src>` + `const viz = window.__VIZ` accordingly). |

### Data schema (units 0..1, rounded to 2 decimals)

```js
window.__VIZ = {
  fps: 30,
  frames: 480,          // round(duration * fps)
  bars: 28,
  duration: 16,         // seconds actually analysed
  data: [/* frames */ [/* bars */ 0..1]],   // smoothed, normalised band levels
  peak: [/* frames */ [/* bars */ 0..1]],   // peak-hold caps (fall 0.016/frame)
  wave: [/* frames */ [/* 64 samples */ -0.9..0.9]], // per-frame normalised oscilloscope trace
  bass: [/* frames */ 0..1],  // mean of lowest bands (x1.3), smoothed
  mid:  [/* frames */ 0..1],  // ~20%..62% of bands
  high: [/* frames */ 0..1],  // top ~38% of bands
};
```

### Internals worth knowing when tuning

- Decode: `ffmpeg -i <audio> -vn -ac 1 -ar 44100 -f f32le -` (2 s zero-padding around the clip so leading/trailing frames get a full FFT window).
- Per frame `f`: 4096-sample Hann-windowed FFT centered at `(f + 0.5)/fps`; band power = sum of `re²+im²` over the log-spaced bins → dB.
- Per-band normalisation: `lo = 8th percentile − 2 dB`, `hi = 99th percentile + 0.5 dB`, clamp 0..1. This keeps quiet high bands lively without flattening dynamics.
- Envelope smoothing: attack 0.68, release 0.16 per frame (snappy rise, visible fall). Peaks: `peak = max(v, prevPeak − 0.016)` so caps fall slowly.
- `wave`: 1400-sample window per frame, 64 evenly spaced samples, normalised to ±0.9 (always visible, even in quiet passages).
- 16 s → 480 frames × 28 bars → `viz-data.js` ≈ 300 KB. A 3-minute song ≈ 3.5 MB; still fine as `<script src>` (composition HTML itself must stay < 16 MB).
- Deterministic: no randomness, no time dependence.

## 2. Template anatomy — `assets/templates/hyperamp.html`

Single 1920×1080 composition, id `main`, `data-start="0"`, `data-duration="{{DURATION}}"`, `data-fps="{{FPS}}"`. Tokens substituted by `new-project.sh`: `{{TITLE}}`, `{{SUBTITLE}}`, `{{DURATION}}`, `{{AUDIO_SRC}}`, `{{FPS}}`, `{{BARS}}`.

Layers (bottom → top):
1. `<audio id="track">` — music track.
2. `#bg-data.clip` (track 0, full duration) — reactive wallpaper: `.wall-base` radial gradient, three blurred `.wall-glow` blobs (`#glow-a` lime = bass, `#glow-b` sky = high, `#glow-c` coral = mid), `.scanlines`, `#flash` (lime full-frame overlay, opacity = bass × 0.045), `.vignette`.
3. `#stage.clip` (track 1, full duration) — `#win` beveled player window:
   - `.titlebar` (64 px): icon, `HYPERAMP — {{TITLE}}`, three bevel buttons.
   - `.marquee` (46 px): `#marquee-text` contains the phrase twice; GSAP slides it `x: 0 → -scrollWidth/2` linear over the whole duration (seamless loop).
   - `.main` (remaining 710 px, flex): left 340 px column + right analyzer.
     - `.time-panel`: `#time-display` (Silkscreen 700, 72 px, lime glow, mm:ss), `.time-sub`, `.ticks` (24 `.tick` progress cells switched lime as time passes).
     - `.stats-panel`: TRACK 01/01 · SOURCE LOCAL AUDIO · ANALYSIS {{BARS}}-BAND FFT · ENGINE HYPERFRAMES.
     - `.levels-panel`: three `.lvl-row`s with 12 `.lvl.lvl-bass|mid|high` blocks (lit blocks colored lime/sky/coral).
     - `.panel.analyzer`: `.analyzer-grid` guide lines, `.bars` with 28 `.slot`s → `.bar` (segmented LED gradient, `height` set per frame) + `.peak` (cap, `bottom` set per frame); `.scope` at bottom with SVG `#scope-line` polyline (`viewBox 0 0 1000 66`, center y=33, amplitude 25, `vector-effect: non-scaling-stroke`).
   - `#page-caption` below the window (y ≈ 966): "HYPERFRAMES · AUDIO-REACTIVE MOTION STUDY · {{BARS}}-BAND FFT · {{FPS}} FPS · {{DURATION}} SECONDS".

### Driver code (already in template)

```js
window.__timelines = window.__timelines || {};
const viz = window.__VIZ;
const DUR = viz.duration;
// element arrays: barEls (.bar), peakEls (.peak), tickEls (.tick), lvlSets (per band, 12 blocks)
const state = { t: 0 };

function render() {
  const t = Math.max(0, Math.min(DUR, state.t));
  const pos = t * viz.fps;
  const f0 = Math.min(viz.frames - 1, Math.floor(pos + 1e-6));
  const f1 = Math.min(viz.frames - 1, f0 + 1);
  const k = Math.max(0, Math.min(1, pos - f0));

  const nBars = Math.min(viz.bars, barEls.length);
  for (let b = 0; b < nBars; b++) {
    const v = viz.data[f0][b] * (1 - k) + viz.data[f1][b] * k;
    const p = viz.peak[f0][b] * (1 - k) + viz.peak[f1][b] * k;
    barEls[b].style.height = (v * 100).toFixed(2) + "%";
    peakEls[b].style.bottom = (p * 100).toFixed(2) + "%";
    peakEls[b].style.opacity = p > 0.03 ? "1" : "0";
  }

  const bass = viz.bass[f0] * (1 - k) + viz.bass[f1] * k;
  const mid = viz.mid[f0] * (1 - k) + viz.mid[f1] * k;
  const high = viz.high[f0] * (1 - k) + viz.high[f1] * k;
  // setLevels(lvlSets[i], value): first round(value*12) blocks lit

  const wv = viz.wave[k < 0.5 ? f0 : f1];
  let pts = "";
  for (let i = 0; i < wv.length; i++) pts += ((i / (wv.length - 1)) * 1000).toFixed(1) + "," + (33 - wv[i] * 25).toFixed(1) + " ";
  poly.setAttribute("points", pts);

  const elapsed = Math.min(Math.floor(DUR - 0.001), Math.floor(t + 0.0001));
  timeEl.textContent = String(Math.floor(elapsed / 60)).padStart(2, "0") + ":" + String(elapsed % 60).padStart(2, "0");
  // ticks: active = floor(t / DUR * nTicks)
  // glows: opacity/scale from bass/mid/high; #flash opacity = bass * 0.045
  // #win halo box-shadow radius/alpha from bass
}

const tl = gsap.timeline({ paused: true });
tl.fromTo("#win", { y: 28, scale: 0.975 }, { y: 0, scale: 1, duration: 0.65, ease: "power3.out" }, 0); // no opacity 0!
tl.fromTo("#page-caption", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 0.5);
tl.fromTo("#marquee-text", { x: 0 }, { x: -halfWidth, duration: DUR, ease: "none" }, 0); // halfWidth = scrollWidth/2
tl.to(state, { t: DUR, duration: DUR, ease: "none", onUpdate: render }, 0);
render();
window.__timelines["main"] = tl;
tl.seek(0);
```

Why it is seek-safe: `state.t` is a pure linear function of timeline time, and `render()` is a pure function of `state.t`; no accumulated state, no timers. Frame interpolation (`k`) makes arbitrary `snapshot --at` times smooth too.

### CSS details that make the retro look work

- LED segments: on `.bar`, instead of animating `scaleY` (which would squash the segment gaps), animate `height` and keep a fixed 19 px pattern:
  ```css
  .bar {
    background: linear-gradient(180deg, #ff3b3b 0%, #ff6a2c 16%, #ffd23f 38%, #c6ff3d 62%, #2fe06a 100%);
    -webkit-mask-image: repeating-linear-gradient(180deg, #000 0px, #000 13px, transparent 13px, transparent 19px);
    mask-image: repeating-linear-gradient(180deg, #000 0px, #000 13px, transparent 13px, transparent 19px);
    filter: drop-shadow(0 0 10px rgba(198, 255, 61, 0.22));
  }
  ```
  Gradient is bottom-green → top-red because the bar grows upward inside a fixed-height mask.
- Peak caps `.peak` are 7 px lime-white bars with `bottom: p%` inside the same `.slot` (so a cap at 100% sits at the top of the bar area).
- Bevel panels: `background:#05070b; border:2px solid #2c3448; border-radius:8px; box-shadow: inset 0 3px 16px rgba(0,0,0,.85), inset 0 0 0 1px rgba(0,0,0,.6), 0 1px 0 rgba(255,255,255,.05)`.
- Window title bar: 4-stop dark blue-gray gradient (`#4a5370 → #2b3248 → #1d2334 → #262d41`), 2 px highlight at top, 2 px dark bottom border; beveled buttons with light top/left borders and dark bottom/right borders.
- Pixel HUD typography = Silkscreen 400/700; body copy = Space Grotesk; monospace captions = JetBrains Mono (all bundled locally in `assets/fonts/`).
- Marquee edge fades are `::before/::after` gradients overlaying 70 px on each side.

## 3. Customisation recipes

- **Palette**: change `--lime`, `--coral`, `--sky` (root vars), `.bar` gradient stops, glow colors, and the `lvlSets` colors in JS. Keep contrast of readable text ≥ 4.5:1 against its backdrop.
- **Portrait 9:16 (Reels/TikTok)**: set root/body/`#root` to 1080×1920 and `data-width="1080" data-height="1920"`; restructure `.main` to a column (time+stats row on top, analyzer filling the rest); reduce window padding and font sizes; re-run `check` and re-snapshot. Analyzer/data are resolution-independent.
- **More/fewer bars**: change the `.slot` count in HTML, the JS loop already caps at `Math.min(viz.bars, barEls.length)`, then analyze with matching `--bars`.
- **Softer/harder dynamics**: analyzer flags `--fmin/--fmax` change which frequencies light the bars; edit constants `attack/release/peakDecay` at the top of `analyze-audio.mjs` (defaults 0.68 / 0.16 / 0.016) and re-bake.
- **Beat flash / camera pulse**: use `viz.bass` or `viz.peak[frame][0]` (kick band) in `render()` to drive a background overlay or scale a title; always as a direct function of the interpolated frame, never an accumulator.
- **Additional readouts**: `viz.mid`, `viz.high` drive other meters/glows; `viz.wave` can feed multiple oscilloscopes or an SVG path.
- **Long songs**: prefer `--duration 30`–`60` for social clips (smaller data, faster renders: roughly 3 s render per second of 30 fps 1080p footage on this machine). Full songs work too; render time scales linearly.
- **Another visualizer concept** (VU needles, waveform rings, milkdrop-like blobs, circular spectrums): keep the same data + driver pattern; any layout works as long as every frame is a pure function of `state.t`. Use the motion-study reel (`Default Project/hyperframes-demo`) as reference for kinetic typography/scene transitions between visualizer segments.

## 4. Swapping a track inside an existing project

```bash
source <workspace>/.tools/env.sh
cd <project>
cp /path/new-song.mp3 assets/music/track.mp3
DUR=30; FPS=30   # match data-fps in index.html
node <skill>/scripts/analyze-audio.mjs assets/music/track.mp3 --out assets/viz-data.js --duration $DUR --fps $FPS --bars 28
# edit index.html: data-duration="30" on #root, #bg-data, #stage, <audio>; fb text "16 SECONDS" → "30 SECONDS"
npx --yes hyperframes@0.10.46 check
```

Or avoid manual edits: `new-project.sh new-name --audio /path/new-song.mp3 --duration 30 --title "..."`.

## 5. Verifying sync and output

- `check` displays representative snapshots; use `snapshot --at 1,4,8` and compare the framing with the baked data if suspicious (e.g. breakdown around 13–14 s in the Neon Circuit loop shows low bars).
- After render: `ffprobe` must report an `aac` (or pcm) audio stream and the expected duration; `volumedetect` should show e.g. mean ≈ −16 dB / max ≈ −1.4 dB (not −91 dB silence).
- Extract frames from the MP4 at multiple timestamps with ffmpeg and look at them: they should match preview snapshots.
- Render logs contain harmless `[non-blocking] Failed to load resource ... 404` (favicon) and a note about Chrome `HeadlessExperimental.beginFrame` falling back to screenshot mode — not errors.
