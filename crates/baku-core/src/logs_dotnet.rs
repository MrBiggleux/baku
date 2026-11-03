//! Loginu's .NET companion `loginu-dotnet` (issue #60), started by Baku as Loginu starts it. Its
//! events come back through the HTTP reception (`logs_ingest`, which must listen) as streams:
//!
//! - **live profiler** (`profile --pid`): attaches to a .NET process by EventPipe (same user, no
//!   administrator rights) and sends its sampled call stacks (`profile-<name>-<pid>`);
//! - **SQL capture** (`run --attached`): starts a .NET application with Loginu's startup hook,
//!   whose EF Core and EF6 queries arrive without changing its code (`sql-<name>`), and its
//!   console output if asked (`console-<name>`); closing the companion's input stops both.
//!
//! The companion (MIT, same author) is found, in order: the path set in Settings (a `.dll` runs
//! through `dotnet`), the one Loginu bundles in its resources (`dotnet/loginu-dotnet.dll` next to
//! an installed Loginu, see `loginu.rs`), `loginu-dotnet` on `PATH` (`dotnet tool install`).
//! Baku does not bundle it yet: its sources live in Loginu's repository.
//!
//! From Loginu 6e6cf01 `src-tauri/src/profiler.rs`; differences: English, Baku's errors, the
//! companion also looked for in Loginu's installation, no one-shot commands (`env`, `ef6`, `sql`).

use std::collections::HashMap;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use bestiaire_logingest::stream::sanitize_name;
use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// Global .NET tool, when no path is set and no Loginu is installed.
const DEFAULT_PROGRAM: &str = "loginu-dotnet";
/// The companion as Loginu bundles it (resources), run by the `dotnet` host.
const BUNDLED_DLL: &str = "loginu-dotnet.dll";
/// Time left to the companion to send its last window before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(5);

/// A .NET process the profiler can attach to (`loginu-dotnet ps --json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DotnetProcess {
    pub pid: u32,
    pub name: String,
    pub command_line: String,
}

/// A companion run: a profiler on a process, or an application started with SQL capture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionSession {
    pub id: u32,
    pub kind: CompanionKind,
    pub name: String,
    /// Process profiled (profiler).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
    /// Project, DLL or executable started (SQL capture).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    /// Stream of its events (stacks or SQL queries), and of the console output if asked.
    pub stream: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub console: Option<String>,
    pub running: bool,
    /// Last lines the companion wrote (start, end, errors).
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CompanionKind {
    Profiler,
    Sql,
}

/// What the UI asks for an application started with SQL capture.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SqlLaunch {
    pub target: String,
    pub args: Vec<String>,
    /// Its console output too.
    pub console: bool,
    /// The live profiler too.
    pub profile: bool,
}

/// Program of the companion and its first arguments (`dotnet loginu-dotnet.dll …`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Companion {
    pub program: String,
    pub prefix: Vec<String>,
}

impl Companion {
    fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        command.args(&self.prefix);
        command
    }

    fn spawn_error(&self, e: &std::io::Error) -> Error {
        match e.kind() {
            ErrorKind::NotFound if self.program == "dotnet" => {
                Error::new(ErrorCode::DotnetSdkMissing).subject("dotnet")
            }
            ErrorKind::NotFound => Error::new(ErrorCode::CompanionMissing).subject(&self.program),
            _ => Error::new(ErrorCode::CompanionFailed).detail(e),
        }
    }
}

/// Where Loginu bundles the companion, for an installed Loginu (`loginu::locate`).
fn loginu_bundled(loginu: &Path) -> Vec<PathBuf> {
    let Some(dir) = loginu.parent() else {
        return Vec::new();
    };
    let mut out = vec![dir.join("dotnet").join(BUNDLED_DLL)];
    // macOS: Loginu.app/Contents/MacOS/Loginu → Contents/Resources/dotnet.
    if let Some(contents) = dir.parent() {
        out.push(contents.join("Resources/dotnet").join(BUNDLED_DLL));
    }
    // Linux packages: /usr/bin/loginu → /usr/lib/Loginu/dotnet.
    if let Some(prefix) = dir.parent() {
        out.push(prefix.join("lib/Loginu/dotnet").join(BUNDLED_DLL));
        out.push(prefix.join("lib/loginu/dotnet").join(BUNDLED_DLL));
    }
    out
}

/// The companion to start: `path` (a `.dll` through `dotnet`), else Loginu's bundled one, else
/// `loginu-dotnet` on `PATH`.
pub fn companion(path: &str) -> Companion {
    let dll = |file: &Path| Companion {
        program: "dotnet".into(),
        prefix: vec![file.display().to_string()],
    };
    let path = path.trim();
    if !path.is_empty() {
        return if path.to_ascii_lowercase().ends_with(".dll") {
            dll(Path::new(path))
        } else {
            Companion {
                program: path.into(),
                prefix: Vec::new(),
            }
        };
    }
    if let Some(file) = crate::loginu::locate()
        .map(|l| loginu_bundled(&l))
        .unwrap_or_default()
        .into_iter()
        .find(|f| f.is_file())
    {
        return dll(&file);
    }
    Companion {
        program: DEFAULT_PROGRAM.into(),
        prefix: Vec::new(),
    }
}

