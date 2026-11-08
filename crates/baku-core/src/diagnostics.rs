//! The diagnostics host (ADR 0012): `Baku.DiagnosticsHost`, one per Baku, started on first use
//! and stopped with Baku. It lists the user's .NET processes, runs live counter and CPU
//! sampling sessions (polled), and collects GC heap snapshots, with the Bestiaire kit's
//! library. This module starts it and forwards the calls; the errors of the kit come back as
//! `diagnostics-failed` with the kit's code as subject (`processNotFound`, `attachFailed`…),
//! translated by the UI.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use crate::dotnet::locate::quiet;
use crate::dotnet::rpc::{RpcClient, RpcError};
use crate::dotnet::DotnetInstall;
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// File name of the host in Baku's resources (`resources/dotnet/diagnostics/`).
pub const HOST_DLL: &str = "Baku.DiagnosticsHost.dll";
/// JSON-RPC code of a kit error (`DiagnosticsMethods.DiagnosticsError`).
const KIT_ERROR: i64 = -32010;

pub struct DiagnosticsHost {
    child: Mutex<Supervised>,
    client: RpcClient,
    stderr: Arc<Mutex<VecDeque<String>>>,
}

impl DiagnosticsHost {
    /// Starts the host with the machine's `dotnet` (ADR 0007).
    pub fn start(dotnet: &DotnetInstall, host_dll: &Path) -> Result<Self, Error> {
        if !host_dll.is_file() {
            return Err(
                Error::new(ErrorCode::DotnetHostMissing).subject(host_dll.display().to_string())
            );
        }
        let mut command = Command::new(&dotnet.executable);
        quiet(&mut command)
            .arg(host_dll)
            .env("DOTNET_ROOT", &dotnet.root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(dir) = host_dll.parent() {
            command.current_dir(dir);
        }
        let mut child = Supervised::spawn(command).map_err(|e| {
            Error::new(ErrorCode::DotnetSdkMissing)
                .subject(dotnet.executable.display().to_string())
                .detail(e)
        })?;
        let pipes = child.child();
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (pipes.stdin.take(), pipes.stdout.take(), pipes.stderr.take())
        else {
            return Err(
                Error::new(ErrorCode::Internal).detail("diagnostics host pipes unavailable")
            );
        };
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let lines = tail.clone();
        let _ = std::thread::Builder::new()
            .name("diagnostics-host-stderr".into())
            .spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    if let Ok(mut lines) = lines.lock() {
                        if lines.len() == 40 {
                            lines.pop_front();
                        }
                        lines.push_back(line);
                    }
                }
            });
        let host = Self {
            child: Mutex::new(child),
            client: RpcClient::new(Box::new(stdin), Box::new(stdout)),
            stderr: tail,
        };
        host.call("initialize", json!({}), Duration::from_secs(30))?;
        Ok(host)
    }

    /// Process id of the host (left out of the processes the profiler lists).
    pub fn pid(&self) -> Option<u32> {
        self.child.lock().ok().map(|child| child.pid())
    }

    pub fn is_running(&self) -> bool {
        !self.client.is_closed()
            && self
                .child
                .lock()
                .map(|mut c| c.is_running())
                .unwrap_or(false)
    }

    /// A call to the host; a gcdump may take a minute (a full GC of the target).
    pub fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, Error> {
        self.client
            .request(method, params, timeout)
            .map_err(|e| self.error(method, e))
    }

    fn error(&self, method: &str, error: RpcError) -> Error {
        match error {
            RpcError::Remote {
                code,
                data,
                message,
            } if code == KIT_ERROR => {
                let text = |key: &str| {
                    data.as_ref()
                        .and_then(|d| d.get(key))
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                };
                let error = Error::new(ErrorCode::DiagnosticsFailed)
                    .subject(text("code").unwrap_or(message));
                match (text("subject"), text("detail")) {
                    (_, Some(detail)) => error.detail(detail),
                    (Some(subject), None) => error.detail(subject),
                    _ => error,
                }
            }
            RpcError::Timeout => Error::new(ErrorCode::Timeout).subject(method.to_owned()),
            RpcError::Cancelled => Error::new(ErrorCode::Cancelled).subject(method.to_owned()),
            RpcError::Remote { message, .. } => Error::new(ErrorCode::DotnetHostFailed)
                .subject(method.to_owned())
                .detail(message),
            RpcError::Closed | RpcError::Io(_) => {
                let tail = self
                    .stderr
                    .lock()
                    .map(|l| l.iter().cloned().collect::<Vec<_>>().join("\n"))
                    .unwrap_or_default();
                Error::new(ErrorCode::DotnetHostFailed)
                    .subject(method.to_owned())
                    .detail(if tail.is_empty() {
                        error.to_string()
                    } else {
                        tail
                    })
            }
        }
    }

    pub fn stop(&self) {
        let _ = self.client.notify("exit", Value::Null);
        if let Ok(mut child) = self.child.lock() {
            child.stop(Duration::from_secs(2));
        }
    }
}

impl Drop for DiagnosticsHost {
    fn drop(&mut self) {
        self.stop();
    }
}
