# neon-corridor

Audio-reactive HyperFrames visualizer: a walking-camera trip down a black mirror corridor
lined with skylines of vertical neon tower bars (warm lit rooftop → violet → cyan foot),
so the walls read as glowing high-rises. Dotted magenta light lanes stream outward across
the floor, with soft blue-to-violet wall glow and clean dark edges.

- Composition: `index.html` (1920×1080, 30 fps, 16 s)
- Render: `renders/neon-corridor.mp4` (H.264 + AAC)
- Music: `assets/music/neon-circuit.wav` — the bundled 16 s "Neon Circuit" synthwave demo loop
- Analysis data: `assets/viz-data.js` (28-band FFT, 480 frames)

## How it reacts

- Camera walk: skyline blocks sit on an endless geometric chain of depths, so each block grows
  out of the vanishing point, expands past the screen edges and is replaced behind the camera.
  One block passes every 2 s; the 16 s loop wraps seamlessly, with a faint walking bob.
- Each block is a facade of ten vertical tower bars (gradient warm rooftop → violet → cool foot)
  driven by bands 26, 23, 19, 16, 12, 10, 8, 6, 3 and 0 from outer to inner edge; louder bands
  lift their rooftops higher and brighten the tower.
- Floor light lanes stream outward toward the viewer in travelling pulses; wall glow and bloom
  breathe with bass/high.
- Every frame is a pure function of timeline time (`state.t`), so seeks and renders are deterministic.

## Commands

```bash
source "/home/zoilo/Documents/music-animations/.tools/env.sh"
npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 1,4,8,13 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 render --output renders/neon-corridor.mp4
```

## Swapping in your own song

```bash
cp /path/to/song.mp3 assets/music/song.mp3
node ../.opencode/skills/hyperframes/scripts/analyze-audio.mjs assets/music/song.mp3 \
  --out assets/viz-data.js --duration 16 --fps 30 --bars 28
```

Then update `src`, `data-duration` and the duration on `#root`, `#track` and `#stage` to match.
