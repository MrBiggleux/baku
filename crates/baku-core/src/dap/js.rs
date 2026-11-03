//! vscode-js-debug (issue #43, MIT, Microsoft): the debug adapter of Node.js, Chrome and Edge,
//! as its standalone DAP server (`js-debug-dap-v<version>.tar.gz` of its releases, pinned in
//! `src-tauri/tools.json`), run on the system Node.js (ADR 0007).
//!
//! The server listens on a local TCP port (`node dapDebugServer.js 0 127.0.0.1` picks a free
//! one and prints `Debug server listening at 127.0.0.1:<port>`). Each connection is a session:
//! the first one launches (or attaches to) the target, then asks the client to start a **child
//! session** for each process or page it debugs (`startDebugging` reverse request, with a
//! `__pendingTargetId`): a new connection to the same port, the usual start sequence with that
//! configuration. Breakpoints, threads and stack frames belong to the child sessions; the first
//! one only launches. Source maps (TypeScript, Angular, Vite) are resolved by js-debug itself:
//! the breakpoints are set on the `.ts` files, the stack frames come back with them.

use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::{AdapterKind, DebugConfig, DebugRequest, Runtime};
use crate::{Error, ErrorCode};

/// Name of js-debug in `tools.json`.
pub const JS_DEBUG: &str = "js-debug";

/// Line of the server once it listens (stdout).
const LISTENING: &str = "Debug server listening at ";

/// Arguments of Node.js for the server (`entry`: `src/dapDebugServer.js` of the tool): a free
/// port, on the loopback only.
pub fn server_args(entry: &Path) -> Vec<String> {
    vec![
        entry.to_string_lossy().into_owned(),
        "0".into(),
        "127.0.0.1".into(),
    ]
}

/// Address printed by the server once it listens (`Debug server listening at 127.0.0.1:53211`,
/// or `[::1]:53211`).
pub fn listening_address(line: &str) -> Option<SocketAddr> {
    let rest = line.trim().strip_prefix(LISTENING)?;
    if let Ok(address) = rest.parse::<SocketAddr>() {
        return Some(address);
    }
    // `::1:53211`: an IPv6 address without brackets.
    let (host, port) = rest.rsplit_once(':')?;
    let port: u16 = port.parse().ok()?;
    format!("[{host}]:{port}").parse().ok()
}

/// Type of the configuration for js-debug (`pwa-node`, `pwa-chrome`, `pwa-msedge`), also its
/// adapter id in `initialize`.
pub fn adapter_type(kind: AdapterKind) -> &'static str {
    match kind {
        AdapterKind::Chrome => "pwa-chrome",
        AdapterKind::Msedge => "pwa-msedge",
        _ => "pwa-node",
    }
}

/// Files never stepped into: Node's own modules, and the dependencies with "Just My Code".
fn skip_files(config: &DebugConfig) -> Vec<&'static str> {
    let mut skip = vec!["<node_internals>/**"];
    if config.just_my_code {
        skip.push("**/node_modules/**");
    }
    skip
}

fn put(target: &mut Value, name: &str, value: Option<&String>) {
    if let Some(value) = value.filter(|v| !v.is_empty()) {
        target[name] = json!(value);
    }
}

