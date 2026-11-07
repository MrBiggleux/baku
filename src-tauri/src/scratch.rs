//! C# scratches and the SQL console: one kernel (`baku_core::scratch`, the scratch host) per
//! scratch document of a main tab, started on demand, its events (dumps, console output)
//! emitted as `baku://scratch` with the kernel's id.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use baku_core::scratch::{Kernel, KernelSpec, HOST_DLL};
use baku_core::{Error, ErrorCode};
use serde_json::{json, Value};
use tauri::{Emitter, Manager};

use crate::dotnet_host::DotnetHosts;

/// Kernels by id (chosen by the UI: tab, document, application).
#[derive(Default)]
pub struct Scratches {
    kernels: Mutex<HashMap<String, Arc<Kernel>>>,
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// `Baku.Scratch.dll`: `BAKU_SCRATCH_HOST`, the bundled resources, or (development)
/// `src-tauri/resources/dotnet/scratch`, filled by `npm run dotnet:build`.
fn host_dll(app: &tauri::AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("BAKU_SCRATCH_HOST") {
        return PathBuf::from(path);
    }
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("dotnet").join("scratch").join(HOST_DLL));
    let development = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("dotnet")
        .join("scratch")
        .join(HOST_DLL);
    match bundled {
        Some(path) if path.is_file() || !development.is_file() => path,
        _ => development,
    }
}

fn kernel(app: &tauri::AppHandle, id: &str) -> Result<Arc<Kernel>, Error> {
    app.state::<Scratches>()
        .kernels
        .lock()
        .map_err(internal)?
        .get(id)
        .cloned()
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id.to_owned()))
}

/// Starts a kernel (replacing the one of the same id), answers its `initialize`.
#[tauri::command]
pub async fn scratch_start(
    app: tauri::AppHandle,
    id: String,
    spec: KernelSpec,
) -> Result<Value, Error> {
    let dotnet = app
        .state::<DotnetHosts>()
        .install()
        .cloned()
        .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
    let dll = host_dll(&app);
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let previous = handle
            .state::<Scratches>()
            .kernels
            .lock()
            .map_err(internal)?
            .remove(&id);
        if let Some(previous) = previous {
            previous.stop();
        }
        let emitter = handle.clone();
        let kernel_id = id.clone();
        let kernel = Kernel::start(&dotnet, &dll, &spec, move |mut event| {
            if let Some(object) = event.as_object_mut() {
                object.insert("kernel".into(), json!(kernel_id));
            }
            let _ = emitter.emit("baku://scratch", event);
        })?;
        let info = kernel.request("initialize", json!({}), Duration::from_secs(120));
        if info.is_err() {
            kernel.stop();
        }
        let info = info?;
        handle
            .state::<Scratches>()
            .kernels
            .lock()
            .map_err(internal)?
            .insert(id, Arc::new(kernel));
        Ok(info)
    })
    .await
    .map_err(internal)?
}

/// A request to a kernel: `run`, `sql` (long), `diagnose`, `complete`, `hover` (short).
#[tauri::command]
pub async fn scratch_request(
    app: tauri::AppHandle,
    id: String,
    method: String,
    params: Value,
) -> Result<Value, Error> {
    let kernel = kernel(&app, &id)?;
    let timeout = match method.as_str() {
        "run" | "sql" => Duration::from_secs(30 * 60),
        _ => Duration::from_secs(30),
    };
    tauri::async_runtime::spawn_blocking(move || kernel.request(&method, params, timeout))
        .await
        .map_err(internal)?
}

/// Stops a kernel (a run stops with it).
#[tauri::command]
pub fn scratch_stop(app: tauri::AppHandle, id: String) -> Result<(), Error> {
    if let Some(kernel) = app
        .state::<Scratches>()
        .kernels
        .lock()
        .map_err(internal)?
        .remove(&id)
    {
        kernel.stop();
    }
    Ok(())
}
