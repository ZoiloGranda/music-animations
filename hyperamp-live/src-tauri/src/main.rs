// HyperAmp Live — Tauri v2 desktop shell.
//
// The Rust side captures the computer's audio output with `pw-record` (PipeWire monitor of
// the default sink), runs a 60 Hz live FFT analysis and streams compact frames to the
// webview, which drives a HyperFrames (HTML/CSS + GSAP) visualizer composition.

mod analyzer;
mod audio;

use analyzer::{LiveAnalyzer, Ring, VizFrame, CHANNELS, SR, TICK_HZ};
use audio::AudioState;
use serde::Serialize;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State, WebviewWindow};

const EVENT_FRAME: &str = "viz://frame";
const EVENT_STATUS: &str = "viz://status";

// "No signal" hint: capture is running, but the sink monitor has been effectively silent
// (below ~-60 dBFS RMS) for a couple of seconds.
const SIGNAL_RMS_THRESHOLD: f32 = 0.001;
const SILENT_AFTER: Duration = Duration::from_millis(2000);

#[derive(Clone, Serialize)]
struct StatusPayload {
    state: &'static str, // starting | live | silent | reconnecting | error
    message: String,
    target: String, // configured target (@DEFAULT_SINK@ or sink node name)
    device: String, // concrete sink currently captured (when known)
    label: String,  // human-readable sink label (fallback: device)
    timestamp_ms: u128,
}

struct AppState {
    shared: Arc<Mutex<Ring>>,
    started: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    audio: Arc<AudioState>,
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn emit_status(app: &AppHandle, state: &'static str, message: impl Into<String>, audio: &AudioState) {
    let (target, device, label) = audio::source_snapshot(audio);
    let payload = StatusPayload {
        state,
        message: message.into(),
        target,
        device,
        label,
        timestamp_ms: now_ms(),
    };
    let _ = app.emit(EVENT_STATUS, payload);
}

fn pw_record_bin() -> String {
    std::env::var("HYPERAMP_PWRECORD").unwrap_or_else(|_| "pw-record".to_string())
}

/// Detects sustained silence after capture is live, with hysteresis for the "audible" edge.
struct SignalGate {
    quiet_since: Option<Instant>,
    silent: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SignalEvent {
    None,
    Silent,
    Audible,
}

impl SignalGate {
    fn new() -> Self {
        Self {
            quiet_since: None,
            silent: false,
        }
    }

    fn start_live(&mut self, now: Instant) {
        self.quiet_since = Some(now);
        self.silent = false;
    }

