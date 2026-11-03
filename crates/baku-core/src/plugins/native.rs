//! Native side of a plugin (ADR 0010): a program of the plugin folder, or a runtime it is allowed
//! to start (`dotnet`, `node`) with a script of its folder, speaking JSON-RPC over stdio with
//! `Content-Length` framing, as the workspace host and the language servers (`dotnet::rpc`).
//! Started on the first request, in its own process group, and stopped with its process tree
//! when the plugin is disabled or Baku exits.

use std::collections::{BTreeMap, VecDeque};
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;

use super::registry::ActivePlugin;
use crate::dotnet::rpc::{Handler, Incoming, RpcClient, RpcError};
use crate::{Error, ErrorCode};

const STDERR_LINES: usize = 40;

pub struct NativeSide {
    plugin: String,
    child: Mutex<Child>,
    client: RpcClient,
    pid: u32,
    done: Arc<AtomicBool>,
    stderr: Arc<Mutex<VecDeque<String>>>,
}

fn failed(plugin: &str, detail: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::PluginFailed)
        .subject(plugin)
        .detail(detail)
}

impl NativeSide {
    /// Starts the native side declared by the plugin's manifest in `cwd` (the workspace root,
    /// or the plugin folder). Its notifications go to `on_notification`; its requests to Baku
    /// are answered "method not found" (the API is the worker's).
    pub fn start(
        plugin: &ActivePlugin,
        cwd: &Path,
        on_notification: impl Fn(String, Value) + Send + Sync + 'static,
    ) -> Result<Self, Error> {
        let id = plugin.manifest.id.clone();
        let native = plugin
            .manifest
            .native
            .as_ref()
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(format!("{id}: native")))?;
        let program = if native.command.contains('/') {
            plugin.dir.join(&native.command)
        } else {
            plugin
                .permissions
                .check_program(&native.command, &plugin.settings)?;
            crate::process::resolve_program(&native.command)
        };
        let dir = plugin.dir.display().to_string();
        let args: Vec<String> = native
            .args
            .iter()
            .map(|a| a.replace("${pluginDir}", &dir))
            .collect();
        let mut command = Command::new(&program);
        command
            .args(&args)
            .current_dir(cwd)
            .envs(BTreeMap::from([("BAKU_PLUGIN_ID", id.as_str())]))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        crate::process::new_process_group(&mut command);
        let mut child = command.spawn().map_err(|e| failed(&id, e))?;
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            let _ = child.kill();
            return Err(failed(&id, "pipes unavailable"));
        };
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let lines = tail.clone();
        let _ = std::thread::Builder::new()
            .name("plugin-native-stderr".into())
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
        let handler: Handler = Arc::new(move |incoming| match incoming {
            Incoming::Notification { method, params } => {
                on_notification(method, params);
                None
            }
            Incoming::Request { .. } => None,
        });
        let pid = child.id();
        Ok(Self {
            plugin: id,
            client: RpcClient::with_handler(
                Box::new(stdin),
                Box::new(stdout),
                "plugin-native-rpc",
                Some(handler),
            ),
            child: Mutex::new(child),
            pid,
            done: Arc::new(AtomicBool::new(false)),
            stderr: tail,
        })
    }

    pub fn is_running(&self) -> bool {
        !self.client.is_closed()
            && self
                .child
                .lock()
                .map(|mut c| matches!(c.try_wait(), Ok(None)))
                .unwrap_or(false)
    }

    fn error(&self, error: RpcError) -> Error {
        match error {
            RpcError::Cancelled => Error::new(ErrorCode::Cancelled).subject(&self.plugin),
            RpcError::Timeout => Error::new(ErrorCode::Timeout).subject(&self.plugin),
            RpcError::Remote { message, .. } => failed(&self.plugin, message),
            other => {
                let tail = self
                    .stderr
                    .lock()
                    .map(|l| l.iter().cloned().collect::<Vec<_>>().join("\n"))
                    .unwrap_or_default();
                failed(
                    &self.plugin,
                    if tail.is_empty() {
                        other.to_string()
                    } else {
                        format!("{other}: {tail}")
                    },
                )
            }
        }
    }

    pub fn request(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
        cancel: Option<&AtomicBool>,
    ) -> Result<Value, Error> {
        self.client
            .request_with(method, params, timeout, cancel)
            .map_err(|e| self.error(e))
    }

    pub fn notify(&self, method: &str, params: Value) -> Result<(), Error> {
        self.client
            .notify(method, params)
            .map_err(|e| self.error(e))
    }

    /// Stops the process and its children (process group on Unix, `taskkill /T` on Windows).
    pub fn stop(&self) {
        if !self.done.swap(true, Ordering::SeqCst) {
            crate::process::kill_tree(self.pid, Arc::new(AtomicBool::new(false)));
            if let Ok(mut child) = self.child.lock() {
                let _ = child.wait();
            }
        }
    }
}

impl Drop for NativeSide {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use crate::plugins::manifest::Manifest;
    use crate::plugins::permissions::Permissions;
    use crate::plugins::registry::PluginSource;
    use serde_json::json;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn talks_json_rpc_and_is_killed_with_its_children() {
        let temp = tempfile::tempdir().unwrap();
        // A tiny JSON-RPC server in sh: answers the first request, notifies, then waits; it
        // also starts a child that would outlive it without a kill of the group.
        let script = temp.path().join("bin/server");
        std::fs::create_dir_all(script.parent().unwrap()).unwrap();
        std::fs::write(
            &script,
            r#"#!/bin/sh
sleep 600 &
echo $! > "$1/child.pid"
reply='{"jsonrpc":"2.0","id":1,"result":{"pong":true}}'
note='{"jsonrpc":"2.0","method":"hello/progress","params":{"done":1}}'
printf 'Content-Length: %d\r\n\r\n%s' ${#note} "$note"
printf 'Content-Length: %d\r\n\r\n%s' ${#reply} "$reply"
sleep 600
"#,
        )
        .unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut manifest: Value = crate::plugins::registry::tests::hello("acme.native", &[]);
        manifest["native"] = json!({ "command": "bin/server", "args": ["${pluginDir}"] });
        let manifest = Manifest::parse(&manifest.to_string(), "0.1.0").unwrap();
        let plugin = ActivePlugin {
            manifest,
            dir: temp.path().to_owned(),
            source: PluginSource::User,
            permissions: Permissions::default(),
            settings: Default::default(),
        };
        let (tx, rx) = std::sync::mpsc::channel();
        let tx = Mutex::new(tx);
        let native = NativeSide::start(&plugin, temp.path(), move |method, params| {
            let _ = tx.lock().unwrap().send((method, params));
        })
        .unwrap();
        let answer = native
            .request("ping", json!({}), Duration::from_secs(10), None)
            .unwrap();
        assert_eq!(answer, json!({ "pong": true }));
        let (method, params) = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            (method.as_str(), params),
            ("hello/progress", json!({ "done": 1 }))
        );
        assert!(native.is_running());
        let child: i32 = std::fs::read_to_string(temp.path().join("child.pid"))
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        native.stop();
        assert!(!native.is_running());
        // The grandchild is gone too (kill tree).
        // Gone, or a zombie waiting for its new parent to reap it.
        let alive = || {
            std::fs::read_to_string(format!("/proc/{child}/stat"))
                .ok()
                .and_then(|s| s.rsplit(") ").next().map(|r| !r.starts_with('Z')))
                .unwrap_or(false)
        };
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while alive() && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(!alive());
    }
}
