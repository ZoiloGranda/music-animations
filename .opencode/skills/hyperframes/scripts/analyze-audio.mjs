#!/usr/bin/env node
// Bake per-frame audio analysis for a HyperFrames music visualizer.
//
//   node analyze-audio.mjs <audio-file> [options]
//
// Options:
//   --out <file>          output script (default: assets/viz-data.js)
//   --duration <sec>      analyse only the first N seconds (match the composition duration)
//   --fps <n>             video frame rate (default: 30)
//   --bars <n>            number of log-spaced frequency bands (default: 28; template has 28 slots)
//   --fmin <hz>           lowest analysed frequency (default: 45)
//   --fmax <hz>           highest analysed frequency (default: 13000)
//   --wave-points <n>     oscilloscope samples per frame (default: 64)
//   --var <name>          global variable name (default: __VIZ)
//
// Needs `ffmpeg` on PATH (run scripts/setup-env.sh and source .tools/env.sh).
// Writes `window.<var> = { fps, frames, bars, duration, data, peak, wave, bass, mid, high }`.
// All values are plain arrays => deterministic and seek-safe at render time.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SR = 44100;
const FFT_N = 4096;
const RAMP_SEC = 2.0;

function usage(code = 0) {
  const text = `Usage: node analyze-audio.mjs <audio-file> [--out FILE] [--duration SEC] [--fps 30]
       [--bars 28] [--fmin 45] [--fmax 13000] [--wave-points 64] [--var __VIZ]`;
  (code ? console.error : console.log)(text);
  process.exit(code);
}

const argv = process.argv.slice(2);
if (!argv.length || argv.includes("-h") || argv.includes("--help")) usage(0);

const opts = {
  out: "assets/viz-data.js",
  duration: null,
  fps: 30,
  bars: 28,
  fmin: 45,
  fmax: 13000,
  wavePoints: 64,
  varName: "__VIZ",
  peakDecay: 0.016,
  attack: 0.68,
  release: 0.16,
};
const FLAGS = {
  "--out": "out",
  "--duration": "duration",
  "--fps": "fps",
  "--bars": "bars",
  "--fmin": "fmin",
  "--fmax": "fmax",
  "--wave-points": "wavePoints",
  "--var": "varName",
};
let input = null;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (FLAGS[a]) {
    const key = FLAGS[a];
    const val = argv[++i];
    if (val === undefined) usage(1);
    opts[key] = key === "out" || key === "varName" ? val : Number(val);
  } else if (a.startsWith("-")) {
    console.error(`Unknown option: ${a}`);
    usage(1);
  } else if (!input) {
    input = a;
  } else {
    console.error(`Unexpected argument: ${a}`);
    usage(1);
  }
}
if (!input) usage(1);
if (!fs.existsSync(input)) {
  console.error(`[analyze] audio file not found: ${input}`);
  process.exit(1);
}
for (const k of ["duration", "fps", "bars", "fmin", "fmax", "wavePoints"]) {
  if (k !== "duration" && !(Number.isFinite(opts[k]) && opts[k] > 0)) {
    console.error(`[analyze] invalid --${k}: ${opts[k]}`);
    process.exit(1);
  }
}
opts.bars = Math.round(opts.bars);
opts.wavePoints = Math.round(opts.wavePoints);

// ---------------------------------------------------------------- decode
let raw;
try {
  raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", input, "-vn", "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"],
    { maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] }
  );
} catch (e) {
  const msg = e && e.stderr ? e.stderr.toString().trim() : String(e);
  console.error(`[analyze] ffmpeg failed to decode ${input}:\n${msg}`);
  console.error("[analyze] Is ffmpeg on PATH? Run scripts/setup-env.sh and `source .tools/env.sh`.");
  process.exit(1);
}
const decoded = new Float32Array(Math.floor(raw.byteLength / 4));
for (let i = 0; i < decoded.length; i++) decoded[i] = raw.readFloatLE(i * 4);
const audioSec = decoded.length / SR;
if (audioSec < 0.05) {
  console.error(`[analyze] decoded audio is too short (${audioSec.toFixed(2)}s): ${input}`);
  process.exit(1);
}

const duration = opts.duration != null ? Math.min(opts.duration, audioSec) : audioSec;
if (opts.duration != null && opts.duration > audioSec + 0.01) {
  console.warn(`[analyze] --duration ${opts.duration}s is longer than the audio (${audioSec.toFixed(2)}s); clamped.`);
}
const N = Math.max(1, Math.min(decoded.length, Math.floor(duration * SR)));
const FPS = opts.fps;
const FRAMES = Math.max(1, Math.round(duration * FPS));
const NBARS = opts.bars;

// ---------------------------------------------------------------- FFT
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < half; j++) {
        const ur = re[i + j];
        const ui = im[i + j];
        const vr = re[i + j + half] * cr - im[i + j + half] * ci;
        const vi = re[i + j + half] * ci + im[i + j + half] * cr;
        re[i + j] = ur + vr;
        im[i + j] = ui + vi;
        re[i + j + half] = ur - vr;
        im[i + j + half] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const PAD = Math.round(RAMP_SEC * SR);
const padded = new Float32Array(N + PAD * 2);
padded.set(decoded.subarray(0, N), PAD);

const hann = new Float32Array(FFT_N);
for (let i = 0; i < FFT_N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1));

