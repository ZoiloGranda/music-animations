# Musani — technical deep dive

> User install instructions and the developer quick start live in the
> [root README](../README.md). This file documents how the live app works and how to tune it.

A Winamp-style, music-reactive visualizer with **one composition, two runtimes**:

- **Live desktop app (Tauri v2)** — reacts in real time to whatever is playing on the
  computer (Spotify, browser, VLC, games…). The Rust backend captures the system audio output
  through PipeWire, runs a 60 Hz 28-band FFT and streams analysis frames to the webview, which
  drives the GSAP timeline live.
- **Offline video (HyperFrames)** — the same `index.html` renders frame-by-frame to an MP4
  with the demo track (`renders/musani.mp4`), synced from baked per-frame FFT data.

```
index.html                 HyperFrames composition (single source of truth, deterministic)
assets/                    fonts, local GSAP, demo music, baked FFT data (viz-data.js)
app/live.css               live-only CSS: window-fit scaling, mode/theme switchers + canvas stage, status line, cheap glow overrides
app/themes.js              live-only color themes (CSS variables for the app + canvas palettes for the animations)
app/modes/*.js             live-only animation modes split per mode: 00-core (shared stage/palette/wave helpers), radial, horizon, waves, cascade, bounce, prism, sweep, …, 87-smiley (SMILEY RADIO), 88-neon-corridor (NEON CORRIDOR), 90-registry
app/live-runtime.js        live runtime: Tauri bridge, rAF loop pushing tl.seek(t), mode/theme switching, chrome
scripts/sync-live.mjs      builds live/ (Tauri frontend) from index.html + app/ (concatenates app/modes/*.js into live/modes.js)
scripts/check-js.mjs       node --check syntax validation for app/**/*.js and scripts/*.mjs
scripts/smoke-modes.mjs    headless-Chrome smoke test for every canvas mode × theme × frame variant
tests/modes-smoke.html     browser harness page driven by scripts/smoke-modes.mjs
scripts/setup-toolchain.sh one-time developer setup (Rust, WebKitGTK dev files, npm deps, .tools/tauri-env.sh)
scripts/version.mjs        version sync/check (package.json is the single source of truth)
scripts/run-app.sh         build + launch helper (runs setup-toolchain.sh on first use)
scripts/bundle.sh          builds the .deb + .AppImage installers
scripts/make-icon.mjs      generates src-tauri/icon-source.png
src-tauri/                 Rust backend: PipeWire capture + sink discovery/default-sink watcher + live FFT + Tauri commands
live/                      GENERATED Tauri frontend — do not edit (gitignored)
renders/musani.mp4  offline HyperFrames render
```

## Run the tests

```bash
npm test                                   # node --check + headless-Chrome canvas mode smoke test
npm run test:js                            # syntax-check app/*.js and scripts/*.mjs
npm run test:modes                         # every mode × theme × (loud / silent / scope off)
cargo test --manifest-path src-tauri/Cargo.toml --locked   # Rust analyzer tests
npx --yes hyperframes@0.10.46 check        # offline composition lint/runtime/layout/contrast
```

`npm run test:modes` launches headless Chrome (set `CHROME_PATH` to override the browser),
renders every canvas mode under every registered theme with synthetic loud, silent and
scope-off frames, and fails on exceptions, undersized backing canvases, or blank output. It
loads `app/modes/*.js` through the same sorted concatenation `sync-live.mjs` writes to
`live/modes.js`. The same checks run in CI (`.github/workflows/ci.yml`).

## Run the desktop app

From this folder:

```bash
bash scripts/setup-toolchain.sh     # one-time: Rust + WebKitGTK dev files + npm deps + .tools/tauri-env.sh
bash scripts/run-app.sh             # = npm run app:run: sync live/, tauri build --no-bundle, launch
bash scripts/run-app.sh --debug     # same + analyzer/render diagnostics on stdout
bash scripts/run-app.sh --no-build  # launch the existing binary
bash scripts/run-app.sh --bundle    # = npm run app:bundle → .deb + .AppImage
```

