# Feel Good FM — Smile Radio 98.4

A 16-second, 1920×1080, audio-reactive HyperFrames poster: a butter-yellow smiley mascot in tomato headphones sings, bobs, squints and blushes while a 56-bar radial FFT halo, sparkles, player card and ticker react to **Neon Circuit**.

- **Final render:** `renders/feel-good-fm.mp4` (H.264 1920×1080 @ 30 fps, AAC stereo, 16.0 s)
- **Composition:** `index.html`
- **Music:** `assets/music/track.wav` (16 s synthwave demo loop, 120 BPM)
- **Baked audio analysis:** `assets/viz-data.js` (480 frames · 28 bands · 64-point wave)

## How it reacts to the music

All motion is a pure function of timeline time and the baked FFT data in `assets/viz-data.js` (no timers, random values or live audio):

| Data | Drives |
| --- | --- |
| Kick/bass envelope | Head squash-and-stretch, bob, halo pulse, earcup pump, star pops, "ON AIR" dot, GOOD lift, mouth opening, cheek blush, progress segments |
| Mid range | Head sway, smile width/depth, gaze, stage shapes |
| Highs | Eye squint/singing expression, smile depth, sparkle power |
| 28 FFT bands + peak holds | 56 mirrored radial bars with tomato peak caps around the halo |

A deterministic blink schedule, rotating starburst badge, live clock/percentage and seamless ticker add life between beats; the breakdown (≈12.4–14.0 s) lets the eyes widen before the drop kicks everything back in.

## Commands

```bash
source /home/zoilo/Documents/music-animations/.tools/env.sh
cd /home/zoilo/Documents/music-animations/feel-good-fm

npx --yes hyperframes@0.10.46 check
npx --yes hyperframes@0.10.46 snapshot --at 0,1,3,8,12.6,14.3,15.9 --no-end -o .hyperframes/snaps
npx --yes hyperframes@0.10.46 preview --background
npx --yes hyperframes@0.10.46 render --output renders/feel-good-fm.mp4
```

## Use a different song

1. Copy the new track into `assets/music/` and update `<audio src="…">` in `index.html`.
2. Re-bake the analysis for a 30 fps composition of the desired length:
   ```bash
   node /home/zoilo/Documents/music-animations/.opencode/skills/hyperframes/scripts/analyze-audio.mjs \
     assets/music/<your-track> --out assets/viz-data.js --duration <seconds> --fps 30 --bars 28
   ```
3. Update every `data-duration`, the `/ 00:16` total, and the `DATA` / `data-duration` labels to the new length, then run `check`, `snapshot`, and `render`.

For longer tracks, keep `--duration` around 16–30 s for a social clip — render time scales linearly with length.
