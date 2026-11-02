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
//! - `processes`: processes of the machine, for "attach to a process".
//!
//! The adapter for .NET is netcoredbg (MIT, Samsung), downloaded on first use
//! (`src-tauri/tools.json`, ADR 0003) and started with `--interpreter=vscode`; never vsdbg,
//! licensed only for Microsoft's products (docs/licenses.md).
//!
//! Program output (the adapter's `output` events of category `stdout` / `stderr`) is decoded by
//! the log engine like a task's (`process::OutputDecoder`) and sent as `ProcessEvent`s whose id
//! is the session id: the UI shows it in an Output channel. Everything else goes to the UI as
//! [`DebugEvent`]s (`baku://debug`); the answers of the requests are DAP bodies as they are,
//! with absolute paths (the UI maps them to its locations).

mod client;
pub mod launch;
mod manager;
pub mod processes;
mod session;

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::process::ProcessEvent;
use crate::tools::InstallProgress;
use crate::Error;

pub use client::{DapClient, DapError, DapEvent, PendingRequest};
pub use manager::DebugSessions;
pub use session::{hit_condition_met, launch_arguments, log_message, AdapterCommand, DebugSession};

/// Name of the .NET debug adapter in `tools.json`.
pub const NETCOREDBG: &str = "netcoredbg";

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

/// What to debug, built by the UI from a launch profile or the process picker.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugConfig {
    /// Shown in the UI and the adapter's messages (the profile's name).
    pub name: String,
    #[serde(default)]
    pub request: DebugRequest,
    /// Launch: the program (an `.dll` is started with `dotnet`).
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
    /// Exception filters of the adapter (netcoredbg: `all` = thrown, `user-unhandled`).
    #[serde(default)]
    pub exception_filters: Vec<String>,
}

/// Event sent to the UI (`baku://debug`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum DebugEvent {
    /// The adapter is being downloaded (first use); `progress` absent at the start.
    #[serde(rename_all = "camelCase")]
    Download {
        tab_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        progress: Option<InstallProgress>,
    },
    /// The program runs (launched or attached), configuration done.
    #[serde(rename_all = "camelCase")]
    Started {
        session_id: String,
        tab_id: String,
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
    fn only_known_requests_are_forwarded() {
        assert!(allowed("stackTrace"));
        assert!(allowed("evaluate"));
        assert!(!allowed("launch"));
        assert!(!allowed("disconnect"));
        assert!(!allowed("runInTerminal"));
    }
}