`run-app.sh` calls `setup-toolchain.sh` automatically if `.tools/tauri-env.sh` is missing.
Both `run-app.sh` and `bundle.sh` also look for an nvm-installed Node when they are launched
with a minimal `PATH` (e.g. by double-clicking the desktop launcher).
Built installers (in the gitignored workspace toolchain dir):

- `<workspace>/.tools/tauri/target/release/bundle/deb/Musani_<version>_amd64.deb`
  (~2.7 MB; depends on `libwebkit2gtk-4.1-0`, `libgtk-3-0`, `pipewire-bin`).
- `<workspace>/.tools/tauri/target/release/bundle/appimage/Musani-x86_64.AppImage`
  (~75 MB, bundles GTK/WebKitGTK). On systems without FUSE run it with
  `APPIMAGE_EXTRACT_AND_RUN=1`.
- Published copies of both are attached to GitHub releases as
  `musani_<version>_amd64.deb` and `Musani-x86_64.AppImage`
  (the `.github/workflows/release.yml` workflow builds them on `v*` tags).
- Versioning: edit the version only in `package.json` (`npm run version:set -- <version>`
  updates `package-lock.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`;
  `src-tauri/tauri.conf.json` reads `../package.json` directly). `npm run version:check`
  verifies they agree.
- Note: Tauri's built-in AppImage step fails on this machine (`failed to run linuxdeploy`);
  `scripts/bundle.sh` therefore runs linuxdeploy itself with
  `APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1`. The `.deb` step works directly.

Manual equivalent:

```bash
source ../.tools/tauri-env.sh
npm run sync:live
npm run app:build          # binary: $CARGO_TARGET_DIR/release/musani
                           #         = <workspace>/.tools/tauri/target/release/musani
"$CARGO_TARGET_DIR/release/musani"
```

`$CARGO_TARGET_DIR` is set to `<workspace>/.tools/tauri/target` by `.tools/tauri-env.sh` so
Cargo build artifacts stay out of the repo.

### Using the app

- Start music in any app on the computer — the animation reacts to the default audio output.
  Default-sink changes are followed automatically (capture restarts on the new output).
- **Source** button (leftmost in the top header strip) — pick a PipeWire output sink, or
  **Follow default output**. The choice switches capture live without restarting the app and
  is remembered (`localStorage`) unless `MUSANI_AUDIO_TARGET` was set at launch. Press `Esc`
  or click outside to close the menu.
- **Animation** button (in the top header strip) — click the left side to cycle to the next
  animation; click the right arrow to open the animation list and pick one
  (`SPECTRUM BARS` → `RADIAL BLOOM` → `NEON HORIZON` → `WAVE FIELD` → `RAIN CASCADE` → `BOUNCING BALLS` → `PRISM RINGS` → `SIGNAL SWEEP` → `ECHO WATERFALL` → `PHASE ORBIT` → `SPECTRUM TUNNEL` → `VINYL TURNTABLE` → `CONSTELLATION` → `DNA HELIX` → `LIQUID BLOB` → `SMILEY RADIO` → `NEON CORRIDOR`);
  **M** — next animation; **1**…**9** — quick-pick one of the first nine animations (shown
  next to those items in the list; use the arrow for the rest). Press `Esc` or click outside
  to close the list.
- **Waveform** button (next to Animation) or **W** — toggle the oscilloscope waveform
  on/off: hides the OSC scope panel in Spectrum Bars (bars expand into the space) and the
  oscilloscope trace/ring/ribbons inside the canvas animations. The choice is remembered
  (`localStorage`).
- **Theme** button (next to Waveform) — click the left side or press **C** for the next color
  theme
  (`NEON LIME` → `CYBER ICE` → `SUNSET DRIVE` → `MATRIX EMERALD` → `LASER MAGENTA` → `DEEP FOREST` → `STERLING SILVER` → `SOLID GOLD` → `OBSIDIAN BLACK` → `CRIMSON SIGNAL` → `BLUE HOUR` → `DAYLIGHT LAB` → `COPPER PATINA` → `BUBBLEGUM STATIC`);
  click the right arrow to open the theme list and pick one directly; **Shift+C** — previous
  theme. A theme recolors the whole app chrome, the spectrum bars, levels, oscilloscope, peak
  caps and all canvas animations; the choice is remembered (`localStorage`).
