---
name: HyperFrames Music Animations
description: Build, edit, validate, preview and render HyperFrames (HTML + CSS + GSAP that compiles to MP4) music animations in the music-animations workspace — especially audio-reactive / audio-synced visualizers such as Winamp-style spectrum bars, peak caps, oscilloscopes, bass-pulsing backdrops, lyric or beat-synced motion graphics. Use whenever a task in this folder involves creating or changing a music animation or visualizer, baking audio analysis for HyperFrames, or running hyperframes CLI commands (new project, lint/check, snapshot, preview, render).
---

# HyperFrames Music Animations (project-local skill)

This skill lives only in `/home/zoilo/Documents/music-animations/.opencode/skills/hyperframes/` and is discovered only in sessions opened in that workspace. It packages everything learned while building two working projects: a 3-scene motion-graphic reel and a Winamp-style, audio-reactive FFT visualizer ("HyperAmp").

**Skill base directory** = the folder containing this `SKILL.md`. All relative paths below (`scripts/`, `references/`, `assets/`) resolve from there. The **workspace root** is the `music-animations` folder (three levels above the skill directory: `.opencode/skills/hyperframes/` → workspace root).

## What HyperFrames is (30-second version)

HyperFrames (`npx hyperframes@0.10.46`, Apache-2.0 by HeyGen) previews and renders a composition made of plain HTML/CSS plus a paused GSAP timeline. You author the look and the motion logic, HyperFrames owns the clock: it seeks the timeline frame-by-frame in headless Chrome, captures each frame, encodes with FFmpeg and mixes `<audio>` clips. There is no live audio and no real-time playback at render time — everything must be deterministic, seek-safe and frame-addressable.

- Docs index: <https://hyperframes.heygen.com/llms.txt> · quickstart <https://hyperframes.heygen.com/quickstart> · composition schema <https://hyperframes.heygen.com/reference/html-schema.md> · GSAP contract <https://hyperframes.heygen.com/guides/gsap-animation.md>
- CLI reference in terminal: `npx hyperframes@0.10.46 docs <topic>` (`audio`, `gsap`, `rendering`, `data-attributes`, `troubleshooting`, ...)
- Render provenance: output MP4 carries `hyperframes_renderer` / `hyperframes_version` container tags.

## Golden path (do this every time)

1. **Load the toolchain env** (ffmpeg/ffprobe + private Chrome cache). If `.tools/env.sh` is missing, run the setup script once:
   ```bash
   source /home/zoilo/Documents/music-animations/.tools/env.sh
   # or, if that file is missing:
   bash <skill>/scripts/setup-env.sh /home/zoilo/Documents/music-animations && source /home/zoilo/Documents/music-animations/.tools/env.sh
   ```
   Without this, `render` fails with "Chrome not found" / missing FFmpeg and `check` reports audio as unreadable. This machine has **no system ffmpeg** and a group-writable `~/.cache`, so the env file is mandatory.
2. **Create a project** inside the workspace (never inside the skill folder):
   ```bash
   bash <skill>/scripts/new-project.sh <project-name> \
     --audio /path/to/song.mp3 --title "SONG TITLE" [--subtitle "ARTIST / MIX"] [--duration 30] [--fps 30]
   # omit --audio to synthesize the 16 s "Neon Circuit" synthwave demo loop
   ```
   This produces `<workspace>/<project-name>/` with a ready-to-render HyperAmp visualizer (`index.html`), local fonts + GSAP, the copied audio, a freshly baked `assets/viz-data.js`, `package.json` (pins `hyperframes@0.10.46`), `hyperframes.json`, `meta.json`, `AGENTS.md`, `CLAUDE.md`.