/// Stream of a profiler session: the name the companion picks by default.
pub fn profile_stream(name: &str, pid: u32) -> String {
    sanitize_name(&format!("profile-{name}-{pid}"))
}

fn launch_name(target: &str) -> String {
    let path = Path::new(target.trim_end_matches(['/', '\\']));
    sanitize_name(path.file_stem().and_then(|s| s.to_str()).unwrap_or("app"))
}

struct Running {
    session: CompanionSession,
    child: Child,
    stderr: Arc<Mutex<String>>,
    /// SQL capture: closing it stops the companion and the application.
    stdin: Option<ChildStdin>,
}

impl Running {
    fn snapshot(&mut self) -> CompanionSession {
        let mut session = self.session.clone();
        session.running = matches!(self.child.try_wait(), Ok(None));
        let text = lock(&self.stderr);
        let lines: Vec<&str> = text.lines().rev().take(4).collect();
        session.message = lines.into_iter().rev().collect::<Vec<_>>().join("\n");
        session
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Companion runs of the process (Tauri state); stopped with Baku.
#[derive(Default)]
pub struct Companions {
    runs: Mutex<HashMap<u32, Running>>,
    next: AtomicU32,
}

impl Companions {
    /// Runs a companion command to its end and returns its output.
    pub fn output(&self, path: &str, args: &[&str]) -> Result<String, Error> {
        let companion = companion(path);
        let output = companion
            .command()
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| companion.spawn_error(&e))?;
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let message = if stderr.trim().is_empty() {
                stdout.as_str()
            } else {
                stderr.trim()
            };
            return Err(Error::new(ErrorCode::CompanionFailed).detail(message));
        }
        Ok(stdout)
    }

    /// .NET processes of the user.
    pub fn processes(&self, path: &str) -> Result<Vec<DotnetProcess>, Error> {
        let stdout = self.output(path, &["ps", "--json"])?;
        serde_json::from_str(&stdout).map_err(|e| Error::new(ErrorCode::CompanionFailed).detail(e))
    }

    /// Profiles the process `pid`; its stacks go to `ingest` (local HTTP reception).
    pub fn profile(
        &self,
        path: &str,
        pid: u32,
        name: &str,
        ingest: &str,
    ) -> Result<CompanionSession, Error> {
        let mut runs = lock(&self.runs);
        for running in runs.values_mut() {
            if running.session.pid == Some(pid) && matches!(running.child.try_wait(), Ok(None)) {
                return Ok(running.snapshot());
            }
        }
        let stream = profile_stream(name, pid);
        let pid_arg = pid.to_string();
        let args = [
            "profile", "--pid", &pid_arg, "--loginu", ingest, "--source", &stream,
        ];
        let session = CompanionSession {
            id: self.next.fetch_add(1, Ordering::Relaxed) + 1,
            kind: CompanionKind::Profiler,
            name: name.to_owned(),
            pid: Some(pid),
            target: None,
            stream: stream.clone(),
            console: None,
            running: true,
            message: String::new(),
        };
        let mut running = spawn(path, &args, false, session)?;
        let snapshot = running.snapshot();
        runs.insert(snapshot.id, running);
        Ok(snapshot)
    }

    /// Starts a .NET application with SQL capture (Loginu's startup hook).
    pub fn launch(
        &self,
        path: &str,
        request: &SqlLaunch,
        ingest: &str,
    ) -> Result<CompanionSession, Error> {
        if request.target.trim().is_empty() {
            return Err(Error::new(ErrorCode::InvalidData).subject("target"));
        }
        let name = launch_name(&request.target);
        let stream = format!("sql-{name}");
        let console = request.console.then(|| format!("console-{name}"));
        let mut args: Vec<&str> = vec![
            "run",
            &request.target,
            "--attached",
            "--loginu",
            ingest,
            "--source",
            &stream,
        ];
        if let Some(console) = &console {
            args.extend(["--console", "--console-source", console]);
        }
        if request.profile {
            args.push("--profile");
        }
        if !request.args.is_empty() {
            args.push("--");
            args.extend(request.args.iter().map(String::as_str));
        }
        let session = CompanionSession {
            id: self.next.fetch_add(1, Ordering::Relaxed) + 1,
            kind: CompanionKind::Sql,
            name,
            pid: None,
            target: Some(request.target.clone()),
            stream: stream.clone(),
            console: console.clone(),
            running: true,
            message: String::new(),
        };
        let mut running = spawn(path, &args, true, session)?;
        let snapshot = running.snapshot();
        lock(&self.runs).insert(snapshot.id, running);
        Ok(snapshot)
    }

    /// Stops a run (no effect when it already ended).
    pub fn stop(&self, id: u32) {
        let running = lock(&self.runs).remove(&id);
        if let Some(mut running) = running {
            terminate(&mut running);
        }
    }