- **F** or **F11** — toggle fullscreen; **Esc** — leave fullscreen
- **T** — toggle always-on-top (overlay mode)
- Window controls come from the native OS titlebar (minimize / maximize / close, drag to move).
- Bottom-right status: `● LIVE · SYSTEM AUDIO · <device label>` when capture starts (fades),
  `◌ CONNECTING TO SYSTEM AUDIO…` while `pw-record` starts, `◌ AUDIO LOST · RECONNECTING…`
  while `pw-record` restarts after a PipeWire hiccup, `◌ NO SIGNAL · SOURCE IS SILENT` when
  capture is live but the selected sink has been effectively silent for ~2 s (stays visible
  until audio returns), or a red message if capture cannot start.

The composition is authored at 1920×1080 and scaled to fit the window (letterboxed), so it is
crisp at any size including fullscreen.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `MUSANI_AUDIO_TARGET` | Optional initial capture target: a PipeWire sink node name, or `@DEFAULT_SINK@` (default: follow the default output device). The in-app Source picker switches targets at runtime and remembers the selection; when this env var is set it takes precedence at launch. |
| `MUSANI_PWRECORD` | Path to `pw-record` (default: found on `PATH`). |
| `MUSANI_PWMETADATA` | Path to `pw-metadata` (default: found on `PATH`), used to watch default-sink changes. |
| `MUSANI_PWDUMP` | Path to `pw-dump` (default: found on `PATH`), used to list output sinks for the picker. |
| `MUSANI_DEBUG_FRAMES=1` | Print analyzer stats every 30 frames to stdout. |
| `MUSANI_DEBUG_RENDER=1` | Print renderer diagnostics (frame count, FPS, bar heights, levels, status) every 30 animation frames. |
| `WEBKIT_DISABLE_DMABUF_RENDERER=1` | Optional workaround if the window is blank (some Nvidia-only setups). Leave unset normally: on this hybrid-GPU laptop DMA-BUF is ~4× faster (40 fps vs 9 fps). |

## How the live path works

1. `scripts/sync-live.mjs` copies the composition into `live/`, stripping the offline-only
   `<audio>` clip and baked `assets/viz-data.js`, concatenates `app/modes/*.js` into
   `live/modes.js`, and injects `app/live.css`, `app/themes.js`, `modes.js` +
   `app/live-runtime.js`. The runtime is loaded **before** the composition script and defines
   `window.__AMP_LIVE__ = { duration, getFrame() }`.
2. `index.html` sees the hook: it takes frames from `LIVE_API.getFrame()` instead of
   interpolating the baked `__VIZ` rows, skips the offline intro tweens (the live entrance is
   a plain CSS animation, so the 16 s loop wraps seamlessly) and leaves the expensive
   per-frame box-shadow halo to `app/live.css`.
3. Rust (`src-tauri/src/main.rs`, `src-tauri/src/audio.rs`, `src-tauri/src/analyzer.rs`):
   - spawns
     `pw-record --target <target> -P stream.capture.sink=true --raw --format f32 --rate 44100 --channels 2 --latency 1024 -`
     (default target `@DEFAULT_SINK@`, or a concrete sink node name from the picker) and mixes
     the stereo stream to mono into a 2 s ring buffer. The `stream.capture.sink=true` property
     is what makes a native PipeWire capture stream record the sink's **monitor** — without it
     `--target <sink>.monitor` silently falls back to the default microphone. If `pw-record`
     dies it is restarted with backoff (1 → 8 s); a source-picker change or default-sink change
     restarts it immediately without backoff;
   - `audio.rs` lists sinks from `pw-dump` (node name, description, default marker) for the
     Source picker and watches `default.audio.sink` via `pw-metadata -n default -m`. When the
     default sink changes while following `@DEFAULT_SINK@`, it bumps a restart generation so
     the capture thread relaunches `pw-record` on the new default;
   - the capture thread computes RMS per PCM chunk and emits a `silent` status after 2 s below
     ~−60 dBFS RMS while live, returning to `live` when audio resumes (hiss/leakage stays
     silent);
   - every 1/60 s computes the same analysis as the offline baker: 4096-point Hann FFT, 28
     log-spaced bands 45 Hz–13 kHz, attack/release smoothing, peak-hold caps, BASS/MID/HIGH
     envelopes, 64-point oscilloscope trace. Normalisation is an adaptive per-band ceiling
     (AGC, 42 dB range) instead of whole-track percentiles, so it works for any music at any
     volume; a −84 dB silence gate keeps digital silence at zero;
   - emits compact frames on the Tauri event `viz://frame` and capture state on `viz://status`.