3. **Edit `index.html`** (the only file you normally touch). Keep the composition contract below intact. For new visuals, read `references/audio-reactive-pipeline.md` and `references/composition-contract.md`.
4. **Validate**: `npx --yes hyperframes@0.10.46 check` from the project folder. Fix every error; read the warnings (see `references/troubleshooting.md` for the known fixes: contrast, overflow flags, clock sizing).
5. **Look at frames**: `npx --yes hyperframes@0.10.46 snapshot --at 1,4,8 --no-end -o .hyperframes/snaps`, then open `.hyperframes/snaps/contact-sheet.jpg` (or individual PNGs) with the read tool before claiming it looks right.
6. **Preview handoff (optional)**: `npx --yes hyperframes@0.10.46 preview --background` → gives a Studio URL (ports start at 3002 for the first preview on the machine; a second project gets 3003, etc.). Verify with `preview --status`; stop with `preview --stop` when review is over. Remember env must be sourced so `--status/--stop` find the same state dir.
7. **Render**: `npx --yes hyperframes@0.10.46 render --output renders/<name>.mp4` (~31 s for 12 s of 1080p30, ~53 s for 16 s with audio on this 8-core i7). Audio is mixed in automatically (~2 s). Verify the file instead of trusting the log:
   ```bash
   ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,channels -of default=noprint_wrappers=1 renders/<name>.mp4
   ffmpeg -hide_banner -i renders/<name>.mp4 -vn -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
   mkdir -p /tmp/verify && ffmpeg -v error -ss 8 -i renders/<name>.mp4 -frames:v 1 -vf scale=800:-1 /tmp/verify/f.png -y
   ```

Never skip steps 4–5, and always inspect frames from the **final MP4** before delivering.

## Composition contract (essentials)

- Root element: `data-composition-id="main"`, `data-start="0"`, `data-duration="<seconds>"`, `data-width="1920"`, `data-height="1080"`, `data-fps="30"` (optional, else 30), and a real CSS box of the same pixel size with `overflow: hidden`.
- Timed clips: `class="clip"` + `data-start` + `data-duration` (+ optional `data-track-index` for the Studio lane only). Visibility is keyed off `data-start`/`data-duration`; paint order is CSS `z-index`/DOM order. Full-frame `.clip { position:absolute; inset:0; }`.
- Timeline: one finite `gsap.timeline({ paused: true })`, register as `window.__timelines["main"] = tl` **after** adding all tweens; `tl.seek(0)` at the end. Never use `setInterval`, `requestAnimationFrame`, `Date.now()`, `Math.random()`, network fetches or media `.play()`. Use seeded PRNG only if randomness is truly needed.
- Audio: `<audio id="..." src="./assets/music/track.mp3" data-start="0" data-duration="<seconds>" data-track-index="0"></audio>` as a direct child of the root. Do not put `class="clip"` on it. For `<video>`/`<audio>` trimming use `data-media-start` (not `data-playback-start`).
- Every frame must be reproducible by direct seeking: use `fromTo()`, explicit tween positions and `onUpdate` driven purely by a tweened state value (see audio-reactive pattern).
- Timeline `onUpdate` driver (how audio-reactive work is done):
  ```js
  const state = { t: 0 };
  tl.to(state, { t: DUR, duration: DUR, ease: "none", onUpdate: render }, 0);
  ```
  `render()` reads `state.t`, maps it to baked analysis frames, and writes DOM styles. Works for forward playback, random seeks and frame stepping.
- Fonts: always local `@font-face` files via `<link rel="stylesheet" href="./assets/fonts/fonts.css">` (Google Fonts at render time is a network/latency risk). Bundled in `assets/fonts/`: **Silkscreen** (400/700 pixel font), **Space Grotesk** (700 file serving 400/500/700), **JetBrains Mono** (400 file serving 400/700). GSAP 3.15 is bundled at `assets/vendor/gsap.min.js` — use local `<script src>`, no CDN.
- Lint/check expectations: 0 errors; a couple of advisory `nested_structure_needs_subcomposition` / `text_below_floor` / `line_unread` warnings are normal for single-file compositions. Treat real errors and Layout/Contrast failures as blockers.

