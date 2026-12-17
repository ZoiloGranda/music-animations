//! PipeWire audio-output discovery, default-sink tracking and audio-source state.
//!
//! The live app captures a PipeWire sink monitor with `pw-record --target <sink>`. Users can
//! either follow the default output (`@DEFAULT_SINK@`, the default) or pick a concrete sink
//! in the app. `pw-metadata -n default -m` watches the `default.audio.sink` key so the capture
//! thread can restart `pw-record` when the default output changes while following it.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const DEFAULT_TARGET: &str = "@DEFAULT_SINK@";

/// Ask Linux to send SIGTERM to a spawned helper (pw-record / pw-metadata) if this process
/// dies abruptly, so helper processes don't linger as orphans after a crash or SIGTERM.
#[cfg(target_os = "linux")]
pub fn set_parent_death_signal(cmd: &mut Command) {
    use std::os::unix::process::CommandExt;
    extern "C" {
        fn prctl(option: i32, ...) -> i32;
    }
    const PR_SET_PDEATHSIG: i32 = 1;
    const SIGTERM: i32 = 15;
    unsafe {
        cmd.pre_exec(|| {
            prctl(PR_SET_PDEATHSIG, SIGTERM);
            Ok(())
        });
    }
}

#[cfg(not(target_os = "linux"))]
pub fn set_parent_death_signal(_cmd: &mut Command) {}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AudioSource {
    /// PipeWire node.name, passed to `pw-record --target`.
    pub target: String,
    /// Human-readable `node.description` (fallback: node.name).
    pub label: String,
    pub is_default: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct AudioSourcesPayload {
    /// Currently configured capture target (`@DEFAULT_SINK@` or a concrete node.name).
    pub target: String,
    pub default_sink: String,
    pub default_label: String,
    /// `HYPERAMP_AUDIO_TARGET` if set at launch (the env override stays visible to the UI).
    pub env_target: Option<String>,
    pub sources: Vec<AudioSource>,
}

pub struct AudioState {
    target: Mutex<String>,
    restart: AtomicU64,
    default_sink: Mutex<String>,
    labels: Mutex<HashMap<String, String>>,
    watcher_child: Mutex<Option<std::process::Child>>,
}

impl AudioState {
    pub fn new(initial_target: String) -> Self {
        Self {
            target: Mutex::new(initial_target),
            restart: AtomicU64::new(0),
            default_sink: Mutex::new(String::new()),
            labels: Mutex::new(HashMap::new()),
            watcher_child: Mutex::new(None),
        }
    }

    pub fn target(&self) -> String {
        self.target.lock().unwrap().clone()
    }

    /// Replace the configured target. Returns true when it actually changed.
    pub fn set_target(&self, target: &str) -> bool {
        let mut cur = self.target.lock().unwrap();
        if *cur == target {
            return false;
        }
        *cur = target.to_string();
        true
    }

    pub fn restart_generation(&self) -> u64 {
        self.restart.load(Ordering::SeqCst)
    }

    pub fn restart_flag(&self) -> &AtomicU64 {
        &self.restart
    }

    pub fn request_restart(&self) {
        self.restart.fetch_add(1, Ordering::SeqCst);
    }

    pub fn default_sink(&self) -> String {
        self.default_sink.lock().unwrap().clone()
    }

    /// Update the observed PipeWire default sink. The first observation only records the
    /// current default; later changes request a capture restart when following the default.
    pub fn observe_default_sink(&self, name: &str) -> DefaultSinkChange {
        let mut cur = self.default_sink.lock().unwrap();
        if *cur == name {
            return DefaultSinkChange::Unchanged;
        }
        let had_previous = !cur.is_empty();
        *cur = name.to_string();
        drop(cur);
        if had_previous && self.target() == DEFAULT_TARGET {
            self.request_restart();
            DefaultSinkChange::Changed
        } else if had_previous {
            DefaultSinkChange::ChangedNotFollowing
        } else {
            DefaultSinkChange::Initial
        }
    }

    fn remember_labels(&self, labels: HashMap<String, String>) {
        let mut cache = self.labels.lock().unwrap();
        for (k, v) in labels {
            cache.insert(k, v);
        }
    }

    pub fn cached_label(&self, name: &str) -> Option<String> {
        self.labels.lock().unwrap().get(name).cloned()
    }

    fn store_watcher_child(&self, child: std::process::Child) {
        *self.watcher_child.lock().unwrap() = Some(child);
    }

    fn take_watcher_child(&self) -> Option<std::process::Child> {
        self.watcher_child.lock().unwrap().take()
    }

    /// Kill the long-lived `pw-metadata` monitor child on app exit.
    pub fn stop_watcher(&self) {
        if let Some(mut child) = self.take_watcher_child() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DefaultSinkChange {
    Initial,
    Changed,
    ChangedNotFollowing,
    Unchanged,
}

/// `HYPERAMP_AUDIO_TARGET` at launch, if set and non-empty.
pub fn env_audio_target() -> Option<String> {
    std::env::var("HYPERAMP_AUDIO_TARGET")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Snapshot of the configured target, the concrete sink it resolves to, and its label.
pub fn source_snapshot(audio: &AudioState) -> (String, String, String) {
    let target = audio.target();
    let device = if target == DEFAULT_TARGET {
        audio.default_sink()
    } else {
        target.clone()
    };
    let label = sink_label(audio, &device);
    (target, device, label)
}

/// Look up a human-readable sink label, refreshing the pw-dump cache if needed.
pub fn sink_label(audio: &AudioState, name: &str) -> String {
    if name.is_empty() {
        return String::new();
    }
    if let Some(label) = audio.cached_label(name) {
        return label;
    }
    if let Ok(json) = run_pw_dump() {
        if let Ok(dump) = parse_pw_dump(&json) {
            audio.remember_labels(dump.labels);
            if !dump.default_sink.is_empty() {
                let mut ds = audio.default_sink.lock().unwrap();
                if ds.is_empty() {
                    *ds = dump.default_sink;
                }
            }
            if let Some(label) = audio.cached_label(name) {
                return label;
            }
        }
    }
    name.to_string()
}

/// Run `pw-dump`, parse the sink list + default metadata, and return the picker payload.
pub fn refresh_sources(audio: &AudioState) -> Result<AudioSourcesPayload, String> {
    let json = run_pw_dump()?;
    let dump = parse_pw_dump(&json)?;
    audio.remember_labels(dump.labels);
    if !dump.default_sink.is_empty() {
        audio.observe_default_sink(&dump.default_sink);
    }
    let default_sink = {
        let current = audio.default_sink();
        if current.is_empty() {
            dump.default_sink
        } else {
            current
        }
    };
    let default_label = sink_label(audio, &default_sink);
    Ok(AudioSourcesPayload {
        target: audio.target(),
        default_sink,
        default_label,
        env_target: env_audio_target(),
        sources: dump.sources,
    })
}

fn run_pw_dump() -> Result<String, String> {
    let bin = std::env::var("HYPERAMP_PWDUMP").unwrap_or_else(|_| "pw-dump".to_string());
    let output = Command::new(&bin)
        .arg("--no-colors")
        .stdin(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("could not run {bin}: {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("");
        return Err(format!("{bin} failed ({}): {}", output.status, line.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[derive(Debug, Default)]
pub struct DumpInfo {
    pub default_sink: String,
    pub sources: Vec<AudioSource>,
    pub labels: HashMap<String, String>,
}

/// Parse the JSON array printed by `pw-dump` into sinks + default sink name.
pub fn parse_pw_dump(json: &str) -> Result<DumpInfo, String> {
    let root: Value = serde_json::from_str(json).map_err(|e| format!("invalid pw-dump JSON: {e}"))?;
    let objects = root.as_array().ok_or("pw-dump output is not a JSON array")?;
    let mut default_sink = String::new();
    let mut labels: HashMap<String, String> = HashMap::new();
    let mut sinks: Vec<(String, String)> = Vec::new();

    for obj in objects {
        let ty = obj.get("type").and_then(Value::as_str).unwrap_or("");
        if ty == "PipeWire:Interface:Metadata" {
            let md_name = obj
                .get("props")
                .and_then(|p| p.get("metadata.name"))
                .and_then(Value::as_str)
                .or_else(|| {
                    obj.get("info")
                        .and_then(|i| i.get("props"))
                        .and_then(|p| p.get("metadata.name"))
                        .and_then(Value::as_str)
                })
                .unwrap_or("");
            if md_name == "default" {
                if let Some(entries) = obj.get("metadata").and_then(Value::as_array) {
                    for entry in entries {
                        if entry.get("key").and_then(Value::as_str) == Some("default.audio.sink") {
                            if let Some(name) = entry.get("value").and_then(sink_name_from_value) {
                                default_sink = name;
                            }
                        }
                    }
                }
            }
        } else if ty == "PipeWire:Interface:Node" {
            let props = obj
                .get("info")
                .and_then(|i| i.get("props"))
                .or_else(|| obj.get("props"));
            let Some(props) = props else { continue };
            if props.get("media.class").and_then(Value::as_str) != Some("Audio/Sink") {
                continue;
            }
            let Some(name) = props.get("node.name").and_then(Value::as_str) else {
                continue;
            };
            if name.is_empty() {
                continue;
            }
            let label = props
                .get("node.description")
                .and_then(Value::as_str)
                .or_else(|| props.get("node.nick").and_then(Value::as_str))
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(name)
                .to_string();
            labels.insert(name.to_string(), label.clone());
            sinks.push((name.to_string(), label));
        }
    }

    sinks.sort_by(|a, b| a.1.to_lowercase().cmp(&b.1.to_lowercase()).then(a.0.cmp(&b.0)));
    let sources = sinks
        .into_iter()
        .map(|(name, label)| AudioSource {
            is_default: name == default_sink,
            target: name,
            label,
        })
        .collect();

    Ok(DumpInfo {
        default_sink,
        sources,
        labels,
    })
}

fn sink_name_from_value(value: &Value) -> Option<String> {
    match value {
        Value::Object(map) => map.get("name").and_then(Value::as_str).map(str::to_string),
        Value::String(s) => serde_json::from_str::<Value>(s)
            .ok()
            .and_then(|v| sink_name_from_value(&v)),
        _ => None,
    }
}

/// Parse one `pw-metadata -n default -m` update line for `default.audio.sink`.
pub fn parse_default_sink_update(line: &str) -> Option<String> {
    let key_marker = "key:'default.audio.sink'";
    let key_idx = line.find(key_marker)?;
    let after_key = &line[key_idx + key_marker.len()..];
    let value_marker = "value:'";
    let value_idx = after_key.find(value_marker)?;
    let rest = &after_key[value_idx + value_marker.len()..];
    // Output format: value:'{"name":"..."}' type:'Spa:String:JSON'
    let end = rest.find("' type").or_else(|| rest.find("'; type"))?;
    let raw = &rest[..end];
    let value: Value = serde_json::from_str(raw).ok()?;
    sink_name_from_value(&value).filter(|s| !s.is_empty())
}

/// Watch `default.audio.sink` changes and restart capture when following the default sink.
pub fn spawn_default_sink_watcher(audio: Arc<AudioState>, stop: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let bin = std::env::var("HYPERAMP_PWMETADATA").unwrap_or_else(|_| "pw-metadata".to_string());
        let mut backoff_secs: u64 = 1;

        while !stop.load(Ordering::Relaxed) {
            let mut cmd = Command::new(&bin);
            cmd.args(["-n", "default", "-m"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            set_parent_death_signal(&mut cmd);
            let mut child = match cmd.spawn() {
                Ok(c) => c,
                Err(e) => {
                    eprintln!("[audio] could not start {bin}: {e}; retrying in {backoff_secs}s");
                    sleep_until_stopped(&stop, Duration::from_secs(backoff_secs));
                    backoff_secs = (backoff_secs * 2).min(8);
                    continue;
                }
            };

            let stderr_handle = child.stderr.take().map(|mut se| {
                std::thread::spawn(move || {
                    let mut text = String::new();
                    let _ = se.read_to_string(&mut text);
                    text
                })
            });

            let stdout = child.stdout.take();
            audio.store_watcher_child(child);

            let mut saw_line = false;
            if let Some(stdout) = stdout {
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    if stop.load(Ordering::Relaxed) {
                        break;
                    }
                    let Ok(line) = line else { break };
                    saw_line = true;
                    if let Some(name) = parse_default_sink_update(&line) {
                        match audio.observe_default_sink(&name) {
                            DefaultSinkChange::Initial => {
                                eprintln!("[audio] default sink: {name}");
                            }
                            DefaultSinkChange::Changed => {
                                eprintln!("[audio] default sink changed to {name}; restarting capture");
                            }
                            DefaultSinkChange::ChangedNotFollowing => {
                                eprintln!("[audio] default sink changed to {name} (fixed source selected)");
                            }
                            DefaultSinkChange::Unchanged => {}
                        }
                    }
                }
            }

            let status = audio
                .take_watcher_child()
                .map(|mut c| {
                    let _ = c.kill();
                    c.wait()
                })
                .and_then(|r| r.ok());
            if stop.load(Ordering::Relaxed) {
                break;
            }

            let stderr_text = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let err_line = stderr_text
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("")
                .trim()
                .to_string();
            eprintln!(
                "[audio] {bin} watcher stopped ({:?}){}; retrying in {backoff_secs}s",
                status.as_ref().map(|s| s.code().unwrap_or(-1)).unwrap_or(-1),
                if err_line.is_empty() {
                    String::new()
                } else {
                    format!(": {err_line}")
                }
            );
            if saw_line {
                backoff_secs = 1;
            }
            sleep_until_stopped(&stop, Duration::from_secs(backoff_secs));
            backoff_secs = (backoff_secs * 2).min(8);
        }
    });
}

fn sleep_until_stopped(stop: &Arc<AtomicBool>, dur: Duration) {
    let start = Instant::now();
    while start.elapsed() < dur {
        if stop.load(Ordering::Relaxed) {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_default_sink_metadata_lines() {
        let line = "update: id:0 key:'default.audio.sink' value:'{\"name\":\"alsa_output.pci-0000_00_1f.3.analog-stereo\"}' type:'Spa:String:JSON'";
        assert_eq!(
            parse_default_sink_update(line).as_deref(),
            Some("alsa_output.pci-0000_00_1f.3.analog-stereo")
        );
        let spaced = "update: id:0 key:'default.audio.sink' value:'{ \"name\": \"usb-headset\" }' type:'Spa:String:JSON'";
        assert_eq!(parse_default_sink_update(spaced).as_deref(), Some("usb-headset"));
        assert_eq!(
            parse_default_sink_update("update: id:0 key:'default.audio.source' value:'{\"name\":\"mic\"}' type:'Spa:String:JSON'"),
            None
        );
    }

    #[test]
    fn parses_pw_dump_sinks_and_default() {
        let json = r#"[
          {"id": 41, "type": "PipeWire:Interface:Metadata", "props": {"metadata.name": "default"},
           "metadata": [
             {"subject": 0, "key": "default.audio.sink", "type": "Spa:String:JSON", "value": {"name": "sink_b"}},
             {"subject": 0, "key": "default.audio.source", "type": "Spa:String:JSON", "value": {"name": "mic"}}
           ]},
          {"id": 45, "type": "PipeWire:Interface:Node",
           "info": {"props": {"media.class": "Audio/Source", "node.name": "src_a", "node.description": "Mic"}}},
          {"id": 46, "type": "PipeWire:Interface:Node",
           "info": {"props": {"media.class": "Audio/Sink", "node.name": "sink_a", "node.description": "Built-in Audio"}}},
          {"id": 81, "type": "PipeWire:Interface:Node",
           "info": {"props": {"media.class": "Audio/Sink", "node.name": "sink_b", "node.description": "USB Headset"}}}
        ]"#;
        let dump = parse_pw_dump(json).unwrap();
        assert_eq!(dump.default_sink, "sink_b");
        assert_eq!(dump.sources.len(), 2);
        assert_eq!(dump.sources[0].target, "sink_a");
        assert_eq!(dump.sources[0].label, "Built-in Audio");
        assert!(!dump.sources[0].is_default);
        assert_eq!(dump.sources[1].target, "sink_b");
        assert_eq!(dump.sources[1].label, "USB Headset");
        assert!(dump.sources[1].is_default);
    }

    #[test]
    fn default_sink_change_only_restarts_when_following_default() {
        let audio = AudioState::new(DEFAULT_TARGET.to_string());
        assert_eq!(audio.observe_default_sink("sink_a"), DefaultSinkChange::Initial);
        let gen = audio.restart_generation();
        assert_eq!(audio.observe_default_sink("sink_a"), DefaultSinkChange::Unchanged);
        assert_eq!(audio.restart_generation(), gen);
        assert_eq!(audio.observe_default_sink("sink_b"), DefaultSinkChange::Changed);
        assert_eq!(audio.restart_generation(), gen + 1);

        // A fixed source must not be restarted by default-sink changes.
        let fixed = AudioState::new("sink_a".to_string());
        assert_eq!(fixed.observe_default_sink("sink_a"), DefaultSinkChange::Initial);
        let gen = fixed.restart_generation();
        assert_eq!(fixed.observe_default_sink("sink_b"), DefaultSinkChange::ChangedNotFollowing);
        assert_eq!(fixed.restart_generation(), gen);
    }
}
