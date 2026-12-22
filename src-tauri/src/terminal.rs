//! Integrated terminal: shells in pseudo-terminals (`portable-pty`: ConPTY on Windows, Unix PTYs
//! elsewhere), owned by a main tab of the UI (ADR 0009) and killed with it, with everything they
//! run (the shell's jobs: its whole session on Unix, its job object on Windows), and when Baku
//! ends (`baku_core::process::lifetime`).
//!
//! Each terminal has three threads, so nothing blocks the UI or the async runtime:
//! - a reader, which reads the PTY output;
//! - an emitter, which coalesces that output (one event every [`FLUSH_EVERY`] at most, or as
//!   soon as [`FLUSH_BYTES`] are waiting) and sends it to the UI as `baku://terminal` events,
//!   never one event per byte;
//! - a writer, fed by a channel, so a shell that stops reading never blocks `terminal_write`;
//! - and a waiter, which waits for the shell to exit and sends the exit event with its code.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::process::lifetime::{self, Tree};
use baku_core::shells::Shell;
use baku_core::{Error, ErrorCode};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::{Emitter, State};

/// Event channel of the terminals (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://terminal";
/// Longest wait before pending output is sent (about one frame).
const FLUSH_EVERY: Duration = Duration::from_millis(16);
/// Output size sent at once, without waiting for the frame.
const FLUSH_BYTES: usize = 32 * 1024;
/// After the shell exits, output still read during this delay comes before the exit event.
const DRAIN_AFTER_EXIT: Duration = Duration::from_millis(60);
/// Between the hang-up of a killed terminal's session and the `SIGKILL` of what is left.
const KILL_GRACE: Duration = Duration::from_millis(500);

/// Event sent to the UI: output (text, UTF-8 sequences never cut) or exit of the shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum TerminalEvent {
    Data { id: String, data: String },
    Exit { id: String, code: Option<u32> },
}

/// What a running terminal keeps for the commands.
struct Session {
    tab_id: String,
    input: Sender<Vec<u8>>,
    master: Box<dyn MasterPty + Send>,
    tree: Arc<Tree>,
    /// Set by `kill`: the waiter then kills what the shell left.
    killed: Arc<AtomicBool>,
    /// Set by the waiter once the shell has exited.
    done: Arc<AtomicBool>,
}

/// Running terminals, by id (Tauri state).
#[derive(Default, Clone)]
pub struct Terminals {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    /// Shells detected by the last `terminal_shells` (detection is slow on Windows: WSL).
    shells: Arc<Mutex<Option<Vec<Shell>>>>,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn internal(error: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(error)
}

impl Terminals {
    fn sessions(&self) -> std::sync::MutexGuard<'_, HashMap<String, Session>> {
        // A panic in another thread must not make every later command fail.
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn detect_shells(&self) -> Vec<Shell> {
        let shells = baku_core::shells::detect();
        *self.shells.lock().unwrap_or_else(|e| e.into_inner()) = Some(shells.clone());
        shells
    }

