//! C# scratches (LINQPad-like) and the SQL console: a kernel is the scratch host
//! (`dotnet/Baku.Scratch`) kept running for a scratch document, alone or in the context of a
//! built application, the way the EF probe runs (`dotnet exec --depsfile <app>.deps.json
//! --runtimeconfig <app>.runtimeconfig.json`), so a scratch sees the application's types,
//! packages, configuration and DbContexts.
//!
//! Protocol: one JSON object per line. Requests `{ id, method, params }`, answers `{ id, result }`
//! or `{ id, error: { message } }`, events `{ event, run, … }` (dumps and console output of a
//! run) handed to the caller's sink. A run is stopped by stopping the kernel.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::dotnet::DotnetInstall;
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// File name of the scratch host.
pub const HOST_DLL: &str = "Baku.Scratch.dll";

/// Lines of stderr kept for error reports.
const STDERR_LINES: usize = 40;

/// What a kernel runs in.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KernelSpec {
    /// Built assembly of the application (absolute); none: the scratch sees the runtime alone.
    #[serde(default)]
    pub app: Option<String>,
    /// Folder the kernel runs in (the project's: its `appsettings.json`).
    pub working_dir: String,
}

/// The command line of a kernel (tested; `Kernel::start` runs it).
pub fn command_line(
    host_dll: &Path,
    spec: &KernelSpec,
    packages: Option<&Path>,
) -> Result<Vec<String>, Error> {
    if !host_dll.is_file() {
        return Err(
            Error::new(ErrorCode::DotnetHostMissing).subject(host_dll.display().to_string())
        );
    }
    let Some(app) = spec.app.as_deref().filter(|a| !a.is_empty()) else {
        return Ok(vec![host_dll.display().to_string()]);
    };
    // An evaluated `.exe` whose build produced the `.dll` (as the EF probe).
    let given = Path::new(app);
    let app = [given.to_path_buf(), given.with_extension("dll")]
        .into_iter()
        .find(|p| p.is_file())
        .ok_or_else(|| Error::new(ErrorCode::EfNotBuilt).subject(app))?;
    let stem = app.with_extension("");
    let runtime = PathBuf::from(format!("{}.runtimeconfig.json", stem.display()));
    if !runtime.is_file() {
        // A class library: the scratch needs an application (as `dotnet ef`).
        return Err(Error::new(ErrorCode::EfUnsupported)
            .subject(app.display().to_string())
            .detail("no-runtimeconfig"));
    }
    let deps = PathBuf::from(format!("{}.deps.json", stem.display()));
    let mut args = vec!["exec".to_owned()];
    if deps.is_file() {
        args.extend(["--depsfile".into(), deps.display().to_string()]);
    }
    args.extend(["--runtimeconfig".into(), runtime.display().to_string()]);
    if let Some(packages) = packages.filter(|p| p.is_dir()) {
        args.extend([
            "--additionalprobingpath".into(),
            packages.display().to_string(),
        ]);
    }
    args.extend([
        host_dll.display().to_string(),
        "--app".into(),
        app.display().to_string(),
    ]);
    Ok(args)
}

type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>>;

/// A running scratch host.
pub struct Kernel {
    child: Mutex<Supervised>,
    stdin: Mutex<ChildStdin>,
    pending: Pending,
    next: AtomicU64,
    stderr: Arc<Mutex<VecDeque<String>>>,
}

impl Kernel {
    /// Starts a kernel; `on_event` receives its events (dumps, console) on a reader thread, and
    /// `{ "event": "exit" }` when the host ends.
    pub fn start(
        dotnet: &DotnetInstall,
        host_dll: &Path,
        spec: &KernelSpec,
        on_event: impl Fn(Value) + Send + 'static,
    ) -> Result<Self, Error> {
        crate::trust::require(Path::new(&spec.working_dir))?;
        let args = command_line(
            host_dll,
            spec,
            crate::ef::probe::nuget_packages().as_deref(),
        )?;
        let mut command = Command::new(&dotnet.executable);
        crate::dotnet::quiet(&mut command)
            .args(&args)
            .args(["--working-dir", &spec.working_dir])
            .current_dir(&spec.working_dir)
            .env("DOTNET_ROOT", &dotnet.root)
            .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = Supervised::spawn(command).map_err(|e| {
            Error::new(ErrorCode::DotnetSdkMissing)
                .subject(dotnet.executable.display().to_string())
                .detail(e)
        })?;
        let pipes = child.child();
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (pipes.stdin.take(), pipes.stdout.take(), pipes.stderr.take())
        else {
            return Err(Error::new(ErrorCode::Internal).detail("scratch pipes unavailable"));
        };

        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let lines = tail.clone();
        let _ = std::thread::Builder::new()
            .name("scratch-stderr".into())
            .spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    if let Ok(mut lines) = lines.lock() {
                        if lines.len() == STDERR_LINES {
                            lines.pop_front();
                        }
                        lines.push_back(line);
                    }
                }
            });

        let pending: Pending = Arc::default();
        let routes = pending.clone();
        let _ = std::thread::Builder::new()
            .name("scratch-stdout".into())
            .spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    let Ok(message) = serde_json::from_str::<Value>(&line) else {
                        continue;
                    };
                    route(message, &routes, &on_event);
                }
                // The host ended: every waiting request fails, the sink learns it.
                if let Ok(mut waiting) = routes.lock() {
                    for (_, sender) in waiting.drain() {
                        let _ = sender.send(Err(String::new()));
                    }
                }
                on_event(json!({ "event": "exit" }));
            });

        Ok(Self {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            pending,
            next: AtomicU64::new(1),
            stderr: tail,
        })
    }

    /// A request and its answer; `method` names the error's subject.
    pub fn request(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, Error> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (sender, receiver) = mpsc::channel();
        self.pending
            .lock()
            .map_err(|_| Error::new(ErrorCode::Internal))?
            .insert(id, sender);
        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        let written = self
            .stdin
            .lock()
            .map_err(|_| Error::new(ErrorCode::Internal))
            .and_then(|mut stdin| {
                writeln!(stdin, "{line}")
                    .and_then(|()| stdin.flush())
                    .map_err(|e| self.failed(method, e.to_string()))
            });
        if let Err(error) = written {
            self.forget(id);
            return Err(error);
        }
        match receiver.recv_timeout(timeout) {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(message)) if message.is_empty() => Err(self.failed(method, String::new())),
            Ok(Err(message)) => Err(Error::new(ErrorCode::DotnetHostFailed)
                .subject(method.to_owned())
                .detail(message)),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                self.forget(id);
                Err(Error::new(ErrorCode::Timeout).subject(method.to_owned()))
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(self.failed(method, String::new())),
        }
    }

    fn forget(&self, id: u64) {
        if let Ok(mut pending) = self.pending.lock() {
            pending.remove(&id);
        }
    }

    /// The host ended or broke: its last words on stderr, if any.
    fn failed(&self, method: &str, detail: String) -> Error {
        std::thread::sleep(Duration::from_millis(50));
        let tail = self
            .stderr
            .lock()
            .map(|l| l.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_default();
        Error::new(ErrorCode::DotnetHostFailed)
            .subject(method.to_owned())
            .detail(if tail.is_empty() { detail } else { tail })
    }

    pub fn is_running(&self) -> bool {
        self.child
            .lock()
            .map(|mut c| c.is_running())
            .unwrap_or(false)
    }

    /// Stops the host and whatever the scratch started.
    pub fn stop(&self) {
        if let Ok(mut child) = self.child.lock() {
            child.kill();
        }
    }
}