## Audio-reactive visualizer pipeline (baked FFT)

HyperFrames cannot listen to audio during render. Instead: **analyze the audio file offline → bake per-frame numbers → drive DOM from those numbers inside the GSAP timeline → mux the audio back in.**

1. **Decode + analyze**: `node <skill>/scripts/analyze-audio.mjs <audio> --out assets/viz-data.js --duration <composition seconds> --fps 30 --bars 28`
   - ffmpeg decodes mono 44.1 kHz float; a 4096-point Hann-windowed FFT is taken for every video frame.
   - 28 log-spaced bands (45 Hz → 13 kHz), per-band percentile normalisation, fast attack / slow release smoothing, peak-hold caps, bass/mid/high envelopes, 64-point oscilloscope trace.
   - Writes `window.__VIZ = { fps, frames, bars, duration, data[frames][bars], peak[frames][bars], wave[frames][64], bass[], mid[], high[] }` (0..1 levels; wave in −0.9..0.9).
2. **Composition** (`assets/templates/hyperamp.html`, copied to `index.html`): a Winamp-style "HYPERAMP" player — beveled window, titlebar, seamless marquee, lime LED elapsed clock + progress ticks, stats panel, BASS/MID/HIGH block meters, 28 segmented spectrum bars (green→yellow→red gradient via repeating-linear-gradient mask), peak caps, oscilloscope SVG, bass-reactive wallpaper glows and window halo.
3. **Per-frame driver** in `index.html`: interpolates between analysis frames (`f0`, `f1`, `k`), sets bar heights (`style.height` so LED segments keep a constant 19 px pitch), peak cap positions, level blocks, oscilloscope `points`, clock `mm:ss`, progress ticks, glow opacity/scale and halo box-shadow. Marquee scroll is a plain GSAP tween measuring `scrollWidth / 2`.
4. **Audio**: `<audio src="./assets/music/track.*" data-start="0" data-duration="<duration>">`; HyperFrames mixes it into the MP4. Data duration and composition/audio duration must match; mp3 decoder padding (~0.04 s) is handled by passing `--duration`/rounding to 2 decimals.
5. **Determinism**: data is static JS and updates are pure functions of timeline time → identical output on every render, perfect sync, seek-safe.

Details, data schema, full driver code and customisation recipes (palette, bar count, portrait 9:16, swapping tracks, beat flashes) live in `references/audio-reactive-pipeline.md`.

**Demo track fallback**: `node <skill>/scripts/make-synth-track.mjs <out.wav>` synthesizes a deterministic 16 s, 120 BPM synthwave loop ("Neon Circuit": four-on-the-floor kick, sidechained saw/square bass, pads, 16th arps with ping-pong delay, snare, hats, riser, breakdown bar 6, crash at 14 s), normalised to 0.92 peak. `new-project.sh` uses it when `--audio` is omitted.

## Swapping the music in an existing project

1. Copy the new file to `assets/music/track.<ext>` (or keep the old name and overwrite), update `src` on `<audio>`.
2. Re-run `analyze-audio.mjs` on it with the desired `--duration` (and `--fps` matching `data-fps`) → overwrites `assets/viz-data.js`.
3. Update `data-duration` on the root, every full-length clip and `<audio>`; update `{{DURATION}}` text baked into captions/marquee (in a scaffolded project the text is literal, e.g. `16 SECONDS`) and check the clock `Math.floor(DUR - 0.001)` clamp.
4. Run `check`, snapshot key moments, re-render. For a quick multi-project flow, just run `new-project.sh` again with the new audio.

## Live audio warning

