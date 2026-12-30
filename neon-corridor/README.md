# neon-corridor

Audio-reactive HyperFrames visualizer: a black mirror corridor with a magenta/cyan neon
equalizer on both walls, dotted magenta light lanes on the floor, soft blue-to-violet wall
glow and magenta/cyan LED columns on both edges.

- Composition: `index.html` (1920×1080, 30 fps, 16 s)
- Render: `renders/neon-corridor.mp4` (H.264 + AAC)
- Music: `assets/music/neon-circuit.wav` — the bundled 16 s "Neon Circuit" synthwave demo loop
- Analysis data: `assets/viz-data.js` (28-band FFT, 480 frames)

## How it reacts

- Wall bars (5 magenta high bands + 5 cyan low bands) stretch along the corridor with their bands.
- Edge LED columns pulse with mid/high (top magenta) and bass/low (bottom cyan).
- Floor light lanes run travelling brightness pulses outward; wall glow and bloom breathe with bass/high.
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