impl Drop for Kernel {
    fn drop(&mut self) {
        self.stop();
    }
}

/// An answer to its caller, an event to the sink.
fn route(message: Value, pending: &Pending, on_event: &impl Fn(Value)) {
    if message.get("event").is_some() {
        on_event(message);
        return;
    }
    let Some(id) = message.get("id").and_then(Value::as_u64) else {
        return;
    };
    let Some(sender) = pending.lock().ok().and_then(|mut p| p.remove(&id)) else {
        return;
    };
    let answer = match message.get("error") {
        Some(error) => Err(error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("error")
            .to_owned()),
        None => Ok(message.get("result").cloned().unwrap_or(Value::Null)),
    };
    let _ = sender.send(answer);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_the_command_line_alone_or_in_an_application() {
        let dir = tempfile::tempdir().unwrap();
        let host = dir.path().join(HOST_DLL);
        std::fs::write(&host, "").unwrap();
        let alone = command_line(&host, &KernelSpec::default(), None).unwrap();
        assert_eq!(alone, vec![host.display().to_string()]);

        let bin = dir.path().join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        for file in ["Api.dll", "Api.deps.json", "Api.runtimeconfig.json"] {
            std::fs::write(bin.join(file), "").unwrap();
        }
        let spec = KernelSpec {
            // An evaluated `.exe`: the `.dll` the build produced is used.
            app: Some(bin.join("Api.exe").display().to_string()),
            working_dir: dir.path().display().to_string(),
        };
        let args = command_line(&host, &spec, Some(dir.path())).unwrap();
        assert_eq!(args[0], "exec");
        assert!(args[2].ends_with("Api.deps.json"));
        assert!(args[4].ends_with("Api.runtimeconfig.json"));
        assert_eq!(args[5], "--additionalprobingpath");
        assert_eq!(args[7], host.display().to_string());
        assert_eq!(
            args[8..],
            [
                "--app".to_owned(),
                bin.join("Api.dll").display().to_string()
            ]
        );

        std::fs::remove_file(bin.join("Api.runtimeconfig.json")).unwrap();
        let library = command_line(&host, &spec, None).unwrap_err();
        assert_eq!(library.detail.as_deref(), Some("no-runtimeconfig"));
        let missing = KernelSpec {
            app: Some(bin.join("Other.dll").display().to_string()),
            ..spec
        };
        assert_eq!(
            command_line(&host, &missing, None).unwrap_err().code,
            ErrorCode::EfNotBuilt
        );
        assert_eq!(
            command_line(&dir.path().join("none.dll"), &KernelSpec::default(), None)
                .unwrap_err()
                .code,
            ErrorCode::DotnetHostMissing
        );
    }

    #[test]
    fn routes_answers_and_events() {
        let pending: Pending = Arc::default();
        let (sender, receiver) = mpsc::channel();
        pending.lock().unwrap().insert(3, sender);
        let events = Arc::new(Mutex::new(Vec::new()));
        let sink = events.clone();
        let on_event = move |v: Value| sink.lock().unwrap().push(v);
        route(
            json!({ "event": "console", "run": 3, "text": "hi" }),
            &pending,
            &on_event,
        );
        route(
            json!({ "id": 3, "result": { "success": true } }),
            &pending,
            &on_event,
        );
        assert_eq!(
            receiver.recv().unwrap().unwrap(),
            json!({ "success": true })
        );
        assert_eq!(events.lock().unwrap().len(), 1);
        let (sender, receiver) = mpsc::channel();
        pending.lock().unwrap().insert(4, sender);
        route(
            json!({ "id": 4, "error": { "message": "boom" } }),
            &pending,
            &on_event,
        );
        assert_eq!(receiver.recv().unwrap().unwrap_err(), "boom");
    }
}
