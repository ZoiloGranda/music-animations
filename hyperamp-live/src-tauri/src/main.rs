// HyperAmp Live — Tauri v2 desktop shell.
//
// The Rust side captures the computer's audio output with `pw-record` (PipeWire monitor of
// the default sink), runs a 60 Hz live FFT analysis and streams compact frames to the
// webview, which drives a HyperFrames (HTML/CSS + GSAP) visualizer composition.

mod analyzer;

use analyzer::{LiveAnalyzer, Ring, VizFrame, CHANNELS, SR, TICK_HZ};
use serde::Serialize;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State, WebviewWindow};

const EVENT_FRAME: &str = "viz://frame";
const EVENT_STATUS: &str = "viz://status";

#[derive(Clone, Serialize)]
struct StatusPayload {
    state: &'static str, // starting | live | reconnecting | error
    message: String,
    target: String,
    timestamp_ms: u128,
}

struct AppState {
    shared: Arc<Mutex<Ring>>,
    started: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn emit_status(app: &AppHandle, state: &'static str, message: impl Into<String>, target: &str) {
    let payload = StatusPayload {
        state,
        message: message.into(),
        target: target.to_string(),
        timestamp_ms: now_ms(),
    };
    let _ = app.emit(EVENT_STATUS, payload);
}

/// PipeWire sink whose monitor (output) is captured. `@DEFAULT_SINK@` follows the default
/// output device; set HYPERAMP_AUDIO_TARGET to a sink name to capture a specific device.
fn audio_target() -> String {
    std::env::var("HYPERAMP_AUDIO_TARGET").unwrap_or_else(|_| "@DEFAULT_SINK@".to_string())
}

fn pw_record_bin() -> String {
    std::env::var("HYPERAMP_PWRECORD").unwrap_or_else(|_| "pw-record".to_string())
}

/// Capture loop: spawn `pw-record` on the PipeWire monitor, pipe f32le stereo PCM into the ring
/// buffer, restart it with backoff if it dies (PipeWire restart, device change, ...).
fn spawn_capture(app: AppHandle, shared: Arc<Mutex<Ring>>, stop: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let target = audio_target();
        let bin = pw_record_bin();
        let mut backoff_secs: u64 = 1;
        let mut announced_start = false;

        while !stop.load(Ordering::Relaxed) {
            if !announced_start {
                emit_status(&app, "starting", "Connecting to PipeWire monitor…", &target);
                announced_start = true;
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

            let mut child = match cmd.spawn() {
                Ok(c) => c,
                Err(e) => {
                    let msg = format!("could not start {bin}: {e}");
                    eprintln!("[capture] {msg}");
                    emit_status(&app, "error", msg, &target);
                    sleep_unless_stopped(&stop, Duration::from_secs(backoff_secs));
                    backoff_secs = (backoff_secs * 2).min(8);
                    continue;
                }
            };

            let mut stdout = match child.stdout.take() {
                Some(s) => s,
                None => {
                    let _ = child.kill();
                    sleep_unless_stopped(&stop, Duration::from_secs(2));
                    continue;
                }
            };

            let mut buf = [0u8; 16384];
            let mut pending: Vec<u8> = Vec::with_capacity(32768);
            let mut went_live = false;
            let mut total_frames: u64 = 0;

            loop {
                if stop.load(Ordering::Relaxed) {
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
                                    ring.push_mono(0.5 * (l + r));
                                }
                            }
                            pending.drain(..frames * frame_bytes);
                            total_frames += frames as u64;
                            if !went_live {
                                went_live = true;
                                backoff_secs = 1;
                                emit_status(&app, "live", "Capturing system audio", &target);
                            }
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }

            if stop.load(Ordering::Relaxed) {
                break;
            }

            let exit = child.wait();
            let mut stderr_text = String::new();
            if let Some(mut se) = child.stderr.take() {
                let _ = se.read_to_string(&mut stderr_text);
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
            emit_status(&app, "reconnecting", msg, &target);
            sleep_unless_stopped(&stop, Duration::from_secs(backoff_secs));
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
    spawn_capture(app.clone(), shared.clone(), stop.clone());
    spawn_analyzer(app, shared, stop);
    Ok(())
}

#[tauri::command]
fn window_control(window: WebviewWindow, action: String) -> Result<(), String> {
    match action.as_str() {
        "minimize" => window.minimize().map_err(|e| e.to_string()),
        "maximize" => {
            if window.is_maximized().map_err(|e| e.to_string())? {
                window.unmaximize().map_err(|e| e.to_string())
            } else {
                window.maximize().map_err(|e| e.to_string())
            }
        }
        "close" => window.close().map_err(|e| e.to_string()),
        other => Err(format!("unknown window action: {other}")),
    }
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

/// Renderer diagnostics hook (used by the automated smoke test; silent unless HYPERAMP_DEBUG_RENDER=1).
#[tauri::command]
fn debug_report(payload: serde_json::Value) {
    if std::env::var("HYPERAMP_DEBUG_RENDER").map(|v| v == "1").unwrap_or(false) {
        println!("[render] {payload}");
        let _ = std::io::stdout().flush();
    }
}

fn main() {
    // WebKitGTK's DMA-BUF renderer is left enabled: on this hybrid-GPU laptop it is ~4x faster
    // than the fallback path. If you get a blank window (some Nvidia-only setups), launch with
    // WEBKIT_DISABLE_DMABUF_RENDERER=1.

    let state = AppState {
        shared: Arc::new(Mutex::new(Ring::new())),
        started: Arc::new(AtomicBool::new(false)),
        stop: Arc::new(AtomicBool::new(false)),
    };
    let stop_for_exit = state.stop.clone();

    let app = tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            start_capture,
            window_control,
            toggle_fullscreen,
            exit_fullscreen,
            toggle_always_on_top,
            debug_report
        ])
        .build(tauri::generate_context!())
        .expect("error while building HyperAmp Live");

    app.run(move |_handle, event| {
        if let tauri::RunEvent::Exit = event {
            stop_for_exit.store(true, Ordering::SeqCst);
        }
    });
}
