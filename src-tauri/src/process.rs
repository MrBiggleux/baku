//! Tasks and builds (issues #21, #22, #23): processes owned by a main tab (ADR 0009), started,
//! stopped (with their process tree) and restarted by `baku_core::process`, whose batched
//! output (every 50 ms at most) is sent to the UI as `baku://process` events. Also the npm
//! scripts and custom tasks of a workspace, and the `dotnet build` command line.

use std::path::{Path, PathBuf};

use baku_core::dotnet::netfx;
use baku_core::process::{ProcessSpec, Processes};
use baku_core::tasks::{self, BuildAction, CustomTask, PackageTasks};
use baku_core::{Error, ErrorCode};
use tauri::{Emitter, Manager, State};

use crate::dotnet_host::DotnetHosts;

/// Event channel of the processes (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://process";

/// Running processes of every tab (Tauri state), created in `setup` with the app's emitter.
pub fn state(app: &tauri::AppHandle) -> Processes {
    let app = app.clone();
    Processes::new(move |event| {
        let _ = app.emit(EVENT, event);
    })
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// Runs blocking work (process start, file system) on the blocking pool.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(internal)?
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Starts a command for a main tab; returns the process id.
#[tauri::command]
pub async fn process_start(
    processes: State<'_, Processes>,
    tab_id: String,
    spec: ProcessSpec,
) -> Result<String, Error> {
    let processes = processes.inner().clone();
    blocking(move || processes.start(&tab_id, spec)).await
}

/// Stops a process and its children; its exit event follows.
#[tauri::command]
pub async fn process_stop(processes: State<'_, Processes>, id: String) -> Result<(), Error> {
    let processes = processes.inner().clone();
    blocking(move || {
        processes.stop(&id);
        Ok(())
    })
    .await
}

/// Stops a process, waits for its end, starts it again; returns the new id.
#[tauri::command]
pub async fn process_restart(processes: State<'_, Processes>, id: String) -> Result<String, Error> {
    let processes = processes.inner().clone();
    blocking(move || processes.restart(&id)).await
}

/// Stops the processes of a closed main tab.
#[tauri::command]
pub async fn process_stop_tab(
    processes: State<'_, Processes>,
    tab_id: String,
) -> Result<(), Error> {
    let processes = processes.inner().clone();
    blocking(move || {
        processes.stop_owner(&tab_id);
        Ok(())
    })
    .await
}

/// Scripts of every `package.json` of a workspace.
#[tauri::command]
pub async fn tasks_discover(root: String) -> Result<Vec<PackageTasks>, Error> {
    blocking(move || tasks::discover_npm(Path::new(&root))).await
}

/// Custom tasks of a workspace (`.baku/tasks.json`).
#[tauri::command]
pub async fn tasks_custom_read(root: String) -> Result<Vec<CustomTask>, Error> {
    blocking(move || tasks::read_custom(Path::new(&root))).await
}

#[tauri::command]
pub async fn tasks_custom_write(root: String, tasks: Vec<CustomTask>) -> Result<(), Error> {
    blocking(move || tasks::write_custom(Path::new(&root), &tasks)).await
}

/// `dotnet build | rebuild | clean` of a solution or a project (absolute path) for a tab, in
/// the folder of the target; `dotnet-sdk-missing` without a .NET SDK. Outside Windows, a target
/// with .NET Framework projects goes through the compile check (issue #37) unless
/// `compile_check` is false.
#[tauri::command]
pub async fn dotnet_build(
    app: tauri::AppHandle,
    tab_id: String,
    target: String,
    action: BuildAction,
    configuration: Option<String>,
    compile_check: Option<bool>,
) -> Result<String, Error> {
    blocking(move || {
        let hosts = app.state::<DotnetHosts>();
        let install = hosts
            .install()
            .filter(|i| !i.sdks.is_empty())
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let dotnet = install.executable.clone();
        let target = PathBuf::from(target);
        let check = if compile_check == Some(false) {
            None
        } else {
            let options = netfx::CheckOptions {
                cache: &netfx_cache(&app)?,
                configuration: configuration.as_deref(),
                host: netfx::Host::detect(Some(install)),
                env: netfx::ChainedEnvironment::current(),
            };
            netfx::prepare(&dotnet, &target, action, &options)?
        };
        let spec = check.unwrap_or_else(|| {
            let cwd = target.parent().map(Path::to_owned).unwrap_or_default();
            tasks::dotnet_build_spec(&dotnet, action, &target, configuration.as_deref(), &cwd)
        });
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
}

/// Folder of the compile checks in Baku's cache (generated MSBuild files, outputs, reference
/// assemblies).
fn netfx_cache(app: &tauri::AppHandle) -> Result<PathBuf, Error> {
    Ok(app.path().app_cache_dir().map_err(internal)?.join("netfx"))
}

/// What a build of `target` would compile-check (issue #37); `None` on Windows or without a
/// .NET Framework project. Reads project files only (milliseconds).
#[tauri::command]
pub async fn dotnet_compile_check(
    app: tauri::AppHandle,
    target: String,
) -> Result<Option<netfx::CompileCheck>, Error> {
    blocking(move || {
        let install = app.state::<DotnetHosts>().install().cloned();
        netfx::plan(Path::new(&target), &netfx::Host::detect(install.as_ref()))
    })
    .await
}

/// Writes a text file chosen by the user in the save dialog (export of an output channel).
#[tauri::command]
pub async fn files_save_as(path: String, text: String) -> Result<(), Error> {
    blocking(move || std::fs::write(&path, text).map_err(|e| Error::from(e).subject(path))).await
}
