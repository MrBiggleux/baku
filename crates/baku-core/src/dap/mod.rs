//! Debugging through the Debug Adapter Protocol (issue #42, specification §6b): a session per run
//! (one debug adapter process, owned by a main tab and stopped with it), its events sent to the
//! UI.
//!
//! - `client`: DAP messages over the adapter's stdio (requests, responses, events, cancellation);
//! - `session`: a running session: start (`initialize` → `launch` / `attach` → breakpoints and
//!   exception filters → `configurationDone`), the event pump (stopped, continued, output,
//!   breakpoint, thread, exited, terminated), hit counts and logpoints done by Baku when the
//!   adapter cannot (netcoredbg 3.2), stop (`disconnect`, then the adapter's process tree);
//! - `manager`: the sessions of every tab;
//! - `launch`: launch profiles of a project (`Properties/launchSettings.json`);
//! - `configurations`: the launch configurations of a workspace (`.baku/launch.json`), compound
//!   ones included (issue #43);
//! - `js`: vscode-js-debug, the adapter of Node.js and of the browsers (issue #43);
//! - `probe`: probe-rs, the adapter of sketches on Cortex-M / RISC-V boards (E-M4, ADR 0019);
//! - `processes`: processes of the machine, for "attach to a process".
//!
//! The adapter for .NET is netcoredbg (MIT, Samsung), downloaded on first use
//! (`src-tauri/tools.json`, ADR 0003) and started with `--interpreter=vscode`; never vsdbg,
//! licensed only for Microsoft's products (docs/licenses.md). Node.js, Chrome and Edge are
//! debugged by vscode-js-debug's standalone DAP server (MIT, Microsoft), downloaded the same
//! way and run on the system Node.js (ADR 0007): a TCP server where each session is a
//! connection, the first one spawning child sessions (`startDebugging`) for the processes and
//! pages it debugs. Sketches are debugged through a probe by probe-rs's DAP server (MIT OR
//! Apache-2.0, downloaded the same way), on stdio as netcoredbg: the session writes the ELF to
//! the board first (docs/spikes/probe-rs.md).
//!
//! Program output (the adapter's `output` events of category `stdout` / `stderr`) is decoded by
//! the log engine like a task's (`process::OutputDecoder`) and sent as `ProcessEvent`s whose id
//! is the session id: the UI shows it in an Output channel. Everything else goes to the UI as
//! [`DebugEvent`]s (`baku://debug`); the answers of the requests are DAP bodies as they are,
//! with absolute paths (the UI maps them to its locations).

mod client;
pub mod configurations;
pub mod js;
pub mod launch;
mod manager;
pub mod probe;
pub mod processes;
mod session;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::process::ProcessEvent;
use crate::tools::InstallProgress;
use crate::Error;

pub use client::{DapClient, DapError, DapEvent, PendingRequest, ReverseHandler};
pub use manager::DebugSessions;
pub use session::{
    hit_condition_met, launch_arguments, log_message, AdapterCommand, DebugSession, Transport,
};

/// Name of the .NET debug adapter in `tools.json`.
pub const NETCOREDBG: &str = "netcoredbg";

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

/// A new session id (`d<n>`): the child sessions of js-debug get theirs from the engine, the
/// sessions the UI starts bring their own.
pub fn next_session_id() -> String {
    format!("d{}", NEXT_ID.fetch_add(1, Ordering::Relaxed))
}

/// Which debug adapter a session needs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AdapterKind {
    /// .NET (netcoredbg).
    #[default]
    Dotnet,
    /// Node.js (js-debug `pwa-node`).
    Node,
    /// Google Chrome or Chromium (js-debug `pwa-chrome`).
    Chrome,
    /// Microsoft Edge (js-debug `pwa-msedge`).
    Msedge,
    /// A sketch on a board, through a probe (probe-rs `probe-rs-debug`, E-M4).
    Arduino,
}

impl AdapterKind {
    /// Debugged by vscode-js-debug.
    pub fn is_js(self) -> bool {
        matches!(
            self,
            AdapterKind::Node | AdapterKind::Chrome | AdapterKind::Msedge
        )
    }

