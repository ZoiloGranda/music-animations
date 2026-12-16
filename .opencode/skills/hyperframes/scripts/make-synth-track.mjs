#!/usr/bin/env node
// Synthesizes a deterministic 16 s, 120 BPM synthwave loop ("Neon Circuit") as a 16-bit stereo WAV.
// Used as the fallback demo track when no audio file is supplied.
//   node make-synth-track.mjs [out.wav]     (default: assets/music/neon-circuit.wav)
import fs from "node:fs";
import path from "node:path";

const SR = 44100;
const BPM = 120;
const BEAT = 60 / BPM;
const BARS = 8;
const BAR = 4 * BEAT; // 2 s
const DURATION = BARS * BAR; // 16 s
const N = Math.floor(DURATION * SR);
const FPS = 30;
const FRAMES = Math.round(DURATION * FPS);
const NBARS = 28;

const OUT_FILE = path.resolve(process.argv[2] || "assets/music/neon-circuit.wav");
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

const mf = (m) => 440 * 2 ** ((m - 69) / 12);
const buf = () => ({ l: new Float32Array(N), r: new Float32Array(N) });
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(0x5eed1234);

function addMono(dst, startSec, mono, gl = 1, gr = 1) {
  const s = Math.round(startSec * SR);
  for (let i = 0; i < mono.length; i++) {
    const j = s + i;
    if (j < 0 || j >= N) continue;
    dst.l[j] += mono[i] * gl;
    dst.r[j] += mono[i] * gr;
  }
}

// ---------------------------------------------------------------- harmony
const PROG = [
  { bass: 33, tones: [57, 60, 64, 69] }, // Am
  { bass: 29, tones: [53, 57, 60, 65] }, // F
  { bass: 36, tones: [55, 60, 64, 67] }, // C
  { bass: 31, tones: [55, 59, 62, 67] }, // G
  { bass: 33, tones: [57, 60, 64, 69] }, // Am
  { bass: 29, tones: [53, 57, 60, 65] }, // F
  { bass: 36, tones: [55, 60, 64, 67] }, // C  (breakdown)
  { bass: 31, tones: [55, 59, 62, 67] }, // G  (full return)
];

// ---------------------------------------------------------------- pad
const pad = buf();
for (let bar = 0; bar < BARS; bar++) {
  const ch = PROG[bar];
  const start = bar * BAR;
  const dur = BAR + 0.25;
  for (const tone of ch.tones) {
    for (const [det, chn, g] of [
      [-7, "l", 1],
      [6, "r", 1],
      [-3, "l", 0.65],
      [4, "r", 0.65],
    ]) {
      const f0 = mf(tone) * 2 ** (det / 1200);
      const n = Math.floor(dur * SR);
      const s = Math.round(start * SR);
      const inc = f0 / SR;
      const a1 = 1 - Math.exp((-2 * Math.PI * 1500) / SR);
      let ph = 0.13 * tone;
      let lp = 0;
      let lp2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const env = Math.min(1, t / 0.22) * (t > dur - 0.35 ? Math.max(0, (dur - t) / 0.35) : 1);
        ph += inc;
        if (ph >= 1) ph -= 1;
        const x = 2 * ph - 1;
        lp += a1 * (x - lp);
        lp2 += a1 * (lp - lp2);
        const j = s + i;
        if (j >= N) break;
        pad[chn][j] += lp2 * env * 0.03 * g;
      }
    }
  }
}

// ---------------------------------------------------------------- bass
const bass = buf();
const bassPattern = [0, 0, 12, 0, 0, 12, 0, 12];
for (let bar = 0; bar < BARS; bar++) {
  if (bar === 6) continue; // breakdown
  const ch = PROG[bar];
  for (let step = 0; step < 8; step++) {
    const t0 = bar * BAR + step * 0.25;
    const f = mf(ch.bass + bassPattern[step]);
    const len = 0.24;
    const n = Math.floor(len * SR);
    const s = Math.round(t0 * SR);
    const inc = f / SR;
    const a = 1 - Math.exp((-2 * Math.PI * 540) / SR);
    let ph = 0;
    let sph = 0;
    let lp = 0;
    let lp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.13);
      ph += inc;
      if (ph >= 1) ph -= 1;
      sph += inc;
      if (sph >= 1) sph -= 1;
      const x = (2 * ph - 1) * 0.55 + (sph < 0.5 ? 1 : -1) * 0.22 + Math.sin(2 * Math.PI * sph) * 0.6;
      lp += a * (x - lp);
      lp2 += a * (lp - lp2);
      const j = s + i;
      if (j >= N) break;
      bass.l[j] += lp2 * env * 0.3;
      bass.r[j] += lp2 * env * 0.3;
    }
  }
}

