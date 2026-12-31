# music-animations workspace — agent instructions

This folder is the workspace for music-reactive animations built with **HyperFrames** (HTML + CSS + GSAP → MP4).

## Load the project-local skill first

Before creating, editing, validating or rendering anything here, load the `hyperframes` skill:

- OpenCode: call the `skill` tool with id `hyperframes` (it is discovered only when the working directory is this folder or a subfolder).
- Other harnesses / plain reading: read `.opencode/skills/hyperframes/SKILL.md` and the references it points to.

The skill is intentionally project-local (`.opencode/skills/hyperframes/`) and is not installed globally. It bundles:

- `SKILL.md` — workflow, golden path, composition contract, audio-reactive pipeline, live-audio caveat.
- `references/` — composition contract, audio-reactive FFT pipeline/customisation, environment/toolchain notes, troubleshooting.
- `scripts/setup-env.sh` — ffmpeg/ffprobe + private Chrome cache + `.tools/env.sh`.
- `scripts/new-project.sh` — scaffold a ready-to-render Winamp-style visualizer from any audio file.
- `scripts/analyze-audio.mjs` — bake per-frame FFT data (`assets/viz-data.js`).
- `scripts/make-synth-track.mjs` — deterministic 16 s demo synthwave loop.
- `assets/` — visualizer template, project skeleton, local fonts, vendored GSAP 3.15.

The workspace also has the `frontend-design` skill (`.agents/skills/frontend-design/`, pinned in `skills-lock.json`) for UI/visual design work.

## Session quick start

```bash
source /home/zoilo/Documents/music-animations/.tools/env.sh   # mandatory: ffmpeg/ffprobe + private Chrome cache
# (if missing: bash .opencode/skills/hyperframes/scripts/setup-env.sh)

bash .opencode/skills/hyperframes/scripts/new-project.sh my-song \
  --audio /path/to/song.mp3 --title "MY SONG" --duration 30

cd my-song
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps   # then LOOK at contact-sheet.jpg
npx --yes hyperframes@0.10.46 render --output renders/my-song.mp4
```

## Live desktop app (`musani/`)

`musani/` is a Tauri v2 desktop app whose composition is also a valid HyperFrames
project. See `musani/README.md` for the architecture/tuning deep dive and the root
`README.md` for user/developer docs. Keep these rules when touching it:

- **`index.html` must stay deterministic.** `hyperframes check` fails on `requestAnimationFrame`,
  `performance.now()`, `setTimeout`, CSS transitions, etc. inside the composition. All live-only
  code (rAF loop, Tauri events, wall clock, status UI, perf CSS overrides, color themes, extra
  animation modes) lives in `app/live-runtime.js` + `app/live.css` + `app/themes.js` +
  `app/modes/*.js` (concatenated into `live/modes.js`) and is injected into the generated
  `live/` folder by `scripts/sync-live.mjs`;
  `index.html` only exposes the hook `window.__AMP_LIVE__` (`{ duration, getFrame() }`) and
  themeable CSS custom properties (`--lime`, `--bar-gradient`, `--scope-line`, …). Re-run
  `hyperframes check` after every `index.html` edit.
- Live audio capture is native PipeWire: `pw-record --target <target> -P
  stream.capture.sink=true --raw --format f32 --rate 44100 --channels 2 --latency 1024 -`.
  Without `stream.capture.sink=true` a native capture stream silently falls back to the
  microphone. At 44.1 kHz stereo f32, parse frames as 2×f32le and mix to mono.
- Audio-device handling lives in `src-tauri/src/audio.rs` (`list_audio_sources` via `pw-dump`,
  `pw-metadata -n default -m` watcher for default-sink changes, target state + restart
  generation) and `app/live-runtime.js` (Source picker). Capture emits a `silent` status when
  live but below ~−60 dBFS RMS for 2 s, shown as `NO SIGNAL · SOURCE IS SILENT`.