    /// Runs, in progress or ended (with the companion's last messages).
    pub fn list(&self) -> Vec<CompanionSession> {
        let mut runs = lock(&self.runs);
        let mut list: Vec<CompanionSession> = runs.values_mut().map(Running::snapshot).collect();
        list.sort_by_key(|s| s.id);
        list
    }

    /// Stops every run (Baku exits).
    pub fn stop_all(&self) {
        let runs = std::mem::take(&mut *lock(&self.runs));
        for (_, mut running) in runs {
            terminate(&mut running);
        }
    }
}

impl Drop for Companions {
    fn drop(&mut self) {
        self.stop_all();
    }
}

/// Starts the companion in the background; the end of its error output is kept for the UI.
fn spawn(
    path: &str,
    args: &[&str],
    attached: bool,
    session: CompanionSession,
) -> Result<Running, Error> {
    let companion = companion(path);
    let mut child = companion
        .command()
        .args(args)
        .stdin(if attached {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| companion.spawn_error(&e))?;
    let stderr = Arc::new(Mutex::new(String::new()));
    if let Some(mut pipe) = child.stderr.take() {
        let sink = Arc::clone(&stderr);
        std::thread::spawn(move || {
            let mut buffer = [0u8; 1024];
            while let Ok(n) = pipe.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                let mut text = lock(&sink);
                text.push_str(&String::from_utf8_lossy(&buffer[..n]));
                let excess = text.len().saturating_sub(4000);
                if excess > 0 {
                    let cut = (excess..=text.len())
                        .find(|&i| text.is_char_boundary(i))
                        .unwrap_or(text.len());
                    text.drain(..cut);
                }
            }
        });
    }
    let stdin = child.stdin.take();
    Ok(Running {
        session,
        child,
        stderr,
        stdin,
    })
}

/// Clean stop: input closed (SQL capture) or SIGTERM on Unix (the companion sends its last
/// window), killed beyond `STOP_GRACE`.
fn terminate(running: &mut Running) {
    let graceful = running.stdin.take().is_some() || ask_to_stop(&running.child);
    let child = &mut running.child;
    if graceful {
        let deadline = Instant::now() + STOP_GRACE;
        while Instant::now() < deadline {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(unix)]
fn ask_to_stop(child: &Child) -> bool {
    // SAFETY: `kill` with a pid of a child we own and a standard signal number.
    unsafe { libc::kill(child.id() as libc::pid_t, libc::SIGTERM) == 0 }
}

#[cfg(not(unix))]
fn ask_to_stop(_child: &Child) -> bool {
    false
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// Fake companion: `ps --json` lists one process, `profile` runs until stopped, `run` until
    /// its input closes.
    fn fake(dir: &Path) -> String {
        let path = dir.join("loginu-dotnet");
        std::fs::write(
            &path,
            "#!/bin/sh\ncase \"$1\" in\n  ps) echo '[{\"pid\":42,\"name\":\"Shop.Api\",\"commandLine\":\"dotnet Shop.Api.dll\"}]' ;;\n  profile) echo \"profiling $3\" >&2; trap 'exit 0' TERM; while true; do sleep 0.05; done ;;\n  run) echo \"started $2\" >&2; cat > /dev/null ;;\n  *) echo \"unknown $1\" >&2; exit 2 ;;\nesac\n",
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.display().to_string()
    }

    fn eventually(mut check: impl FnMut() -> bool) -> bool {
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if check() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    #[test]
    fn lists_profiles_and_launches_with_sql_capture() {
        let dir = tempfile::tempdir().unwrap();
        let path = fake(dir.path());
        let companions = Companions::default();
        let processes = companions.processes(&path).unwrap();
        assert_eq!(processes[0].name, "Shop.Api");

        let session = companions
            .profile(&path, 42, "Shop.Api", "http://127.0.0.1:5341/")
            .unwrap();
        assert_eq!(session.stream, "profile-Shop.Api-42");
        assert!(eventually(|| companions.list()[0].message.contains("profiling 42")));

        let launch = companions
            .launch(
                &path,
                &SqlLaunch {
                    target: "src/Shop.Api/Shop.Api.csproj".into(),
                    console: true,
                    ..Default::default()
                },
                "http://127.0.0.1:5341/",
            )
            .unwrap();
        assert_eq!(launch.stream, "sql-Shop.Api");
        assert_eq!(launch.console.as_deref(), Some("console-Shop.Api"));
        companions.stop(launch.id);
        companions.stop(session.id);
        assert!(companions.list().is_empty());
        assert!(matches!(
            companions.output(&path, &["nope"]).unwrap_err().code,
            ErrorCode::CompanionFailed
        ));
    }

    #[test]
    fn reports_a_missing_companion() {
        let error = Companions::default()
            .processes("/no/such/loginu-dotnet")
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::CompanionMissing);
        assert_eq!(
            companion("C:/tools/loginu-dotnet.dll").program,
            "dotnet".to_owned()
        );
    }
}
