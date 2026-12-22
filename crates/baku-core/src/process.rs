//! Processes of tasks and builds (issues #21, #22, #23): a command (program, arguments, folder,
//! environment) started with piped stdout / stderr (no pseudo-terminal: the integrated
//! terminal is for interactive shells), its output decoded into entries by the log engine of
//! the suite (`bestiaire_logparse::LineDecoder`, ANSI colours kept, levels and `file(line,col)`
//! locations found by the kit's build profiles), stopped with its whole process tree.
//!
//! Each process has four threads, so nothing blocks the caller:
//! - two readers (stdout, stderr), which only read bytes;
//! - a waiter, which waits for the exit code;
//! - an emitter, which decodes the output (one decoder per stream, so that the lines of stdout
//!   and stderr are never mixed inside a line) and sends it in batches, one event every
//!   [`FLUSH_EVERY`] at most, then the exit event once both streams are closed.
//!
//! Stopping kills the **process tree**, not only the direct child (`npm run start` → `node` →
//! `ng serve` workers): on Unix the child leads its own process group, which receives `SIGTERM`
//! then `SIGKILL` after [`KILL_GRACE`]; on Windows its job object is terminated. The tree never
//! outlives Baku, however Baku ends ([`lifetime`]).

pub mod lifetime;

use std::collections::{BTreeMap, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use bestiaire_logparse::{ansi, build_profiles, builtin_profiles, Entry, LineDecoder};
use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// Longest wait before decoded output is sent to the UI.
pub const FLUSH_EVERY: Duration = Duration::from_millis(50);
/// Entries sent in one event at most (a burst is split over several events).
const BATCH_ENTRIES: usize = 2_000;
/// Delay between `SIGTERM` and `SIGKILL` of a stopped process group (Unix).
pub const KILL_GRACE: Duration = Duration::from_millis(1_500);
/// After the exit, output still arriving during this delay comes before the exit event (a
/// grandchild that keeps the pipes open must not hold the exit back).
const DRAIN_AFTER_EXIT: Duration = Duration::from_millis(500);
/// Longest wait for a stopped process before `restart` starts the new one anyway.
const RESTART_WAIT: Duration = Duration::from_secs(5);

/// What to run. Paths are absolute; `env` is added to Baku's environment.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSpec {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub cwd: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Output profile of the kit: `dotnet-build`, `tsc`, `npm`; anything else (or nothing):
    /// raw text, one entry per line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
}

/// One line of output, ready for `<LogLines>` of `@bestiaire/log-render` (`text`, `ansi`,
/// `level`) and for the Error List (`file`, `line`, `column`, `code`, `project`, `message`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputEntry {
    /// Text without its ANSI sequences.
    pub text: String,
    /// Colours of the text, in UTF-16 units (JavaScript string indices).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ansi: Vec<ansi::AnsiSpan>,
    /// Written on stderr.
    #[serde(skip_serializing_if = "is_false")]
    pub stderr: bool,
    /// Common level (`ERROR`, `WARN`, `INFO`…) when the profile recognised one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    /// Location of a diagnostic, as printed by the tool (absolute or relative to `cwd`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
    /// Diagnostic code (`CS1002`, `TS2322`, `NG8002`…).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// Project of an MSBuild diagnostic (`[…/X.csproj]`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    /// Message of a diagnostic, without its location and code.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

fn is_false(value: &bool) -> bool {
    !value
}

/// How a process ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExitInfo {
    /// Exit code; `None` when ended by a signal.
    pub code: Option<i32>,
    /// Stopped by Baku (`stop`, `restart`, tab closed).
    pub killed: bool,
    pub duration_ms: u64,
}

/// Event of a process (`baku://process`): a batch of output entries, or its end.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum ProcessEvent {
    Output {
        id: String,
        entries: Vec<OutputEntry>,
    },
    Exit {
        id: String,
        exit: ExitInfo,
    },
}

type Sink = Arc<dyn Fn(ProcessEvent) + Send + Sync>;

/// What a running process keeps for `stop` and `restart`.
struct Running {
    /// Main tab that owns it (ADR 0009): its processes are stopped with it.
    owner: String,
    spec: ProcessSpec,
    tree: Arc<lifetime::Tree>,
    stopping: Arc<AtomicBool>,
    done: Arc<AtomicBool>,
}