If the user asks for bars that react to **whatever is currently playing on the computer** (Spotify/browser/system output) in real time, HyperFrames alone cannot do that: it is an offline renderer. Explain the split: HyperFrames = pre-rendered, perfectly synced music video from an audio file; live overlay = loopback capture (PipeWire/PulseAudio monitor, WASAPI loopback, BlackHole) + Web Audio `AnalyserNode` + canvas in OBS / always-on-top window, or projectM/Butterchurn for MilkDrop visuals. Offer both paths rather than trying to force Web Audio into a HyperFrames render.

## Bundled scripts

| Script | Purpose |
| --- | --- |
| `scripts/setup-env.sh [workspace]` | Idempotent: ensures ffmpeg+ffprobe (system or static in `.tools/`), private `.cache/hyperframes`, system Chrome path, writes `.tools/env.sh`. |
| `scripts/new-project.sh <name> [--audio FILE] [--title ...] [--subtitle ...] [--duration SEC] [--fps N]` | Scaffolds a complete HyperAmp visualizer project from the bundled template, generates/analyzes audio, bakes `assets/viz-data.js`. |
| `scripts/analyze-audio.mjs <audio> [--out FILE] [--duration SEC] [--fps 30] [--bars 28] [--fmin 45] [--fmax 13000] [--wave-points 64]` | Offline FFT baker → `assets/viz-data.js` (`window.__VIZ`). Works on mp3/wav/m4a/flac/ogg via ffmpeg. |
| `scripts/make-synth-track.mjs [out.wav]` | Deterministic 16 s synthwave demo track generator. |

## Bundled assets

- `assets/templates/hyperamp.html` — parameterised visualizer template with tokens `{{TITLE}}`, `{{SUBTITLE}}`, `{{DURATION}}`, `{{AUDIO_SRC}}`, `{{FPS}}`, `{{BARS}}`.
- `assets/skeleton/` — `hyperframes.json`, `package.json` (`__NAME__` token), `AGENTS.md`, `CLAUDE.md` copied into new projects.
- `assets/fonts/` — `fonts.css` + woff2 files listed above; `assets/vendor/gsap.min.js` (GSAP 3.15.0).

## Reference implementations on this machine (read when you need inspiration)

- `/home/zoilo/Documents/Default Project/hyperamp` — 16 s audio-reactive Winamp-style visualizer with baked FFT data (`tools/make-track.mjs` is the combined synth+analyze original). Rendered: `renders/hyperamp-visualizer.mp4`.
- `/home/zoilo/Documents/Default Project/hyperframes-demo` — 12 s, 3-scene motion-graphic reel ("MOTION WRITTEN IN CODE" title → animated pipeline bar chart → "HYPERFRAMES" outro), no audio. Good reference for kinetic typography, SVG orbits, counters, scene exits. Rendered: `renders/motion-study.mp4`.

## Reference files

- `references/composition-contract.md` — full HTML schema, attributes, media rules, nested compositions, determinism, render flags, validation behavior.
- `references/audio-reactive-pipeline.md` — data schema, analyzer internals, driver code, template anatomy, customisation recipes, sync verification.
- `references/environment.md` — this machine's toolchain, env setup, paths, preview/render lifecycle, timings, useful commands.
- `references/troubleshooting.md` — every error/warning seen in practice and its fix (ffmpeg, Chrome cache, contrast, layout flags, clocks, audio probing, etc.).

## Pre-delivery checklist

- [ ] `.tools/env.sh` sourced (or setup-env run) — ffmpeg/ffprobe and Chrome env present.
- [ ] `npx --yes hyperframes@0.10.46 check` → 0 errors (warnings reviewed).
- [ ] `snapshot` frames inspected at start, middle, transitions and end.
- [ ] `render` completed; `ffprobe` confirms expected duration/resolution/fps and an audio stream for music projects; audio not silent via `volumedetect`.
- [ ] Frames extracted from the final MP4 look right; files referenced with paths (`renders/...mp4`, `index.html`, `assets/...`).
- [ ] Studio preview handed off with URL if the user wants to edit live, or stopped when finished.
