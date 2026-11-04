//! Retargeting of a solution (issue #36, `baku_core::dotnet::retarget`): where the frameworks
//! of the projects are defined, and the change of all of them in one operation, by the tab's
//! workspace host. The packages are checked through `nuget_call` (`nuget/frameworkCheck`) and
//! restored by `nuget_restore`, as for the NuGet manager.

use baku_core::dotnet::retarget;
use baku_core::{Error, ErrorCode};
use serde_json::Value;

use crate::dotnet_host::{host_for, workspace_of};

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// Frameworks of projects (paths relative to the workspace root) with where each one is
/// defined, the `global.json` of the solution, `LangVersion` and `Nullable`.
#[tauri::command]
pub async fn dotnet_retarget_frameworks(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    projects: Vec<String>,
) -> Result<Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let host = host_for(&app, &tab_id, &root)?;
        host.call(
            retarget::FRAMEWORKS,
            retarget::frameworks_params(&projects, is_solution.then_some(solution.as_path())),
            retarget::frameworks_timeout(projects.len()),
        )
    })
    .await
    .map_err(internal)?
}

/// Writes new frameworks (`request`: `changes`, `packageUpdates`, `globalJsonVersion`), all or
/// nothing; answers the files written, the projects to restore and the `packages.config`
/// packages to reinstall. The file watcher and the evaluation cache see the new files.
#[tauri::command]
pub async fn dotnet_retarget(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    request: Value,
) -> Result<Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let params =
            retarget::retarget_params(&request, is_solution.then_some(solution.as_path()))?;
        host_for(&app, &tab_id, &root)?.call(retarget::RETARGET, params, retarget::RETARGET_TIMEOUT)
    })
    .await
    .map_err(internal)?
}
