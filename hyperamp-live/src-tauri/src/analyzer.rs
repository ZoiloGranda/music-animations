//! Live audio analysis for the desktop visualizer.
//!
//! Mirrors the offline FFT baker (`analyze-audio.mjs` from the hyperframes skill) so the
//! live desktop look matches the rendered MP4:
//!   - mono 44.1 kHz, 4096-point Hann-windowed FFT
//!   - 28 log-spaced bands, 45 Hz .. 13 kHz
//!   - fast-attack / slow-release level smoothing, peak-hold caps
//!   - bass / mid / high envelopes, 64-point oscilloscope trace
//!
//! The only difference is normalisation: offline it uses per-track percentiles, live it
//! uses an adaptive per-band ceiling (AGC) that follows the loudness of whatever is playing.

use serde::Serialize;
use std::time::Instant;

pub const SR: usize = 44_100;
pub const CHANNELS: usize = 2;
pub const FFT_N: usize = 4096;
pub const NBARS: usize = 28;
pub const WAVE_PTS: usize = 64;
pub const TICK_HZ: f64 = 60.0;

const FMIN: f64 = 45.0;
const FMAX: f64 = 13_000.0;
const RING_LEN: usize = SR * 2; // 2 s of mono samples

// Smoothing constants, converted from the offline 30 fps baker to per-second rates.
const ATTACK_PER_SEC: f32 = 34.18; // offline: 0.68 per 1/30 s frame
const RELEASE_PER_SEC: f32 = 5.232; // offline: 0.16 per 1/30 s frame
const PEAK_DECAY_PER_SEC: f32 = 0.48; // offline: 0.016 per 1/30 s frame
const ENV_PER_SEC: f32 = 20.79; // offline: 0.5 per 1/30 s frame

// Adaptive normalisation (per band, in dB).
const RANGE_DB: f32 = 42.0; // dynamic range mapped onto 0..1 below the adaptive ceiling
const SILENCE_GATE_DB: f32 = -84.0; // digital silence sits at 10*log10(1e-9) = -90 dB → always 0
const CEIL_INIT_DB: f32 = -20.0;
const CEIL_MIN_DB: f32 = -72.0;
const CEIL_DECAY_DB_PER_SEC: f32 = 1.2; // lets quiet passages rise slowly
const CEIL_ATTACK_PER_SEC: f32 = 12.0; // how fast the ceiling follows louder peaks

/// Mono sample ring buffer shared by the capture thread (writer) and the analysis thread (reader).
pub struct Ring {
    buf: Vec<f32>,
    pos: usize,
    written: u64,
}

impl Ring {
    pub fn new() -> Self {
        Self {
            buf: vec![0.0; RING_LEN],
            pos: 0,
            written: 0,
        }
    }

    #[inline]
    pub fn push_mono(&mut self, s: f32) {
        self.buf[self.pos] = s;
        self.pos += 1;
        if self.pos == RING_LEN {
            self.pos = 0;
        }
        self.written = self.written.wrapping_add(1);
    }

    #[inline]
    pub fn written(&self) -> u64 {
        self.written
    }

    /// Copy the most recent `out.len()` samples (oldest first). Missing history is zero-filled.
    pub fn latest(&self, out: &mut [f32]) {
        let n = out.len() as u64;
        let w = self.written;
        for (i, slot) in out.iter_mut().enumerate() {
            let abs = w as i64 - n as i64 + i as i64;
            *slot = if abs < 0 {
                0.0
            } else {
                self.sample_at(abs as u64)
            };
        }
    }

    /// Sample at an absolute (monotonically increasing) index; 0 if not available any more / yet.
    #[inline]
    fn sample_at(&self, abs: u64) -> f32 {
        if abs >= self.written || self.written - abs > RING_LEN as u64 {
            return 0.0;
        }
        let idx = ((self.pos + RING_LEN - ((self.written - abs) as usize % RING_LEN)) % RING_LEN) as usize;
        self.buf[idx]
    }

    #[inline]
    pub fn sample(&self, abs: u64) -> f32 {
        self.sample_at(abs)
    }
}

