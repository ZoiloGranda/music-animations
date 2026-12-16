# Troubleshooting & known pitfalls

Every item below was encountered while building the two demo projects. Check the first message/code, fix the cause, and re-run `check` / the single command.

## Environment / CLI

| Symptom | Cause | Fix |
| --- | --- | --- |
| `render` → `Browser not available` / `Chrome not found`, mentions `~/.cache can be changed by another user account` | `HYPERFRAMES_CACHE_DIR` not set (and `~/.cache` is group-writable), or no browser path | `source <workspace>/.tools/env.sh` (sets private cache + `HYPERFRAMES_BROWSER_PATH=/usr/bin/google-chrome`), or run `setup-env.sh`. |
| `doctor` shows `✗ FFmpeg`, `✗ FFprobe` | No system ffmpeg, PATH not updated, or `env.sh` predates the `HYPERFRAMES_FFMPEG_PATH`/`HYPERFRAMES_FFPROBE_PATH` exports (HyperFrames' binary lookup ignores untrusted PATH dirs like `.tools/bin`, even though `check`/`render` find it via PATH) | Source the current `.tools/env.sh` (re-run `setup-env.sh` to regenerate it); it exports PATH, the two `HYPERFRAMES_*_PATH` vars and the cache/browser vars. `doctor` should then show `✓ FFmpeg`, `✓ FFprobe`, `✓ Chrome`. |
| `check` → `Audio: audio_source_unreadable ... [FFmpeg] ffprobe not found` | ffprobe missing from PATH during check | Same env fix; the MP3 itself is fine. |
| `preview --status` reports nothing though Studio is running | Env not sourced in that shell → different state dir | `source .tools/env.sh` first, then `--status`/`--stop`. |
| `npx hyperframes` uses the wrong version | Project pins 0.10.46; use the pinned form | Always `npx --yes hyperframes@0.10.46 ...` inside projects. |
| `render` logs `[non-blocking] Failed to load resource ... 404` | Favicon request | Harmless; ignore. |
| Render log: `HeadlessExperimental.beginFrame probe failed ... falling back to screenshot mode` | System Chrome lacks the BeginFrame path | Harmless; render still completes. For speed install `chrome-headless-shell` (optional). |

## Lint / check / layout

| Symptom | Cause | Fix |
| --- | --- | --- |
| Contrast errors: `... 4.07:1 (need 4.5:1)` for labels, `2.39:1` for caption, dots on caption | Muted grays too dark on `#05070b` / wallpaper | Use `#8b95ad` or lighter for labels inside panels; `#98a2b7` for the outside caption and `#a5afc4` for its dot separators. Re-run `check`. |
| `text_box_overflow #time-display ... overflowed right 17.91px "00:15"` | Silkscreen 700 at 84 px is ~67 px/char; 5 chars = 334 px > 292 px content box | Use 72 px in the 340 px left column (fits "00:00"–"59:59" style widths). Re-run `check`. |
| `text_box_overflow ... "96"` (peak value floating above tallest bar) | Value label positioned above bar via `bottom: calc(var(--h) + 10px)` exceeds slot box | Intentional placement → add `data-layout-allow-overflow` to `.bar-val` elements, or keep values inside the container. |
| `container_overflow` / `panel_out_of_canvas` on `.glow-*`, `.grid`, rings, `.analyzer-grid`, marquee text | Decorative layers intentionally bleed off-canvas or scroll | Add `data-layout-allow-overflow` (e.g. `data-layout-allow-overflow="true"` on `#marquee-text`). |
| `text_over_line ... "OSC" — Visible SVG stroke crosses through readable text` | Label sits over the oscilloscope SVG | Add `data-layout-allow-occlusion="true"` to `.scope-tag`. |
| `first_frame_empty` / "Frame 0 is covered by ..." | Main clip starts at `opacity: 0` | Don't fade main content from invisible at t=0; use `y`/`scale` entrance with opacity 1, or start fully visible. |
| `nested_structure_needs_subcomposition`, `timeline_track_too_dense` (warnings) | Single-file composition with several clips | Advisory only. Split into `compositions/*.html` sub-compositions if you want a zero-warning project. |
| Craft warnings `text_below_floor` (e.g. 11 px "OSC"), `line_unread` | Checker's readability heuristics | Advisory for motion-graphic pixel HUD text; ignore or enlarge reading copy ≥ 28 px and hold subtitles longer. |
| `check` prints `Check failed` but shell exit code is 0 | CLI prints summary and exits 0 in some flows | Read the report text / `.hyperframes/artifacts/checks/<uuid>.json`; don't rely on exit code alone. |

## Audio-reactive template specifics

| Symptom | Cause | Fix |
| --- | --- | --- |
| Bars are empty / flat / zero | `assets/viz-data.js` missing, 404, or wrong variable name | Ensure `<script src="./assets/viz-data.js">` loads before the driver script; check console in `check`/snapshot logs. Re-run `analyze-audio.mjs`. |
| Bars overflow or stop short at right | Template has 28 `.slot` elements; data `bars` differs | Re-analyze with `--bars 28` or edit slot count; JS loop already caps at `Math.min(viz.bars, barEls.length)`. |
| Clock wraps/negative or shows wrong final time | Template originally hard-coded `Math.min(15, ...)`; custom duration edits missed | Template uses `Math.floor(DUR - 0.001)` and formats `mm:ss`. When changing duration, update `data-duration` on root, `#bg-data`, `#stage`, `<audio>`, plus any baked "N SECONDS" text. |
| Audio and bars drift | `data-fps` ≠ analyzer `--fps`, or data duration ≠ composition duration | Keep `FPS`, `DURATION` consistent (`new-project.sh` does this). Re-bake with `--duration` equal to composition duration. |
| Audio has trailing silence / composition longer than music (or cut short) | MP3 decoder padding (~0.04 s) or duration mismatch | Round probed duration to 2 decimals and set both root and audio clip to it; `new-project.sh` handles this. |
| Video plays but is silent / `volumedetect` ≈ −91 dB | `<audio>` src wrong path, missing `data-start`/duration, or audio mixed out of range | Check `<audio>` is a direct child of `#root`, `src` resolves, `data-duration` matches; ffprobe confirms an `aac` stream. |
| `window.__VIZ is undefined` / `viz.frames` error | Data script placed after the driver script, or filename wrong | Load `./assets/viz-data.js` before inline driver script. |
| Marquee doesn't loop seamlessly | Measured `scrollWidth / 2` before fonts loaded, or phrase not duplicated | If you edit marquee text, keep it duplicated twice inside `#marquee-text`; fonts in existing markup are loaded before script runs. |
| `analyze-audio.mjs` says `ffmpeg failed to decode` | Unsupported/corrupt audio or ffmpeg missing | Source env; test `ffmpeg -i file`; use mp3/wav/m4a/flac/ogg. |
| Audio-reactive data is huge / render slow on long songs | Full 4-minute song at 30 fps × 28 bars | Analyze only the clip length (`--duration 30`) for social edits; full songs still work. |

## Fonts / assets

| Symptom | Cause | Fix |
| --- | --- | --- |
| `missing_stylesheet_asset` in lint | `fonts.css` references a woff2 that isn't next to it | Keep all `assets/fonts/*` together; bundled fonts.css points at `space-grotesk-700.woff2`, `jetbrains-mono-400.woff2`, `silkscreen-400/700.woff2`. |
| Glyphs render as fallback sans/mono | `@font-face` url wrong after moving files, or font-family name mismatch | Use local `fonts.css`; families are `"Silkscreen"`, `"Space Grotesk"`, `"JetBrains Mono"`. |
| Arrangement/render depends on network | CDN `<script>`/Google Fonts | Use `./assets/vendor/gsap.min.js` and local fonts only. |

## Media / render output

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ffprobe` command not found when verifying | Static probes only in `.tools/bin` | `source .tools/env.sh`; or call `.tools/bin/ffprobe` directly. |
| Need to check a frame from the MP4 | — | `ffmpeg -v error -ss 8 -i renders/x.mp4 -frames:v 1 -vf scale=800:-1 /tmp/opencode/verify/f.png -y` then read the PNG; build a contact sheet with `hstack`/`vstack` filter_complex. |
| GIF/WebM/MOV/4K requested | Special output modes | `render --format gif --fps 15 ...` (no audio, capped 30 fps); transparent WebM/MOV need unpainted html/body background; 4K is a render-time flag and slower. |

## Live audio expectations

If the user wants a visualizer for **live system playback** (Spotify, browser, DAW) rather than a rendered video: HyperFrames cannot do this in real time. Explain the two tracks — (a) baked HyperFrames music video (this skill), (b) live overlay using audio loopback + Web Audio AnalyserNode + canvas in OBS/browser/always-on-top window, or projectM/Butterchurn for MilkDrop-style visuals — and ask which one they want before building.
