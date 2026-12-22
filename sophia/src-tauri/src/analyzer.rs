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
use std::time::{Duration, Instant};

pub const SR: usize = 44_100;
pub const CHANNELS: usize = 2;
pub const FFT_N: usize = 4096;
pub const NBARS: usize = 28;
pub const WAVE_PTS: usize = 64;
pub const TICK_HZ: f64 = 60.0;

const FMIN: f64 = 45.0;
const FMAX: f64 = 13_000.0;
const RING_LEN: usize = SR * 2; // 2 s of mono samples
// If the capture process stops writing (pw-record died/hung), the ring keeps its last samples;
// treat the input as silent after this much time instead of freezing on a stale frame.
const STALL_TIMEOUT: Duration = Duration::from_millis(200);

// Smoothing constants (per-second rates). Deliberately slower than the offline 30 fps
// baker so slow/quiet music produces flowing motion instead of 60 Hz flicker.
const ATTACK_PER_SEC: f32 = 6.5; // ~150 ms rise
const RELEASE_PER_SEC: f32 = 2.0; // ~500 ms fall
const PEAK_DECAY_PER_SEC: f32 = 0.35;
const ENV_PER_SEC: f32 = 4.5; // ~220 ms envelope smoothing

// Adaptive normalisation (per band, in dB).
const RANGE_DB: f32 = 42.0; // dynamic range mapped onto 0..1 below the adaptive ceiling
const SILENCE_GATE_DB: f32 = -84.0; // digital silence sits at 10*log10(1e-9) = -90 dB → always 0
// Raw dB includes the FFT's N-scaled power: typical mastered music sits ~15..50 dB per
// band, while hiss/leakage sits ~-35 dB and below. Keeping the ceiling floor around 35 dB
// preserves loudness (quiet tracks stay small, noise stays at the bottom) while loud peaks
// above it still raise the ceiling and use the full scale.
const CEIL_MIN_DB: f32 = 35.0;
const CEIL_INIT_DB: f32 = CEIL_MIN_DB;
const CEIL_DECAY_DB_PER_SEC: f32 = 0.55; // lets quiet passages rise slowly
const CEIL_ATTACK_PER_SEC: f32 = 8.0; // how fast the ceiling follows louder peaks
const SOFT_KNEE: f32 = 1.2; // >1 shape: tame mid-level bars for a calmer look
const LEVEL_SCALE: f32 = 0.85; // visual headroom: even peaks leave a gap at the top

// Oscilloscope trace: a rising-edge-triggered ~32 ms span, box-filtered to 64 points.
// Gain is capped so quiet audio stays visually small.
const WAVE_WIN: usize = 2800; // ~63 ms of recent samples (fits inside FFT_N)
const WAVE_SPAN: usize = 1400; // ~32 ms displayed after the trigger point
const WAVE_PEAK_ATTACK_PER_SEC: f32 = 5.0;
const WAVE_PEAK_RELEASE_PER_SEC: f32 = 1.2;
const WAVE_TARGET_PEAK: f32 = 0.62;
const WAVE_MAX_GAIN: f32 = 3.0; // quiet passages get at most 3× gain, not full-scale

/// Mono sample ring buffer shared by the capture thread (writer) and the analysis thread (reader).
pub struct Ring {
    buf: Vec<f32>,
    pos: usize,
    written: u64,
    last_write: Instant,
}

impl Ring {
    pub fn new() -> Self {
        Self {
            buf: vec![0.0; RING_LEN],
            pos: 0,
            written: 0,
            last_write: Instant::now(),
        }
    }

    #[inline]
    pub fn push_mono(&mut self, s: f32) {
        self.push_mono_at(s, Instant::now());
    }

    /// Same as `push_mono`, with an explicit write timestamp (used by tests to simulate time).
    pub fn push_mono_at(&mut self, s: f32, at: Instant) {
        self.buf[self.pos] = s;
        self.pos += 1;
        if self.pos == RING_LEN {
            self.pos = 0;
        }
        self.written = self.written.wrapping_add(1);
        self.last_write = at;
    }