/// Running processes by id; every event goes to one sink (the Tauri emitter).
#[derive(Clone)]
pub struct Processes {
    running: Arc<Mutex<HashMap<String, Running>>>,
    sink: Sink,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn internal(error: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(error)
}

impl Processes {
    pub fn new(sink: impl Fn(ProcessEvent) + Send + Sync + 'static) -> Self {
        Self {
            running: Arc::default(),
            sink: Arc::new(sink),
        }
    }

    fn running(&self) -> std::sync::MutexGuard<'_, HashMap<String, Running>> {
        // A panic in another thread must not make every later call fail.
        self.running.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts `spec` for `owner`; returns the process id. Its output and its end come through
    /// the sink. A missing program or folder is `not-found` (subject: the program or folder).
    pub fn start(&self, owner: &str, spec: ProcessSpec) -> Result<String, Error> {
        let decoders = [
            decoder(spec.profile.as_deref(), false)?,
            decoder(spec.profile.as_deref(), true)?,
        ];
        // No folder (an install from Settings › Prerequisites, no workspace open): the home folder.
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .map(std::path::PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let cwd = if spec.cwd.is_empty() {
            home.as_path()
        } else {
            Path::new(&spec.cwd)
        };
        if !cwd.is_dir() {
            return Err(Error::new(ErrorCode::NotFound).subject(&spec.cwd));
        }
        // The home folder stands for "no workspace": what runs there is Baku's or the user's.
        if !spec.cwd.is_empty() {
            crate::trust::require(cwd)?;
        }
        let mut command = Command::new(resolve_program(&spec.program));
        command
            .args(&spec.args)
            .current_dir(cwd)
            .envs(&spec.env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        new_process_group(&mut command);
        let started = Instant::now();
        let (mut child, tree) = lifetime::spawn(command).map_err(|e| {
            let code = match e.kind() {
                std::io::ErrorKind::NotFound => ErrorCode::NotFound,
                std::io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
                _ => ErrorCode::Io,
            };
            Error::new(code).subject(&spec.program).detail(e)
        })?;
        let tree = Arc::new(tree);
        let id = format!("p{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let stopping = Arc::new(AtomicBool::new(false));
        let done = Arc::new(AtomicBool::new(false));
        let (tx, rx) = mpsc::channel::<Chunk>();

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        for (stream, pipe) in [
            (
                Stream::Out,
                stdout.map(|p| Box::new(p) as Box<dyn Read + Send>),
            ),
            (
                Stream::Err,
                stderr.map(|p| Box::new(p) as Box<dyn Read + Send>),
            ),
        ] {
            let tx = tx.clone();
            match pipe {
                Some(pipe) => spawn_thread("process-reader", move || read_loop(stream, pipe, &tx))?,
                None => {
                    let _ = tx.send(Chunk::Eof(stream));
                }
            }
        }
        // Registered before the waiter starts, so that a process ending at once is removed too.
        self.running().insert(
            id.clone(),
            Running {
                owner: owner.to_owned(),
                spec,
                tree: tree.clone(),
                stopping: stopping.clone(),
                done: done.clone(),
            },
        );
        let running = self.running.clone();
        let waited = id.clone();
        let flag = done.clone();
        let stopped = stopping.clone();
        spawn_thread("process-waiter", move || {
            let code = wait(&mut child);
            flag.store(true, Ordering::SeqCst);
            // Stopped: what the root left is killed now. Ended by itself: released.
            if stopped.load(Ordering::SeqCst) {
                tree.kill();
            }
            tree.release();
            running
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&waited);
            let _ = tx.send(Chunk::Exit(code));
        })?;
        let sink = self.sink.clone();
        let emitted = id.clone();
        spawn_thread("process-emitter", move || {
            let exit = emit_loop(&emitted, decoders, rx, &*sink);
            sink(ProcessEvent::Exit {
                id: emitted,
                exit: ExitInfo {
                    code: exit,
                    killed: stopping.load(Ordering::SeqCst),
                    duration_ms: started.elapsed().as_millis() as u64,
                },
            });
        })?;
        Ok(id)
    }

    /// Stops a process and its children; nothing happens if it already ended. The exit event
    /// follows (`killed` set).
    pub fn stop(&self, id: &str) {
        let target = self
            .running()
            .get(id)
            .map(|r| (r.tree.clone(), r.stopping.clone(), r.done.clone()));
        if let Some((tree, stopping, done)) = target {
            stopping.store(true, Ordering::SeqCst);
            let _ = std::thread::Builder::new()
                .name("process-killer".into())
                .spawn(move || lifetime::stop_trees(&[(&tree, &done)], KILL_GRACE));
        }
    }

    /// Stops a process, waits for its end (a server must free its port), then starts the same
    /// command again for the same owner; returns the new id.
    pub fn restart(&self, id: &str) -> Result<String, Error> {
        let (owner, spec, done) = {
            let running = self.running();
            let process = running
                .get(id)
                .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
            (
                process.owner.clone(),
                process.spec.clone(),
                process.done.clone(),
            )
        };
        self.stop(id);
        let deadline = Instant::now() + RESTART_WAIT;
        while !done.load(Ordering::SeqCst) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        self.start(&owner, spec)
    }

    /// Stops every process of a main tab (the tab was closed).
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

    /// Stops every process (Baku exits): together, and only returns once every tree is gone
    /// (`KILL_GRACE` at most), since a `SIGKILL` left to a thread would die with Baku.
    pub fn stop_all(&self) {
        let targets: Vec<_> = self
            .running()
            .values()
            .map(|r| {
                r.stopping.store(true, Ordering::SeqCst);
                (r.tree.clone(), r.done.clone())
            })
            .collect();
        let trees: Vec<_> = targets.iter().map(|(t, d)| (&**t, &**d)).collect();
        lifetime::stop_trees(&trees, KILL_GRACE);
    }

    pub fn is_running(&self, id: &str) -> bool {
        self.running().contains_key(id)
    }
}

/// Decoder of a profile of the kit (build profiles first, then the log formats), raw text
/// otherwise; ANSI sequences are removed before parsing and their colours kept.
///
/// `cargo` is Baku's own (ADR 0021): its standard output carries cargo's JSON messages
/// (`--message-format=json-diagnostic-rendered-ansi`), shown as rustc renders them, with the
/// primary location of each diagnostic (`crate::cargo`); its standard error (cargo's own
/// `Compiling…`, `error: could not compile…`) is read with the kit's `gcc` profile.
fn decoder(profile: Option<&str>, stderr: bool) -> Result<Decoder, Error> {
    let cargo = profile == Some("cargo");
    let id = match profile {
        Some("cargo") if stderr => "gcc",
        Some("cargo") => "raw",
        Some(id) => id,
        None => "raw",
    };
    let raw = || -> Result<LineDecoder, Error> {
        let profile = builtin_profiles()
            .into_iter()
            .find(|p| p.id == "raw")
            .ok_or_else(|| Error::new(ErrorCode::Internal).detail("no raw profile"))?;
        Ok(LineDecoder::new(&profile.parser)
            .map_err(|e| Error::new(ErrorCode::InvalidPattern).detail(format!("{e:?}")))?
            .with_ansi(true))
    };
    let rendered = if cargo && !stderr { Some(raw()?) } else { None };
    let profile = build_profiles()
        .into_iter()
        .chain(builtin_profiles())
        .find(|p| p.id == id)
        .or_else(|| builtin_profiles().into_iter().find(|p| p.id == "raw"))
        .ok_or_else(|| Error::new(ErrorCode::Internal).detail("no raw profile"))?;
    let decoder = LineDecoder::new(&profile.parser)
        .map_err(|e| Error::new(ErrorCode::InvalidPattern).detail(format!("{e:?}")))?
        .with_ansi(true);
    let column = |name: &str| decoder.column_index(name);
    Ok(Decoder {
        rendered,
        columns: Columns {
            level: column("level"),
            file: column("file"),
            line: column("line"),
            column: column("column"),
            code: column("code"),
            project: column("project"),
            message: column("message"),
        },
        decoder,
    })
}

struct Columns {
    level: Option<usize>,
    file: Option<usize>,
    line: Option<usize>,
    column: Option<usize>,
    code: Option<usize>,
    project: Option<usize>,
    message: Option<usize>,
}

struct Decoder {
    decoder: LineDecoder,
    columns: Columns,
    /// `cargo` profile: decodes the text rustc renders (its colours kept).
    rendered: Option<LineDecoder>,
}

impl Decoder {
    /// Entries of complete lines of a stream.
    fn push(&mut self, data: &[u8], stderr: bool) -> Vec<OutputEntry> {
        let entries = self.decoder.push(data);
        self.entries(&entries, stderr)
    }

    /// Entries of the incomplete line left.
    fn flush(&mut self, stderr: bool) -> Vec<OutputEntry> {
        let entries = self.decoder.flush();
        self.entries(&entries, stderr)
    }

    fn entries(&mut self, entries: &[Entry], stderr: bool) -> Vec<OutputEntry> {
        let mut out = Vec::with_capacity(entries.len());
        for entry in entries {
            match (
                self.rendered.as_mut(),
                crate::cargo::decode_message(entry.raw()),
            ) {
                (Some(rendered), Some(message)) => out.extend(cargo_entries(rendered, message)),
                _ => out.push(self.convert(entry, stderr)),
            }
        }
        out
    }

    fn convert(&self, entry: &Entry, stderr: bool) -> OutputEntry {
        let field = |column: Option<usize>| {
            column
                .map(|c| entry.field(c).trim())
                .filter(|v| !v.is_empty())
        };
        let text = entry.raw();
        let file = field(self.columns.file).map(str::to_owned);
        // The message alone is useful for a diagnostic only (the whole line otherwise).
        let code = field(self.columns.code).map(str::to_owned);
        let message = match file.is_some() || code.is_some() {
            true => field(self.columns.message).map(str::to_owned),
            false => None,
        };
        OutputEntry {
            text: text.to_owned(),
            ansi: ansi::utf16_spans(text, entry.ansi()),
            stderr,
            level: field(self.columns.level)
                .and_then(bestiaire_logparse::level::normalize)
                .map(str::to_owned),
            line: field(self.columns.line).and_then(|v| v.parse().ok()),
            column: field(self.columns.column).and_then(|v| v.parse().ok()),
            project: field(self.columns.project).map(str::to_owned),
            file,
            code,
            message,
        }
    }
}

/// The lines of a cargo message: rustc's rendered text, the first line carrying the
/// diagnostic (level, primary location, code: `rustc` when it has none, for the Error List).
fn cargo_entries(
    rendered: &mut LineDecoder,
    message: crate::cargo::CargoMessage,
) -> Vec<OutputEntry> {
    let crate::cargo::CargoMessage::Diagnostic {
        rendered: text,
        level,
        code,
        message,
        file,
        line,
        column,
    } = message
    else {
        return Vec::new();
    };
    let mut lines = rendered.push(text.as_bytes());
    lines.extend(rendered.flush());
    let level = bestiaire_logparse::level::normalize(&level).map(str::to_owned);
    let diagnostic = matches!(level.as_deref(), Some("ERROR" | "WARN"));
    lines
        .iter()
        .enumerate()
        .map(|(index, entry)| {
            let text = entry.raw();
            let mut out = OutputEntry {
                text: text.to_owned(),
                ansi: ansi::utf16_spans(text, entry.ansi()),
                ..OutputEntry::default()
            };
            if index == 0 {
                out.level = level.clone();
                if diagnostic && file.is_some() {
                    out.file = file.clone();
                    out.line = line;
                    out.column = column;
                    out.code = Some(code.clone().unwrap_or_else(|| "rustc".into()));
                    out.message = Some(message.clone());
                }
            }
            out
        })
        .collect()
}

/// Decodes text written by a program Baku does not run itself (the program being debugged, whose
/// output the debug adapter forwards): the same entries as a process's output, one decoder per
/// stream so that stdout and stderr are never mixed inside a line.
pub struct OutputDecoder {
    decoders: [Decoder; 2],
}

impl OutputDecoder {
    /// Decoder of a profile of the kit (`dotnet-build`…), raw text otherwise.
    pub fn new(profile: Option<&str>) -> Result<Self, Error> {
        Ok(Self {
            decoders: [decoder(profile, false)?, decoder(profile, true)?],
        })
    }

    /// Entries of the complete lines of `text` (an incomplete last line waits for the rest).
    pub fn push(&mut self, text: &str, stderr: bool) -> Vec<OutputEntry> {
        self.decoders[stderr as usize].push(text.as_bytes(), stderr)
    }

    /// Entries of the incomplete lines left (end of the program).
    pub fn flush(&mut self) -> Vec<OutputEntry> {
        let mut out = Vec::new();
        for (index, decoder) in self.decoders.iter_mut().enumerate() {
            out.extend(decoder.flush(index == 1));
        }
        out
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stream {
    Out,
    Err,
}

enum Chunk {
    Data(Stream, Vec<u8>),
    Eof(Stream),
    Exit(Option<i32>),
}

fn read_loop(stream: Stream, mut pipe: Box<dyn Read + Send>, tx: &mpsc::Sender<Chunk>) {
    let mut buffer = vec![0u8; 16 * 1024];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if tx.send(Chunk::Data(stream, buffer[..n].to_vec())).is_err() {
                    return;
                }
            }
        }
    }
    let _ = tx.send(Chunk::Eof(stream));
}

/// Decodes the output and sends it in batches until both streams are closed and the process
/// has exited (or [`DRAIN_AFTER_EXIT`] after the exit); returns the exit code.
fn emit_loop(
    id: &str,
    mut decoders: [Decoder; 2],
    chunks: mpsc::Receiver<Chunk>,
    sink: &dyn Fn(ProcessEvent),
) -> Option<i32> {
    let mut pending: Vec<OutputEntry> = Vec::new();
    let mut open = [true, true];
    let mut exit: Option<Option<i32>> = None;
    let mut exited_at: Option<Instant> = None;
    let mut first_pending: Option<Instant> = None;
    let flush = |pending: &mut Vec<OutputEntry>| {
        while !pending.is_empty() {
            let rest = pending.split_off(pending.len().min(BATCH_ENTRIES));
            let entries = std::mem::replace(pending, rest);
            sink(ProcessEvent::Output {
                id: id.to_owned(),
                entries,
            });
        }
    };
    loop {
        let drained = exited_at.is_some_and(|at| at.elapsed() >= DRAIN_AFTER_EXIT);
        if exit.is_some() && (drained || (!open[0] && !open[1])) {
            break;
        }
        // Without pending output, wait for the next chunk (no timer while the process is
        // quiet), except after the exit, when the wait is bounded.
        let deadline = match (first_pending, exited_at) {
            (Some(at), _) => Some(at + FLUSH_EVERY),
            (None, Some(at)) => Some(at + DRAIN_AFTER_EXIT),
            (None, None) => None,
        };
        let received = match deadline {
            Some(deadline) => {
                chunks.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            }
            None => chunks.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match received {
            Ok(Chunk::Data(stream, data)) => {
                let index = (stream == Stream::Err) as usize;
                let entries = decoders[index].push(&data, index == 1);
                if !entries.is_empty() {
                    first_pending.get_or_insert_with(Instant::now);
                    pending.extend(entries);
                }
            }
            Ok(Chunk::Eof(stream)) => {
                let index = (stream == Stream::Err) as usize;
                open[index] = false;
                pending.extend(decoders[index].flush(index == 1));
                first_pending.get_or_insert_with(Instant::now);
            }
            Ok(Chunk::Exit(code)) => {
                exit = Some(code);
                exited_at = Some(Instant::now());
            }
            Err(RecvTimeoutError::Timeout) => {
                if first_pending.is_some() {
                    flush(&mut pending);
                    first_pending = None;
                } else if exited_at.is_some() {
                    // Pipes held open by a grandchild: the exit is not held back any longer.
                    break;
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    for (index, decoder) in decoders.iter_mut().enumerate() {
        if open[index] {
            pending.extend(decoder.flush(index == 1));
        }
    }
    flush(&mut pending);
    exit.flatten()
}

fn wait(child: &mut Child) -> Option<i32> {
    child.wait().ok().and_then(|status| status.code())
}

fn spawn_thread(name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), Error> {
    std::thread::Builder::new()
        .name(name.to_owned())
        .spawn(f)
        .map(|_| ())
        .map_err(internal)
}

/// Stops a process by its id (the profiler's "Stop the process"): asked to end (`SIGTERM`),
/// then killed after a grace period (Unix); terminated (Windows). A process already gone is not
/// an error; Baku itself is refused.
pub fn kill_pid(pid: u32) -> Result<(), Error> {
    if pid == std::process::id() || pid == 0 {
        return Err(Error::new(ErrorCode::PermissionDenied).subject(pid.to_string()));
    }
    #[cfg(unix)]
    {
        let pid = pid as libc::pid_t;
        // SAFETY: `kill` takes plain integers; signal 0 only checks that the process exists.
        let alive = || unsafe { libc::kill(pid, 0) == 0 };
        if unsafe { libc::kill(pid, libc::SIGTERM) } != 0 {
            let error = std::io::Error::last_os_error();
            return if error.raw_os_error() == Some(libc::ESRCH) {
                Ok(())
            } else {
                Err(Error::from(error).subject(pid.to_string()))
            };
        }
        let deadline = std::time::Instant::now() + KILL_GRACE;
        while alive() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        if alive() {
            // SAFETY: as above.
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
        Ok(())
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_INVALID_PARAMETER};
        use windows_sys::Win32::System::Threading::{
            OpenProcess, TerminateProcess, PROCESS_TERMINATE,
        };
        // SAFETY: the handle is checked before use and closed once.
        unsafe {
            let process = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if process.is_null() {
                // No such process any more.
                if GetLastError() == ERROR_INVALID_PARAMETER {
                    return Ok(());
                }
                return Err(Error::from(std::io::Error::last_os_error()).subject(pid.to_string()));
            }
            let ok = TerminateProcess(process, 1) != 0;
            let error = std::io::Error::last_os_error();
            CloseHandle(process);
            if ok {
                Ok(())
            } else {
                Err(Error::from(error).subject(pid.to_string()))
            }
        }
    }
}

/// The child leads a new process group (Unix) or console process group (Windows), so that its
/// whole tree can be stopped, and no console window flashes on Windows.
pub fn new_process_group(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP.
        command.creation_flags(0x0800_0000 | 0x0000_0200);
    }
}

/// Program to start. On Windows, `npm`, `pnpm`, `yarn` or `ng` are `.cmd` scripts that
/// `CreateProcess` does not find by name: the `PATH` is searched with the `PATHEXT` extensions.
/// A name found nowhere on the `PATH` is then looked for where Settings › Prerequisites finds
/// tools (`~/.dotnet/tools` for `t4` or `dotnet-ef`, Node's folder…): installed after Baku
/// started, or by an installer that changed a `PATH` Baku did not inherit.
pub fn resolve_program(program: &str) -> PathBuf {
    resolve_in(
        program,
        std::env::var_os("PATH"),
        &crate::prerequisites::usual_folders(),
    )
}

fn resolve_in(program: &str, path: Option<std::ffi::OsString>, extra: &[PathBuf]) -> PathBuf {
    if Path::new(program).extension().is_some() || program.contains(['/', '\\']) {
        return PathBuf::from(program);
    }
    let extensions: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';')
            .filter(|e| !e.is_empty())
            .map(str::to_ascii_lowercase)
            .collect()
    } else {
        vec![String::new()]
    };
    let find = |dirs: &mut dyn Iterator<Item = PathBuf>| {
        dirs.flat_map(|dir| {
            extensions
                .iter()
                .map(move |extension| dir.join(format!("{program}{extension}")))
        })
        .find(|candidate| candidate.is_file())
    };
    let on_path = path
        .as_ref()
        .and_then(|path| find(&mut std::env::split_paths(path)));
    match on_path {
        // Elsewhere than on Windows, a name on the `PATH` is left to the system.
        Some(found) if cfg!(windows) => found,
        Some(_) => PathBuf::from(program),
        None => find(&mut extra.iter().cloned()).unwrap_or_else(|| PathBuf::from(program)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn kills_a_process_by_its_id() {
        let mut child = Command::new("sleep").arg("30").spawn().unwrap();
        kill_pid(child.id()).unwrap();
        let status = child.wait().unwrap();
        assert!(!status.success());
        // Gone: not an error.
        kill_pid(child.id()).unwrap();
        assert_eq!(
            kill_pid(std::process::id()).unwrap_err().code,
            ErrorCode::PermissionDenied
        );
    }

    #[test]
    fn finds_a_tool_outside_the_path() {
        let temp = tempfile::tempdir().unwrap();
        let tools = temp.path().join(".dotnet").join("tools");
        std::fs::create_dir_all(&tools).unwrap();
        let name = if cfg!(windows) { "t4.exe" } else { "t4" };
        std::fs::write(tools.join(name), b"").unwrap();
        let empty = temp.path().join("bin");
        std::fs::create_dir_all(&empty).unwrap();
        let path = Some(std::env::join_paths([&empty]).unwrap());
        // Not on the PATH: found in the tools folder (dotnet-t4 installed after Baku started).
        assert_eq!(
            resolve_in("t4", path.clone(), std::slice::from_ref(&tools)),
            tools.join(name)
        );
        // Found nowhere: the name, for the system's own error.
        assert_eq!(resolve_in("nope", path, &[tools]), PathBuf::from("nope"));
        // A path or an extension is taken as it is.
        assert_eq!(resolve_in("./run.sh", None, &[]), PathBuf::from("./run.sh"));
    }

    fn collect() -> (Processes, mpsc::Receiver<ProcessEvent>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let processes = Processes::new(move |event| {
            let _ = tx.lock().unwrap().send(event);
        });
        (processes, rx)
    }

    /// Entries of a process until its exit.
    fn run_to_end(rx: &mpsc::Receiver<ProcessEvent>, id: &str) -> (Vec<OutputEntry>, ExitInfo) {
        let mut entries = Vec::new();
        loop {
            match rx
                .recv_timeout(Duration::from_secs(20))
                .expect("process event")
            {
                ProcessEvent::Output {
                    id: from,
                    entries: batch,
                } => {
                    assert_eq!(from, id);
                    entries.extend(batch);
                }
                ProcessEvent::Exit { id: from, exit } => {
                    assert_eq!(from, id);
                    return (entries, exit);
                }
            }
        }
    }

    #[test]
    fn serialises_events_for_the_ui() {
        let output = ProcessEvent::Output {
            id: "p1".into(),
            entries: vec![OutputEntry {
                text: "x".into(),
                level: Some("ERROR".into()),
                ..Default::default()
            }],
        };
        assert_eq!(
            serde_json::to_value(&output).unwrap(),
            serde_json::json!({ "id": "p1", "entries": [{ "text": "x", "level": "ERROR" }] })
        );
        let exit = ProcessEvent::Exit {
            id: "p1".into(),
            exit: ExitInfo {
                code: Some(1),
                killed: false,
                duration_ms: 12,
            },
        };
        assert_eq!(
            serde_json::to_value(&exit).unwrap(),
            serde_json::json!({ "id": "p1", "exit": { "code": 1, "killed": false, "durationMs": 12 } })
        );
    }

    #[test]
    fn refuses_a_missing_program_or_folder() {
        let (processes, _rx) = collect();
        let spec = ProcessSpec {
            program: "baku-no-such-program".into(),
            cwd: std::env::temp_dir().to_string_lossy().into_owned(),
            ..Default::default()
        };
        let error = processes.start("tab", spec.clone()).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
        assert_eq!(error.subject.as_deref(), Some("baku-no-such-program"));
        let error = processes
            .start(
                "tab",
                ProcessSpec {
                    cwd: "/baku/no/such/folder".into(),
                    ..spec
                },
            )
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    /// Real process: ANSI colours on stdout, an MSBuild error on stderr, an exit code.
    #[cfg(unix)]
    #[test]
    fn runs_a_real_process_with_colours_and_a_build_error() {
        let (processes, rx) = collect();
        let script = concat!(
            r"printf '\033[32mBuild started\033[0m\n'; ",
            r"printf '/src/Shop/Program.cs(12,5): error CS1002: ; expected [/src/Shop/Shop.csproj]\n' >&2; ",
            r"printf 'Build FAILED.'; exit 3"
        );
        let id = processes
            .start(
                "tab-1",
                ProcessSpec {
                    program: "sh".into(),
                    args: vec!["-c".into(), script.into()],
                    cwd: std::env::temp_dir().to_string_lossy().into_owned(),
                    env: BTreeMap::from([("BAKU_TEST".into(), "1".into())]),
                    profile: Some("dotnet-build".into()),
                },
            )
            .unwrap();
        let (entries, exit) = run_to_end(&rx, &id);
        assert_eq!(exit.code, Some(3));
        assert!(!exit.killed);
        let started = entries.iter().find(|e| e.text == "Build started").unwrap();
        assert_eq!(started.ansi.len(), 1);
        assert_eq!((started.ansi[0].start, started.ansi[0].end), (0, 13));
        let error = entries.iter().find(|e| e.code.is_some()).unwrap();
        assert!(error.stderr);
        assert_eq!(error.level.as_deref(), Some("ERROR"));
        assert_eq!(error.file.as_deref(), Some("/src/Shop/Program.cs"));
        assert_eq!((error.line, error.column), (Some(12), Some(5)));
        assert_eq!(error.code.as_deref(), Some("CS1002"));
        assert_eq!(error.message.as_deref(), Some("; expected"));
        assert_eq!(error.project.as_deref(), Some("/src/Shop/Shop.csproj"));
        // The last line, without a final newline, is not lost.
        let failed = entries.iter().find(|e| e.text == "Build FAILED.").unwrap();
        assert_eq!(failed.level.as_deref(), Some("ERROR"));
        assert!(!processes.is_running(&id));
    }

    /// Stopping kills the whole tree: the child shell and the `sleep` it started.
    #[cfg(unix)]
    #[test]
    fn stops_the_process_tree_and_restarts() {
        let (processes, rx) = collect();
        let id = processes
            .start(
                "tab-2",
                ProcessSpec {
                    program: "sh".into(),
                    args: vec!["-c".into(), "echo ready; sleep 60 & wait".into()],
                    cwd: "/".into(),
                    ..Default::default()
                },
            )
            .unwrap();
        // Waits for the first output, so that the `sleep` runs.
        match rx.recv_timeout(Duration::from_secs(10)).unwrap() {
            ProcessEvent::Output { entries, .. } => assert_eq!(entries[0].text, "ready"),
            other => panic!("{other:?}"),
        }
        let restarted = processes.restart(&id).unwrap();
        assert_ne!(restarted, id);
        let started = Instant::now();
        let mut old_exit = None;
        while old_exit.is_none() {
            if let ProcessEvent::Exit { id: from, exit } =
                rx.recv_timeout(Duration::from_secs(10)).unwrap()
            {
                assert_eq!(from, id);
                old_exit = Some(exit);
            }
        }
        assert!(old_exit.unwrap().killed);
        // Far less than the 60 s of `sleep`: the grandchild did not keep the pipes open.
        assert!(started.elapsed() < Duration::from_secs(8));
        processes.stop_owner("other-tab");
        assert!(processes.is_running(&restarted));
        processes.stop_owner("tab-2");
        let (_, exit) = run_to_end(&rx, &restarted);
        assert!(exit.killed);
        assert!(!processes.is_running(&restarted));
    }

    #[test]
    fn decodes_raw_text_without_a_profile() {
        let mut decoder = decoder(None, false).unwrap();
        let entries = decoder.decoder.push(b"\x1b[1mhello\x1b[0m world\n");
        let entry = decoder.convert(&entries[0], false);
        assert_eq!(entry.text, "hello world");
        assert!(entry.ansi[0].style.bold);
        assert_eq!(entry.level, None);
        assert!(entry.file.is_none());
        let mut npm = super::decoder(Some("npm"), true).unwrap();
        let entries = npm.decoder.push(b"npm ERR! missing script: start\n");
        assert_eq!(
            npm.convert(&entries[0], true).level.as_deref(),
            Some("ERROR")
        );
    }

    #[test]
    fn decodes_cargo_messages_into_rendered_lines() {
        let mut out = decoder(Some("cargo"), false).unwrap();
        let message = serde_json::json!({
            "reason": "compiler-message",
            "message": {
                "rendered": "\u{1b}[1;33mwarning\u{1b}[0m: unused variable: `x`\n --> src/main.rs:2:9\n\n",
                "level": "warning", "message": "unused variable: `x`",
                "code": { "code": "unused_variables" },
                "spans": [{ "file_name": "src/main.rs", "line_start": 2, "column_start": 9, "is_primary": true }],
            },
        });
        let mut input = message.to_string().into_bytes();
        input.extend_from_slice(b"\n{\"reason\":\"compiler-artifact\"}\nHello, world!\n");
        let entries = out.push(&input, false);
        let texts: Vec<&str> = entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(
            texts,
            [
                "warning: unused variable: `x`",
                " --> src/main.rs:2:9",
                "",
                "Hello, world!"
            ]
        );
        assert_eq!(entries[0].level.as_deref(), Some("WARN"));
        assert_eq!(entries[0].file.as_deref(), Some("src/main.rs"));
        assert_eq!((entries[0].line, entries[0].column), (Some(2), Some(9)));
        assert_eq!(entries[0].code.as_deref(), Some("unused_variables"));
        assert!(!entries[0].ansi.is_empty());
        assert!(entries[1].file.is_none());
        // cargo's own messages on stderr: the kit's gcc profile.
        let mut err = decoder(Some("cargo"), true).unwrap();
        let entries = err.push(b"error: could not compile `ws` (bin \"ws\")\n", true);
        assert_eq!(entries[0].level.as_deref(), Some("ERROR"));
    }
}