    /// A browser launched or attached by js-debug.
    pub fn is_browser(self) -> bool {
        matches!(self, AdapterKind::Chrome | AdapterKind::Msedge)
    }
}

/// Programs a session needs besides its adapter, found by the caller on the machine.
#[derive(Debug, Clone, Default)]
pub struct Runtime {
    /// `dotnet`, to start an `.dll`.
    pub dotnet: Option<PathBuf>,
    /// Node.js, the default runtime of a `pwa-node` launch.
    pub node: Option<PathBuf>,
    /// Chrome or Edge, for a browser launch.
    pub browser: Option<PathBuf>,
    /// Symbols Baku generated for assemblies (ADR 0015): .NET sessions translate the paths of
    /// their sources.
    pub symbols: Vec<crate::symbols::SymbolSet>,
}

/// Arguments of netcoredbg: speak DAP on stdio.
pub fn netcoredbg_args() -> Vec<String> {
    vec!["--interpreter=vscode".into()]
}

/// Requests the UI may send to a session as they are (the others go through dedicated calls:
/// start, stop, `setBreakpoints`).
pub fn allowed(command: &str) -> bool {
    matches!(
        command,
        "continue"
            | "next"
            | "stepIn"
            | "stepOut"
            | "pause"
            | "threads"
            | "stackTrace"
            | "scopes"
            | "variables"
            | "evaluate"
            | "setVariable"
            | "setExpression"
            | "exceptionInfo"
            | "setFunctionBreakpoints"
            | "setExceptionBreakpoints"
            // Set next statement (issue #73), when the adapter supports it.
            | "gotoTargets"
            | "goto"
    )
}

/// Launch or attach.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DebugRequest {
    #[default]
    Launch,
    Attach,
}

/// A line breakpoint, as the UI keeps it. `hit_condition` (`5`, `>= 5`, `% 5`) and
/// `log_message` (`total = {total}`) are done by Baku when the adapter cannot.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceBreakpoint {
    /// 1-based.
    pub line: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hit_condition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub log_message: Option<String>,
}

/// The breakpoints of one file (absolute path).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceBreakpoints {
    pub path: String,
    pub breakpoints: Vec<SourceBreakpoint>,
}

/// A function breakpoint (`Namespace.Class.Method`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionBreakpoint {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
}

fn yes() -> bool {
    true
}

/// An exception filter with a condition (DAP `ExceptionFilterOptions`, issue #73). netcoredbg
/// reads the condition as exception types (`System.InvalidOperationException,
/// System.FormatException`; `!` first: every type but these), js-debug as a JavaScript
/// expression (`error.name == "MyError"`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExceptionFilterOption {
    pub filter_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
}