    /// The shell `id` (the default one when empty), from the last detection.
    fn shell(&self, id: &str) -> Result<Shell, Error> {
        let cached = self
            .shells
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let shells = cached.unwrap_or_else(|| self.detect_shells());
        shells
            .iter()
            .find(|s| {
                if id.is_empty() {
                    s.is_default
                } else {
                    s.id == id
                }
            })
            .or_else(|| shells.iter().find(|s| s.is_default))
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))
    }

    /// Starts `shell` in `cwd` and returns the terminal id; `sink` receives its events.
    pub fn spawn(
        &self,
        tab_id: &str,
        shell: &Shell,
        cwd: &str,
        cols: u16,
        rows: u16,
        sink: impl Fn(TerminalEvent) + Send + Sync + 'static,
    ) -> Result<String, Error> {
        // Prompts and shell hooks read the folder (Git's `core.fsmonitor`, direnv, mise…).
        if Path::new(cwd).is_dir() {
            baku_core::trust::require(Path::new(cwd))?;
        }
        let pair = native_pty_system()
            .openpty(size(cols, rows))
            .map_err(internal)?;
        let mut command = CommandBuilder::new(&shell.program);
        command.args(&shell.args);
        // A missing folder (deleted meanwhile) opens the terminal in the home folder.
        if Path::new(cwd).is_dir() {
            command.cwd(cwd);
        } else if let Some(home) =
            std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        {
            command.cwd(home);
        }
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        command.env("TERM_PROGRAM", "Baku");
        command.env("TERM_PROGRAM_VERSION", baku_core::VERSION);
        let mut child = pair.slave.spawn_command(command).map_err(|e| {
            Error::new(ErrorCode::NotFound)
                .subject(&shell.program)
                .detail(e)
        })?;
        // The child has its own handle: closing ours lets the reader see the end of the output.
        drop(pair.slave);
        #[cfg(unix)]
        let tty = pair.master.tty_name();
        #[cfg(not(unix))]
        let tty: Option<std::path::PathBuf> = None;
        let Some(pid) = child.process_id() else {
            let _ = child.kill();
            return Err(internal("shell without a process id"));
        };
        let tree = Arc::new(lifetime::adopt_terminal(pid, tty.as_deref()));
        let killed = Arc::new(AtomicBool::new(false));
        let done = Arc::new(AtomicBool::new(false));
        let mut reader = pair.master.try_clone_reader().map_err(internal)?;
        let mut writer = pair.master.take_writer().map_err(internal)?;

        let id = format!("t{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let (input, inputs) = mpsc::channel::<Vec<u8>>();
        let (output, outputs) = mpsc::channel::<Chunk>();

        spawn_thread("terminal-writer", move || {
            for data in inputs {
                if writer
                    .write_all(&data)
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
            }
        })?;
        let to_emitter = output.clone();
        spawn_thread("terminal-reader", move || {
            let mut buffer = vec![0u8; 16 * 1024];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if to_emitter.send(Chunk::Data(buffer[..n].to_vec())).is_err() {
                            break;
                        }
                    }
                }
            }
        })?;
        let emitted = id.clone();
        spawn_thread("terminal-emitter", move || {
            emit_loop(&emitted, outputs, &sink)
        })?;

        // Registered before the waiter starts, so that a shell ending at once is removed too.
        self.sessions().insert(
            id.clone(),
            Session {
                tab_id: tab_id.to_owned(),
                input,
                master: pair.master,
                tree: tree.clone(),
                killed: killed.clone(),
                done: done.clone(),
            },
        );
        let sessions = self.sessions.clone();
        let waited = id.clone();
        spawn_thread("terminal-waiter", move || {
            let code = child.wait().ok().map(|status| status.exit_code());
            done.store(true, Ordering::SeqCst);
            // Killed: its jobs go with it. Ended by itself (`exit`): what it left is released.
            if killed.load(Ordering::SeqCst) {
                tree.kill();
            }
            tree.release();
            // Closes the PTY (on Windows, the reader only ends once ConPTY is closed).
            let session = sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&waited);
            drop(session);
            let _ = output.send(Chunk::Exit(code));
        })?;
        Ok(id)
    }

    pub fn write(&self, id: &str, data: &str) -> Result<(), Error> {
        let sessions = self.sessions();
        let session = sessions
            .get(id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
        // Ended meanwhile: the exit event is on its way, the input is dropped.
        let _ = session.input.send(data.as_bytes().to_vec());
        Ok(())
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), Error> {
        let sessions = self.sessions();
        match sessions.get(id) {
            Some(session) => session.master.resize(size(cols, rows)).map_err(internal),
            None => Ok(()),
        }
    }

    /// Kills a terminal and what runs in it (hang-up, then `SIGKILL` after [`KILL_GRACE`], off
    /// the caller's thread); nothing happens if it already ended.
    pub fn kill(&self, id: &str) {
        let session = self.sessions().remove(id);
        if let Some(session) = session {
            let _ = std::thread::Builder::new()
                .name("terminal-killer".into())
                .spawn(move || stop(&[session]));
        }
    }

    /// Kills every terminal (Baku exits); returns once they are gone.
    pub fn kill_all(&self) {
        let sessions: Vec<Session> = self.sessions().drain().map(|(_, s)| s).collect();
        stop(&sessions);
    }

    /// Kills every terminal of a main tab (the tab was closed).
    pub fn kill_tab(&self, tab_id: &str) {
        let ids: Vec<String> = self
            .sessions()
            .iter()
            .filter(|(_, s)| s.tab_id == tab_id)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            self.kill(&id);
        }
    }
}