    /// True when no samples have been written for longer than `max_age` at `now`.
    #[inline]
    pub fn is_stale(&self, now: Instant, max_age: Duration) -> bool {
        now.saturating_duration_since(self.last_write) > max_age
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
    wave_peak: f32,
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
            wave_peak: 0.0,
            last: None,
        }
    }

    pub fn tick(&mut self, ring: &Ring, now: Instant) -> VizFrame {
        let dt = self
            .last
            .map(|t| (now - t).as_secs_f32().clamp(0.002, 0.25))
            .unwrap_or(1.0 / TICK_HZ as f32);
        self.last = Some(now);

        // ---- FFT of the most recent 4096 mono samples (or silence if capture stalled)
        if ring.is_stale(now, STALL_TIMEOUT) {
            self.samples.fill(0.0);
        } else {
            ring.latest(&mut self.samples);
        }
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
            let lo = (self.hi[b] - RANGE_DB).max(SILENCE_GATE_DB);
            let span = (self.hi[b] - lo).max(1.0);
            let x = if db < SILENCE_GATE_DB {
                0.0
            } else {
                (((db - lo) / span).clamp(0.0, 1.0)).powf(SOFT_KNEE) * LEVEL_SCALE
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
        let bass_t = (avg(0, (b_mid + 2).min(6)) * 1.1).min(1.0);
        let mid_t = avg(b_high.saturating_sub(1).min(6), b_high);
        let high_t = avg(b_high, NBARS);
        self.bass = (self.bass + k_env * (bass_t - self.bass)).clamp(0.0, 1.0);
        self.mid = (self.mid + k_env * (mid_t - self.mid)).clamp(0.0, 1.0);
        self.high = (self.high + k_env * (high_t - self.high)).clamp(0.0, 1.0);

        // ---- oscilloscope trace: rising-edge-triggered, box-filtered to 64 points
        let mut vals = [0f32; WAVE_PTS];
        let mut max_abs = 0f32;
        {
            let region = &self.samples[FFT_N - WAVE_WIN..];
            // Find the last rising zero crossing that still leaves a full display span, so
            // the trace is recent AND keeps a steady phase instead of being a random slice
            // every frame.
            let mut start = 0usize;
            for i in (1..=WAVE_SPAN).rev() {
                if region[i - 1] <= 0.0 && region[i] > 0.0 {
                    start = i;
                    break;
                }
            }
            let step = WAVE_SPAN as f32 / (WAVE_PTS - 1) as f32;
            for i in 0..WAVE_PTS {
                let c = (start + (i as f32 * step).round() as usize)
                    .clamp(2, region.len() - 3);
                // Light 5-sample moving average removes pixel-level aliasing without
                // flattening normal music like a full box filter would.
                let v = (region[c - 2] + region[c - 1] + region[c] + region[c + 1] + region[c + 2])
                    * 0.2;
                vals[i] = v;
                let av = v.abs();
                if av > max_abs {
                    max_abs = av;
                }
            }
        }

        // Smoothed peak + capped gain: loud tracks fill the trace, quiet tracks stay small.
        let kp_a = 1.0 - (-WAVE_PEAK_ATTACK_PER_SEC * dt).exp();
        let kp_r = 1.0 - (-WAVE_PEAK_RELEASE_PER_SEC * dt).exp();
        let pk = self.wave_peak;
        self.wave_peak = if max_abs > pk {
            pk + kp_a * (max_abs - pk)
        } else {
            pk + kp_r * (max_abs - pk)
        };
        let gain = if self.wave_peak < 1e-4 {
            0.0
        } else {
            (WAVE_TARGET_PEAK / self.wave_peak).min(WAVE_MAX_GAIN)
        };
        for v in vals.iter_mut() {
            *v = (*v * gain).clamp(-1.0, 1.0);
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;
    use std::time::{Duration, Instant};

    fn simulate(mut sample: impl FnMut(usize) -> f32, secs: f32) -> VizFrame {
        let mut ring = Ring::new();
        let mut an = LiveAnalyzer::new();
        let mut now = Instant::now();
        let mut pos = 0usize;
        let mut frame = an.tick(&ring, now);
        for tick in 1..=(secs * 60.0) as usize {
            let target = ((tick as f64 / 60.0) * SR as f64) as usize;
            while pos < target {
                ring.push_mono_at(sample(pos), now);
                pos += 1;
            }
            now += Duration::from_secs_f64(1.0 / 60.0);
            frame = an.tick(&ring, now);
        }
        frame
    }

    #[test]
    fn silence_and_hiss_stay_flat() {
        let f = simulate(|_| 0.0, 1.0);
        assert!(f.bars.iter().all(|v| *v == 0.0));
        assert!(f.wave.iter().all(|v| *v == 0.0));
        assert_eq!(f.bass, 0.0);

        // Very quiet broadband hiss (≈ -65 dBFS RMS) must not light up the bars.
        let mut seed = 0x12345678u32;
        let f = simulate(
            |_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                ((seed >> 8) as f32 / 16777216.0 - 0.5) * 0.002
            },
            2.0,
        );
        let bars_max = f.bars.iter().cloned().fold(0.0f32, f32::max);
        let wave_max = f.wave.iter().map(|v| v.abs()).fold(0.0f32, f32::max);
        assert!(bars_max < 0.05, "quiet hiss bars={bars_max}");
        assert!(wave_max < 0.02, "quiet hiss wave={wave_max}");
    }

    #[test]
    fn levels_and_wave_stay_bounded() {
        let loud = simulate(
            |n| 0.6 * (TAU * 110.0 * n as f32 / SR as f32).sin(),
            3.0,
        );
        let quiet = simulate(
            |n| 0.04 * (TAU * 110.0 * n as f32 / SR as f32).sin(),
            3.0,
        );
        let loud_bars = loud.bars.iter().cloned().fold(0.0f32, f32::max);
        let loud_wave = loud.wave.iter().map(|v| v.abs()).fold(0.0f32, f32::max);
        let quiet_wave = quiet.wave.iter().map(|v| v.abs()).fold(0.0f32, f32::max);
        assert!(loud_bars <= LEVEL_SCALE + 0.01, "bars peak={loud_bars}");
        assert!(loud_wave <= WAVE_TARGET_PEAK + 0.05, "wave peak={loud_wave}");
        assert!(quiet_wave < loud_wave * 0.5, "quiet wave={quiet_wave}");
        assert!(loud.bass <= 1.0 && loud.mid <= 1.0 && loud.high <= 1.0);
    }

    #[test]
    fn stalled_input_settles_to_silence() {
        let mut ring = Ring::new();
        let mut an = LiveAnalyzer::new();
        let mut now = Instant::now();
        let mut pos = 0usize;
        let mut f = an.tick(&ring, now);
        for tick in 1..=120 {
            let target = ((tick as f64 / 60.0) * SR as f64) as usize;
            while pos < target {
                ring.push_mono_at(
                    0.6 * (TAU * 110.0 * pos as f32 / SR as f32).sin(),
                    now,
                );
                pos += 1;
            }
            now += Duration::from_secs_f64(1.0 / 60.0);
            f = an.tick(&ring, now);
        }
        let loud_bars = f.bars.iter().cloned().fold(0.0f32, f32::max);
        assert!(loud_bars > 0.2, "tone did not register: {loud_bars}");

        // Stop writing to the ring (capture died) while ticks continue.
        // Just under the stall timeout the old samples are still used.
        for _ in 0..6 {
            now += Duration::from_secs_f64(1.0 / 60.0);
            f = an.tick(&ring, now);
        }
        assert!(f.bars.iter().any(|v| *v > 0.1), "silenced too early");
        assert!(f.wave.iter().any(|v| v.abs() > 0.05));

        // After a few seconds of stalled input everything must have settled to zero.
        for _ in 0..294 {
            now += Duration::from_secs_f64(1.0 / 60.0);
            f = an.tick(&ring, now);
        }
        assert!(f.bars.iter().all(|v| *v == 0.0), "bars stuck: {:?}", f.bars);
        assert!(f.peak.iter().all(|v| *v == 0.0), "peaks stuck: {:?}", f.peak);
        assert!(f.wave.iter().all(|v| *v == 0.0), "wave stuck: {:?}", f.wave);
        assert_eq!((f.bass, f.mid, f.high), (0.0, 0.0, 0.0));
    }

    #[test]
    fn slow_tone_wave_is_phase_stable() {
        // A 110 Hz sine should render nearly the same trace across consecutive frames.
        let mut ring = Ring::new();
        let mut an = LiveAnalyzer::new();
        let mut now = Instant::now();
        let mut pos = 0usize;
        let mut prev: Option<Vec<f32>> = None;
        for tick in 1..=120 {
            let target = ((tick as f64 / 60.0) * SR as f64) as usize;
            while pos < target {
                ring.push_mono_at(
                    0.3 * (TAU * 110.0 * pos as f32 / SR as f32).sin(),
                    now,
                );
                pos += 1;
            }
            now += Duration::from_secs_f64(1.0 / 60.0);
            let f = an.tick(&ring, now);
            if tick > 60 {
                if let Some(p) = &prev {
                    let diff: f32 = f
                        .wave
                        .iter()
                        .zip(p.iter())
                        .map(|(a, b)| (a - b).abs())
                        .sum::<f32>()
                        / WAVE_PTS as f32;
                    assert!(diff < 0.25, "wave jumped between frames: {diff}");
                }
                prev = Some(f.wave);
            }
        }
    }
}