/// What to debug, built by the UI from a launch profile, a launch configuration of
/// `.baku/launch.json` or the process picker.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugConfig {
    /// Shown in the UI and the adapter's messages (the profile's name).
    pub name: String,
    /// The adapter (`dotnet` when absent).
    #[serde(rename = "type", default)]
    pub kind: AdapterKind,
    #[serde(default)]
    pub request: DebugRequest,
    /// Launch: the program (.NET: an `.dll` is started with `dotnet`; Node: the script, absent
    /// for an npm script).
    #[serde(default)]
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Launch: working directory of the program.
    #[serde(default)]
    pub cwd: String,
    /// Launch: added to Baku's environment.
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Attach: the process.
    #[serde(default)]
    pub process_id: Option<u32>,
    #[serde(default)]
    pub stop_at_entry: bool,
    /// Only the user's code (no stepping into the framework, user-unhandled exceptions).
    #[serde(default = "yes")]
    pub just_my_code: bool,
    #[serde(default)]
    pub breakpoints: Vec<SourceBreakpoints>,
    #[serde(default)]
    pub function_breakpoints: Vec<FunctionBreakpoint>,
    /// Exception filters of the adapter (netcoredbg: `all` = thrown, `user-unhandled`;
    /// js-debug: `all`, `uncaught`).
    #[serde(default)]
    pub exception_filters: Vec<String>,
    /// Filters with a condition (exception types for netcoredbg), sent as `filterOptions` when
    /// the adapter supports them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exception_filter_options: Vec<ExceptionFilterOption>,
    /// Node: the program that runs the script (`npm` for an npm script; the Node.js Baku found
    /// when absent). Browser: the browser (the one Baku found when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_executable: Option<String>,
    /// Node: arguments of the runtime (`run start` for npm); browser: of the browser.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub runtime_args: Vec<String>,
    /// Browser: the page to open (the dev server's `http://localhost:4200`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Browser: the folder the server serves, for the source maps (the cwd when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web_root: Option<String>,
    /// Browser: served paths and the folders they come from (`/base/` → the workspace, for
    /// the page Karma serves: issue #48); js-debug's `pathMapping`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub path_mapping: BTreeMap<String, String>,
    /// Attach (Node, browser): the inspector's port (9229, 9222).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    /// Attach (Node, browser): the inspector's host (`localhost` when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    /// js-debug: the workspace's root (its `${workspaceFolder}`: where the compiled scripts and
    /// their source maps are looked for); the cwd when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_folder: Option<String>,
    /// Browser launch: wait until the `url`'s server accepts connections (a dev server started
    /// with it in a compound session) before opening the browser.
    #[serde(default)]
    pub wait_for_server: bool,
    /// Arduino: the sketch folder and its board; with no `program`, the engine reads the ELF
    /// and the chip from `arduino-cli debug --info` (the sketch compiled for that board first).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sketch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fqbn: Option<String>,
    /// Arduino: the probe-rs name of the chip (`RP2040`, `R7FA4M1AB`); found from the board
    /// when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chip: Option<String>,
    /// Arduino: the probe, `VID:PID` or `VID:PID:serial` (the only one connected when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub probe: Option<String>,
    /// Arduino: the probe's speed in kHz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<u32>,
    /// Arduino: hold the reset line while the probe connects (a sketch that sleeps or turns
    /// the debug pins off).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub connect_under_reset: bool,
    /// Arduino: the board's SVD file (peripheral registers).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub svd_file: Option<String>,
}

/// Event sent to the UI (`baku://debug`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum DebugEvent {
    /// The adapter is being downloaded (first use); `progress` absent at the start.
    #[serde(rename_all = "camelCase")]
    Download {
        tab_id: String,
        session_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        progress: Option<InstallProgress>,
    },
    /// The program runs (launched or attached), configuration done. A child session of
    /// js-debug (a Node process, a page) starts the same way, with its parent.
    #[serde(rename_all = "camelCase")]
    Started {
        session_id: String,
        tab_id: String,
        /// The session that spawned this one (`startDebugging`); absent for those of the UI.
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_id: Option<String>,
        /// Shown in the call stack (a profile, `server.js [4242]`, a page's title).
        name: String,
        #[serde(rename = "type")]
        kind: AdapterKind,
        /// Capabilities of the adapter (`supportsSetVariable`, `exceptionBreakpointFilters`…).
        capabilities: Value,
    },
    /// Paused: `reason` is `breakpoint`, `step`, `exception`, `pause`, `entry`…
    #[serde(rename_all = "camelCase")]
    Stopped {
        session_id: String,
        tab_id: String,
        reason: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        thread_id: Option<i64>,
        all_threads_stopped: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        text: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Continued {
        session_id: String,
        tab_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        thread_id: Option<i64>,
        all_threads_continued: bool,
    },
    /// Debug console output: the adapter's messages (`console`, `important`) and the logpoints.
    #[serde(rename_all = "camelCase")]
    Output {
        session_id: String,
        tab_id: String,
        category: String,
        output: String,
    },
    /// A breakpoint changed (verified once its module loads, moved to a line with code).
    #[serde(rename_all = "camelCase")]
    Breakpoint {
        session_id: String,
        tab_id: String,
        reason: String,
        breakpoint: Value,
    },
    #[serde(rename_all = "camelCase")]
    Thread {
        session_id: String,
        tab_id: String,
        reason: String,
        thread_id: i64,
    },
    /// The process of the program (DAP `process` event): its id, for the profiler to follow a
    /// program being debugged.
    #[serde(rename_all = "camelCase")]
    Process {
        session_id: String,
        tab_id: String,
        pid: u32,
    },
    /// The session is over: the program exited (`exit_code`), was stopped, or the adapter failed
    /// (`error`).
    #[serde(rename_all = "camelCase")]
    Ended {
        session_id: String,
        tab_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        exit_code: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<Error>,
    },
}