// ---------------------------------------------------------------- drums
const kick = buf();
const snare = buf();
const hats = buf();

function addKick(t0, gain = 0.82) {
  const n = Math.floor(0.45 * SR);
  const s = Math.round(t0 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 46 + 150 * Math.exp(-t / 0.028);
    ph += f / SR;
    const env = Math.exp(-t / 0.15) * Math.min(1, t / 0.001);
    let x = Math.sin(2 * Math.PI * ph) * env;
    if (t < 0.004) x += (rng() * 2 - 1) * 0.25 * (1 - t / 0.004);
    const j = s + i;
    if (j >= N) break;
    kick.l[j] += x * gain;
    kick.r[j] += x * gain;
  }
}

function addSnare(t0, gain = 0.3) {
  const n = Math.floor(0.26 * SR);
  const s = Math.round(t0 * SR);
  const aLP = 1 - Math.exp((-2 * Math.PI * 6500) / SR);
  const aHP = 1 - Math.exp((-2 * Math.PI * 950) / SR);
  let lpL = 0,
    lpR = 0,
    loL = 0,
    loR = 0;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-t / 0.085) * Math.min(1, t / 0.001);
    const nl = rng() * 2 - 1;
    const nr = rng() * 2 - 1;
    lpL += aLP * (nl - lpL);
    lpR += aLP * (nr - lpR);
    loL += aHP * (lpL - loL);
    loR += aHP * (lpR - loR);
    ph += 185 / SR;
    const tone = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.045) * 0.5;
    const j = s + i;
    if (j >= N) break;
    snare.l[j] += ((lpL - loL) * 0.85 + tone * 0.5) * env * gain;
    snare.r[j] += ((lpR - loR) * 0.85 + tone * 0.5) * env * gain;
  }
}

function addHat(t0, decay, gain, pan = 0) {
  const n = Math.floor(Math.min(0.3, decay * 5) * SR);
  const s = Math.round(t0 * SR);
  const a = 1 - Math.exp((-2 * Math.PI * 7000) / SR);
  let lp = 0;
  const gl = 1 - 0.35 * pan;
  const gr = 1 + 0.35 * pan;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-t / decay) * Math.min(1, t / 0.0008);
    const x = rng() * 2 - 1;
    lp += a * (x - lp);
    const y = (x - lp) * env * gain;
    const j = s + i;
    if (j >= N) break;
    hats.l[j] += y * gl;
    hats.r[j] += y * gr;
  }
}

for (let bar = 0; bar < BARS; bar++) {
  const start = bar * BAR;
  const breakdown = bar === 6;
  if (!breakdown) {
    for (let b = 0; b < 4; b++) addKick(start + b * BEAT);
  }
  if (bar >= 1 && !breakdown) {
    addSnare(start + 0.5);
    addSnare(start + 1.5);
  }
  if (!breakdown) {
    for (let s = 0; s < 16; s++) {
      const t = start + s * 0.125;
      const pan = s % 2 === 0 ? -0.3 : 0.3;
      if (s % 4 === 2) addHat(t, 0.11, 0.11, pan);
      else if (s % 2 === 0) addHat(t, 0.028, 0.085, pan);
      else addHat(t, 0.02, 0.04, -pan);
    }
  }
}

