# Musani

A Winamp-style music visualizer for the Linux desktop that reacts **in real time** to whatever
is playing on your computer — Spotify, a browser tab, VLC, a game, anything routed to your
speakers. It is a native-feeling [Tauri v2](https://tauri.app/) app: a small Rust backend
captures your system audio output through PipeWire, runs a 60 Hz 28-band FFT and streams the
analysis to a webview, which drives a [HyperFrames](https://hyperframes.heygen.com/)
(HTML/CSS + GSAP) composition live.

The **same composition** also renders offline, frame by frame, to an MP4 with HyperFrames —
see [Offline MP4](#5-offline-mp4-hyperframes) — so one `index.html` gives both the live desktop
app and a perfectly synced music video.

![Musani reacting to system audio](docs/screenshot-live.png)

---

## Install (users)

Grab the latest release from
**[github.com/ZoiloGranda/music-animations/releases/latest](https://github.com/ZoiloGranda/music-animations/releases/latest)**.
Two Linux x86_64 packages are published:

| Asset | Format | Best for |
| --- | --- | --- |
| `Musani-x86_64.AppImage` | Portable single file (~75 MB) | Any glibc distro (Fedora, Arch, Ubuntu, …) |
| `musani_<version>_amd64.deb` | Debian package (~2.7 MB) | Debian / Ubuntu (tiny download, uses system libraries) |

**What it needs to run**

- A Linux desktop session with **PipeWire** and its `pw-record` tool — the app records the
  monitor of your default audio output device. Debian/Ubuntu package: `pipewire-bin`
  (usually already installed on modern desktops).
- The **`.deb`** pulls in its own runtime dependencies automatically (`libwebkit2gtk-4.1-0`,
  `libgtk-3-0`, `pipewire-bin`).
- The **AppImage** bundles GTK/WebKitGTK; it only needs `pw-record` on the system and either
  FUSE or the `APPIMAGE_EXTRACT_AND_RUN=1` fallback below.

### Option A — AppImage (any distribution)

```bash
# 1. Download the AppImage from the latest release page, then:
chmod +x Musani-x86_64.AppImage
./Musani-x86_64.AppImage
```

- **No FUSE?** (`dlopen(): error loading libfuse.so.2` or nothing happens on older/newer
  setups) run it extracted instead:
  ```bash
  APPIMAGE_EXTRACT_AND_RUN=1 ./Musani-x86_64.AppImage
  ```
- **Optional:** to get it in your app launcher, move it to `~/Applications/` and use a desktop
  entry (e.g. `~/.local/share/applications/musani.desktop`):
  ```ini
  [Desktop Entry]
  Type=Application
  Name=Musani
  Comment=Live music-reactive visualizer
  Exec=/home/YOUR_USER/Applications/Musani-x86_64.AppImage
  Icon=musani
  Categories=AudioVideo;Audio;Music;
  Terminal=false
  ```

### Option B — Debian / Ubuntu package

Download `musani_<version>_amd64.deb` from the latest release and install it (replace
`<version>` with the version shown on the release page):

```bash
sudo apt install ./musani_<version>_amd64.deb
```

This installs `/usr/bin/musani`, the **Musani** app-menu entry (Audio & Video →
Music), and the icons. Launch it from your app menu or run:

```bash
musani
```

### Using the app

1. Launch Musani and start playing music in any app on the computer.
2. The default **Spectrum Bars** animation — 28 LED bars, peak caps, BASS/MID/HIGH meters,
   oscilloscope and background glow — follows whatever is going to your **default audio
   output**. It follows default-output changes automatically while running, and the **Source**
   button in the header strip lets you pick another PipeWire output device without restarting
   the app. Use the **Animation** button in the header strip (or press `M`) to cycle through
   **Spectrum Bars** (28 LED bars with peak caps, meters and a scope),
   **Radial Bloom** (28 segmented spokes around a bass-pulsing core with the oscilloscope
   wrapped into a ring), **Neon Horizon** (a synthwave skyline with a striped sun, grid
   floor, reflections and a horizon oscilloscope), **Wave Field** (six glowing oscilloscope
   ribbons across the panel), **Rain Cascade** (28 LED chains pouring from a top rail into a
   scope basin), **Bouncing Balls** (28 glossy rubber balls bouncing on a lit stage floor),
   **Prism Rings** (concentric spectrum rings, dashed orbits and eight glass prism towers),
   **Signal Sweep** (horizontal LED lanes swept left-to-right by a scan head),
   **Echo Waterfall** (a scrolling spectrogram waterfall with drifting mist and a scope
   basin), **Phase Orbit** (a Lissajous phase portrait inside rotating gyro rings with 28
   orbiting band satellites), **Spectrum Tunnel** (28 chamfered neon frames flying outward
   through a perspective tunnel), **Vinyl Turntable** (a spinning 30 rpm record with colored
   groove arcs, rotating label and tonearm), **Constellation** (28 band stars linked by
   energy pulses with meteors and an aurora scope), **DNA Helix** (two twisting strands
   joined by 28 glowing base-pair rungs), **Liquid Blob** (a glossy metaball whose rim
   bulges into 28 liquid lobes with peak droplets), **Smiley Radio** (a centered
   butter-yellow smiley in tomato headphones with no text or player chrome: a 56-bar radial
   spectrum, 3-band VU-meter headphone grills, singing mouth, squints/blinks, oscilloscope
   halo ring, sparkles, twinkling blobs and a theme-reactive stage. Its performance follows
   the music: a calm breakdown with closed serene eyes and a closed smile, a wind-up crouch,
   then a beaming drop with flaring ring/halo and a burst of sparkles), and **Neon Corridor**
   (a walking-camera trip down a black mirror corridor: repeating skylines of seven wide
   vertical neon tower bars grow out of the vanishing point and sweep past the screen edges on soft
   cool-to-warm light sheets — each tower climbs from a cool foot through violet to a lit
   rooftop that rises with its band — while five dotted floor lanes stream outward almost
   edge to edge and a slim oscilloscope trace runs along the bottom; the tower heights,
   floor pulses and atmosphere follow the brighter end of the spectrum while the lower
   foot glow answers the bass). More modes slot into
   the same switcher.
   Tip: the **Laser Magenta** and **Cyber Ice** themes give Prism Rings and Neon Corridor the
   magenta-and-cyan duotone look.
3. Use the **Theme** button (or press `C` / `Shift+C`) to recolor the whole app and the
   animations: **Neon Lime**, **Cyber Ice**, **Sunset Drive**, **Matrix Emerald**,
   **Laser Magenta**, **Deep Forest**, **Sterling Silver** and **Solid Gold**. Your choice
   is remembered between launches.
4. When nothing is playing the visualizer settles to zero within about a second, and a
   `NO SIGNAL · SOURCE IS SILENT` hint appears in the bottom-right corner if capture is live
   but the selected output is silent.

| Control | Action |
| --- | --- |
| Source button (header, top right) | Pick a PipeWire output device, or **Follow default output** (default sink changes restart capture automatically) |
| Animation button (header, top right) or `M` | Switch to the next animation (Spectrum Bars → Radial Bloom → Neon Horizon → Wave Field → Rain Cascade → Bouncing Balls → Prism Rings → Signal Sweep → Echo Waterfall → Phase Orbit → Spectrum Tunnel → Vinyl Turntable → Constellation → DNA Helix → Liquid Blob → Smiley Radio → Neon Corridor); click the arrow for the full list |
| Theme button (header, top right) or `C` / `Shift+C` | Next / previous color theme |
| `1` … `9` | Quick-pick one of the first nine animations (use the Animation arrow for the rest) |
| `F` or `F11` | Toggle fullscreen |
| `Esc` | Leave fullscreen (or close the Source menu) |
| `T` | Toggle always-on-top (overlay mode) |
| OS titlebar | Drag to move; minimize / maximize / close with the native window controls |

The composition is authored at 1920×1080 and scaled to fit the window (letterboxed), so it
stays sharp at any size, including fullscreen on a TV or projector.

A small status line in the bottom-right corner tells you what capture is doing:

| Status | Meaning |
| --- | --- |
| `● LIVE · SYSTEM AUDIO · <device>` | Capture is running (fades out after a few seconds) |
| `◌ CONNECTING TO SYSTEM AUDIO…` | Starting `pw-record` |
| `◌ AUDIO LOST · RECONNECTING…` | PipeWire hiccup / device change; the app restarts capture automatically |
| `◌ NO SIGNAL · SOURCE IS SILENT` | Capture is live but the selected output has no meaningful audio for ~2 s |
| `⚠ …` in red | Capture could not start — see [Troubleshooting](#troubleshooting) |

### Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `MUSANI_AUDIO_TARGET` | `@DEFAULT_SINK@` | Optional launch-time audio source: a PipeWire sink node name (or `@DEFAULT_SINK@`). The in-app **Source** picker can switch devices live and remembers the choice; when this env var is set it takes precedence at launch. |
| `WEBKIT_DISABLE_DMABUF_RENDERER` | unset | Set to `1` only if the window is blank/black (some Nvidia-only setups). Leaving it unset is faster (~40 fps vs ~9 fps on this laptop). |
| `MUSANI_DEBUG_FRAMES=1` | unset | Developer diagnostics: print analyzer stats to stdout. |
| `MUSANI_DEBUG_RENDER=1` | unset | Developer diagnostics: print renderer FPS/bar heights/status to stdout. |

You normally do not need any env var: click **SOURCE** in the header strip to choose
**Follow default output** or a specific PipeWire sink. The env var is still handy for launch
scripts / desktop launchers:

```bash
wpctl status            # find the sink you want, e.g. "SteelSeries Arctis 1 Wireless Analog Stereo"
MUSANI_AUDIO_TARGET=alsa_output.usb-SteelSeries_SteelSeries_Arctis_1_Wireless-00.analog-stereo musani
```

### Troubleshooting

- **Animation stays idle while music plays** — check the bottom-right status: if it says
  `NO SIGNAL · SOURCE IS SILENT`, open the **SOURCE** button and choose the output device that
  is actually playing (or **Follow default output**). Check that the device is not muted
  (`wpctl status`, the `*` marks the default sink) and that `pw-record` is installed
  (`command -v pw-record`; Debian/Ubuntu: `sudo apt install pipewire-bin`). Following the
  default output automatically follows default-sink changes while the app is running; an
  explicitly selected device stays fixed.
- **Window is blank / black** — launch with `WEBKIT_DISABLE_DMABUF_RENDERER=1 musani`
  (or `WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Musani-x86_64.AppImage`). This is a WebKitGTK
  renderer workaround for some Nvidia-only systems.
- **AppImage does not start** — make sure it is executable (`chmod +x`) and try
  `APPIMAGE_EXTRACT_AND_RUN=1 ./Musani-x86_64.AppImage` if FUSE is missing.
- **Capture restarts in a loop** — look at the red status message; usually PipeWire is not
  running (`systemctl --user status pipewire`) or `pw-record` is missing. Launching the app
  from a terminal shows the same messages on stderr.
- **Performance** — the live visual runs in the system WebKitGTK webview (Tauri does not ship
  Chromium); at 1280×720 expect ~60 fps when idle and ~35–45 fps for Spectrum Bars while music
  is playing (the lighter canvas modes such as Wave Field measure ~50–56 fps). See
  [Performance notes](musani/README.md#performance-notes-webkitgtk).

---

## Build & develop

### Prerequisites

- Linux x86_64 with a desktop session, **git**, **Node.js 20+** and npm.
- **Tauri build dependencies** (Rust + WebKitGTK 4.1 / GTK 3 development files). You do **not**
  need sudo: `scripts/setup-toolchain.sh` installs a minimal Rust toolchain via rustup into
  `.tools/tauri/rust` if `cargo` is missing, and if the system lacks the WebKitGTK `-dev`
  packages it downloads the Ubuntu/Debian `-dev` closure with `apt-get download` and extracts
  it into `.tools/tauri/sysroot`. Everything stays inside the gitignored `.tools/` folder.
- If you prefer system packages (and have sudo), install them once and the same script will
  just detect them:

  ```bash
  sudo apt install libwebkit2gtk-4.1-dev libjavascriptcoregtk-4.1-dev libgtk-3-dev \
    libsoup-3.0-dev libglib2.0-dev libxdo-dev librsvg2-dev libssl-dev \
    libayatana-appindicator3-dev build-essential curl pkg-config
  # Rust via https://rustup.rs (or let setup-toolchain.sh install a local copy)
  ```

- For the offline MP4 render only: `ffmpeg`/`ffprobe` and the HyperFrames toolchain, which the
  workspace-local skill script sets up in `.tools/` (no sudo):

  ```bash
  bash .opencode/skills/hyperframes/scripts/setup-env.sh
  ```

### 1. Clone and one-time setup

```bash
git clone https://github.com/ZoiloGranda/music-animations.git
cd music-animations
bash musani/scripts/setup-toolchain.sh
```

`setup-toolchain.sh` is idempotent (~45 s from scratch, instant afterwards). It:

1. ensures Rust is available (system `cargo`, or rustup into `.tools/tauri/rust/`),
2. ensures WebKitGTK 4.1 / GTK 3 dev files are available (system pkg-config, or a local
   sysroot in `.tools/tauri/sysroot/`),
3. installs the npm dev dependencies (`@tauri-apps/cli`) in `musani/`,
4. writes `.tools/tauri-env.sh` — exports `CARGO_TARGET_DIR=.tools/tauri/target` and the
   toolchain/`PKG_CONFIG_*` variables so the build is self-contained and reproducible.

Everything it creates lives under `.tools/`, which is gitignored. Delete `.tools/` to start
over.

### 2. Run the app in development

```bash
bash musani/scripts/run-app.sh
```

That script builds the generated live frontend (`scripts/sync-live.mjs`), compiles the Tauri
app in release mode (`tauri build --no-bundle`; first build ~3 min, incremental ~30–45 s) and
launches the binary from `.tools/tauri/target/release/musani`. If the toolchain is not
set up yet it runs `setup-toolchain.sh` automatically.

```bash
bash musani/scripts/run-app.sh --debug      # + [frame] analyzer and [render] FPS diagnostics on stdout
bash musani/scripts/run-app.sh --no-build   # launch the existing binary
bash musani/scripts/run-app.sh --bundle     # build .deb + .AppImage installers (see below)
```

Manual equivalent, if you want the individual steps:

```bash
source .tools/tauri-env.sh
cd musani
npm run sync:live            # regenerate live/ from index.html + app/
npx tauri build --no-bundle  # compile Rust + embed live/
"$CARGO_TARGET_DIR/release/musani"
```

### 3. Where to change what

| I want to change… | Edit this |
| --- | --- |
| The look, layout, colours, animations, SVG scope, offline text | `musani/index.html` (HTML/CSS + GSAP timeline) |
| Live animation modes (Spectrum Bars is the composition; extra modes render on a canvas) and future modes | `musani/app/modes/*.js` (`00-core.js` shared helpers + one file per mode; call `M.define({ id, label, create(canvas) })`) |
| Live color themes for the app chrome and all animations | `musani/app/themes.js` (`DEFINITIONS`: accents, surfaces, bar/segment palettes) |
| Live-only text (header strip, stats panel), mode/theme buttons, status line, keyboard shortcuts, live loop | `musani/app/live-runtime.js` |
| Live-only CSS and WebKit performance overrides | `musani/app/live.css` |
| How the bars feel: band range, smoothing (attack/release), peak decay, auto-gain range, silence gate, FFT size | constants at the top of `musani/src-tauri/src/analyzer.rs` |
| Audio capture (PipeWire target, `pw-record` arguments, respawn/backoff), 60 Hz tick, window commands | `musani/src-tauri/src/main.rs` |
| Window title/size, app identifier, bundle metadata, `.deb` dependencies | `musani/src-tauri/tauri.conf.json` |
| App icon artwork | `musani/scripts/make-icon.mjs` → `cd musani && npm run app:icon` |
| The offline demo song | Replace `musani/assets/music/neon-circuit.wav`, re-bake `assets/viz-data.js` with the skill's `analyze-audio.mjs`, update `data-duration`/marquee duration text in `index.html` if the length changes |
| Building the live frontend from the composition | `musani/scripts/sync-live.mjs` |

After any change to `index.html`, `app/` or `src-tauri/`, just run
`bash musani/scripts/run-app.sh` again — it regenerates `live/` and rebuilds.

### 4. Rules when editing the composition

- **`index.html` must stay deterministic.** HyperFrames renders it frame by frame, and
  `hyperframes check` rejects `requestAnimationFrame`, `performance.now()`, `Date.now()`,
  `setTimeout`/`setInterval`, CSS `transition`, network fetches and unseeded randomness inside
  a composition. All live-only code (the rAF loop, Tauri events, wall clock, status UI,
  perf CSS, color themes and canvas animation modes) lives in `musani/app/` and is
  injected only into the generated `live/` folder. `index.html` just checks for the
  `window.__AMP_LIVE__` hook (`{ duration, getFrame() }`) that the injected runtime defines;
  without it (offline render, HyperFrames Studio) it uses the baked `assets/viz-data.js` as
  usual. Colours in the composition come from CSS custom properties declared in `:root` (the
  offline default is Neon Lime); `app/themes.js` overrides them in the live app.
- Keep fonts and libraries local: `assets/fonts/fonts.css` (Silkscreen, Space Grotesk,
  JetBrains Mono) and `assets/vendor/gsap.min.js`. No CDN links.
- The composition timeline is a single paused `gsap.timeline()` registered as
  `window.__timelines["main"]`; in live mode the runtime simply seeks that timeline forward
  with `performance.now()` every animation frame, so both runtimes share the same motion code.
- After editing `index.html`, always run the HyperFrames checks and look at rendered frames
  (see [Offline MP4](#5-offline-mp4-hyperframes)).
- If you change the **number of bars**, update all four places together: the `.slot` elements
  in `index.html`, `NBARS` in `src-tauri/src/analyzer.rs`, the `N` constants in the canvas
  modes in `app/modes/*.js`, and `--bars` when running `analyze-audio.mjs`.
- Live-mode performance: WebKitGTK rasterizes large blurs, `drop-shadow` and animated
  box-shadows slowly. Keep those effects for the offline look and override them cheaply in
  `app/live.css` (that is how the current 35–45 fps was reached). Canvas modes share cached
  theme-derived palettes/ramps and draw their 1200×724 logical design space onto an 1800-px
  wide backing bitmap for the full-bleed 1080p analyzer panel.

### 5. Offline MP4 (HyperFrames)

The composition also renders to a synced music video with the pinned HyperFrames CLI. One-time
env (if you have not run it yet):

```bash
bash .opencode/skills/hyperframes/scripts/setup-env.sh   # static ffmpeg/ffprobe + private Chrome cache → .tools/env.sh
```

Then, from `musani/`:

```bash
source ../.tools/env.sh
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps   # inspect contact-sheet.jpg
npx --yes hyperframes@0.10.46 render --output renders/musani.mp4
```

Rendered result (committed in `musani/renders/musani.mp4`, 1920×1080 @ 30 fps,
16 s, H.264 + AAC stereo with the "Neon Circuit" demo loop):

![Offline HyperFrames render](docs/screenshot-offline.png)

Verify a render instead of trusting the log:

```bash
source ../.tools/env.sh
ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,channels \
  -of default=noprint_wrappers=1 renders/musani.mp4
ffmpeg -hide_banner -i renders/musani.mp4 -vn -af volumedetect -f null - 2>&1 | grep -E 'mean_volume|max_volume'
ffmpeg -v error -ss 6 -i renders/musani.mp4 -frames:v 1 -vf scale=960:-1 /tmp/frame-6s.png -y   # then look at it
```

To visualise another song offline: put the file at `assets/music/neon-circuit.<ext>` (update
the `<audio src>` in `index.html`), re-bake the analysis with the skill's `analyze-audio.mjs`
(`node ../.opencode/skills/hyperframes/scripts/analyze-audio.mjs assets/music/<file> --out assets/viz-data.js --duration <sec> --fps 30 --bars 28`),
adjust durations in `index.html` if needed, then check / snapshot / render. The live app needs
no changes — it always reacts to the system output.

`npx --yes hyperframes@0.10.46 preview --background` starts the HyperFrames Studio preview
(URL printed; `--status` / `--stop` to manage it) for editing the offline composition visually.

### 6. Build installers and publish a release

```bash
bash musani/scripts/bundle.sh      # or: cd musani && npm run app:bundle
```

Outputs (inside the gitignored `.tools/tauri/target/release/bundle/`):

- `deb/Musani_<version>_amd64.deb` — Debian package. `scripts/bundle.sh` runs Tauri's deb
  bundler directly.
- `appimage/Musani-x86_64.AppImage` — portable AppImage. Tauri's built-in AppImage step
  fails on this machine (`failed to run linuxdeploy`), so `bundle.sh` prepares the AppDir with
  Tauri and then runs linuxdeploy itself with `APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1`.

### Publishing a release

The version is single-sourced from `musani/package.json`:
`src-tauri/tauri.conf.json` reads it from `../package.json`, and `scripts/version.mjs` keeps
`src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `package-lock.json` in sync.

```bash
cd musani
npm run version:set -- 0.2.0   # update package.json + all synced files
npm run version:check          # verify everything matches
cd ..
git commit -am "Release v0.2.0"
git tag v0.2.0
git push origin master v0.2.0
```

Pushing a `v*` tag triggers `.github/workflows/release.yml`, which re-runs the CI checks,
verifies that the tag matches `package.json`, builds the `.deb` and `.AppImage`, and attaches
them to the GitHub release as `musani_<version>_amd64.deb` and
`Musani-x86_64.AppImage`. Local builds with `bash musani/scripts/bundle.sh`
still work for testing before tagging.

### 7. Testing / smoke checklist

Automated checks run in GitHub Actions (`.github/workflows/ci.yml`) on pushes and PRs
(and are re-run by the release workflow on version tags):

- **Version sync** — `node scripts/version.mjs check` verifies `package.json`, `Cargo.toml`,
  `Cargo.lock`, `package-lock.json` and `tauri.conf.json` all agree.
- **Rust analyzer tests** — `cargo test --locked` in `musani/src-tauri`.
- **JS syntax + canvas mode smoke test** — `node --check` on `app/**/*.js` / `scripts/*.mjs`,
  then a headless-Chrome harness that creates every animation mode with synthetic frames
  (loud, silent, scope off) under every theme and asserts no exceptions, high-resolution
  canvas sizing and visible output pixels.
- **Composition check** — `npx --yes hyperframes@0.10.46 check` on `index.html`.

Local equivalents from `musani/`:

```bash
npm test                                   # = npm run test:js + npm run test:modes
cargo test --manifest-path src-tauri/Cargo.toml --locked
source ../.tools/env.sh && npm run check   # needs ffmpeg/ffprobe + Chrome env once
```

`npm run test:modes` uses system Chrome; set `CHROME_PATH=/path/to/chrome` if it is not on
`PATH`. It exercises every canvas mode × theme × variant, so new modules in `app/modes/`
and entries in `app/themes.js` are covered automatically.

Live path — run the app with diagnostics and play audio through the default sink:

```bash
cd musani
bash scripts/run-app.sh --debug &
sleep 3
pw-play assets/music/neon-circuit.wav
```

- `[frame] t=… bars_avg=0.8… bass=1.00 mid=0.8…` lines (analyzer) should rise while the track
  plays and return to `0.000` about a second after it ends.
- `[render] {"frames":…,"fps":…,"bars":[…],"levels":{…},"mode":"spectrum","theme":"lime","source":"@DEFAULT_SINK@","status":"live","wavePoints":64}`
  lines (renderer) should show varied bar heights (`bars` percentages), 64 oscilloscope
  points, the selected mode, theme and audio source, and `status:"live"` (or `"silent"` after
  ~2 s of silence).
- The window itself shows the live chrome: `LIVE INPUT / SYSTEM AUDIO / 28-BAND FFT /
  HYPERFRAMES LIVE`, the static live header strip with the Source, Animation, Waveform and
  Theme buttons, and the elapsed clock (mm:ss since capture started).

Composition path — `npx --yes hyperframes@0.10.46 check` must report 0 errors, and
`snapshot` / `render` output should be inspected as described above. A few advisory warnings
are expected for this single-file composition (two nested-structure notices and one
small-text craft warning).

## How it works (short version)

```
PipeWire default sink ──monitor──► pw-record ──f32le stereo──► Rust: ring buffer + 60 Hz FFT
                                                                  │  viz://frame events
                                                                  ▼
index.html  ◄── injected app/live-runtime.js ──►  drives GSAP timeline:  tl.seek((now − t0) % 16 s)
(HyperFrames composition, same file                                   │
 rendered offline by HyperFrames)                                     ▼
                                                          bars / peaks / meters / scope / glows
```

- `pw-record --target @DEFAULT_SINK@ -P stream.capture.sink=true …` is the key to recording the
  sink's **monitor** with native PipeWire; without `stream.capture.sink=true` it silently
  falls back to the microphone. The target can be `@DEFAULT_SINK@` or a concrete sink node
  name from the in-app **Source** picker; the Rust backend watches `default.audio.sink`
  (`pw-metadata -n default -m`) and restarts capture when the default sink changes while
  following it, and reports a `silent` status when capture is live but the monitor has been
  below ~−60 dBFS RMS for 2 s.
- The Rust analyzer is a live port of the offline FFT baker: 4096-point Hann FFT, 28 log bands
  45 Hz–13 kHz, fast-attack/slow-release smoothing, peak-hold caps, bass/mid/high envelopes and
  a 64-point oscilloscope trace. Offline uses per-track percentiles; live uses an adaptive
  per-band ceiling (AGC) and a −84 dB silence gate.
- `app/live-runtime.js` listens for `viz://frame` / `viz://status`, stores the latest frame,
  and supplies it to the composition through `window.__AMP_LIVE__.getFrame()`, while the
  composition's own GSAP timeline (state tween → `render()`; live mode skips the offline intro
  and marquee-scroll tweens) is seeked every animation frame. Offline, the same `render()`
  interpolates the baked `assets/viz-data.js`.
- `app/themes.js` defines the live color themes (CSS custom properties for the app chrome and
  a palette for the canvas modes); `app/modes/*.js` adds the canvas animations (Radial Bloom,
  Neon Horizon, Wave Field, Rain Cascade, Bouncing Balls, Prism Rings, Signal Sweep,
  Echo Waterfall, Phase Orbit, Spectrum Tunnel, Vinyl Turntable, Constellation, DNA Helix,
  Liquid Blob, Smiley Radio and Neon Corridor) that replace the DOM bars/scope while active.
  Switching mode or theme takes effect immediately without restarting the live loop.
- Deeper reference (architecture, env vars, tuning constants, performance measurements):
  [`musani/README.md`](musani/README.md).

## Repository layout

```
music-animations/
├── README.md                      # this file
├── docs/                          # README screenshots
├── opencode.jsonc                 # project-level OpenCode config (compaction buffer 40 %)
├── AGENTS.md                      # instructions for AI agents working in this workspace
├── .github/workflows/ci.yml       # CI: Rust tests, JS syntax + headless Chrome smoke test, composition check
├── .opencode/skills/hyperframes/  # project-local HyperFrames skill (workflow, scripts, templates)
├── musani/                 # the app + offline composition
│   ├── index.html                 # HyperFrames composition (source of truth, deterministic)
│   ├── app/                       # live runtime, color themes, modes/*.js animation modules + live-only CSS (injected into live/ at build)
│   ├── assets/                    # fonts, local GSAP, demo music, baked viz-data.js
│   ├── scripts/                   # setup-toolchain.sh, run-app.sh, bundle.sh, sync-live.mjs, make-icon.mjs, check-js.mjs, smoke-modes.mjs
│   ├── tests/modes-smoke.html     # browser harness page for the headless Chrome mode smoke test
│   ├── src-tauri/                 # Rust backend: capture, analyzer, commands, Tauri config, icons
│   ├── renders/musani.mp4  # offline render (1080p30, 16 s)
│   ├── live/                      # GENERATED Tauri frontend (gitignored)
│   └── README.md                  # deep-dive for the live app
├── .tools/                        # gitignored, created by the setup scripts: ffmpeg, Chrome cache, Rust, sysroot, Cargo target
└── .cache/hyperframes/            # gitignored private Chromium/render cache
```

## Creating another visualizer from scratch (HyperFrames skill)

This workspace also carries a project-local skill (`.opencode/skills/hyperframes/`) for making
offline HyperFrames visualizers. Open a session in this folder (OpenCode auto-discovers the
skill via `AGENTS.md`) or run the scaffold script manually:

```bash
source .tools/env.sh                    # after setup-env.sh has been run once
bash .opencode/skills/hyperframes/scripts/new-project.sh neon-nights \
  --audio /path/to/song.mp3 --title "NEON NIGHTS" --subtitle "MY MIX" --duration 30
# omit --audio to synthesize the 16 s "Neon Circuit" demo loop

cd neon-nights
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 render --output renders/neon-nights.mp4
```

- Output: `<project>/renders/<name>.mp4` (music mixed in). The default template is the same
  Winamp-style player used here.
- `npx --yes hyperframes@0.10.46 preview --background` gives a live Studio preview URL
  (`--status`, `--stop` to manage it).
- HyperFrames itself renders pre-analyzed videos from an audio file; it cannot listen to live
  audio. The live desktop path in `musani/` is what makes the bars react to whatever is
  playing on the computer.