/// Arguments of `launch` / `attach` for js-debug, as VS Code's launch configurations write them:
///
/// - Node launch: the script (`program`) or a runtime (`npm` with `run start`), the Node.js Baku
///   found by default, output read from the process' stdout / stderr (`outputCapture: std`:
///   a dev server writes there, not through `console`), child processes debugged too;
/// - Node attach: the inspector's port (`node --inspect`), or a process id;
/// - browser launch: the browser Baku found, a fresh profile (`userDataDir`), the dev server's
///   `url`, the served folder (`webRoot`) for the source maps; attach: a browser started with
///   `--remote-debugging-port`.
pub fn launch_arguments(config: &DebugConfig, runtime: &Runtime) -> Value {
    let attach = config.request == DebugRequest::Attach;
    // `${workspaceFolder}` of js-debug's defaults: without it, its `outFiles` are dropped and a
    // breakpoint in a `.ts` file never binds before its compiled script runs.
    let workspace = config
        .workspace_folder
        .clone()
        .filter(|w| !w.is_empty())
        .unwrap_or_else(|| config.cwd.clone());
    let mut out = json!({
        "type": adapter_type(config.kind),
        "request": if attach { "attach" } else { "launch" },
        "name": config.name,
        "sourceMaps": true,
        "skipFiles": skip_files(config),
    });
    put(&mut out, "__workspaceFolder", Some(&workspace));
    if config.kind.is_browser() {
        let web_root = config
            .web_root
            .clone()
            .filter(|w| !w.is_empty())
            .unwrap_or_else(|| config.cwd.clone());
        put(&mut out, "webRoot", Some(&web_root));
        put(&mut out, "url", config.url.as_ref());
        if !config.path_mapping.is_empty() {
            out["pathMapping"] = json!(config.path_mapping);
        }
        if attach {
            out["port"] = json!(config.port.unwrap_or(9222));
            out["address"] = json!(config.address.as_deref().unwrap_or("localhost"));
        } else {
            let browser = config
                .runtime_executable
                .clone()
                .filter(|r| !r.is_empty())
                .or_else(|| {
                    runtime
                        .browser
                        .as_ref()
                        .map(|b| b.to_string_lossy().into_owned())
                });
            put(&mut out, "runtimeExecutable", browser.as_ref());
            out["runtimeArgs"] = json!(config.runtime_args);
            // A profile of its own, kept by js-debug between sessions (logins, devtools).
            out["userDataDir"] = json!(true);
            out["cleanUp"] = json!("wholeBrowser");
            out["browserLaunchLocation"] = json!("workspace");
            put(&mut out, "cwd", Some(&config.cwd));
            out["env"] = json!(config.env);
        }
        return out;
    }
    if attach {
        match config.process_id {
            Some(pid) => out["processId"] = json!(pid.to_string()),
            None => {
                out["port"] = json!(config.port.unwrap_or(9229));
                out["address"] = json!(config.address.as_deref().unwrap_or("localhost"));
            }
        }
        out["continueOnAttach"] = json!(true);
        put(&mut out, "cwd", Some(&config.cwd));
        return out;
    }
    let node = runtime
        .node
        .as_ref()
        .map(|n| n.to_string_lossy().into_owned());
    let executable = config
        .runtime_executable
        .clone()
        .filter(|r| !r.is_empty())
        .or(node);
    put(&mut out, "program", Some(&config.program));
    put(&mut out, "runtimeExecutable", executable.as_ref());
    put(&mut out, "cwd", Some(&config.cwd));
    out["runtimeArgs"] = json!(config.runtime_args);
    out["args"] = json!(config.args);
    out["env"] = json!(config.env);
    out["stopOnEntry"] = json!(config.stop_at_entry);
    out["console"] = json!("internalConsole");
    out["outputCapture"] = json!("std");
    out["autoAttachChildProcesses"] = json!(true);
    // No `resolveSourceMapLocations`: its globs skip the folders whose name starts with a dot
    // (a workspace under `~/.local/…`); the dependencies are left out by `skipFiles`.
    out
}

/// Host and port of an `http(s)://host:port/…` address (the scheme's port when absent).
pub fn url_address(url: &str) -> Option<(String, u16)> {
    let (scheme, rest) = url.split_once("://")?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let authority = authority.rsplit('@').next()?;
    let default = match scheme.to_ascii_lowercase().as_str() {
        "http" | "ws" => 80,
        "https" | "wss" => 443,
        _ => return None,
    };
    if let Some(rest) = authority.strip_prefix('[') {
        let (host, after) = rest.split_once(']')?;
        let port = match after.strip_prefix(':') {
            Some(port) => port.parse().ok()?,
            None => default,
        };
        return Some((host.to_owned(), port));
    }
    match authority.rsplit_once(':') {
        Some((host, port)) => Some((host.to_owned(), port.parse().ok()?)),
        None if !authority.is_empty() => Some((authority.to_owned(), default)),
        None => None,
    }
}

