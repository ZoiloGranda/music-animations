# music-animations

Workspace for music-reactive animations generated with [HyperFrames](https://hyperframes.heygen.com/) (HTML + CSS + GSAP → MP4).

Everything needed to start in a fresh session lives in this folder — nothing was installed globally.

## Projects

### `hyperamp-live/` — live desktop app (Tauri v2) + offline HyperFrames render

A Winamp-style visualizer that reacts **in real time** to whatever is playing on the computer
(Spotify, browser, VLC…), plus the same composition rendered offline by HyperFrames.

- **Run the app:** `bash hyperamp-live/scripts/run-app.sh` (syncs the live frontend, builds if
  needed and launches; add `--debug` for analyzer/render diagnostics on stdout).
  Keys: `F`/`F11` fullscreen, `Esc` leave fullscreen, `T` always-on-top.
  Binary: `.tools/tauri/target/release/hyperamp-live`.
- **Installers:** `bash hyperamp-live/scripts/bundle.sh` → `.deb` + `.AppImage` under
  `.tools/tauri/target/release/bundle/`.
- **Offline video:** `hyperamp-live/renders/hyperamp-live.mp4` (1080p30, 16 s demo track) —
  regenerate with the usual `hyperframes check / snapshot / render` inside the project.
- **How it works:** `hyperamp-live/index.html` stays a pure deterministic HyperFrames
  composition; `scripts/sync-live.mjs` injects `app/live-runtime.js` + `app/live.css` to build
  the Tauri frontend (`live/`). Rust (`src-tauri/`) captures the PipeWire monitor of the default
  sink (`pw-record --target @DEFAULT_SINK@ -P stream.capture.sink=true …`), runs the 60 Hz
  28-band FFT (`analyzer.rs`) and streams frames to the webview, which `seek()`s the
  composition's own GSAP timeline in real time. Full details, env vars and tuning live in
  `hyperamp-live/README.md`.
- **Tauri toolchain (no root needed):** Rust (rustup) in `.tools/tauri/rust/`, Ubuntu `-dev`
  packages extracted into `.tools/tauri/sysroot/`, env in `.tools/tauri-env.sh`
  (`source .tools/env.sh && source .tools/tauri-env.sh`). Build artifacts go to
  `.tools/tauri/target/`. `.gitignore` keeps all of `.tools/`, `.cache/`, `live/`, `node_modules/`
  and `src-tauri/target/` out of git.

## What's inside

```
music-animations/
├── AGENTS.md                     # tells agents in this folder to load the `hyperframes` skill
├── README.md
├── .gitignore
├── .opencode/skills/hyperframes/ # the project-local skill (only available in this folder)
│   ├── SKILL.md
│   ├── references/               # composition contract, audio pipeline, environment, troubleshooting
│   ├── scripts/                  # setup-env.sh, new-project.sh, analyze-audio.mjs, make-synth-track.mjs
│   └── assets/                   # HyperAmp template, project skeleton, local fonts, GSAP 3.15
├── hyperamp-live/                # Tauri desktop app + HyperFrames composition (see above)
│   ├── index.html                # composition (offline) with live hook __AMP_LIVE__
│   ├── app/                      # live runtime + live-only CSS (injected into live/ at build)
│   ├── src-tauri/                # Rust: PipeWire capture, live FFT, window commands
│   ├── scripts/                  # sync-live.mjs, run-app.sh, bundle.sh, make-icon.mjs
│   ├── assets/, compositions/, renders/hyperamp-live.mp4
│   └── live/                     # GENERATED Tauri frontend (gitignored)
├── .tools/                       # created on first setup: static ffmpeg/ffprobe + env.sh
│   └── tauri/                    # rustup toolchain, local sysroot, Cargo target, tauri-env.sh
└── .cache/hyperframes/           # private Chromium/render cache (mode 700)
```

## Start a new visualizer

Open a new OpenCode session in this folder and ask for the animation, or run manually:

```bash
source /home/zoilo/Documents/music-animations/.tools/env.sh
# If .tools/env.sh does not exist yet:
# bash .opencode/skills/hyperframes/scripts/setup-env.sh

# 1. Scaffold a project (with your own song)
bash .opencode/skills/hyperframes/scripts/new-project.sh neon-nights \
  --audio /path/to/song.mp3 --title "NEON NIGHTS" --subtitle "MY MIX" --duration 30

# No audio handy? Omit --audio to synthesize the 16 s "Neon Circuit" demo loop.
# 2. Validate, preview frames, render
cd neon-nights
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 render --output renders/neon-nights.mp4
```

- Output: `<project>/renders/<name>.mp4` (music mixed in).
- Live Studio preview: `npx --yes hyperframes@0.10.46 preview --background` (prints URL), `--status`, `--stop`.
- To change the song later: overwrite `assets/music/track.*`, re-run `analyze-audio.mjs` on it, update durations in `index.html`, or simply scaffold another project.

## What it produces

A retro Winamp-style "HYPERAMP" player: 28-band segmented LED spectrum analyzer with peak-hold caps, BASS/MID/HIGH meters, oscilloscope, elapsed clock, scrolling marquee and bass-pulsing wallpaper. Bars are driven by per-frame FFT data baked from the audio file, so the render is deterministic and perfectly in sync. Edit `index.html` (HTML/CSS/GSAP) to restyle or redesign it.

> **Note:** HyperFrames produces a rendered music video synced to an audio file. It does not react to live audio playing on the computer in real time; that needs a live overlay (loopback audio capture + Web Audio + canvas/OBS). The skill explains both options.

## Scope / removal

The skill lives only in `.opencode/skills/hyperframes/` inside this workspace and is auto-discovered by OpenCode for sessions opened here. Deleting that folder removes the skill; deleting `.tools/` and `.cache/` removes the local toolchain and cache.