// ---------------------------------------------------------------- arp
const arp = buf();
const pat = [0, 1, 2, 3, 2, 1, 3, 2, 0, 1, 2, 3, 2, 1, 3, 2];
for (let bar = 2; bar < BARS; bar++) {
  const ch = PROG[bar];
  const breakdown = bar === 6;
  const steps = breakdown ? 8 : 16;
  const stepDur = breakdown ? 0.25 : 0.125;
  for (let step = 0; step < steps; step++) {
    const tone = ch.tones[pat[step % 16]] + 12 + (bar === 7 && step >= 12 ? 12 : 0);
    const f = mf(tone);
    const t0 = bar * BAR + step * stepDur;
    const dur = breakdown ? 0.46 : 0.25;
    const decay = breakdown ? 0.17 : 0.075;
    const n = Math.floor(dur * SR);
    const inc = f / SR;
    const a = 1 - Math.exp((-2 * Math.PI * 4200) / SR);
    const out = new Float32Array(n);
    let ph = 0;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 0.003) * Math.exp(-t / decay);
      ph += inc;
      if (ph >= 1) ph -= 1;
      const sq = ph < 0.5 ? 1 : -1;
      const saw = 2 * ph - 1;
      lp += a * (sq * 0.5 + saw * 0.5 - lp);
      out[i] = lp * env * 0.1 * (breakdown ? 1.2 : 1);
    }
    const taps = [
      [0, 0.72, 0.72],
      [0.375, 0.3, 0.08],
      [0.75, 0.07, 0.26],
      [1.125, 0.14, 0.04],
      [1.5, 0.04, 0.1],
      [1.875, 0.05, 0.02],
    ];
    for (const [dt, gl, gr] of taps) addMono(arp, t0 + dt, out, gl, gr);
  }
}

// ---------------------------------------------------------------- fx
const fx = buf();
function addCrash(t0, dur, gain) {
  const n = Math.floor(dur * SR);
  const s = Math.round(t0 * SR);
  const a = 1 - Math.exp((-2 * Math.PI * 4500) / SR);
  let lpL = 0,
    lpR = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-t / 0.55) * Math.min(1, t / 0.004);
    const nl = rng() * 2 - 1;
    const nr = rng() * 2 - 1;
    lpL += a * (nl - lpL);
    lpR += a * (nr - lpR);
    const j = s + i;
    if (j >= N) break;
    fx.l[j] += (nl - lpL) * env * gain;
    fx.r[j] += (nr - lpR) * env * gain;
  }
}
function addRiser(t0, dur, gain) {
  const n = Math.floor(dur * SR);
  const s = Math.round(t0 * SR);
  const a = 1 - Math.exp((-2 * Math.PI * 2800) / SR);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const env = p ** 2.2 * Math.min(1, (dur - t) / 0.03);
    const x = rng() * 2 - 1;
    lp += a * (x - lp);
    const y = (x - lp) * env * gain;
    const j = s + i;
    if (j >= N) break;
    fx.l[j] += y;
    fx.r[j] += y;
  }
}
addCrash(14.0, 1.9, 0.17);
addRiser(13.0, 1.0, 0.15);

// ---------------------------------------------------------------- mix
const mix = buf();
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const bar = Math.min(BARS - 1, Math.floor(t / BAR));
  const pump = bar !== 6 ? Math.exp(-(t % BEAT) / 0.1) : 0;
  const dPad = 1 - 0.32 * pump;
  const dBass = 1 - 0.45 * pump;
  const dArp = 1 - 0.12 * pump;
  const fade = Math.min(1, t / 0.02) * Math.min(1, (DURATION - t) / 0.35);
  const l = (pad.l[i] * dPad + bass.l[i] * dBass + arp.l[i] * dArp + kick.l[i] + snare.l[i] + hats.l[i] + fx.l[i]) * fade;
  const r = (pad.r[i] * dPad + bass.r[i] * dBass + arp.r[i] * dArp + kick.r[i] + snare.r[i] + hats.r[i] + fx.r[i]) * fade;
  mix.l[i] = l;
  mix.r[i] = r;
  const a = Math.max(Math.abs(l), Math.abs(r));
  if (a > peak) peak = a;
}
const gain = 0.92 / peak;
let sumSq = 0;
for (let i = 0; i < N; i++) {
  mix.l[i] *= gain;
  mix.r[i] *= gain;
  sumSq += mix.l[i] * mix.l[i] + mix.r[i] * mix.r[i];
}
console.log(`synth done · peak ${peak.toFixed(3)} → 0.92 · rms ${Math.sqrt(sumSq / (2 * N)).toFixed(3)}`);

// ---------------------------------------------------------------- WAV
function writeWav(file, L, R) {
  const data = Buffer.alloc(44 + N * 4);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + N * 4, 4);
  data.write("WAVE", 8);
  data.write("fmt ", 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4);
  }
  fs.writeFileSync(file, data);
}
writeWav(OUT_FILE, mix.l, mix.r);
console.log("wrote", OUT_FILE, `(${(fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(2)} MB)`);