/// Receives the debug events (the Tauri layer emits them).
pub type DebugSink = Arc<dyn Fn(DebugEvent) + Send + Sync>;
/// Receives the program output, as process events (`baku://process`, id: the session id).
pub type OutputSink = Arc<dyn Fn(ProcessEvent) + Send + Sync>;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serialises_events_for_the_ui() {
        let event = DebugEvent::Stopped {
            session_id: "d1".into(),
            tab_id: "t1".into(),
            reason: "breakpoint".into(),
            thread_id: Some(42),
            all_threads_stopped: true,
            description: None,
            text: None,
        };
        assert_eq!(
            serde_json::to_value(event).unwrap(),
            json!({
                "kind": "stopped", "sessionId": "d1", "tabId": "t1", "reason": "breakpoint",
                "threadId": 42, "allThreadsStopped": true,
            })
        );
    }

    #[test]
    fn reads_a_config_of_the_ui() {
        let config: DebugConfig = serde_json::from_value(json!({
            "name": "https",
            "program": "/w/bin/Debug/net8.0/Api.dll",
            "env": { "ASPNETCORE_ENVIRONMENT": "Development" },
            "breakpoints": [{ "path": "/w/A.cs", "breakpoints": [{ "line": 3, "hitCondition": "2" }] }],
            "exceptionFilters": ["user-unhandled"],
        }))
        .unwrap();
        assert_eq!(config.request, DebugRequest::Launch);
        assert!(config.just_my_code);
        assert_eq!(
            config.breakpoints[0].breakpoints[0]
                .hit_condition
                .as_deref(),
            Some("2")
        );
        let attach: DebugConfig =
            serde_json::from_value(json!({ "name": "x", "request": "attach", "processId": 7 }))
                .unwrap();
        assert_eq!(attach.request, DebugRequest::Attach);
        assert_eq!(attach.process_id, Some(7));
    }

    #[test]
    fn child_sessions_and_js_configs_for_the_ui() {
        let event = DebugEvent::Started {
            session_id: "d7".into(),
            tab_id: "t1".into(),
            parent_id: Some("t1:1".into()),
            name: "app.js [42]".into(),
            kind: AdapterKind::Node,
            capabilities: json!({}),
        };
        assert_eq!(
            serde_json::to_value(event).unwrap(),
            json!({ "kind": "started", "sessionId": "d7", "tabId": "t1", "parentId": "t1:1",
                "name": "app.js [42]", "type": "node", "capabilities": {} })
        );
        let config: DebugConfig = serde_json::from_value(json!({
            "name": "Chrome", "type": "msedge", "url": "http://localhost:4200",
            "webRoot": "/w/web", "waitForServer": true,
        }))
        .unwrap();
        assert_eq!(config.kind, AdapterKind::Msedge);
        assert!(config.kind.is_browser() && config.kind.is_js());
        assert!(config.wait_for_server);
        assert_eq!(config.web_root.as_deref(), Some("/w/web"));
        assert!(!AdapterKind::Dotnet.is_js());
        assert!(!AdapterKind::Arduino.is_js() && !AdapterKind::Arduino.is_browser());
        let sketch: DebugConfig = serde_json::from_value(json!({
            "name": "Blink", "type": "arduino", "sketch": "/w/Blink",
            "fqbn": "arduino:renesas_uno:minima", "connectUnderReset": true,
        }))
        .unwrap();
        assert_eq!(sketch.kind, AdapterKind::Arduino);
        assert_eq!(sketch.fqbn.as_deref(), Some("arduino:renesas_uno:minima"));
        assert!(sketch.connect_under_reset);
    }

    #[test]
    fn only_known_requests_are_forwarded() {
        assert!(allowed("stackTrace"));
        assert!(allowed("evaluate"));
        assert!(!allowed("launch"));
        assert!(!allowed("disconnect"));
        assert!(!allowed("runInTerminal"));
    }
}
