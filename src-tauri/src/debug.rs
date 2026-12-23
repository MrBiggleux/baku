//! Debugging (issues #42, #43): the debug sessions of `baku_core::dap` (owned by a main tab,
//! stopped with it; several at once for a compound session), their adapters downloaded on first
//! use like the language servers (tools manager of `lsp.rs`, manifest `tools.json`): netcoredbg
//! for .NET, vscode-js-debug for Node.js and the browsers (run on the system Node.js, ADR 0007).
//! Also the launch profiles, the launch configurations (`.baku/launch.json`), the browsers of
//! the machine and the process picker. Debug events go to the UI on `baku://debug`; the
//! program's output on `baku://process`, with the session id as process id (an Output channel
//! of the tab).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use baku_core::arduino::debug as arduino_debug;
use baku_core::browsers::{self, BrowserInfo};
use baku_core::dap::configurations::{self, LaunchFile};
use baku_core::dap::js::{self, JS_DEBUG};
use baku_core::dap::launch::{self, LaunchProfile};
use baku_core::dap::processes::{self, ProcessInfo};
use baku_core::dap::{
    self, probe, AdapterCommand, AdapterKind, DebugConfig, DebugEvent, DebugRequest, DebugSessions,
    Runtime, SourceBreakpoint, Transport, NETCOREDBG,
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
    /// Cancellation flag of the starts of each tab (downloads, wait for a dev server): one for
    /// all the sessions a tab is starting (a compound one), replaced once cancelled.
    starts: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

/// Longest wait for the dev server of a browser session (`ng serve` compiles first).
const SERVER_WAIT: Duration = Duration::from_secs(180);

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

    /// Cancellation flag of the starts of a tab.
    fn start_flag(&self, tab_id: &str) -> Arc<AtomicBool> {
        self.starts
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(tab_id.to_owned())
            .or_default()
            .clone()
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

/// A debug adapter (`netcoredbg`, `js-debug`), downloaded first if needed (progress in the UI,
/// cancellable by `debug_cancel_start`).
fn tool(
    app: &AppHandle,
    tab_id: &str,
    session_id: &str,
    name: &str,
    cancel: &AtomicBool,
) -> Result<PathBuf, Error> {
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(name)?;
    let store = lsp.store(app);
    if let Some(entry) = store.installed(&spec) {
        return Ok(entry);
    }
    let emit = |progress: Option<InstallProgress>| {
        let _ = app.emit(
            EVENT,
            DebugEvent::Download {
                tab_id: tab_id.to_owned(),
                session_id: session_id.to_owned(),
                progress,
            },
        );
    };
    emit(None);
    // At most one event every 150 ms, and the phase changes.
    let mut last: Option<(Instant, InstallProgress)> = None;
    store.ensure(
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
        cancel,
    )
}

/// `PATH` with the folder of Node.js first: js-debug starts `npm`, which starts `node`, and an
/// app opened from the Finder or a desktop menu does not get the `PATH` of the user's shell.
fn path_with(folder: Option<&Path>) -> Option<(String, String)> {
    let folder = folder?;
    let mut paths = vec![folder.to_path_buf()];
    paths.extend(std::env::split_paths(
        &std::env::var_os("PATH").unwrap_or_default(),
    ));
    let joined = std::env::join_paths(paths).ok()?;
    Some(("PATH".into(), joined.to_string_lossy().into_owned()))
}

/// A sketch's session (E-M4): probe-rs, and with no `program` the ELF of the sketch's last
/// build and its board's chip from `arduino-cli debug --info` (the UI compiled it for that
/// board just before). A chip of the configuration is used as it is; otherwise the first
/// candidate probe-rs knows.
fn sketch_session(
    app: &AppHandle,
    tab_id: &str,
    session_id: &str,
    config: &mut DebugConfig,
    cancel: &AtomicBool,
) -> Result<AdapterCommand, Error> {
    let probe_rs = tool(app, tab_id, session_id, probe::PROBE_RS, cancel)?;
    let fqbn = config.fqbn.clone().unwrap_or_default();
    let mut candidates = Vec::new();
    if config.program.is_empty() {
        let sketch = config.sketch.clone().unwrap_or_default();
        if sketch.is_empty() || fqbn.is_empty() {
            return Err(Error::new(ErrorCode::ArduinoBoardMissing).subject(&config.name));
        }
        let cli = crate::arduino::cli_of(app, &app.state::<crate::arduino::Boards>())?;
        let info = cli.debug_info(Path::new(&sketch), &fqbn)?;
        config.program = info.executable;
        if config.svd_file.is_none() {
            config.svd_file = info.svd_file;
        }
        if config.cwd.is_empty() {
            config.cwd = sketch;
        }
        candidates = info.chips;
    }
    let given = config.chip.as_deref().is_some_and(|c| !c.trim().is_empty());
    if !given {
        if candidates.is_empty() {
            candidates.extend(arduino_debug::board_chip(&fqbn).map(str::to_owned));
        }
        config.chip = Some(
            arduino_debug::known_chip(&probe_rs, &candidates).ok_or_else(|| {
                Error::new(ErrorCode::ChipUnknown)
                    .subject(if fqbn.is_empty() { &config.name } else { &fqbn })
                    .detail(candidates.join(", "))
            })?,
        );
    }
    Ok(AdapterCommand {
        name: probe::PROBE_RS.into(),
        program: probe_rs,
        args: probe::server_args(),
        ..Default::default()
    })
}

/// The adapter and the programs of a session: netcoredbg and `dotnet` for .NET; js-debug,
/// Node.js (checked before any download) and the browser for Node.js and browsers; probe-rs
/// for a sketch, whose configuration gets its ELF and chip.
fn prepare(
    app: &AppHandle,
    tab_id: &str,
    session_id: &str,
    config: &mut DebugConfig,
    cancel: &AtomicBool,
) -> Result<(AdapterCommand, Runtime), Error> {
    if config.kind == AdapterKind::Arduino {
        let command = sketch_session(app, tab_id, session_id, config, cancel)?;
        return Ok((command, Runtime::default()));
    }
    if !config.kind.is_js() {
        let dotnet = app
            .state::<DotnetHosts>()
            .install()
            .map(|i| i.executable.clone());
        let dll = config.program.to_ascii_lowercase().ends_with(".dll");
        if config.request == DebugRequest::Launch && dll && dotnet.is_none() {
            return Err(Error::new(ErrorCode::DotnetSdkMissing));
        }
        let program = tool(app, tab_id, session_id, NETCOREDBG, cancel)?;
        let command = AdapterCommand {
            name: NETCOREDBG.into(),
            program,
            args: dap::netcoredbg_args(),
            ..Default::default()
        };
        let runtime = Runtime {
            dotnet,
            // Breakpoints and frames in the sources of generated symbols (ADR 0015).
            symbols: baku_core::symbols::all(&crate::decompiler::explorer_folder(app)),
            ..Default::default()
        };
        return Ok((command, runtime));
    }
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(JS_DEBUG)?;
    let node = lsp.node(spec.node_runtime.as_deref().unwrap_or("0"))?;
    let launch = config.request == DebugRequest::Launch;
    let given = config
        .runtime_executable
        .as_deref()
        .is_some_and(|r| !r.is_empty());
    let browser = if config.kind.is_browser() && launch && !given {
        Some(browsers::locate(config.kind)?)
    } else {
        None
    };
    let entry = tool(app, tab_id, session_id, JS_DEBUG, cancel)?;
    if config.kind.is_browser() && launch && config.wait_for_server {
        if let Some(url) = &config.url {
            js::wait_for_server(url, SERVER_WAIT, cancel)?;
        }
    }
    let command = AdapterCommand {
        name: JS_DEBUG.into(),
        program: node.executable.clone(),
        args: js::server_args(&entry),
        transport: Transport::Server,
        env: path_with(node.executable.parent()).into_iter().collect(),
    };
    let runtime = Runtime {
        node: Some(node.executable),
        browser,
        ..Default::default()
    };
    Ok((command, runtime))
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Starts a debug session for a tab under the id the UI chose (its adapter downloaded on first
/// use); returns that id once the program runs. A `.dll` is started by the `dotnet` Baku found;
/// Node.js and browser sessions run under js-debug, whose child sessions (a process, a page)
/// come as `started` events with their parent.
#[tauri::command]
pub async fn debug_start(
    app: AppHandle,
    tab_id: String,
    session_id: String,
    mut config: DebugConfig,
) -> Result<String, Error> {
    blocking(move || {
        // netcoredbg only debugs the CoreCLR: a .NET Framework process is refused with why
        // (issue #73) rather than with the adapter's bare failure.
        if let (DebugRequest::Attach, Some(pid), false) =
            (config.request, config.process_id, config.kind.is_js())
        {
            if processes::runtime_of(pid) == Some(processes::Runtime::Framework) {
                return Err(Error::new(ErrorCode::NetfxNotDebuggable)
                    .subject(format!("{} ({pid})", config.name)));
            }
        }
        let debuggers = app.state::<Debuggers>();
        let cancel = debuggers.start_flag(&tab_id);
        let (command, runtime) = prepare(&app, &tab_id, &session_id, &mut config, &cancel)?;
        if cancel.load(Ordering::SeqCst) {
            return Err(Error::new(ErrorCode::Cancelled).subject(&config.name));
        }
        debuggers
            .sessions(&app)
            .start(&tab_id, &session_id, &command, &config, &runtime)
    })
    .await
}

/// Cancels what the sessions of a tab are waiting for before they start (a download, a dev
/// server).
#[tauri::command]
pub fn debug_cancel_start(state: tauri::State<'_, Debuggers>, tab_id: String) {
    if let Some(flag) = state
        .starts
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&tab_id)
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

/// File of a module of a session (a frame's `moduleId`, from the adapter's `module` events):
/// the assembly a frame without source is decompiled from (ADR 0015). `None`: unknown.
#[tauri::command]
pub async fn debug_module_path(
    app: AppHandle,
    session_id: String,
    module_id: String,
) -> Result<Option<String>, Error> {
    blocking(move || {
        let state = app.state::<Debuggers>();
        Ok(state
            .sessions(&app)
            .get(&session_id)?
            .module_path(&module_id))
    })
    .await
}

/// Starts a CPU profile of a JavaScript session (js-debug's `startProfile`, ADR 0012): a Node
/// process or a browser page.
#[tauri::command]
pub async fn debug_profile_start(app: AppHandle, session_id: String) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<Debuggers>();
        let session = state.sessions(&app).get(&session_id)?;
        session.request("startProfile", serde_json::json!({ "type": "cpu" }), None)?;
        Ok(())
    })
    .await
}

/// Stops the CPU profile of a JavaScript session and reads it (the `.cpuprofile` js-debug
/// wrote, removed once read) in the Profiler's shape.
#[tauri::command]
pub async fn debug_profile_stop(
    app: AppHandle,
    session_id: String,
) -> Result<baku_core::js_profile::CpuProfile, Error> {
    blocking(move || {
        let state = app.state::<Debuggers>();
        let session = state.sessions(&app).get(&session_id)?;
        session.request("stopProfile", serde_json::json!({}), None)?;
        let file = session
            .profile_file()
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("cpuprofile"))?;
        // js-debug writes the file as the profile stops: wait for a complete one.
        let path = PathBuf::from(&file);
        let started = Instant::now();
        let profile = loop {
            match baku_core::js_profile::read(&path, session.title()) {
                Ok(profile) => break profile,
                Err(e) if started.elapsed() > Duration::from_secs(15) => return Err(e),
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        };
        let _ = std::fs::remove_file(&path);
        Ok(profile)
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

/// State of the HTTPS development certificate (`dotnet dev-certs`), read only.
#[tauri::command]
pub async fn debug_dev_certificate() -> Result<baku_core::dotnet::DevCertificate, Error> {
    blocking(|| Ok(baku_core::dotnet::dev_certs::check())).await
}

/// Processes of the machine, for "attach to a process".
#[tauri::command]
pub async fn debug_processes() -> Result<Vec<ProcessInfo>, Error> {
    blocking(processes::list).await
}

/// Waits until a web project's server answers (its launch profile's page opens in the
/// browser then, issue #67); `timeout` after three minutes.
#[tauri::command]
pub async fn debug_wait_server(url: String) -> Result<(), Error> {
    blocking(move || js::wait_for_server(&url, SERVER_WAIT, &AtomicBool::new(false))).await
}

/// Launch configurations of a workspace (`.baku/launch.json`; empty when absent).
#[tauri::command]
pub async fn debug_launch_read(root: String) -> Result<LaunchFile, Error> {
    blocking(move || configurations::read(Path::new(&root))).await
}

/// Saves the launch configurations of a workspace.
#[tauri::command]
pub async fn debug_launch_write(root: String, file: LaunchFile) -> Result<(), Error> {
    blocking(move || configurations::write(Path::new(&root), &file)).await
}

/// Chrome and Edge on this machine (found or not), for the launch configuration editor.
#[tauri::command]
pub async fn debug_browsers() -> Result<Vec<BrowserInfo>, Error> {
    blocking(|| Ok(browsers::detect())).await
}