4. The runtime stores the latest frame and every animation frame calls
   `window.__timelines.main.seek((now - t0) % DUR)` where `DUR` comes from `#root`'s
   `data-duration` attribute — the composition's own paused GSAP timeline is the single source
   of motion (the state tween → `render()`; live mode skips the offline-only intro and
   marquee-scroll tweens), just seeked forward in real time instead of by the HyperFrames
   renderer.
5. The live runtime is never referenced by the root `index.html`, so `hyperframes check` only
   sees deterministic code and the offline render is unchanged.

Window/keyboard actions are Tauri commands (`start_capture`, `list_audio_sources`,
`set_audio_target`, `toggle_fullscreen`, `exit_fullscreen`, `toggle_always_on_top`,
`render_debug_enabled`, `debug_report`); the webview needs no extra Tauri permissions beyond
`core:default` + drag region. `debug_report` sends diagnostics only when
`MUSANI_DEBUG_RENDER=1`; the runtime queries `render_debug_enabled` once at boot so normal
runs skip the periodic JSON/IPC work entirely.

### Performance notes (WebKitGTK)

Tauri uses the system WebKitGTK webview instead of Chromium. Measured on this laptop at
1280×720: ~55–60 fps idle, **~33–45 fps for Spectrum Bars while music is playing** (1880×
solid-blur glows, 140 px box-shadow halos, `drop-shadow` and `mask-image` are expensive in
WebKitGTK's rasterizer), and **~50–56 fps for Wave Field** (canvas strokes without shadow
filters). `app/live.css` therefore swaps the three blurred wallpaper glows for radial gradients,
drops the bar `drop-shadow`/peak glow, hides the outer wallpaper and uses a borderless
full-bleed window with no shadow or blur, and disables glow scaling in live
mode only — the offline HyperFrames render still uses the original effects and looks identical
to the template (verified via snapshot/contact sheet). If you need more live FPS, the next
steps would be a canvas/WebGL renderer for the live path or `webkit2gtk` compositing tuning.

## Offline video (HyperFrames)

```bash
source ../.tools/env.sh
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,12 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 render --output renders/musani.mp4
```

The demo track is the 16 s "Neon Circuit" synthwave loop (`assets/music/neon-circuit.wav`),
baked by `analyze-audio.mjs` into `assets/viz-data.js` (28 bars @ 30 fps).

To visualise another song offline: overwrite `assets/music/neon-circuit.wav`, re-run
`analyze-audio.mjs` from the skill, update durations in `index.html` if the length changes, then
check/snapshot/render. (For the live app you don't need to change anything — it reacts to the
system output.)

## Editing tips

