# Feel Good FM — Smiley

A 16-second, 1920×1080, audio-reactive HyperFrames animation: a centered butter-yellow smiley mascot in tomato headphones performs to **Neon Circuit** — bouncing on the kick, closing its eyes into a calm smile through the breakdown, then leaping into a beaming drop with a flared spectrum ring, bursting sparkles and a shifted cut-paper shadow. It is intentionally text-free — no headline, player card or ticker.

- **Final render:** `renders/feel-good-fm.mp4` (H.264 1920×1080 @ 30 fps, AAC stereo, 16.0 s)
- **Composition:** `index.html`
- **Music:** `assets/music/track.wav` (16 s synthwave demo loop, 120 BPM)
- **Baked audio analysis:** `assets/viz-data.js` (480 frames · 28 bands · 64-point wave)

## How it reacts to the music

All motion is a pure function of timeline time and the baked FFT data in `assets/viz-data.js` (no timers, random values or live audio):

| Data | Drives |
| --- | --- |
| Kick/bass envelope | Head bounce with squash-and-stretch, halo pulse, earcup pump, 3-band VU grills, sparkle pops, mouth opening, cheek blush |
| Corpus-level envelopes (energy → calm → crouch → impact) | Section choreography: breakdown = slowed sway, serene closed lids, content closed smile, wind-up crouch; drop = leap, beaming `^ ^` eyes, wide mouth, ring + halo flare, cut-paper shadow offset, sparkle burst |
| Mid range | Head sway, smile width/depth, gaze, stage shapes |
| Highs | Eye squint/singing expression, open-mouth depth, VU top grill |
| 28 FFT bands + peak holds | 56 mirrored radial bars with tomato peak caps around the halo, bass crown locked at the top |

The energy/calm/crouch/impact envelopes are derived causally from the baked bass curve (same rules run live in Musani's Smiley Radio mode). A deterministic blink schedule and sparkles that pop on each kick add life between beats; the breakdown (≈12.4–14.0 s) winds up the crouch before the drop at 14 s releases it.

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
