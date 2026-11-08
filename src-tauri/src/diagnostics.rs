//! Profiling (ADR 0012): the diagnostics host, started on first use (one per Baku), and the
//! commands of the Profiler panel: processes, live counters, CPU sampling and GC heap
//! snapshots (written to `<app cache>/snapshots`). Sessions are polled by the UI.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use baku_core::diagnostics::{DiagnosticsHost, HOST_DLL};
use baku_core::{Error, ErrorCode};
use serde_json::{json, Value};
use tauri::Manager;

#[derive(Default)]
pub struct Diagnostics {
    host: Mutex<Option<Arc<DiagnosticsHost>>>,
}

impl Diagnostics {
    /// The running host, started if needed (or again after a crash).
    fn host(&self, app: &tauri::AppHandle) -> Result<Arc<DiagnosticsHost>, Error> {
        let mut host = self.host.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(running) = host.as_ref().filter(|h| h.is_running()) {
            return Ok(running.clone());
        }
        let dotnet =
            baku_core::dotnet::locate().ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let started = Arc::new(DiagnosticsHost::start(&dotnet, &host_dll(app))?);
        *host = Some(started.clone());
        Ok(started)
    }

    /// Process id of the running host, if any.
    fn running_pid(&self) -> Option<u32> {
        let host = self.host.lock().unwrap_or_else(|e| e.into_inner());
        host.as_ref()
            .filter(|h| h.is_running())
            .and_then(|h| h.pid())
    }

    /// Stops the host (Baku exits).
    pub fn stop(&self) {
        if let Some(host) = self.host.lock().unwrap_or_else(|e| e.into_inner()).take() {
            host.stop();
        }
    }
}

/// `Baku.DiagnosticsHost.dll`: `BAKU_DIAGNOSTICS_HOST`, the bundled resources, or (development)
/// `src-tauri/resources/dotnet/diagnostics`, filled by `npm run dotnet:build`.
fn host_dll(app: &tauri::AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("BAKU_DIAGNOSTICS_HOST") {
        return PathBuf::from(path);
    }
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("dotnet").join("diagnostics").join(HOST_DLL));
    let development = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("dotnet")
        .join("diagnostics")
        .join(HOST_DLL);
    match bundled {
        Some(path) if path.is_file() || !development.is_file() => path,
        _ => development,
    }
}

pub(crate) async fn call(
    app: tauri::AppHandle,
    method: &'static str,
    params: Value,
    timeout: Duration,
) -> Result<Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Diagnostics>();
        state.host(&app)?.call(method, params, timeout)
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

const SHORT: Duration = Duration::from_secs(20);

/// The user's .NET processes Baku can attach to.
#[tauri::command]
pub async fn diagnostics_processes(app: tauri::AppHandle) -> Result<Value, Error> {
    let mut list = call(app, "processes/list", Value::Null, SHORT).await?;
    // The memory and the start time of each, from the system (several `dotnet` told apart).
    let pids: Vec<u32> = list
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|p| p.get("pid").and_then(Value::as_u64))
                .filter_map(|pid| u32::try_from(pid).ok())
                .collect()
        })
        .unwrap_or_default();
    let details =
        tauri::async_runtime::spawn_blocking(move || baku_core::process_details::details(&pids))
            .await
            .unwrap_or_default();
    if let Some(items) = list.as_array_mut() {
        for item in items.iter_mut() {
            let pid = item.get("pid").and_then(Value::as_u64);
            let Some(found) = details.iter().find(|d| Some(u64::from(d.pid)) == pid) else {
                continue;
            };
            if let Some(object) = item.as_object_mut() {
                if let Some(memory) = found.memory {
                    object.insert("memory".into(), json!(memory));
                }
                if let Some(started) = found.started {
                    object.insert("started".into(), json!(started));
                }
            }
        }
    }
    Ok(list)
}

