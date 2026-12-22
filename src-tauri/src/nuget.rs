//! NuGet package manager (issue #35): the `nuget/*` methods of the tab's workspace host, passed
//! through as JSON (cancellable: a search left behind by the next keystroke), and the restore
//! after an edit, started as a process of the tab (its output in the Output panel).
//! Credentials stay in the host (nuget.config, NuGet credential providers): nothing here sees
//! them, and the answers carry none.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use baku_core::dotnet::nuget::{self, RestoreKind};
use baku_core::process::Processes;
use baku_core::{Error, ErrorCode};
use serde_json::Value;
use tauri::Manager;

use crate::dotnet_host::{host_dll, host_for, workspace_of, DotnetHosts};

/// Cancellation flags of the requests in flight, by the UI's request id.
#[derive(Default)]
pub struct NugetRequests(Mutex<HashMap<u64, Arc<AtomicBool>>>);

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// A `nuget/*` method of the host of a tab (started if needed); `request_id` is what
/// `nuget_cancel` takes.
#[tauri::command]
pub async fn nuget_call(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    method: String,
    params: Value,
    request_id: u64,
) -> Result<Value, Error> {
    if !nuget::is_method(&method) {
        return Err(Error::new(ErrorCode::Internal).subject(method));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let cancel = Arc::new(AtomicBool::new(false));
        let requests = app.state::<NugetRequests>();
        requests
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(request_id, cancel.clone());
        let result = (|| {
            let (root, _, _) = workspace_of(&solution_path);
            let host = host_for(&app, &tab_id, &root)?;
            host.call_cancellable(&method, params, nuget::timeout(&method), &cancel)
        })();
        requests
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&request_id);
        result
    })
    .await
    .map_err(internal)?
}

/// Cancels a request in flight (a newer search replaced it, the window closed).
#[tauri::command]
pub fn nuget_cancel(requests: tauri::State<'_, NugetRequests>, request_id: u64) {
    if let Some(flag) = requests
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&request_id)
    {
        flag.store(true, Ordering::SeqCst);
    }
}

/// Restores packages for a tab: `dotnet` restores the solution (or one project), the
/// `packages-config` kind the given projects (relative to the workspace root, or absolute);
/// returns the process id (`baku://process` events).
#[tauri::command]
pub async fn nuget_restore(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    kind: RestoreKind,
    projects: Vec<String>,
) -> Result<String, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let install = app
            .state::<DotnetHosts>()
            .install()
            .filter(|i| !i.sdks.is_empty())
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let (root, solution, is_solution) = workspace_of(&solution_path);
        baku_core::trust::require(&root)?;
        let targets: Vec<PathBuf> = match kind {
            // The whole solution once (one graph), else the project opened alone.
            RestoreKind::Dotnet if is_solution || projects.is_empty() => vec![solution.clone()],
            _ => projects.iter().map(|p| root.join(p)).collect(),
        };
        let targets: Vec<&Path> = targets.iter().map(PathBuf::as_path).collect();
        let spec = nuget::restore_spec(
            &install.executable,
            &host_dll(&app),
            &install.root,
            kind,
            &targets,
            is_solution.then_some(solution.as_path()),
            &root,
        );
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
    .map_err(internal)?
}