    fn update(&mut self, rms: f32, now: Instant) -> SignalEvent {
        if rms >= SIGNAL_RMS_THRESHOLD {
            self.quiet_since = None;
            if self.silent {
                self.silent = false;
                SignalEvent::Audible
            } else {
                SignalEvent::None
            }
        } else {
            let since = *self.quiet_since.get_or_insert(now);
            if !self.silent && now.saturating_duration_since(since) >= SILENT_AFTER {
                self.silent = true;
                SignalEvent::Silent
            } else {
                SignalEvent::None
            }
        }
    }
}

/// Capture loop: spawn `pw-record` on the PipeWire monitor, pipe f32le stereo PCM into the ring
/// buffer, restart it with backoff if it dies (PipeWire restart, device change, ...), and
/// restart it immediately when the selected target or default sink changes.
fn spawn_capture(
    app: AppHandle,
    shared: Arc<Mutex<Ring>>,
    stop: Arc<AtomicBool>,
    audio: Arc<AudioState>,
) {
    std::thread::spawn(move || {
        let bin = pw_record_bin();
        let mut backoff_secs: u64 = 1;
        let mut announced_start = false;
        let mut switching = false;

        while !stop.load(Ordering::Relaxed) {
            let target = audio.target();
            let restart_seen = audio.restart_generation();
            if !announced_start || switching {
                let (_, _, label) = audio::source_snapshot(&audio);
                let display = if label.is_empty() {
                    target.clone()
                } else {
                    label
                };
                emit_status(
                    &app,
                    "starting",
                    format!("Connecting to {display}…"),
                    &audio,
                );
                announced_start = true;
                switching = false;
            }

            // `-P stream.capture.sink=true` is the key: it makes a native PipeWire capture stream
            // record the monitor (output) of the target sink. Without it --target <sink>.monitor
            // silently falls back to the default *microphone* source.
            let mut cmd = Command::new(&bin);
            cmd.args([
                "--target",
                &target,
                "-P",
                "stream.capture.sink=true",
                "--raw",
                "--format",
                "f32",
                "--rate",
                &SR.to_string(),
                "--channels",
                &CHANNELS.to_string(),
                "--latency",
                "1024",
                "-",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
            audio::set_parent_death_signal(&mut cmd);

            let mut child = match cmd.spawn() {
                Ok(c) => c,
                Err(e) => {
                    let msg = format!("could not start {bin}: {e}");
                    eprintln!("[capture] {msg}");
                    if audio.restart_generation() == restart_seen {
                        emit_status(&app, "error", msg, &audio);
                    }
                    if sleep_interruptible(
                        &stop,
                        Some((audio.restart_flag(), restart_seen)),
                        Duration::from_secs(backoff_secs),
                    ) {
                        switching = true;
                        backoff_secs = 1;
                        continue;
                    }
                    backoff_secs = (backoff_secs * 2).min(8);
                    continue;
                }
            };

            let mut stdout = match child.stdout.take() {
                Some(s) => s,
                None => {
                    let _ = child.kill();
                    let _ = child.wait();
                    sleep_unless_stopped(&stop, Duration::from_secs(2));
                    continue;
                }
            };

            // Drain stderr continuously: if the pipe fills (>64 KB of warnings) pw-record would
            // block on write and stop producing stdout. Join it after the child exits for logs.
            let stderr_handle = child.stderr.take().map(|mut se| {
                std::thread::spawn(move || {
                    let mut text = String::new();
                    let _ = se.read_to_string(&mut text);
                    text
                })
            });

            let mut buf = [0u8; 16384];
            let mut pending: Vec<u8> = Vec::with_capacity(32768);
            let mut went_live = false;
            let mut total_frames: u64 = 0;
            let mut switch_requested = false;
            let mut signal = SignalGate::new();

            loop {
                if stop.load(Ordering::Relaxed) {
                    let _ = child.kill();
                    break;
                }
                if audio.restart_generation() != restart_seen {
                    switch_requested = true;
                    let _ = child.kill();
                    break;
                }
                match stdout.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        pending.extend_from_slice(&buf[..n]);
                        let frame_bytes = CHANNELS * 4;
                        let frames = pending.len() / frame_bytes;
                        if frames > 0 {
                            let mut energy = 0f64;
                            {
                                let mut ring = shared.lock().unwrap();
                                for f in 0..frames {
                                    let i = f * frame_bytes;
                                    let l = f32::from_le_bytes([
                                        pending[i],
                                        pending[i + 1],
                                        pending[i + 2],
                                        pending[i + 3],
                                    ]);
                                    let r = f32::from_le_bytes([
                                        pending[i + 4],
                                        pending[i + 5],
                                        pending[i + 6],
                                        pending[i + 7],
                                    ]);
                                    let mono = 0.5 * (l + r);
                                    energy += (mono as f64) * (mono as f64);
                                    ring.push_mono(mono);
                                }
                            }
                            pending.drain(..frames * frame_bytes);
                            total_frames += frames as u64;
                            let now = Instant::now();
                            if !went_live {
                                went_live = true;
                                backoff_secs = 1;
                                signal.start_live(now);
                                emit_status(&app, "live", "Capturing system audio", &audio);
                            }
                            let rms = (energy / frames as f64).sqrt() as f32;
                            match signal.update(rms, now) {
                                SignalEvent::None => {}
                                SignalEvent::Silent => emit_status(
                                    &app,
                                    "silent",
                                    "No audio signal — source is silent",
                                    &audio,
                                ),
                                SignalEvent::Audible => {
                                    emit_status(&app, "live", "Capturing system audio", &audio)
                                }
                            }
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }

            // Always reap the child, including after a stop-triggered kill above.
            let exit = child.wait();
            let stderr_text = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();

            if stop.load(Ordering::Relaxed) {
                break;
            }

            if switch_requested || audio.restart_generation() != restart_seen {
                // Target changed (source picker or default sink change): relaunch immediately.
                eprintln!(
                    "[capture] restarting capture for new source ({} frames captured)",
                    total_frames
                );
                switching = true;
                backoff_secs = 1;
                continue;
            }

            let err_line = stderr_text
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("")
                .trim()
                .to_string();
            let code = exit.as_ref().map(|s| s.code().unwrap_or(-1)).unwrap_or(-1);
            let msg = if err_line.is_empty() {
                format!("pw-record stopped (exit {code}) after {total_frames} frames; reconnecting…")
            } else {
                format!("pw-record stopped (exit {code}): {err_line}; reconnecting…")
            };
            eprintln!("[capture] {msg}");
            emit_status(&app, "reconnecting", msg, &audio);
            if sleep_interruptible(
                &stop,
                Some((audio.restart_flag(), restart_seen)),
                Duration::from_secs(backoff_secs),
            ) {
                switching = true;
                backoff_secs = 1;
                continue;
            }
            backoff_secs = (backoff_secs * 2).min(8);
        }
    });
}

fn sleep_unless_stopped(stop: &Arc<AtomicBool>, dur: Duration) {
    let start = Instant::now();
    while start.elapsed() < dur {
        if stop.load(Ordering::Relaxed) {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Sleep up to `dur`, returning early on stop or when the capture restart generation changes.
/// Returns true when interrupted by a restart request (not stop).
fn sleep_interruptible(
    stop: &Arc<AtomicBool>,
    restart: Option<(&AtomicU64, u64)>,
    dur: Duration,
) -> bool {
    let start = Instant::now();
    while start.elapsed() < dur {
        if stop.load(Ordering::Relaxed) {
            return false;
        }
        if let Some((generation, seen)) = restart {
            if generation.load(Ordering::SeqCst) != seen {
                return true;
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    false
}

/// Analysis loop: 60 Hz frames from the ring buffer → webview event.
fn spawn_analyzer(app: AppHandle, shared: Arc<Mutex<Ring>>, stop: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let debug_frames = std::env::var("HYPERAMP_DEBUG_FRAMES").map(|v| v == "1").unwrap_or(false);
        let mut analyzer = LiveAnalyzer::new();
        let start = Instant::now();
        let mut tick: u64 = 0;

        while !stop.load(Ordering::Relaxed) {
            let target = start + Duration::from_secs_f64(tick as f64 / TICK_HZ);
            let now = Instant::now();
            if target > now {
                std::thread::sleep(target - now);
            }

            let frame: VizFrame = {
                let ring = shared.lock().unwrap();
                analyzer.tick(&ring, Instant::now())
            };
            let _ = app.emit(EVENT_FRAME, &frame);

            if debug_frames && tick % 30 == 0 {
                let bars_avg = frame.bars.iter().sum::<f32>() / frame.bars.len() as f32;
                let bars_max = frame.bars.iter().cloned().fold(0f32, f32::max);
                println!(
                    "[frame] t={:.2}s tick={} bars_avg={:.3} bars_max={:.3} bass={:.2} mid={:.2} high={:.2}",
                    tick as f64 / TICK_HZ,
                    tick,
                    bars_avg,
                    bars_max,
                    frame.bass,
                    frame.mid,
                    frame.high
                );
                let _ = std::io::stdout().flush();
            }
            tick += 1;
        }
    });
}

// ------------------------------------------------------------------ Tauri commands

#[tauri::command]
fn start_capture(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    if state.started.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    let shared = state.shared.clone();
    let stop = state.stop.clone();
    let audio = state.audio.clone();
    audio::spawn_default_sink_watcher(audio.clone(), stop.clone());
    spawn_capture(app.clone(), shared.clone(), stop.clone(), audio);
    spawn_analyzer(app, shared, stop);
    Ok(())
}

#[tauri::command]
fn list_audio_sources(state: State<AppState>) -> Result<audio::AudioSourcesPayload, String> {
    audio::refresh_sources(&state.audio)
}

/// Switch the captured PipeWire sink at runtime. `target` is either `@DEFAULT_SINK@`
/// (follow the default output; default-sink changes are watched and restart capture) or a
/// concrete sink node.name from `list_audio_sources`.
#[tauri::command]
fn set_audio_target(target: String, state: State<AppState>) -> Result<(), String> {
    let target = target.trim().to_string();
    if target.is_empty() {
        return Err("audio source cannot be empty".to_string());
    }
    if target != audio::DEFAULT_TARGET && target.starts_with('@') {
        return Err(format!("unsupported audio target: {target}"));
    }
    if state.audio.set_target(&target) {
        state.audio.request_restart();
        eprintln!("[audio] capture target set to {target}");
    }
    Ok(())
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let on = !window.is_fullscreen().map_err(|e| e.to_string())?;
    window.set_fullscreen(on).map_err(|e| e.to_string())?;
    Ok(on)
}

#[tauri::command]
fn exit_fullscreen(window: WebviewWindow) -> Result<(), String> {
    window.set_fullscreen(false).map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_always_on_top(window: WebviewWindow) -> Result<bool, String> {
    let on = !window.is_always_on_top().map_err(|e| e.to_string())?;
    window.set_always_on_top(on).map_err(|e| e.to_string())?;
    Ok(on)
}

/// Lets the webview skip building/sending diagnostics unless HYPERAMP_DEBUG_RENDER=1.
#[tauri::command]
fn render_debug_enabled() -> bool {
    std::env::var("HYPERAMP_DEBUG_RENDER").map(|v| v == "1").unwrap_or(false)
}

/// Renderer diagnostics hook (used by the automated smoke test; silent unless HYPERAMP_DEBUG_RENDER=1).
#[tauri::command]
fn debug_report(payload: serde_json::Value) {
    if render_debug_enabled() {
        println!("[render] {payload}");
        let _ = std::io::stdout().flush();
    }
}

fn main() {
    // WebKitGTK's DMA-BUF renderer is left enabled: on this hybrid-GPU laptop it is ~4x faster
    // than the fallback path. If you get a blank window (some Nvidia-only setups), launch with
    // WEBKIT_DISABLE_DMABUF_RENDERER=1.

    let initial_target =
        audio::env_audio_target().unwrap_or_else(|| audio::DEFAULT_TARGET.to_string());
    let state = AppState {
        shared: Arc::new(Mutex::new(Ring::new())),
        started: Arc::new(AtomicBool::new(false)),
        stop: Arc::new(AtomicBool::new(false)),
        audio: Arc::new(AudioState::new(initial_target)),
    };
    let stop_for_exit = state.stop.clone();
    let audio_for_exit = state.audio.clone();

    let app = tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            start_capture,
            list_audio_sources,
            set_audio_target,
            toggle_fullscreen,
            exit_fullscreen,
            toggle_always_on_top,
            render_debug_enabled,
            debug_report
        ])
        .build(tauri::generate_context!())
        .expect("error while building HyperAmp Live");

    app.run(move |_handle, event| {
        if let tauri::RunEvent::Exit = event {
            stop_for_exit.store(true, Ordering::SeqCst);
            audio_for_exit.stop_watcher();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signal_gate_reports_silence_and_recovery() {
        let mut gate = SignalGate::new();
        let t0 = Instant::now();
        gate.start_live(t0);
        assert_eq!(gate.update(0.0, t0), SignalEvent::None);
        assert_eq!(
            gate.update(0.0, t0 + Duration::from_millis(1500)),
            SignalEvent::None
        );
        assert_eq!(
            gate.update(0.0, t0 + Duration::from_millis(2100)),
            SignalEvent::Silent
        );
        assert_eq!(
            gate.update(0.0, t0 + Duration::from_millis(3000)),
            SignalEvent::None
        );
        assert_eq!(
            gate.update(0.2, t0 + Duration::from_millis(3050)),
            SignalEvent::Audible
        );
        assert_eq!(
            gate.update(0.2, t0 + Duration::from_millis(3100)),
            SignalEvent::None
        );
        // Goes quiet again: needs a full 2 s of silence before announcing.
        let t1 = t0 + Duration::from_millis(3200);
        assert_eq!(gate.update(0.0, t1), SignalEvent::None);
        assert_eq!(
            gate.update(0.0, t1 + Duration::from_millis(1900)),
            SignalEvent::None
        );
        assert_eq!(
            gate.update(0.0, t1 + Duration::from_millis(2000)),
            SignalEvent::Silent
        );
    }

    #[test]
    fn signal_gate_ignores_hiss() {
        let mut gate = SignalGate::new();
        let t0 = Instant::now();
        gate.start_live(t0);
        assert_eq!(gate.update(0.0005, t0), SignalEvent::None);
        assert_eq!(
            gate.update(0.0005, t0 + Duration::from_millis(2000)),
            SignalEvent::Silent
        );
    }
}
