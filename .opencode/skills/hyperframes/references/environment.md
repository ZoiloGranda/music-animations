# Environment & toolchain notes (this machine)

Observed on 2026-12-16 while building the demo projects. Re-run `doctor`/`setup-env.sh` if the machine changes.

## Machine snapshot

| Item | Value |
| --- | --- |
| OS / user | Linux, `zoilo`, workspace `/home/zoilo/Documents/music-animations` |
| Node / npm | v26.1.0 / 11.13.0 (`npx`, `npm` work; HyperFrames needs Node ≥ 22.19) |
| CPU / RAM | 8 cores (i7-7700HQ), 15.5 GB RAM |
| System ffmpeg | **Not installed** (`ffmpeg`/`ffprobe` absent from PATH; no sudo without password) |
| System Chrome | `/usr/bin/google-chrome` and `/usr/bin/google-chrome-stable` present |
| `~/.cache` problem | group-writable, so HyperFrames refuses to use/install a browser under it; always set `HYPERFRAMES_CACHE_DIR` to a private cache |
| Python audio libs | Not installed (no numpy/scipy); use Node scripts in this skill |
| HyperFrames CLI | `npx --yes hyperframes@0.10.46` (≈ 0.10.46 at time of writing); each project's `package.json` pins this version |
| Workspace tools | `.tools/` (static ffmpeg/ffprobe, `env.sh`), `.cache/hyperframes/` (mode 700, render/browser cache) — created by `scripts/setup-env.sh` |

## One-time (and repeatable) setup

```bash
bash /home/zoilo/Documents/music-animations/.opencode/skills/hyperframes/scripts/setup-env.sh
source /home/zoilo/Documents/music-animations/.tools/env.sh
```

`setup-env.sh`:
1. If ffmpeg or ffprobe is missing from PATH, runs `npm install --prefix <workspace>/.tools ffmpeg-static ffprobe-static` and symlinks `ffmpeg`/`ffprobe` into `.tools/bin`. (Current binaries: ffmpeg 7.0.2-static, ffprobe 4.0.2-static.)
2. Creates `<workspace>/.cache/hyperframes` with mode 700 and ensures parent dirs are not group/other writable.
3. Picks `HYPERFRAMES_BROWSER_PATH` from `HYPERFRAMES_BROWSER_PATH` env or the first existing system Chrome/Chromium.
4. Writes `<workspace>/.tools/env.sh`:
   ```bash
   export PATH="<workspace>/.tools/bin:$PATH"
   export HYPERFRAMES_CACHE_DIR="<workspace>/.cache/hyperframes"
   export HYPERFRAMES_FFMPEG_PATH="<workspace>/.tools/bin/ffmpeg"
   export HYPERFRAMES_FFPROBE_PATH="<workspace>/.tools/bin/ffprobe"
   export HYPERFRAMES_BROWSER_PATH="/usr/bin/google-chrome"
   ```
5. Idempotent; safe to re-run. Source `.tools/env.sh` at the start of every shell session / before every HyperFrames or analyzer command.

> If `/tmp/opencode/bin` symlinks exist from earlier work they may vanish on reboot; `.tools/` inside the workspace is the persistent solution used by this skill.

## Why each env var matters

- **PATH → .tools/bin**: `check` reads audio via ffprobe (`audio_source_unreadable` without it), `render` needs ffmpeg for capture/encode/mix, `analyze-audio.mjs` decodes with ffmpeg.
- **HYPERFRAMES_FFMPEG_PATH / HYPERFRAMES_FFPROBE_PATH**: HyperFrames' own binary lookup (`findFfBinary`) only trusts a limited set of PATH directories and does not scan `.tools/bin` under the home folder, so `doctor` reports FFmpeg/FFprobe missing even when `ffmpeg` is on PATH. These explicit variables make `doctor` and every internal lookup resolve the static binaries reliably (without them, `check`/`render` usually still work via PATH, but `doctor` looks broken).
- **HYPERFRAMES_CACHE_DIR**: without it, `render` aborts with `Chrome not found` and the explanation that `~/.cache` is group-writable. `snapshot`/`check` previously fell back to system Chrome, but `render`'s browser manager requires the private cache or `HYPERFRAMES_BROWSER_PATH`.
- **HYPERFRAMES_BROWSER_PATH=/usr/bin/google-chrome**: headless rendering uses installed Chrome in "screenshot mode" (faster optimized `chrome-headless-shell` path is unavailable; logs contain a non-fatal note about `HeadlessExperimental.beginFrame`). Using the system Chrome avoids downloading a second browser.

