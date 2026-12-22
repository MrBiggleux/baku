//! Verify and Upload runs: arduino-cli started as a supervised process tree (killed with the
//! tab and with Baku), its text output decoded live by the kit's `gcc` profile (diagnostics
//! with their file, line, column and level for the Error List; the lines of context, the
//! memory use and the new port as text) and sent to the UI the way a task's output is
//! (`ProcessEvent`s on the run's id, one batch every [`FLUSH_EVERY`] at most), then a
//! structured result for the boards store: the memory use read from the summary lines, the
//! counts of errors and warnings, the port of the board after an upload.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::cli::{self, Port, SectionSize};
use crate::process::lifetime::Supervised;
use crate::process::{ExitInfo, OutputDecoder, OutputEntry, ProcessEvent};
use crate::{Error, ErrorCode};

/// Longest wait before decoded output is sent to the UI.
pub const FLUSH_EVERY: Duration = Duration::from_millis(50);
/// Profile of the kit that decodes gcc's diagnostics and arduino-cli's messages.
pub const PROFILE: &str = "gcc";
/// After the process ends, output still arriving during this delay comes before the exit.
const DRAIN_AFTER_EXIT: Duration = Duration::from_millis(300);

/// What a run did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RunKind {
    Compile,
    Upload,
}

/// Structured result of a run (`baku://boards`, `run-result`), next to its output entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub id: String,
    pub kind: RunKind,
    pub success: bool,
    /// Stopped by Baku.
    pub killed: bool,
    /// Memory use of a compile (`text`: program storage, `data`: dynamic memory).
    pub sections: Vec<SectionSize>,
    /// Located errors and warnings of a compile.
    pub errors: u32,
    pub warnings: u32,
    /// Port of the board after an upload, when it changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_port: Option<Port>,
    /// arduino-cli's own last error line (`Compilation error: …`, `Error during Upload: …`).
    #[serde(skip_serializing_if = "String::is_empty")]
    pub error: String,
}

type OutputSink = Arc<dyn Fn(ProcessEvent) + Send + Sync>;
type ResultSink = Arc<dyn Fn(RunResult) + Send + Sync>;

struct Running {
    owner: String,
    stopping: Arc<AtomicBool>,
    process: Arc<Mutex<Supervised>>,
}

/// Running Verify / Upload runs, by id.
#[derive(Clone)]
pub struct Runs {
    running: Arc<Mutex<HashMap<String, Running>>>,
    output: OutputSink,
    results: ResultSink,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

enum Chunk {
    Data(bool, Vec<u8>),
    Eof,
}

/// What the result is built from, as the entries go by.
#[derive(Default)]
struct Summary {
    sections: Vec<SectionSize>,
    errors: u32,
    warnings: u32,
    updated_port: Option<Port>,
    error: String,
}

impl Summary {
    fn note(&mut self, entry: &OutputEntry) {
        if let Some(section) = cli::parse_section_size(&entry.text) {
            self.sections.retain(|s| s.name != section.name);
            self.sections.push(section);
        } else if let Some(port) = cli::parse_new_port(&entry.text) {
            self.updated_port = Some(port);
        }
        match entry.level.as_deref() {
            Some("ERROR") if entry.file.is_some() => self.errors += 1,
            Some("WARN") if entry.file.is_some() => self.warnings += 1,
            // arduino-cli's own last word (`Compilation error: …`, `Error during Upload: …`).
            Some("ERROR") if entry.file.is_none() => self.error = entry.text.clone(),
            _ => {}
        }
    }
}

impl Runs {
    pub fn new(
        output: impl Fn(ProcessEvent) + Send + Sync + 'static,
        results: impl Fn(RunResult) + Send + Sync + 'static,
    ) -> Self {
        Self {
            running: Arc::default(),
            output: Arc::new(output),
            results: Arc::new(results),
        }
    }