/// Stops the trees of `sessions` together; their PTYs close afterwards (on Unix, closing first
/// would detach the processes from the terminal they are found by).
fn stop(sessions: &[Session]) {
    for session in sessions {
        session.killed.store(true, Ordering::SeqCst);
    }
    let trees: Vec<_> = sessions.iter().map(|s| (&*s.tree, &*s.done)).collect();
    lifetime::stop_trees(&trees, KILL_GRACE);
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.max(2),
        rows: rows.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn spawn_thread(name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), Error> {
    std::thread::Builder::new()
        .name(name.to_owned())
        .spawn(f)
        .map(|_| ())
        .map_err(internal)
}

enum Chunk {
    Data(Vec<u8>),
    Exit(Option<u32>),
}

/// Coalesces the output of a terminal and sends it to `sink`, then the exit event.
fn emit_loop(id: &str, chunks: mpsc::Receiver<Chunk>, sink: &dyn Fn(TerminalEvent)) {
    let mut pending: Vec<u8> = Vec::new();
    let flush = |pending: &mut Vec<u8>| {
        let data = take_utf8(pending);
        if !data.is_empty() {
            sink(TerminalEvent::Data {
                id: id.to_owned(),
                data,
            });
        }
    };
    let mut exit: Option<Option<u32>> = None;
    'outer: loop {
        // Waits for output (or the exit), without a timer while the shell is quiet.
        match chunks.recv() {
            Ok(Chunk::Data(data)) => pending.extend_from_slice(&data),
            Ok(Chunk::Exit(code)) => {
                exit = Some(code);
                break;
            }
            Err(_) => break,
        }
        // Then gathers what follows during one frame, or until the batch is big enough.
        let deadline = Instant::now() + FLUSH_EVERY;
        while pending.len() < FLUSH_BYTES {
            let left = deadline.saturating_duration_since(Instant::now());
            match chunks.recv_timeout(left) {
                Ok(Chunk::Data(data)) => pending.extend_from_slice(&data),
                Ok(Chunk::Exit(code)) => {
                    exit = Some(code);
                    break 'outer;
                }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => break 'outer,
            }
        }
        flush(&mut pending);
    }
    // The last output read after the exit comes before the exit event.
    if exit.is_some() {
        let deadline = Instant::now() + DRAIN_AFTER_EXIT;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match chunks.recv_timeout(left) {
                Ok(Chunk::Data(data)) => pending.extend_from_slice(&data),
                Ok(Chunk::Exit(_)) => {}
                Err(_) => break,
            }
        }
    }
    // Whatever remains, even an incomplete sequence.
    if !pending.is_empty() {
        sink(TerminalEvent::Data {
            id: id.to_owned(),
            data: String::from_utf8_lossy(&pending).into_owned(),
        });
    }
    sink(TerminalEvent::Exit {
        id: id.to_owned(),
        code: exit.flatten(),
    });
}

/// Takes the text of `buffer`, leaving an incomplete UTF-8 sequence at its end for the next
/// read (a character cut between two reads); invalid bytes become U+FFFD.
fn take_utf8(buffer: &mut Vec<u8>) -> String {
    let mut text = String::new();
    let mut start = 0;
    loop {
        match std::str::from_utf8(&buffer[start..]) {
            Ok(valid) => {
                text.push_str(valid);
                start = buffer.len();
                break;
            }
            Err(error) => {
                let end = start + error.valid_up_to();
                // Safe: checked by `from_utf8` just above.
                text.push_str(std::str::from_utf8(&buffer[start..end]).unwrap_or_default());
                match error.error_len() {
                    Some(len) => {
                        text.push('\u{fffd}');
                        start = end + len;
                    }
                    // Incomplete sequence at the end: kept for later.
                    None => {
                        start = end;
                        break;
                    }
                }
            }
        }
    }
    buffer.drain(..start);
    text
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Shells installed on this machine, the default one marked.
#[tauri::command]
pub async fn terminal_shells(terminals: State<'_, Terminals>) -> Result<Vec<Shell>, Error> {
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || terminals.detect_shells())
        .await
        .map_err(internal)
}