/// Starts the live counters of a process; returns `{ id }`.
#[tauri::command]
pub async fn diagnostics_counters_start(
    app: tauri::AppHandle,
    pid: u32,
    meters: Option<Vec<String>>,
) -> Result<Value, Error> {
    call(
        app,
        "counters/start",
        json!({ "pid": pid, "meters": meters }),
        SHORT,
    )
    .await
}

/// The series of a counter session (last points), with its end and error.
#[tauri::command]
pub async fn diagnostics_counters_read(app: tauri::AppHandle, id: String) -> Result<Value, Error> {
    call(app, "counters/read", json!({ "id": id }), SHORT).await
}

#[tauri::command]
pub async fn diagnostics_counters_stop(app: tauri::AppHandle, id: String) -> Result<Value, Error> {
    call(app, "counters/stop", json!({ "id": id }), SHORT).await
}

/// Starts CPU sampling of a process; returns `{ id }`.
#[tauri::command]
pub async fn diagnostics_cpu_start(app: tauri::AppHandle, pid: u32) -> Result<Value, Error> {
    call(app, "cpu/start", json!({ "pid": pid }), SHORT).await
}

#[tauri::command]
pub async fn diagnostics_cpu_status(app: tauri::AppHandle, id: String) -> Result<Value, Error> {
    call(app, "cpu/status", json!({ "id": id }), SHORT).await
}

/// Stops CPU sampling: the heaviest folded stacks.
#[tauri::command]
pub async fn diagnostics_cpu_stop(app: tauri::AppHandle, id: String) -> Result<Value, Error> {
    call(
        app,
        "cpu/stop",
        json!({ "id": id }),
        Duration::from_secs(60),
    )
    .await
}

/// A GC heap snapshot of a process (a full GC in it), kept in Baku's cache.
#[tauri::command]
pub async fn diagnostics_gcdump(app: tauri::AppHandle, pid: u32) -> Result<Value, Error> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
        .join("snapshots");
    call(
        app,
        "gcdump/collect",
        json!({ "pid": pid, "directory": dir.display().to_string() }),
        Duration::from_secs(120),
    )
    .await
}

/// Starts following the requests of an ASP.NET Core process (host `requests/start`); `{ id }`.
#[tauri::command]
pub async fn diagnostics_requests_start(app: tauri::AppHandle, pid: u32) -> Result<Value, Error> {
    call(app, "requests/start", json!({ "pid": pid }), SHORT).await
}

/// The requests finished since `since` (their `seq`), with the session's end and error.
#[tauri::command]
pub async fn diagnostics_requests_read(
    app: tauri::AppHandle,
    id: String,
    since: u64,
) -> Result<Value, Error> {
    call(
        app,
        "requests/read",
        json!({ "id": id, "since": since }),
        SHORT,
    )
    .await
}

#[tauri::command]
pub async fn diagnostics_requests_stop(app: tauri::AppHandle, id: String) -> Result<Value, Error> {
    call(app, "requests/stop", json!({ "id": id }), SHORT).await
}

/// The .NET processes the profiler cannot follow (not in `supported`, the host's list), each
/// with why (`baku_core::profiler_processes`).
#[tauri::command]
pub async fn diagnostics_unsupported(
    app: tauri::AppHandle,
    supported: Vec<u32>,
) -> Result<Vec<baku_core::profiler_processes::UnsupportedProcess>, Error> {
    let hidden = app
        .state::<Diagnostics>()
        .running_pid()
        .into_iter()
        .collect();
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::profiler_processes::unsupported(&supported.into_iter().collect(), &hidden)
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// The GPU's load for a process (best effort per system, `baku_core::gpu`); `None` without a
/// source on this machine.
#[tauri::command]
pub async fn diagnostics_gpu(pid: u32) -> Result<Option<baku_core::gpu::GpuSample>, Error> {
    tauri::async_runtime::spawn_blocking(move || baku_core::gpu::sample(pid))
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}