- Live analysis lives in `src-tauri/src/analyzer.rs` (Rust port of `analyze-audio.mjs`:
  4096 FFT, 28 log bands 45 Hz–13 kHz, attack/release, peaks, bass/mid/high, 64-pt wave) with
  an adaptive per-band ceiling instead of track percentiles and a −84 dB silence gate.
- Tauri build needs the workspace-local toolchain: `bash musani/scripts/setup-toolchain.sh`
  (idempotent; installs no-root rustup + extracted `-dev` sysroot under `.tools/tauri/`, npm
  deps, and writes `.tools/tauri-env.sh`). Build artifacts and the binary go to
  `.tools/tauri/target/`. Run: `bash musani/scripts/run-app.sh`; bundle:
  `bash musani/scripts/bundle.sh`. Offline HyperFrames rendering additionally needs
  `bash .opencode/skills/hyperframes/scripts/setup-env.sh` once (writes `.tools/env.sh`).
- WebKitGTK (not Chromium) renders the Tauri webview: keep large blurs / drop-shadows /
  animated box-shadows out of the live path (override in `app/live.css`), and leave
  `WEBKIT_DISABLE_DMABUF_RENDERER` unset unless the window is blank on a Nvidia-only system.
  `run-app.sh` also exports `MALLOC_ARENA_MAX=2` to limit WebKitGTK worker-thread arena growth.
- Automated checks from `musani/`: `npm test` (version sync, `node --check` over
  `app/**/*.js` + `scripts/*.mjs`, headless-Chrome smoke test of every canvas mode × theme in
  `tests/modes-smoke.html`), `cargo test --manifest-path src-tauri/Cargo.toml --locked`
  (analyzer/audio unit tests), and `npx --yes hyperframes@0.10.46 check`. CI runs them in
  `.github/workflows/ci.yml`; pushing a `v*` tag runs `.github/workflows/release.yml`
  (verifies the version and attaches the `.deb` + `.AppImage`). The app version is
  single-sourced in `musani/package.json` (`npm run version:check`,
  `npm run version:set -- <version>`; `scripts/version.mjs`).
- Testing the live path: `bash musani/scripts/run-app.sh --debug` (sets
  `MUSANI_DEBUG_FRAMES=1 MUSANI_DEBUG_RENDER=1`; or export them manually) and play audio via
  `pw-play` (goes to the default sink → monitor); `[frame]`/`[render]` lines on stdout show
  analyzer and renderer state (including selected mode/theme). To screenshot the real window,
  raise it and use any X capture tool, e.g.
  `ffmpeg -f x11grab -draw_mouse 0 -video_size 1280x720 -i :0.0+<x>,<y> -frames:v 1 shot.png`
  (`xwd` can be unreliable with WebKitGTK's compositor).

## Rules

- Keep the live app in `musani/` and standalone HyperFrames visualizers as subfolders of this workspace (currently `feel-good-fm/`, `neon-corridor/`); do not put projects inside `.opencode/skills/hyperframes/`. Each project has its own `README.md`/`AGENTS.md`.
- Keep `.tools/` and `.cache/` (generated by `setup-env.sh` / the Tauri setup) inside this workspace so the toolchain stays self-contained; `.gitignore` excludes them from git.
- Always `source .tools/env.sh` before HyperFrames/ffmpeg work: it pins the workspace ffmpeg/ffprobe, exports the private `HYPERFRAMES_CACHE_DIR` (required because `~/.cache` is group-writable) and sets the Chrome path. Re-run `bash .opencode/skills/hyperframes/scripts/setup-env.sh` if `.tools/env.sh` is missing.
- Rendered `renders/*.mp4` files carry audio; verify with `ffprobe`/`ffmpeg` and inspect frames from the final MP4 before delivering.
- HyperFrames cannot react to live system audio in real time; it renders pre-analyzed, audio-synced videos. "Live" visuals here are done by the Tauri desktop shell (`musani/`): system-audio loopback capture (`pw-record` sink monitor) → Rust FFT → events → the composition's GSAP timeline seeked in real time. Pure browser pages can only use tab-audio sharing / mic / file input.