const edges = [];
for (let i = 0; i <= NBARS; i++) edges.push(opts.fmin * (opts.fmax / opts.fmin) ** (i / NBARS));
const bandBins = edges.map((f) => Math.round((f * FFT_N) / SR));

// raw dB per frame/band
const rawDb = [];
for (let f = 0; f < FRAMES; f++) {
  const center = PAD + Math.round(((f + 0.5) / FPS) * SR);
  const re = new Float32Array(FFT_N);
  const im = new Float32Array(FFT_N);
  for (let i = 0; i < FFT_N; i++) re[i] = padded[center - FFT_N / 2 + i] * hann[i];
  fft(re, im);
  const row = [];
  for (let b = 0; b < NBARS; b++) {
    const lo = Math.max(1, bandBins[b]);
    const hi = Math.max(lo + 1, bandBins[b + 1]);
    let p = 0;
    for (let k = lo; k < hi && k < FFT_N / 2; k++) p += re[k] * re[k] + im[k] * im[k];
    row.push(10 * Math.log10(p + 1e-9));
  }
  rawDb.push(row);
}

const q = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
};

// per-band normalisation + attack/release smoothing
const levels = [];
for (let b = 0; b < NBARS; b++) {
  const col = rawDb.map((r) => r[b]);
  const lo = q(col, 0.08) - 2;
  const hi = q(col, 0.99) + 0.5;
  const span = Math.max(1e-6, hi - lo);
  let prev = 0;
  for (let f = 0; f < FRAMES; f++) {
    const x = Math.max(0, Math.min(1, (col[f] - lo) / span));
    prev = x > prev ? prev + opts.attack * (x - prev) : prev + opts.release * (x - prev);
    (levels[f] ||= new Array(NBARS))[b] = prev;
  }
}
for (let f = 0; f < FRAMES; f++) levels[f] = levels[f].map((v) => Math.max(0, Math.min(1, v)));

// peak-hold caps
const peaks = [];
let pk = new Array(NBARS).fill(0);
for (let f = 0; f < FRAMES; f++) {
  pk = pk.map((p, b) => {
    const v = levels[f][b];
    return v >= p ? v : Math.max(v, p - opts.peakDecay);
  });
  peaks.push(pk.slice());
}

// bass / mid / high envelopes (band averages, smoothed)
let bassPrev = 0,
  midPrev = 0,
  highPrev = 0;
const bassEnv = [];
const midEnv = [];
const highEnv = [];
const bMid = Math.max(1, Math.round(NBARS * 0.2));
const bHigh = Math.max(bMid + 1, Math.round(NBARS * 0.62));
for (let f = 0; f < FRAMES; f++) {
  const avg = (a, b) => levels[f].slice(a, b).reduce((s, v) => s + v, 0) / Math.max(1, b - a);
  bassPrev = Math.max(0, Math.min(1, bassPrev + 0.5 * (Math.min(1, avg(0, Math.min(6, bMid + 2)) * 1.3) - bassPrev)));
  midPrev = Math.max(0, Math.min(1, midPrev + 0.5 * (avg(Math.min(6, bHigh - 1), bHigh) - midPrev)));
  highPrev = Math.max(0, Math.min(1, highPrev + 0.5 * (avg(bHigh, NBARS) - highPrev)));
  bassEnv.push(bassPrev);
  midEnv.push(midPrev);
  highEnv.push(highPrev);
}

// oscilloscope trace
const WAVE_PTS = Math.max(2, opts.wavePoints);
const wave = [];
for (let f = 0; f < FRAMES; f++) {
  const center = PAD + Math.round(((f + 0.5) / FPS) * SR);
  const win = 1400;
  let maxAbs = 1e-6;
  const vals = [];
  for (let i = 0; i < WAVE_PTS; i++) {
    const idx = center - win / 2 + Math.round((i / (WAVE_PTS - 1)) * win);
    const v = padded[idx] || 0;
    vals.push(v);
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  wave.push(vals.map((v) => Math.max(-1, Math.min(1, (v / maxAbs) * 0.9))));
}

const r2 = (v) => Math.round(v * 100) / 100;
const out = {
  fps: FPS,
  frames: FRAMES,
  bars: NBARS,
  duration: Math.round(duration * 1000) / 1000,
  data: levels.map((row) => row.map(r2)),
  peak: peaks.map((row) => row.map(r2)),
  wave: wave.map((row) => row.map(r2)),
  bass: bassEnv.map(r2),
  mid: midEnv.map(r2),
  high: highEnv.map(r2),
};
const outPath = path.resolve(opts.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `window.${opts.varName} = ${JSON.stringify(out)};\n`);

const flat = levels.flat();
console.log(
  `[analyze] ${path.basename(input)} · duration=${out.duration}s · frames=${FRAMES} · fps=${FPS} · bars=${NBARS} · ` +
    `avg=${(flat.reduce((s, v) => s + v, 0) / flat.length).toFixed(3)} max=${Math.max(...flat).toFixed(2)} · ` +
    `bass avg=${(bassEnv.reduce((s, v) => s + v, 0) / bassEnv.length).toFixed(3)}`
);
console.log(`[analyze] wrote ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`);