/// Waits until the server of `url` accepts connections (a dev server starting along with the
/// browser in a compound session), at most `timeout`; `cancel` ends the wait (`cancelled`).
/// `timeout` (subject: the url) when it never answers.
pub fn wait_for_server(url: &str, timeout: Duration, cancel: &AtomicBool) -> Result<(), Error> {
    let Some((host, port)) = url_address(url) else {
        return Ok(());
    };
    let deadline = Instant::now() + timeout;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(Error::new(ErrorCode::Cancelled).subject(url));
        }
        let addresses: Vec<SocketAddr> = (host.as_str(), port)
            .to_socket_addrs()
            .map(|a| a.collect())
            .unwrap_or_default();
        if addresses
            .iter()
            .any(|a| TcpStream::connect_timeout(a, Duration::from_millis(300)).is_ok())
        {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(Error::new(ErrorCode::Timeout).subject(url));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::path::PathBuf;

    #[test]
    fn reads_the_address_of_the_server() {
        assert_eq!(
            listening_address("Debug server listening at 127.0.0.1:53211\n"),
            Some("127.0.0.1:53211".parse().unwrap())
        );
        assert_eq!(
            listening_address("Debug server listening at ::1:4711"),
            Some("[::1]:4711".parse().unwrap())
        );
        assert_eq!(listening_address("Something else"), None);
        assert_eq!(
            server_args(Path::new("/t/js-debug/src/dapDebugServer.js")),
            ["/t/js-debug/src/dapDebugServer.js", "0", "127.0.0.1"]
        );
    }

    fn runtime() -> Runtime {
        Runtime {
            node: Some(PathBuf::from("/usr/bin/node")),
            browser: Some(PathBuf::from("/usr/bin/google-chrome")),
            ..Default::default()
        }
    }

    #[test]
    fn node_launch_of_a_script_and_of_an_npm_script() {
        let config = DebugConfig {
            name: "server".into(),
            kind: AdapterKind::Node,
            program: "/w/server.js".into(),
            args: vec!["--port".into(), "3000".into()],
            cwd: "/w".into(),
            just_my_code: true,
            ..Default::default()
        };
        let launch = launch_arguments(&config, &runtime());
        assert_eq!(launch["type"], "pwa-node");
        assert_eq!(launch["request"], "launch");
        assert_eq!(launch["program"], "/w/server.js");
        assert_eq!(launch["runtimeExecutable"], "/usr/bin/node");
        assert_eq!(launch["args"], json!(["--port", "3000"]));
        assert_eq!(launch["outputCapture"], "std");
        assert_eq!(launch["__workspaceFolder"], "/w");
        assert_eq!(launch["console"], "internalConsole");
        assert_eq!(
            launch["skipFiles"],
            json!(["<node_internals>/**", "**/node_modules/**"])
        );
        let npm = DebugConfig {
            program: String::new(),
            runtime_executable: Some("npm".into()),
            runtime_args: vec!["run".into(), "start".into()],
            just_my_code: false,
            ..config
        };
        let launch = launch_arguments(&npm, &runtime());
        assert!(launch.get("program").is_none());
        assert_eq!(launch["runtimeExecutable"], "npm");
        assert_eq!(launch["runtimeArgs"], json!(["run", "start"]));
        assert_eq!(launch["skipFiles"], json!(["<node_internals>/**"]));
    }

    #[test]
    fn node_attach_by_port_or_process() {
        let config = DebugConfig {
            name: "attach".into(),
            kind: AdapterKind::Node,
            request: DebugRequest::Attach,
            port: Some(9230),
            ..Default::default()
        };
        let attach = launch_arguments(&config, &runtime());
        assert_eq!(attach["request"], "attach");
        assert_eq!(attach["port"], 9230);
        assert_eq!(attach["address"], "localhost");
        let by_pid = DebugConfig {
            process_id: Some(4242),
            ..config
        };
        let attach = launch_arguments(&by_pid, &runtime());
        assert_eq!(attach["processId"], "4242");
        assert!(attach.get("port").is_none());
    }

    #[test]
    fn browser_launch_and_attach() {
        let config = DebugConfig {
            name: "Chrome".into(),
            kind: AdapterKind::Chrome,
            url: Some("http://localhost:4200".into()),
            web_root: Some("/w/web".into()),
            cwd: "/w".into(),
            ..Default::default()
        };
        let launch = launch_arguments(&config, &runtime());
        assert_eq!(launch["type"], "pwa-chrome");
        assert_eq!(launch["url"], "http://localhost:4200");
        assert_eq!(launch["webRoot"], "/w/web");
        assert_eq!(launch["runtimeExecutable"], "/usr/bin/google-chrome");
        assert_eq!(launch["userDataDir"], true);
        assert!(launch.get("pathMapping").is_none());
        // Karma's page (issue #48): its served folders mapped to the workspace.
        let karma = DebugConfig {
            path_mapping: [("/base/".to_owned(), "/w/web/".to_owned())].into(),
            ..config.clone()
        };
        let launch = launch_arguments(&karma, &runtime());
        assert_eq!(launch["pathMapping"]["/base/"], "/w/web/");
        // The browser of the configuration wins; the web root defaults to the cwd.
        let edge = DebugConfig {
            kind: AdapterKind::Msedge,
            runtime_executable: Some("/opt/edge/msedge".into()),
            web_root: None,
            ..config.clone()
        };
        let launch = launch_arguments(&edge, &runtime());
        assert_eq!(launch["type"], "pwa-msedge");
        assert_eq!(launch["runtimeExecutable"], "/opt/edge/msedge");
        assert_eq!(launch["webRoot"], "/w");
        let attach = DebugConfig {
            request: DebugRequest::Attach,
            ..config
        };
        let attach = launch_arguments(&attach, &runtime());
        assert_eq!(attach["port"], 9222);
        assert!(attach.get("runtimeExecutable").is_none());
    }

    #[test]
    fn addresses_of_urls() {
        assert_eq!(
            url_address("http://localhost:4200/orders?x=1"),
            Some(("localhost".into(), 4200))
        );
        assert_eq!(
            url_address("https://example.test"),
            Some(("example.test".into(), 443))
        );
        assert_eq!(
            url_address("http://[::1]:5173/"),
            Some(("::1".into(), 5173))
        );
        assert_eq!(url_address("file:///w/index.html"), None);
        assert_eq!(url_address("localhost:4200"), None);
    }

    #[test]
    fn waits_for_a_server_until_it_listens() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://127.0.0.1:{}/",
            listener.local_addr().unwrap().port()
        );
        let cancel = AtomicBool::new(false);
        assert!(wait_for_server(&url, Duration::from_secs(2), &cancel).is_ok());
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let url = format!("http://127.0.0.1:{port}/");
        let error = wait_for_server(&url, Duration::from_millis(300), &cancel).unwrap_err();
        assert_eq!(error.code, ErrorCode::Timeout);
        cancel.store(true, Ordering::SeqCst);
        let error = wait_for_server(&url, Duration::from_secs(5), &cancel).unwrap_err();
        assert_eq!(error.code, ErrorCode::Cancelled);
    }
}