    fn running(&self) -> std::sync::MutexGuard<'_, HashMap<String, Running>> {
        self.running.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts a run for a main tab; returns its id. `first_line` is shown at once (arduino-cli
    /// says nothing while it detects the libraries).
    pub fn start(
        &self,
        owner: &str,
        kind: RunKind,
        mut command: Command,
        sketch_dir: &Path,
        first_line: String,
    ) -> Result<String, Error> {
        if !sketch_dir.is_dir() {
            return Err(Error::new(ErrorCode::NotFound).subject(sketch_dir.to_string_lossy()));
        }
        // `sketch.yaml` and the build properties of the sketch choose what runs.
        crate::trust::require(sketch_dir)?;
        let mut decoder = OutputDecoder::new(Some(PROFILE))?;
        crate::process::new_process_group(&mut command);
        let started = Instant::now();
        let mut process = Supervised::spawn(command).map_err(|e| {
            let code = match e.kind() {
                std::io::ErrorKind::NotFound => ErrorCode::NotFound,
                std::io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
                _ => ErrorCode::Io,
            };
            Error::new(code).subject("arduino-cli").detail(e)
        })?;
        let stdout = process.child().stdout.take();
        let stderr = process.child().stderr.take();
        let id = format!("a{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let stopping = Arc::new(AtomicBool::new(false));
        let process = Arc::new(Mutex::new(process));
        self.running().insert(
            id.clone(),
            Running {
                owner: owner.to_owned(),
                stopping: stopping.clone(),
                process: process.clone(),
            },
        );
        (self.output)(ProcessEvent::Output {
            id: id.clone(),
            entries: vec![OutputEntry {
                text: first_line,
                ..Default::default()
            }],
        });
        // Both pipes read on their own threads: a full pipe would block arduino-cli.
        let (tx, rx) = mpsc::channel::<Chunk>();
        let pipes: [(bool, Option<Box<dyn Read + Send>>); 2] = [
            (false, stdout.map(|p| Box::new(p) as Box<dyn Read + Send>)),
            (true, stderr.map(|p| Box::new(p) as Box<dyn Read + Send>)),
        ];
        for (stderr_stream, pipe) in pipes {
            let tx = tx.clone();
            match pipe {
                Some(pipe) => spawn_thread("arduino-reader", move || {
                    read_loop(stderr_stream, pipe, &tx)
                })?,
                None => {
                    let _ = tx.send(Chunk::Eof);
                }
            }
        }
        drop(tx);
        let runs = self.clone();
        let worker_id = id.clone();
        spawn_thread("arduino-run", move || {
            let mut summary = Summary::default();
            let mut pending: Vec<OutputEntry> = Vec::new();
            let mut last_flush = Instant::now();
            let mut open_streams = 2;
            let mut exited_at: Option<Instant> = None;
            let flush = |pending: &mut Vec<OutputEntry>| {
                if !pending.is_empty() {
                    (runs.output)(ProcessEvent::Output {
                        id: worker_id.clone(),
                        entries: std::mem::take(pending),
                    });
                }
            };
            loop {
                match rx.recv_timeout(Duration::from_millis(20)) {
                    Ok(Chunk::Data(stderr, bytes)) => {
                        let text = String::from_utf8_lossy(&bytes);
                        for entry in decoder.push(&text, stderr) {
                            summary.note(&entry);
                            pending.push(entry);
                        }
                    }
                    Ok(Chunk::Eof) => open_streams -= 1,
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => open_streams = 0,
                }
                if last_flush.elapsed() >= FLUSH_EVERY {
                    flush(&mut pending);
                    last_flush = Instant::now();
                }
                let running = process
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .is_running();
                if !running && exited_at.is_none() {
                    exited_at = Some(Instant::now());
                }
                // Done once both pipes closed, or shortly after the exit when a grandchild
                // keeps them open.
                if open_streams == 0 || exited_at.is_some_and(|t| t.elapsed() >= DRAIN_AFTER_EXIT) {
                    break;
                }
            }
            for entry in decoder.flush() {
                summary.note(&entry);
                pending.push(entry);
            }
            flush(&mut pending);
            let code = process
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .child()
                .wait()
                .ok()
                .and_then(|s| s.code());
            let killed = stopping.load(Ordering::Relaxed);
            runs.running().remove(&worker_id);
            let success = code == Some(0) && !killed;
            (runs.results)(RunResult {
                id: worker_id.clone(),
                kind,
                success,
                killed,
                sections: summary.sections,
                errors: summary.errors,
                warnings: summary.warnings,
                updated_port: if kind == RunKind::Upload {
                    summary.updated_port
                } else {
                    None
                },
                error: if success {
                    String::new()
                } else {
                    summary.error
                },
            });
            (runs.output)(ProcessEvent::Exit {
                id: worker_id,
                exit: ExitInfo {
                    code: if killed { None } else { code },
                    killed,
                    duration_ms: started.elapsed().as_millis() as u64,
                },
            });
        })?;
        Ok(id)
    }

    /// Stops a run and its process tree; its exit event follows.
    pub fn stop(&self, id: &str) {
        let entry = self
            .running()
            .get(id)
            .map(|r| (r.stopping.clone(), r.process.clone()));
        if let Some((stopping, process)) = entry {
            stopping.store(true, Ordering::Relaxed);
            process.lock().unwrap_or_else(|e| e.into_inner()).kill();
        }
    }

    /// Stops the runs of a closed main tab.
    pub fn stop_owner(&self, owner: &str) {
        let ids: Vec<String> = self
            .running()
            .iter()
            .filter(|(_, r)| r.owner == owner)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            self.stop(&id);
        }
    }

    /// Stops every run (Baku exits).
    pub fn stop_all(&self) {
        let ids: Vec<String> = self.running().keys().cloned().collect();
        for id in ids {
            self.stop(&id);
        }
    }

    pub fn is_running(&self, id: &str) -> bool {
        self.running().contains_key(id)
    }
}

fn spawn_thread(name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), Error> {
    std::thread::Builder::new()
        .name(name.to_owned())
        .spawn(f)
        .map(|_| ())
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}

fn read_loop(stderr: bool, mut pipe: impl Read, tx: &mpsc::Sender<Chunk>) {
    let mut buffer = vec![0u8; 16 * 1024];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if tx.send(Chunk::Data(stderr, buffer[..n].to_vec())).is_err() {
                    return;
                }
            }
        }
    }
    let _ = tx.send(Chunk::Eof);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_up_the_decoded_entries() {
        let mut decoder = OutputDecoder::new(Some(PROFILE)).unwrap();
        let mut summary = Summary::default();
        let text = "/src/Blink/Blink.ino:7:3: error: 'foo' was not declared in this scope\n\
                    /src/Blink/Blink.ino:5:7: warning: unused variable 'x' [-Wunused-variable]\n\
                    Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.\n\
                    New upload port: /dev/ttyACM1 (serial)\n\
                    Compilation error: 'foo' was not declared in this scope\n";
        let entries = decoder.push(text, true);
        for entry in &entries {
            summary.note(entry);
        }
        assert_eq!(entries[0].file.as_deref(), Some("/src/Blink/Blink.ino"));
        assert_eq!(entries[0].line, Some(7));
        assert_eq!(entries[0].level.as_deref(), Some("ERROR"));
        assert_eq!(entries[1].code.as_deref(), Some("-Wunused-variable"));
        assert_eq!((summary.errors, summary.warnings), (1, 1));
        assert_eq!(summary.sections[0].size, 924);
        assert_eq!(summary.updated_port.unwrap().address, "/dev/ttyACM1");
        assert!(summary.error.starts_with("Compilation error"));
    }

    #[test]
    fn runs_a_command_and_reports_its_end() {
        let dir = tempfile::tempdir().unwrap();
        let events = Arc::new(Mutex::new(Vec::new()));
        let results = Arc::new(Mutex::new(Vec::new()));
        let runs = {
            let events = events.clone();
            let results = results.clone();
            Runs::new(
                move |e| events.lock().unwrap().push(e),
                move |r| results.lock().unwrap().push(r),
            )
        };
        // A stand-in for arduino-cli: a diagnostic on stderr, the memory use on stdout.
        let script = "echo \"/src/Blink/Blink.ino:5:7: warning: unused variable 'x' [-Wunused-variable]\" >&2; \
                      echo 'Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.'";
        // Under Windows `cmd /C echo` gets its quotes escaped by the standard library: the
        // line is `type`d from a file instead.
        let mut command = if cfg!(windows) {
            let file = dir.path().join("output.txt");
            std::fs::write(
                &file,
                "Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.\r\n",
            )
            .unwrap();
            let mut c = Command::new("cmd");
            c.args(["/C", "type", &file.to_string_lossy()]);
            c
        } else {
            let mut c = Command::new("sh");
            c.args(["-c", script]);
            c
        };
        command
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        let id = runs
            .start(
                "tab",
                RunKind::Compile,
                command,
                dir.path(),
                "Compiling…".into(),
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while runs.is_running(&id) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        std::thread::sleep(Duration::from_millis(100));
        let events = events.lock().unwrap();
        assert!(
            matches!(&events[0], ProcessEvent::Output { entries, .. } if entries[0].text == "Compiling…")
        );
        assert!(
            matches!(events.last(), Some(ProcessEvent::Exit { exit, .. }) if exit.code == Some(0)),
            "{events:?}"
        );
        let results = results.lock().unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].success, "{results:?}");
        assert_eq!(results[0].sections[0].size, 924);
        if !cfg!(windows) {
            assert_eq!(results[0].warnings, 1);
        }
    }
}