/// Starts a shell (`shell_id` empty: the default one) for a main tab; returns the terminal id.
#[tauri::command]
pub async fn terminal_spawn(
    app: tauri::AppHandle,
    terminals: State<'_, Terminals>,
    tab_id: String,
    shell_id: String,
    cwd: String,
    cols: u16,
    rows: u16,
) -> Result<String, Error> {
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let shell = terminals.shell(&shell_id)?;
        terminals.spawn(&tab_id, &shell, &cwd, cols, rows, move |event| {
            let _ = app.emit(EVENT, event);
        })
    })
    .await
    .map_err(internal)?
}

#[tauri::command]
pub async fn terminal_write(
    terminals: State<'_, Terminals>,
    id: String,
    data: String,
) -> Result<(), Error> {
    terminals.write(&id, &data)
}

#[tauri::command]
pub async fn terminal_resize(
    terminals: State<'_, Terminals>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), Error> {
    terminals.resize(&id, cols, rows)
}

#[tauri::command]
pub async fn terminal_kill(terminals: State<'_, Terminals>, id: String) -> Result<(), Error> {
    terminals.kill(&id);
    Ok(())
}

/// Kills the terminals of a closed main tab.
#[tauri::command]
pub async fn terminal_kill_tab(
    terminals: State<'_, Terminals>,
    tab_id: String,
) -> Result<(), Error> {
    terminals.kill_tab(&tab_id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_incomplete_utf8_sequences_for_the_next_read() {
        let mut buffer = "é".as_bytes().to_vec();
        buffer.insert(0, b'a');
        let last = buffer.pop().unwrap();
        assert_eq!(take_utf8(&mut buffer), "a");
        assert_eq!(buffer.len(), 1);
        buffer.push(last);
        assert_eq!(take_utf8(&mut buffer), "é");
        assert!(buffer.is_empty());
        let mut invalid = vec![b'x', 0xff, b'y'];
        assert_eq!(take_utf8(&mut invalid), "x\u{fffd}y");
    }

    #[test]
    fn coalesces_output_and_ends_with_the_exit_code() {
        let (tx, rx) = mpsc::channel();
        for part in ["a", "b", "c"] {
            tx.send(Chunk::Data(part.as_bytes().to_vec())).unwrap();
        }
        tx.send(Chunk::Exit(Some(3))).unwrap();
        drop(tx);
        let events = Mutex::new(Vec::new());
        emit_loop("t1", rx, &|e| events.lock().unwrap().push(e));
        assert_eq!(
            events.into_inner().unwrap(),
            [
                TerminalEvent::Data {
                    id: "t1".into(),
                    data: "abc".into()
                },
                TerminalEvent::Exit {
                    id: "t1".into(),
                    code: Some(3)
                }
            ]
        );
    }

    /// Real PTY smoke test: `sh -c 'echo hi'` through portable-pty.
    #[cfg(unix)]
    #[test]
    fn runs_a_real_shell_in_a_pty() {
        let terminals = Terminals::default();
        let shell = Shell {
            id: "sh".into(),
            name: "sh".into(),
            program: "/bin/sh".into(),
            args: vec!["-c".into(), "echo hi; exit 7".into()],
            kind: baku_core::shells::ShellKind::Sh,
            is_default: true,
        };
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let id = terminals
            .spawn("tab-1", &shell, "/", 80, 24, move |e| {
                let _ = tx.lock().unwrap().send(e);
            })
            .unwrap();
        let mut output = String::new();
        let code = loop {
            match rx
                .recv_timeout(Duration::from_secs(10))
                .expect("terminal event")
            {
                TerminalEvent::Data { id: from, data } => {
                    assert_eq!(from, id);
                    output.push_str(&data);
                }
                TerminalEvent::Exit { code, .. } => break code,
            }
        };
        assert!(output.contains("hi"), "{output:?}");
        assert_eq!(code, Some(7));
        // Ended: the session is gone, writing to it is refused, killing it does nothing.
        std::thread::sleep(Duration::from_millis(50));
        assert!(terminals.write(&id, "x").is_err());
        terminals.kill(&id);
    }

    #[cfg(unix)]
    #[test]
    fn kills_the_terminals_of_a_tab() {
        let terminals = Terminals::default();
        let shell = Shell {
            id: "sh".into(),
            name: "sh".into(),
            program: "/bin/sh".into(),
            args: vec![],
            kind: baku_core::shells::ShellKind::Sh,
            is_default: true,
        };
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let id = terminals
            .spawn("tab-2", &shell, "/nope", 80, 24, move |e| {
                let _ = tx.lock().unwrap().send(e);
            })
            .unwrap();
        terminals.write(&id, "echo $TERM\n").unwrap();
        terminals.resize(&id, 100, 30).unwrap();
        terminals.kill_tab("other-tab");
        assert!(terminals.write(&id, "").is_ok());
        terminals.kill_tab("tab-2");
        // Killed: the exit event comes, after the output already read.
        while !matches!(
            rx.recv_timeout(Duration::from_secs(10))
                .expect("exit event"),
            TerminalEvent::Exit { .. }
        ) {}
        assert!(terminals.write(&id, "x").is_err());
    }

    /// Running, zombies excluded.
    #[cfg(unix)]
    fn alive(pid: &str) -> bool {
        match std::fs::read_to_string(format!("/proc/{pid}/stat")) {
            Ok(stat) => stat
                .rsplit(") ")
                .next()
                .is_some_and(|r| !r.starts_with('Z')),
            Err(_) if cfg!(target_os = "linux") => false,
            Err(_) => std::process::Command::new("kill")
                .args(["-0", pid])
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|s| s.success()),
        }
    }

    /// A shell whose job runs in its own process group (job control) and ignores the hang-up,
    /// as `nohup npm start &` would: killing the terminal, or every terminal when Baku exits,
    /// still ends it (issue #59). Returns the pids of the shell and of its job.
    #[cfg(unix)]
    fn stubborn_shell(terminals: &Terminals, tab: &str, dir: &Path) -> Vec<String> {
        let file = dir.join(format!("{tab}.pids"));
        let shell = Shell {
            id: "sh".into(),
            name: "sh".into(),
            program: "/bin/sh".into(),
            args: vec![
                "-c".into(),
                format!(
                    "set -m; trap '' HUP; sleep 600 & echo \"$$ $!\" > '{}'; wait",
                    file.display()
                ),
            ],
            kind: baku_core::shells::ShellKind::Sh,
            is_default: true,
        };
        terminals.spawn(tab, &shell, "/", 80, 24, |_| {}).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let text = std::fs::read_to_string(&file).unwrap_or_default();
            if text.ends_with('\n') {
                return text.split_whitespace().map(str::to_owned).collect();
            }
            assert!(Instant::now() < deadline, "no pids");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[cfg(unix)]
    fn assert_gone(pids: &[String]) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while pids.iter().any(|p| alive(p)) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!pids.iter().any(|p| alive(p)), "still running: {pids:?}");
    }

    #[cfg(unix)]
    #[test]
    fn a_killed_terminal_takes_its_jobs_down() {
        let dir = tempfile::tempdir().unwrap();
        let terminals = Terminals::default();
        let pids = stubborn_shell(&terminals, "tab-3", dir.path());
        assert!(pids.iter().all(|p| alive(p)));
        terminals.kill_tab("tab-3");
        assert_gone(&pids);
        // Baku exits: every terminal at once, `kill_all` returns once they are gone.
        let first = stubborn_shell(&terminals, "tab-4", dir.path());
        let second = stubborn_shell(&terminals, "tab-5", dir.path());
        let started = Instant::now();
        terminals.kill_all();
        assert!(started.elapsed() < Duration::from_secs(3));
        assert_gone(&[first, second].concat());
    }
}
