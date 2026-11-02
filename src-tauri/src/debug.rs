//! Debugging (issue #42): the debug sessions of `baku_core::dap` (one per run, owned by a main
//! tab, stopped with it), netcoredbg downloaded on first use like the language servers (tools
//! manager of `lsp.rs`, manifest `tools.json`), launch profiles and the process picker. Debug
//! events go to the UI on `baku://debug`; the program's output on `baku://process`, with the
//! session id as process id (an Output channel of the tab).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use baku_core::dap::launch::{self, LaunchProfile};
use baku_core::dap::processes::{self, ProcessInfo};
use baku_core::dap::{
    self, AdapterCommand, DebugConfig, DebugEvent, DebugRequest, DebugSessions, SourceBreakpoint,
    NETCOREDBG,
};
use baku_core::tools::InstallProgress;
use baku_core::{Error, ErrorCode};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::dotnet_host::DotnetHosts;
use crate::lsp::LanguageServers;

/// Event channel of the debug sessions (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://debug";

#[derive(Default)]
pub struct Debuggers {
    sessions: OnceLock<DebugSessions>,
    /// Cancellation flags of the requests in flight, by id given by the UI.
    requests: Mutex<HashMap<u64, Arc<AtomicBool>>>,
    /// Cancellation flags of the adapter downloads, by tab.
    downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

impl Debuggers {
    fn sessions(&self, app: &AppHandle) -> &DebugSessions {
        self.sessions.get_or_init(|| {
            let (debug, output) = (app.clone(), app.clone());
            DebugSessions::new(
                Arc::new(move |event: DebugEvent| {
                    let _ = debug.emit(EVENT, event);
                }),
                Arc::new(move |event| {
                    let _ = output.emit(crate::process::EVENT, event);
                }),
            )
        })
    }

    /// Stops every session (Baku exits).
    pub fn stop_all(&self) {
        if let Some(sessions) = self.sessions.get() {
            sessions.stop_all();
        }
    }
}

/// Runs blocking work of the debugger off the async runtime.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(internal)?
}

/// netcoredbg, downloaded first if needed (progress in the UI, cancellable by
/// `debug_cancel_start`).
fn adapter(app: &AppHandle, tab_id: &str) -> Result<PathBuf, Error> {
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(NETCOREDBG)?;
    let store = lsp.store(app);
    if let Some(entry) = store.installed(&spec) {
        return Ok(entry);
    }
    let cancel = Arc::new(AtomicBool::new(false));
    let debuggers = app.state::<Debuggers>();
    debuggers
        .downloads
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(tab_id.to_owned(), cancel.clone());
    let emit = |progress: Option<InstallProgress>| {
        let _ = app.emit(
            EVENT,
            DebugEvent::Download {
                tab_id: tab_id.to_owned(),
                progress,
            },
        );
    };
    emit(None);
    // At most one event every 150 ms, and the phase changes.
    let mut last: Option<(Instant, InstallProgress)> = None;
    let result = store.ensure(
        &spec,
        &mut |progress| {
            let due = last
                .as_ref()
                .is_none_or(|(t, p)| t.elapsed().as_millis() >= 150 || p.phase != progress.phase);
            if due {
                emit(Some(progress.clone()));
                last = Some((Instant::now(), progress));
            }
        },
        &cancel,
    );
    debuggers
        .downloads
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(tab_id);
    result
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Starts a debug session for a tab (netcoredbg downloaded on first use); returns its id once
/// the program runs. A `.dll` is started by the `dotnet` Baku found.
#[tauri::command]
pub async fn debug_start(
    app: AppHandle,
    tab_id: String,
    config: DebugConfig,
) -> Result<String, Error> {
    blocking(move || {
        let dotnet = app
            .state::<DotnetHosts>()
            .install()
            .map(|i| i.executable.clone());
        let dll = config.program.to_ascii_lowercase().ends_with(".dll");
        if config.request == DebugRequest::Launch && dll && dotnet.is_none() {
            return Err(Error::new(ErrorCode::DotnetSdkMissing));
        }
        let program = adapter(&app, &tab_id)?;
        let command = AdapterCommand {
            name: NETCOREDBG.into(),
            program,
            args: dap::netcoredbg_args(),
        };
        app.state::<Debuggers>()
            .sessions(&app)
            .start(&tab_id, &command, &config, dotnet.as_deref())
    })
    .await
}

/// Cancels the download of the adapter for a tab.
#[tauri::command]
pub fn debug_cancel_start(state: tauri::State<'_, Debuggers>, tab_id: String) {
    if let Some(flag) = state
        .downloads
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&tab_id)
    {
        flag.store(true, Ordering::SeqCst);
    }
}

/// Stops a session (the program launched ends; an attached one is detached).
#[tauri::command]
pub async fn debug_stop(app: AppHandle, session_id: String) -> Result<(), Error> {
    blocking(move || {
        app.state::<Debuggers>().sessions(&app).stop(&session_id);
        Ok(())
    })
    .await
}

/// Stops the sessions of a closed tab.
#[tauri::command]
pub async fn debug_stop_tab(app: AppHandle, tab_id: String) -> Result<(), Error> {
    blocking(move || {
        app.state::<Debuggers>().sessions(&app).stop_tab(&tab_id);
        Ok(())
    })
    .await
}

/// A DAP request of the UI (`stackTrace`, `variables`, `evaluate`, `continue`…, see
/// `dap::allowed`): its body as it is. `request_id` lets the UI cancel it (`debug_cancel`).
#[tauri::command]
pub async fn debug_request(
    app: AppHandle,
    session_id: String,
    command: String,
    arguments: Value,
    request_id: u64,
) -> Result<Value, Error> {
    if !dap::allowed(&command) {
        return Err(Error::new(ErrorCode::Internal).subject(command));
    }
    blocking(move || {
        let state = app.state::<Debuggers>();
        let session = state.sessions(&app).get(&session_id)?;
        let cancel = Arc::new(AtomicBool::new(false));
        state
            .requests
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(request_id, cancel.clone());
        let result = session.request(&command, arguments, Some(&cancel));
        state
            .requests
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&request_id);
        result
    })
    .await
}

/// Cancels a request in flight (a hover left before its evaluation answered).
#[tauri::command]
pub fn debug_cancel(state: tauri::State<'_, Debuggers>, request_id: u64) {
    if let Some(flag) = state
        .requests
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&request_id)
    {
        flag.store(true, Ordering::SeqCst);
    }
}

/// Replaces the breakpoints of a file (absolute path) in a running session; the adapter's
/// answer (`{ breakpoints: [{ id, verified, line }] }`, in order).
#[tauri::command]
pub async fn debug_set_breakpoints(
    app: AppHandle,
    session_id: String,
    path: String,
    breakpoints: Vec<SourceBreakpoint>,
) -> Result<Value, Error> {
    blocking(move || {
        app.state::<Debuggers>()
            .sessions(&app)
            .get(&session_id)?
            .set_breakpoints(&path, &breakpoints)
    })
    .await
}

/// Launch profiles of a project (absolute path of its project file or folder).
#[tauri::command]
pub async fn debug_launch_profiles(project: String) -> Result<Vec<LaunchProfile>, Error> {
    blocking(move || {
        let path = Path::new(&project);
        let dir = if path.is_dir() {
            path
        } else {
            path.parent().unwrap_or(path)
        };
        launch::launch_profiles(dir)
    })
    .await
}

/// Processes of the machine, for "attach to a process".
#[tauri::command]
pub async fn debug_processes() -> Result<Vec<ProcessInfo>, Error> {
    blocking(processes::list).await
}
