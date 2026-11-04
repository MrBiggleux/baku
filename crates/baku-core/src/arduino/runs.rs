//! Verify and Upload runs: arduino-cli started as a supervised process tree (killed with the
//! tab and with Baku), its JSON read at the end, then sent to the UI the way a task's output
//! is (`ProcessEvent`s on the run's id: the compiler's text, one entry per diagnostic with
//! its location for the Error List, the memory use, the exit), plus a structured result for
//! the boards store (sizes, the port after an upload).
//!
//! In `--json` mode arduino-cli prints nothing before the end (its output streams are
//! buffered into the JSON), so the channel shows a first line while it works; the live
//! compiler output comes later with a text-mode run and a gcc profile of the kit.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::cli::{self, CompileResult, Port, SectionSize, UploadResult};
use crate::process::lifetime::Supervised;
use crate::process::{ExitInfo, OutputEntry, ProcessEvent};
use crate::{Error, ErrorCode};

/// Between two checks of a run's end.
const POLL: Duration = Duration::from_millis(50);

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
    /// Errors and warnings of a compile.
    pub errors: u32,
    pub warnings: u32,
    /// Port of the board after an upload, when it changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_port: Option<Port>,
    /// arduino-cli's own error (no board, no core, no port…).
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

    /// Starts a run for a main tab; returns its id. `first_line` is shown at once (the
    /// compiler prints nothing before the end in JSON mode).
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
        // The tree is released when the root ends by itself: arduino-cli leaves nothing
        // useful behind, but the discovery tools it starts end with it anyway.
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
        let runs = self.clone();
        let sketch_dir = sketch_dir.to_path_buf();
        let worker_id = id.clone();
        std::thread::Builder::new()
            .name("arduino-run".into())
            .spawn(move || {
                // Both pipes read on their own threads: a full pipe would block arduino-cli.
                let out = read_pipe(stdout);
                let err = read_pipe(stderr);
                loop {
                    let running = process
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .is_running();
                    if !running {
                        break;
                    }
                    std::thread::sleep(POLL);
                }
                let code = process
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .child()
                    .wait()
                    .ok()
                    .and_then(|s| s.code());
                let stdout = out.join().unwrap_or_default();
                let stderr = err.join().unwrap_or_default();
                let killed = stopping.load(Ordering::Relaxed);
                runs.running().remove(&worker_id);
                let success = code == Some(0);
                let (entries, result) = match kind {
                    RunKind::Compile => {
                        let result = cli::parse_compile(&stdout, success);
                        (
                            compile_entries(&result, &stderr, &sketch_dir),
                            compile_result(&worker_id, &result, killed),
                        )
                    }
                    RunKind::Upload => {
                        let result = cli::parse_upload(&stdout, success);
                        (
                            upload_entries(&result, &stderr),
                            upload_result(&worker_id, &result, killed),
                        )
                    }
                };
                if !entries.is_empty() {
                    (runs.output)(ProcessEvent::Output {
                        id: worker_id.clone(),
                        entries,
                    });
                }
                (runs.results)(result);
                (runs.output)(ProcessEvent::Exit {
                    id: worker_id,
                    exit: ExitInfo {
                        code: if killed { None } else { code },
                        killed,
                        duration_ms: started.elapsed().as_millis() as u64,
                    },
                });
            })
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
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

/// Reads a pipe to its end on its own thread.
fn read_pipe<R: Read + Send + 'static>(pipe: Option<R>) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut pipe) = pipe {
            let mut bytes = Vec::new();
            let _ = pipe.read_to_end(&mut bytes);
            text = String::from_utf8_lossy(&bytes).into_owned();
        }
        text
    })
}

fn plain(text: impl Into<String>, stderr: bool) -> OutputEntry {
    OutputEntry {
        text: text.into(),
        stderr,
        ..Default::default()
    }
}

/// The compiler's text, then one entry per diagnostic (located, for the Error List), then
/// the memory use, then arduino-cli's own error if any.
fn compile_entries(result: &CompileResult, stderr: &str, sketch_dir: &Path) -> Vec<OutputEntry> {
    let mut entries: Vec<OutputEntry> = result
        .output
        .iter()
        .map(|(line, err)| plain(line.clone(), *err))
        .collect();
    entries.extend(
        stderr
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| plain(l.trim_end(), true)),
    );
    for diagnostic in &result.diagnostics {
        let level = match diagnostic.severity.to_ascii_uppercase().as_str() {
            "ERROR" | "FATAL" => "ERROR",
            "WARNING" => "WARN",
            _ => "INFO",
        };
        // A relative file is relative to the sketch (arduino-cli gives absolute ones).
        let file = if diagnostic.file.is_empty() {
            None
        } else if Path::new(&diagnostic.file).is_absolute() {
            Some(diagnostic.file.clone())
        } else {
            Some(
                sketch_dir
                    .join(&diagnostic.file)
                    .to_string_lossy()
                    .into_owned(),
            )
        };
        let first = diagnostic.message.lines().next().unwrap_or_default();
        let text = match &file {
            Some(file) => format!(
                "{file}:{}:{}: {}: {first}",
                diagnostic.line,
                diagnostic.column,
                diagnostic.severity.to_ascii_lowercase()
            ),
            None => format!("{}: {first}", diagnostic.severity.to_ascii_lowercase()),
        };
        entries.push(OutputEntry {
            text,
            stderr: true,
            level: Some(level.to_owned()),
            file,
            line: (diagnostic.line > 0).then_some(diagnostic.line),
            column: (diagnostic.column > 0).then_some(diagnostic.column),
            // The Error List keys its rows on a code; gcc has none: the severity stands in.
            code: Some(diagnostic.severity.to_ascii_lowercase()),
            project: None,
            message: Some(first.to_owned()),
            ..Default::default()
        });
    }
    for section in &result.sections {
        if section.max_size > 0 {
            entries.push(plain(
                format!(
                    "{}: {} / {} bytes ({}%)",
                    section_label(&section.name),
                    section.size,
                    section.max_size,
                    section.size * 100 / section.max_size
                ),
                false,
            ));
        }
    }
    if !result.error.is_empty() && !result.success && result.diagnostics.is_empty() {
        entries.push(OutputEntry {
            text: result.error.clone(),
            stderr: true,
            level: Some("ERROR".to_owned()),
            ..Default::default()
        });
    }
    entries
}