/// Precomputed tables for the radix-2 FFT and the log-spaced band layout.
struct Fft {
    n: usize,
    rev: Vec<u32>,
    cos_t: Vec<f32>,
    sin_t: Vec<f32>,
    hann: Vec<f32>,
    band_bins: Vec<usize>,
}

impl Fft {
    fn new() -> Self {
        let n = FFT_N;
        let bits = n.trailing_zeros();
        let mut rev = vec![0u32; n];
        for i in 0..n {
            let mut r = 0u32;
            for b in 0..bits {
                if i & (1 << b) != 0 {
                    r |= 1 << (bits - 1 - b);
                }
            }
            rev[i] = r;
        }
        let mut cos_t = vec![0f32; n / 2];
        let mut sin_t = vec![0f32; n / 2];
        for k in 0..n / 2 {
            let ang = 2.0 * std::f32::consts::PI * (k as f32) / (n as f32);
            cos_t[k] = ang.cos();
            sin_t[k] = ang.sin();
        }
        let mut hann = vec![0f32; n];
        for i in 0..n {
            hann[i] = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * (i as f32) / ((n - 1) as f32)).cos();
        }
        let mut band_bins = Vec::with_capacity(NBARS + 1);
        for i in 0..=NBARS {
            let f = FMIN * (FMAX / FMIN).powf(i as f64 / NBARS as f64);
            band_bins.push(((f * FFT_N as f64) / SR as f64).round() as usize);
        }
        Self {
            n,
            rev,
            cos_t,
            sin_t,
            hann,
            band_bins,
        }
    }

    fn transform(&self, re: &mut [f32], im: &mut [f32]) {
        let n = self.n;
        for i in 0..n {
            let j = self.rev[i] as usize;
            if i < j {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut len = 2;
        while len <= n {
            let half = len >> 1;
            let step = n / len;
            let mut i = 0;
            while i < n {
                for j in 0..half {
                    let k = j * step;
                    let wr = self.cos_t[k];
                    let wi = -self.sin_t[k];
                    let a = i + j;
                    let b = a + half;
                    let tr = re[b] * wr - im[b] * wi;
                    let ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
                i += len;
            }
            len <<= 1;
        }
    }
}

/// One 60 Hz visualisation frame — same field names the offline `__VIZ` rows use.
#[derive(Clone, Serialize)]
pub struct VizFrame {
    pub bars: Vec<f32>,
    pub peak: Vec<f32>,
    pub wave: Vec<f32>,
    pub bass: f32,
    pub mid: f32,
    pub high: f32,
}

pub struct LiveAnalyzer {
    fft: Fft,
    samples: Vec<f32>,
    re: Vec<f32>,
    im: Vec<f32>,
    hi: [f32; NBARS],
    level: [f32; NBARS],
    peak: [f32; NBARS],
    bass: f32,
    mid: f32,
    high: f32,
    last: Option<Instant>,
}

impl LiveAnalyzer {
    pub fn new() -> Self {
        Self {
            fft: Fft::new(),
            samples: vec![0f32; FFT_N],
            re: vec![0f32; FFT_N],
            im: vec![0f32; FFT_N],
            hi: [CEIL_INIT_DB; NBARS],
            level: [0f32; NBARS],
            peak: [0f32; NBARS],
            bass: 0.0,
            mid: 0.0,
            high: 0.0,
            last: None,
        }
    }

    pub fn tick(&mut self, ring: &Ring, now: Instant) -> VizFrame {
        let dt = self
            .last
            .map(|t| (now - t).as_secs_f32().clamp(0.002, 0.25))
            .unwrap_or(1.0 / TICK_HZ as f32);
        self.last = Some(now);

        // ---- FFT of the most recent 4096 mono samples
        ring.latest(&mut self.samples);
        for i in 0..FFT_N {
            self.re[i] = self.samples[i] * self.fft.hann[i];
            self.im[i] = 0.0;
        }
        self.fft.transform(&mut self.re, &mut self.im);

        let mut raw_db = [0f32; NBARS];
        for b in 0..NBARS {
            let lo = self.fft.band_bins[b].max(1);
            let hi = self.fft.band_bins[b + 1].max(lo + 1).min(FFT_N / 2);
            let mut p = 0f32;
            for k in lo..hi {
                p += self.re[k] * self.re[k] + self.im[k] * self.im[k];
            }
            raw_db[b] = 10.0 * (p + 1e-9).log10();
        }

        // ---- adaptive per-band normalisation + attack/release smoothing
        let ceil_attack = 1.0 - (-CEIL_ATTACK_PER_SEC * dt).exp();
        let a = 1.0 - (-ATTACK_PER_SEC * dt).exp();
        let r = 1.0 - (-RELEASE_PER_SEC * dt).exp();

        for b in 0..NBARS {
            let db = raw_db[b];
            if db > self.hi[b] {
                self.hi[b] += ceil_attack * (db - self.hi[b]);
            } else {
                self.hi[b] = (self.hi[b] - CEIL_DECAY_DB_PER_SEC * dt).max(CEIL_MIN_DB);
            }
            let lo = self.hi[b] - RANGE_DB;
            let x = if db < SILENCE_GATE_DB {
                0.0
            } else {
                ((db - lo) / RANGE_DB).clamp(0.0, 1.0)
            };
            let cur = self.level[b];
            let next = if x > cur { cur + a * (x - cur) } else { cur + r * (x - cur) };
            let lvl = next.clamp(0.0, 1.0);
            self.level[b] = lvl;

            let pk = self.peak[b];
            let pk_next = if lvl >= pk {
                lvl
            } else {
                (pk - PEAK_DECAY_PER_SEC * dt).max(lvl)
            };
            self.peak[b] = pk_next.clamp(0.0, 1.0);
        }

        // ---- bass / mid / high envelopes (band averages, smoothed)
        let b_mid = ((NBARS as f32 * 0.2).round() as usize).max(1); // 6
        let b_high = ((NBARS as f32 * 0.62).round() as usize).max(b_mid + 1); // 17
        let avg = |lo: usize, hi: usize| -> f32 {
            let hi = hi.max(lo + 1).min(NBARS);
            let lo = lo.min(hi - 1);
            self.level[lo..hi].iter().sum::<f32>() / (hi - lo) as f32
        };
        let k_env = 1.0 - (-ENV_PER_SEC * dt).exp();
        let bass_t = (avg(0, (b_mid + 2).min(6)) * 1.3).min(1.0);
        let mid_t = avg(b_high.saturating_sub(1).min(6), b_high);
        let high_t = avg(b_high, NBARS);
        self.bass = (self.bass + k_env * (bass_t - self.bass)).clamp(0.0, 1.0);
        self.mid = (self.mid + k_env * (mid_t - self.mid)).clamp(0.0, 1.0);
        self.high = (self.high + k_env * (high_t - self.high)).clamp(0.0, 1.0);

        // ---- oscilloscope trace: 64 points across the most recent 1400 samples
        let win = 1400u64;
        let w = ring.written();
        let mut vals = [0f32; WAVE_PTS];
        let mut max_abs = 1e-6f32;
        if w >= win {
            let start = w - win;
            for i in 0..WAVE_PTS {
                let off = ((i as f32 / (WAVE_PTS - 1) as f32) * win as f32).round() as u64;
                let v = ring.sample((start + off).min(w - 1));
                vals[i] = v;
                let av = v.abs();
                if av > max_abs {
                    max_abs = av;
                }
            }
            if max_abs < 1e-4 {
                vals = [0f32; WAVE_PTS]; // silence: flat line instead of amplified noise
            } else {
                let g = 0.9 / max_abs;
                for v in vals.iter_mut() {
                    *v = (*v * g).clamp(-1.0, 1.0);
                }
            }
        }

        let r3 = |v: f32| -> f32 { (v * 1000.0).round() / 1000.0 };
        VizFrame {
            bars: self.level.iter().map(|v| r3(*v)).collect(),
            peak: self.peak.iter().map(|v| r3(*v)).collect(),
            wave: vals.iter().map(|v| r3(*v)).collect(),
            bass: r3(self.bass),
            mid: r3(self.mid),
            high: r3(self.high),
        }
    }
}
