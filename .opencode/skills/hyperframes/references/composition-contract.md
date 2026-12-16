# HyperFrames composition contract (practical reference)

Tested with CLI **0.10.46**. Full upstream docs: <https://hyperframes.heygen.com/reference/html-schema.md>, <https://hyperframes.heygen.com/guides/gsap-animation.md>, <https://hyperframes.heygen.com/guides/rendering.md>. Inline help: `npx hyperframes@0.10.46 docs <audio|gsap|rendering|data-attributes|compositions|troubleshooting>`.

## 1. Minimal working composition

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="./assets/vendor/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1920px; height: 1080px; overflow: hidden; background: #05070c; }
      #root { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #05070c; }
      .clip { position: absolute; inset: 0; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="5"
         data-width="1920" data-height="1080" data-fps="30">
      <section id="title-card" class="clip" data-start="0" data-duration="5" data-track-index="1">
        <h1 id="title">Hello HyperFrames</h1>
      </section>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
      tl.fromTo("#title", { y: 48, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: "power3.out" }, 0.2);
      window.__timelines["main"] = tl; // key MUST equal data-composition-id
      tl.seek(0);
    </script>
  </body>
</html>
```

## 2. Root element

| Attribute | Meaning |
| --- | --- |
| `data-composition-id` | Unique id; must match the `window.__timelines` key. |
| `data-start="0"` | Required on the top-level root. |
| `data-duration` | Render length in seconds. Explicit is best; compiler reads it before scripts run. |
| `data-width` / `data-height` | Authored pixel size (1920×1080, portrait 1080×1920, square 1080×1080, 4K ...). Root must be a real box of that size with `overflow: hidden`. |
| `data-fps` | Optional, default 30; CLI render uses it when no `--fps` flag. |
| `data-no-timeline` | Only for static nested sections that register no timeline (avoids ready-timeout). |

## 3. Timed clips & z-order

- Each timed visual element: `id`, `class="clip"` (full-frame box), `data-start`, `data-duration`, optional `data-track-index` (Studio lane label only — it does **not** control paint order or prevent overlap).
- Paint order = DOM order / CSS `z-index`; put persistent background clips first and HUD last with a high `z-index`.
- Relative timing is supported: `data-start="intro + 0.5"`, `data-start="intro - 0.25"` (references resolve against clip ids in the same composition).
- Clips are shown/hidden by the runtime from timing; animate children's transforms/opacity rather than toggling `display` yourself.
- Avoid negative `z-index`; if needed, add `isolation: isolate` to the parent.

## 4. GSAP timeline rules

1. One finite paused timeline (`gsap.timeline({ paused: true })`); register after all tweens on `window.__timelines["<composition-id>"]`.
2. Prefer `fromTo()` with explicit position parameters (e.g. `, 0.3`) so backward/random seeks reproduce the exact state.
3. Animate transforms (`x`, `y`, `scale`, `rotate`, `yPercent`) and `opacity`; avoid animating layout props in ordinary motion scenes. (The audio-reactive template intentionally writes `style.height` for LED bars and `style.bottom` for peak caps because constant-size segments matter more than repaint cost; it works in render.)
4. No wall-clock state, no unseeded random, no infinite repeats, no network at runtime. Seekable `onUpdate` counters/drivers are fine — they are used in both demo projects.
5. Async setup (e.g. `document.fonts.load().then(...)`) is allowed, but register the finished timeline only at the end of the callback. HyperFrames already waits for fonts used in existing markup.
6. Never call `.play()`, `.pause()` or set `.currentTime` on media — the runtime owns media playback/seeking. Use timing attributes instead.
7. Scene transitions: animate a scene's content wrapper (transform/opacity) out just before its clip's `data-duration` ends; the next scene's clip starts at the same time boundary.

## 5. Audio & video

```html
<audio id="track" src="./assets/music/track.mp3" data-start="0" data-duration="16" data-track-index="0"></audio>
```

- `<audio>` is a direct child of the root, no `class="clip"`; it is mixed into the rendered MP4 automatically.
- `<video>` with sound: keep it unmuted + `data-has-audio="true"`; silent footage: `muted`.
- Trim/offset: `data-media-start` is the safe attribute for `<video>`/`<audio>` (engine audio mixer reads only this). Nested compositions use `data-playback-start`.
- Volume/fades: `data-volume` (1 = 0 dB, up to ~3.98), `data-fade-in`, `data-fade-out` (seconds, anchored to clip edges).
- The output duration is the root `data-duration`; make audio clip duration match it. MP3 decoders add ~0.02–0.05 s padding → round duration to 2 decimals and set both the root and audio clip to that value.
- HyperFrames probes audio via **ffprobe**; if ffprobe is missing from PATH the check fails with `audio_source_unreadable` even though the file is fine. Source `.tools/env.sh`.

## 6. Nested compositions & variables (beyond current templates)

- Host: `<div id="pricing-scene" data-composition-id="pricing" data-composition-src="./compositions/pricing.html" data-start="4" data-duration="6" data-width="1920" data-height="1080"></div>`.
- Child file wraps its markup/style/script in `<template>`; it has its own root with matching `data-composition-id`, and registers its own paused timeline under that id (`window.__timelines.pricing`). Never add the child timeline to the parent.
- Variables: schema on `<html data-composition-variables='[{"id":"title","type":"string","label":"Title","default":"Hello"}]'>`; pass values via `data-variable-values='{"title":"..."}'` on the host or render flags; bind with `data-var-text`, `data-var-src` or CSS `var(--title)`.
- Splitting scenes into sub-compositions silences the `nested_structure_needs_subcomposition` and `timeline_track_too_dense` lint warnings, at the cost of more files. Single-file projects are fine for short visualizers; keep coherent scene groups separated by comments in the root timeline.

## 7. Determinism

Same input → byte-identical frames. Banned in composition code: `Date.now()/new Date()` for visuals, `Math.random()` (use a seeded generator like mulberry32 computed once), unseeded `fetch`, live clocks, CSS animations with wall-clock start times, Web Audio `AnalyserNode` (depends on real-time playback). Precomputed JSON/JS data + GSAP `onUpdate` is the supported pattern for "reactive" behaviour.

## 8. CLI commands used in this workspace

Always through `npx --yes hyperframes@0.10.46` (version pinned in each project's `package.json`); env sourced first.

```bash
npx --yes hyperframes@0.10.46 doctor                 # environment overview
npx --yes hyperframes@0.10.46 lint [--verbose|--json] # static HTML contract
npx --yes hyperframes@0.10.46 check                  # lint + runtime + layout + motion + contrast + craft + audio
npx --yes hyperframes@0.10.46 snapshot [--at 1,4,8] [--no-end] [-o DIR] [--frames N] [--composition ID]
npx --yes hyperframes@0.10.46 preview --background | --status | --stop
npx --yes hyperframes@0.10.46 render --output renders/name.mp4 [--quality draft|looks|delivery] [--fps 30] [--format mp4|webm|mov|gif|png-sequence|hls] [--composition path.html] [--crf N] [--chroma-subsampling 444]
npx --yes hyperframes@0.10.46 info | timeline | compositions
npx --yes hyperframes@0.10.46 add <block/component>  # registry blocks, if ever needed
npx --yes hyperframes@0.10.46 docs <topic>
```

- `check` exit code can be 0 even when sections fail? Treat the printed `Check failed`/`Check passed` and the `error(s)` counts as truth; inspect `.hyperframes/artifacts/checks/<uuid>.json` for details.
- `render` flags: default `looks` quality (CRF 16) is right for delivery; `draft` for fast iteration; 4K/GIF/HDR/transparent WebM/MOV exist but cost more. Audio is assembled in a separate ~2 s pass.
- After render, verify with `ffprobe`/`ffmpeg` (see SKILL.md golden path).

## 9. Layout / contrast rules the checker enforces

- **Contrast**: all readable text must reach WCAG AA 4.5:1 against its actual backdrop. On near-black panels (#05070b) use `#8b95ad` or lighter for labels; `#68738c`-class grays fail. Caption text on the dark wallpaper needs `#98a2b7` or lighter.
- **Text overflow**: text boxes must stay inside their containers. Silkscreen bold digits are wide (~0.8em/char): `"00:00"` at 72 px fits a 292 px content box; 84 px overflows. When in doubt, measure by running `check`.
- **Intentional overflow**: decorative glows, grid layers, oversized rings, scrolling marquee content, and peak labels that hover above bars should carry `data-layout-allow-overflow` (or `data-layout-allow-overflow="true"`). Text overlapped by an SVG stroke gets `data-layout-allow-occlusion`.
- **First frame**: don't start the main content at `opacity: 0` — frame 0 becomes an empty thumbnail and triggers `first_frame_empty`. Prefer visible-from-frame-0 entrances (scale/y) for main content.
- **Craft advisories** (`text_below_floor` < 28 px, `line_unread` subtitle timing) are warnings, not blockers; pixel-font HUD labels at 11–20 px are intentional texture. Tiny sub-2 s reading text is acceptable for motion graphics.