- Change the look/animation in `index.html` (HTML/CSS/GSAP). Colours in the composition use
  CSS custom properties (`--lime`, `--bar-gradient`, `--scope-line`, …) declared with the
  default neon-lime values in `:root`; the live app overrides them per theme from
  `app/themes.js`. Both runtimes pick edits up after `npm run sync:live` (`npm run app:run`
  syncs automatically via Tauri's `beforeBuildCommand`).
- Add/change a live theme in `app/themes.js` (`DEFINITIONS`: accent colours, surfaces, `bar`
  and `seg` gradient stops). The Theme button, `C`/`Shift+C`, the app chrome and the canvas
  modes all pick it up automatically. Canvas modes use the shared palette cache in
  `app/modes/00-core.js`, which re-derives theme colours/ramps only when the active theme
  changes (`window.__AMP_THEMES__.current().canvas`), not every frame. Canvases use a
  1200×724 logical design space rendered to an 1800-px-wide supersampled backing bitmap.
- In live mode the runtime rewrites the static top-strip header and stats text for the desktop
  app (the bottom caption is hidden there); edit those strings in `app/live-runtime.js`.
- Add an animation mode as a new `app/modes/*.js` file (sorted after `00-core.js`, before
  `90-registry.js`): wrap it in an IIFE, pull helpers from `window.__AMP_MODES_IMPL__`
  (`createStage`, `canvasPalette`, `ramp`, `drawWaveLine`, `seededRandom`, …) and call
  `M.define({ id, label, create(canvas) })`. `create(canvas)` returns
  `{ render(frame, timeSec, opts), destroy?() }`
  where `frame = { data[28], peak[28], wave[64], bass, mid, high }` and `opts.scope === false`
  means the oscilloscope waveform is toggled off. The runtime places the canvas over the
  analyzer panel, hides the DOM bars/scope while it is active, calls `render()` every frame,
  and the Animation button / `M` / `1..9` quick-pick it up automatically. A mode with
  `create: null` shows the composition's own DOM (the default Spectrum Bars).
  `scripts/sync-live.mjs` concatenates `app/modes/*.js` (sorted by filename) into
  `live/modes.js`; the smoke test serves the same concatenation at `app/modes.bundle.js`.
- Tuning the live feel: constants at the top of `src-tauri/src/analyzer.rs` (`RANGE_DB`,
  silence gate, ceiling attack/decay, smoothing rates, peak decay) and the `TICK_HZ` loop in
  `main.rs`.
- The live analyzer is a Rust port of `.opencode/skills/hyperframes/scripts/analyze-audio.mjs`;
  keep the FFT size / band layout in sync if you change one.
- App icon source: `scripts/make-icon.mjs` → `src-tauri/icon-source.png` → `npx tauri icon`
  (regenerate with `npm run app:icon`).

## Toolchain (how `setup-toolchain.sh` works)

Tauri v2 on Linux needs Rust + WebKitGTK/GTK dev headers. `scripts/setup-toolchain.sh`
handles both without requiring sudo, and reuses system packages when present:

- **Rust** — uses `cargo` from `PATH` if installed; otherwise installs a minimal stable
  rustup toolchain into `.tools/tauri/rust/` (`rustup/` + `cargo/` homes).
- **WebKitGTK / GTK dev files** — uses the system's `pkg-config` if `webkit2gtk-4.1`,
  `javascriptcoregtk-4.1`, `gtk+-3.0` and `libsoup-3.0` are installed. Otherwise it resolves
  the Ubuntu/Debian `-dev` package closure with `apt-get -s install`, downloads the `.deb`s
  with `apt-get download` (no root), extracts them with `dpkg-deb -x` into
  `.tools/tauri/sysroot/`, and repoints the dangling unversioned `.so` symlinks
  (`libgdk-3.so -> libgdk-3.so.0`) at the system runtime libraries. Builds use it through
  `PKG_CONFIG_SYSROOT_DIR`, `PKG_CONFIG_PATH` and `LIBRARY_PATH`.
- **npm dev dependency** — runs `npm install` in `musani/` if the Tauri CLI is missing.
- **Env file** — writes `.tools/tauri-env.sh` (`TAURI_TOOLS_DIR`, `CARGO_TARGET_DIR`,
  `RUSTUP_HOME`/`CARGO_HOME`/`PATH` for local Rust, `PKG_CONFIG_*`/`LIBRARY_PATH` for the local
  sysroot).

Everything lives under the gitignored `.tools/` directory. If you install the standard
prerequisites with sudo (`sudo apt install libwebkit2gtk-4.1-dev libjavascriptcoregtk-4.1-dev
libgtk-3-dev libsoup-3.0-dev libglib2.0-dev libxdo-dev librsvg2-dev libssl-dev
libayatana-appindicator3-dev build-essential pkg-config curl` plus Rust via rustup),
`setup-toolchain.sh` detects them and only writes the env file.