/// `text` is the program (flash), `data` the dynamic memory (RAM); other names as they are.
fn section_label(name: &str) -> &str {
    match name {
        "text" => "program storage",
        "data" => "dynamic memory",
        other => other,
    }
}

fn compile_result(id: &str, result: &CompileResult, killed: bool) -> RunResult {
    let count = |severity: &str| {
        result
            .diagnostics
            .iter()
            .filter(|d| d.severity.eq_ignore_ascii_case(severity))
            .count() as u32
    };
    RunResult {
        id: id.to_owned(),
        kind: RunKind::Compile,
        success: result.success && !killed,
        killed,
        sections: result.sections.clone(),
        errors: count("ERROR") + count("FATAL"),
        warnings: count("WARNING"),
        updated_port: None,
        error: result.error.clone(),
    }
}

fn upload_entries(result: &UploadResult, stderr: &str) -> Vec<OutputEntry> {
    let mut entries: Vec<OutputEntry> = result
        .output
        .iter()
        .filter(|(line, _)| !line.trim().is_empty())
        .map(|(line, err)| plain(line.clone(), *err))
        .collect();
    entries.extend(
        stderr
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| plain(l.trim_end(), true)),
    );
    if !result.error.is_empty() && !result.success {
        entries.push(OutputEntry {
            text: result.error.clone(),
            stderr: true,
            level: Some("ERROR".to_owned()),
            ..Default::default()
        });
    }
    entries
}

fn upload_result(id: &str, result: &UploadResult, killed: bool) -> RunResult {
    RunResult {
        id: id.to_owned(),
        kind: RunKind::Upload,
        success: result.success && !killed,
        killed,
        sections: Vec::new(),
        errors: 0,
        warnings: 0,
        updated_port: result.updated_port.clone(),
        error: result.error.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arduino::cli::Diagnostic;

    #[test]
    fn turns_a_compile_result_into_output_entries() {
        let result = CompileResult {
            success: false,
            output: vec![("Compiling sketch...".into(), false)],
            diagnostics: vec![
                Diagnostic {
                    severity: "ERROR".into(),
                    message: "'foo' was not declared in this scope\n    7 |   foo();".into(),
                    file: "/src/Blink/Blink.ino".into(),
                    line: 7,
                    column: 3,
                },
                Diagnostic {
                    severity: "WARNING".into(),
                    message: "unused variable 'x'".into(),
                    file: "Blink.ino".into(),
                    line: 3,
                    column: 7,
                },
            ],
            sections: vec![SectionSize {
                name: "text".into(),
                size: 924,
                max_size: 32256,
            }],
            build_path: String::new(),
            libraries: vec![],
            error: "exit status 1".into(),
        };
        let sketch = Path::new("/src/Blink");
        let entries = compile_entries(&result, "", sketch);
        // The relative file, joined by the system: `\` under Windows. The absolute one is kept
        // as given (under Windows `/src/...` is rooted, so the join keeps it too).
        let ino = sketch.join("Blink.ino").to_string_lossy().into_owned();
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[1].level.as_deref(), Some("ERROR"));
        assert_eq!(entries[1].file.as_deref(), Some("/src/Blink/Blink.ino"));
        assert_eq!(entries[1].line, Some(7));
        assert_eq!(
            entries[1].message.as_deref(),
            Some("'foo' was not declared in this scope")
        );
        assert_eq!(entries[1].code.as_deref(), Some("error"));
        assert_eq!(entries[2].file.as_deref(), Some(ino.as_str()));
        assert_eq!(entries[2].level.as_deref(), Some("WARN"));
        assert_eq!(entries[3].text, "program storage: 924 / 32256 bytes (2%)");
        let summary = compile_result("a1", &result, false);
        assert_eq!((summary.errors, summary.warnings), (1, 1));
        assert!(!summary.success);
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
        // A stand-in for arduino-cli: prints a compile result.
        let json = r#"{"success":true,"compiler_out":"ok\n","builder_result":{"executable_sections_size":[{"name":"text","size":10,"max_size":100}]}}"#;
        let mut command = if cfg!(windows) {
            // `type` of a file: `cmd /C echo` would get the quotes of the JSON escaped by the
            // standard library's argument quoting.
            let file = dir.path().join("result.json");
            std::fs::write(&file, json).unwrap();
            let mut c = Command::new("cmd");
            c.args(["/C", "type"]).arg(&file);
            c
        } else {
            let mut c = Command::new("sh");
            // `printf`, not `echo`: dash's `echo` turns the `\n` of the JSON into a newline.
            c.arg("-c").arg(format!("printf '%s' '{json}'"));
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
            std::thread::sleep(POLL);
        }
        std::thread::sleep(Duration::from_millis(100));
        let events = events.lock().unwrap();
        assert!(
            matches!(&events[0], ProcessEvent::Output { entries, .. } if entries[0].text == "Compiling…")
        );
        assert!(
            matches!(events.last(), Some(ProcessEvent::Exit { exit, .. }) if exit.code == Some(0))
        );
        let results = results.lock().unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].success, "{results:?} {events:?}");
        assert_eq!(results[0].sections[0].size, 10);
    }
}