## Performance expectations (8 cores, software/GPU-auto)

| Job | Time |
| --- | --- |
| `check` (12–16 s composition) | ~20–40 s (opens browser, samples frames) |
| `snapshot` 7 frames | ~15–25 s |
| `render` 12 s @ 1080p30, no audio | ~31 s (4.7 MB) |
| `render` 16 s @ 1080p30, with AAC audio | ~53 s (14.4 MB; audio mix ≈ 2 s) |
| `analyze-audio.mjs` 16 s | < 1 s |

Capture runs 3 workers with streaming encode; progress lines use `@hf-progress` and a bar. Keep timeouts generous (render 5–15 min for longer clips).

## Preview / Studio lifecycle

```bash
source <workspace>/.tools/env.sh
cd <project>
npx --yes hyperframes@0.10.46 preview --background   # prints Studio URL, e.g. http://localhost:3003/#project/<name>
npx --yes hyperframes@0.10.46 preview --status       # verify PID/URL
npx --yes hyperframes@0.10.46 preview --stop         # stop when review is over
```

- Use `--background` (never a foreground `npm run dev` wrapper) for agent handoff. State lives under `HYPERFRAMES_CACHE_DIR/state/hyperframes/previews/`; source the same env for `--status/--stop`.
- Ports: first running preview on the machine took 3002 (`hyperframes-demo`), second 3003 (`hyperamp`); new projects get the next free port. If `--status` fails to find a preview, check your env/cache dir.
- The desktop app (`hyperframes open`) cannot edit while a preview runs (`preview --stop` first).

## Useful command cheat sheet

```bash
source /home/zoilo/Documents/music-animations/.tools/env.sh

# scaffold a visualizer
bash /home/zoilo/Documents/music-animations/.opencode/skills/hyperframes/scripts/new-project.sh my-song \
  --audio /path/song.mp3 --title "MY SONG" --duration 30

cd /home/zoilo/Documents/music-animations/my-song
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 preview --background
npx --yes hyperframes@0.10.46 render --output renders/my-song.mp4
ffprobe -v error -show_entries format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,channels -of default=noprint_wrappers=1 renders/my-song.mp4
```

## Bundled fonts (local, no network at render time)

`assets/fonts/fonts.css` + woff2 files copied to every new project:

| Family | Files | Weights exposed | Use |
| --- | --- | --- | --- |
| Silkscreen | `silkscreen-400.woff2`, `silkscreen-700.woff2` | 400, 700 | pixel/LED-style HUD text, time display, marquee, stats |
| Space Grotesk | `space-grotesk-700.woff2` | 400/500/700 (same file declared three times) | headlines/body in motion-graphic reels |
| JetBrains Mono | `jetbrains-mono-400.woff2` | 400/700 (same file declared twice) | monospace captions/kickers |

GSAP 3.15.0 is vendored at `assets/vendor/gsap.min.js` (73 KB) and loaded with a local `<script src>`.

## Network use

- npx fetches HyperFrames CLI into `~/.npm/_npx` (already cached after first run).
- `setup-env.sh` may `npm install` ffmpeg-static/ffprobe-static (already installed under `.tools/` once done).
- Rendering and analysis are fully offline once tools/env/assets exist. Avoid CDN scripts/fonts inside compositions.
