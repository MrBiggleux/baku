//! Tasks and builds (issues #21, #22, #23): processes owned by a main tab (ADR 0009), started,
//! stopped (with their process tree) and restarted by `baku_core::process`, whose batched
//! output (every 50 ms at most) is sent to the UI as `baku://process` events. Also the npm
//! scripts and custom tasks of a workspace, and the `dotnet build` command line.

use std::path::{Path, PathBuf};

use baku_core::dotnet::netfx;
use baku_core::process::{ProcessSpec, Processes};
use baku_core::tasks::{self, BuildAction, BuildOptions, CustomTask, PackageTasks};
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

/// Cargo workspaces and CMake projects of a workspace (ADR 0021).
#[tauri::command]
pub async fn native_projects(root: String) -> Result<baku_core::native::NativeProjects, Error> {
    blocking(move || baku_core::native::projects(Path::new(&root))).await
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
/// the folder of the target; `dotnet-sdk-missing` without a .NET SDK. A target with
/// .NET Framework projects is built, per the setting `netfx` ("MSBuild for .NET Framework"), by
/// Visual Studio's MSBuild on Windows (issue #69: `tool-unavailable` when it was chosen and is
/// missing) or by the compile check (issue #37).
#[tauri::command]
pub async fn dotnet_build(
    app: tauri::AppHandle,
    tab_id: String,
    target: String,
    action: BuildAction,
    configuration: Option<String>,
    netfx: Option<netfx::NetfxSetting>,
    options: Option<BuildOptions>,
) -> Result<String, Error> {
    blocking(move || {
        let target = PathBuf::from(target);
        // Some builds run in Baku's cache (compile check): the target is what must be trusted.
        baku_core::trust::require(&target)?;
        let cwd = target.parent().map(Path::to_owned).unwrap_or_default();
        let options = options.unwrap_or_default();
        // Projects unloaded in the explorer (issue #73) are left out by a solution filter.
        let filtered = baku_core::workspace::write_filter(&target, &builds_cache(&app)?)?;
        let built = filtered.as_deref().unwrap_or(&target);
        let install = app.state::<DotnetHosts>().install().cloned();
        let host = netfx::Host::detect(install.as_ref());
        let setting = netfx.unwrap_or_default();
        let check = netfx::plan_build(&target, &host, setting, msbuild_for(setting))?;
        // Visual Studio's MSBuild needs no .NET SDK.
        if let Some(check) = check
            .as_ref()
            .filter(|c| c.builder == netfx::Builder::VisualStudio)
        {
            let msbuild = check.msbuild.as_deref().ok_or_else(|| {
                Error::new(ErrorCode::ToolUnavailable).subject("MSBuild (Visual Studio)")
            })?;
            let mut spec = netfx::msbuild::command_line(
                msbuild,
                built,
                action,
                configuration.as_deref(),
                &cwd,
            );
            // SDK-style projects (net48 too): the .NET SDK Baku uses, not the PATH's first one.
            if let Some(install) = install.as_ref().filter(|i| !i.sdks.is_empty()) {
                netfx::msbuild::use_dotnet(&mut spec, &install.root);
            }
            options.apply(&mut spec, true);
            return app.state::<Processes>().start(&tab_id, spec);
        }
        let install = install
            .filter(|i| !i.sdks.is_empty())
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let dotnet = &install.executable;
        let spec = match check {
            Some(check) => {
                let options = netfx::CheckOptions {
                    cache: &netfx_cache(&app)?,
                    configuration: configuration.as_deref(),
                    host,
                    env: netfx::ChainedEnvironment::current(),
                };
                netfx::prepare_planned(dotnet, &check, action, &options)?
            }
            None => {
                let mut spec =
                    tasks::dotnet_build_spec(dotnet, action, built, configuration.as_deref(), &cwd);
                options.apply(&mut spec, false);
                spec
            }
        };
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
}

/// Visual Studio's MSBuild when the setting may use it (Windows only: `vswhere`).
fn msbuild_for(setting: netfx::NetfxSetting) -> Option<PathBuf> {
    matches!(
        setting,
        netfx::NetfxSetting::Auto | netfx::NetfxSetting::VisualStudio
    )
    .then(netfx::msbuild::locate)
    .flatten()
}

/// Folder of the solution filters of the builds (unloaded projects) in Baku's cache.
fn builds_cache(app: &tauri::AppHandle) -> Result<PathBuf, Error> {
    Ok(app.path().app_cache_dir().map_err(internal)?.join("builds"))
}

/// Folder of the compile checks in Baku's cache (generated MSBuild files, outputs, reference
/// assemblies).
pub(crate) fn netfx_cache(app: &tauri::AppHandle) -> Result<PathBuf, Error> {
    Ok(app.path().app_cache_dir().map_err(internal)?.join("netfx"))
}

/// Visual Studio's T4 tools (`TextTransform.exe`, the include folders of its templates);
/// `None` outside Windows or without Visual Studio.
#[tauri::command]
pub async fn t4_visual_studio() -> Result<Option<netfx::msbuild::VisualStudioT4>, Error> {
    blocking(|| Ok(netfx::msbuild::t4_tools())).await
}

/// Last modification of files (milliseconds since the Unix epoch), `None` for a missing one:
/// whether a T4 template is newer than what it generated.
#[tauri::command]
pub async fn files_modified(paths: Vec<String>) -> Result<Vec<Option<u64>>, Error> {
    blocking(move || {
        Ok(paths
            .iter()
            .map(|path| {
                let modified = std::fs::metadata(path).ok()?.modified().ok()?;
                let since = modified.duration_since(std::time::UNIX_EPOCH).ok()?;
                u64::try_from(since.as_millis()).ok()
            })
            .collect())
    })
    .await
}

/// Stops a process by its id (the profiler's "Stop the process").
#[tauri::command]
pub async fn process_kill(pid: u32) -> Result<(), Error> {
    blocking(move || baku_core::process::kill_pid(pid)).await
}

/// Fast up-to-date check (`baku_core::dotnet::uptodate`): the stamp of the inputs of projects
/// (absolute project files) and of extra files (their imports), and whether the outputs exist.
#[tauri::command]
pub async fn dotnet_build_stamp(
    projects: Vec<String>,
    files: Vec<String>,
    outputs: Vec<String>,
) -> Result<baku_core::dotnet::uptodate::BuildStamp, Error> {
    let paths = |list: Vec<String>| list.into_iter().map(PathBuf::from).collect::<Vec<_>>();
    blocking(move || {
        Ok(baku_core::dotnet::uptodate::build_stamp(
            &paths(projects),
            &paths(files),
            &paths(outputs),
        ))
    })
    .await
}

/// How a build of `target` builds its .NET Framework projects for the setting `netfx`
/// (issues #37, #69: builder, Visual Studio's MSBuild); `None` without a .NET Framework project
/// or for the usual `dotnet build`. Reads project files only (milliseconds), and runs `vswhere`
/// on Windows.
#[tauri::command]
pub async fn dotnet_compile_check(
    app: tauri::AppHandle,
    target: String,
    netfx: Option<netfx::NetfxSetting>,
) -> Result<Option<netfx::CompileCheck>, Error> {
    blocking(move || {
        let install = app.state::<DotnetHosts>().install().cloned();
        let setting = netfx.unwrap_or_default();
        netfx::plan_build(
            Path::new(&target),
            &netfx::Host::detect(install.as_ref()),
            setting,
            msbuild_for(setting),
        )
    })
    .await
}

/// The .NET Framework diagnostic of a workspace (Settings › Prerequisites): its projects and
/// frameworks, the reference assemblies and `packages.config` packages this machine has, and
/// Visual Studio's tools; `None` without a .NET Framework project.
#[tauri::command]
pub async fn netfx_diagnose(
    app: tauri::AppHandle,
    target: String,
) -> Result<Option<netfx::Diagnosis>, Error> {
    blocking(move || {
        let install = app.state::<DotnetHosts>().install().cloned();
        let host = netfx::Host::detect(install.as_ref());
        let Some(check) = netfx::plan(Path::new(&target), &host)? else {
            return Ok(None);
        };
        let reference_assemblies = cfg!(windows)
            .then(|| std::env::var_os("ProgramFiles(x86)"))
            .flatten()
            .map(|dir| PathBuf::from(dir).join("Reference Assemblies"));
        let mut diagnosis =
            netfx::diagnose(&check, &netfx_cache(&app)?, reference_assemblies.as_deref());
        diagnosis.dotnet_sdk = install
            .as_ref()
            .and_then(|i| Some(format!("{} ({})", i.root.display(), i.sdks.last()?)));
        diagnosis.msbuild = netfx::msbuild::locate().map(|p| p.display().to_string());
        if let Some(t4) = netfx::msbuild::t4_tools() {
            diagnosis.text_transform = t4.text_transform.map(|p| p.display().to_string());
            diagnosis.t4_includes = t4.include_folders.len();
        }
        diagnosis.iis_express =
            baku_core::prerequisites::iis_express().map(|p| p.display().to_string());
        Ok(Some(diagnosis))
    })
    .await
}

/// Restores what the .NET Framework projects of `target` need before a build or the language
/// server (`netfx::restore_spec`: reference assemblies, `packages.config` packages), as a
/// process of the tab (its output read as a build's); `None` without such a project.
#[tauri::command]
pub async fn netfx_restore(
    app: tauri::AppHandle,
    tab_id: String,
    target: String,
) -> Result<Option<String>, Error> {
    blocking(move || {
        baku_core::trust::require(Path::new(&target))?;
        let install = app
            .state::<DotnetHosts>()
            .install()
            .filter(|i| !i.sdks.is_empty())
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let host = netfx::Host::detect(Some(&install));
        let Some(check) = netfx::plan(Path::new(&target), &host)? else {
            return Ok(None);
        };
        let options = netfx::CheckOptions {
            cache: &netfx_cache(&app)?,
            configuration: None,
            host,
            env: netfx::ChainedEnvironment::current(),
        };
        let spec = netfx::restore_spec(&install.executable, &check, &options)?;
        app.state::<Processes>().start(&tab_id, spec).map(Some)
    })
    .await
}

/// Writes a text file chosen by the user in the save dialog (export of an output channel).
#[tauri::command]
pub async fn files_save_as(path: String, text: String) -> Result<(), Error> {
    blocking(move || std::fs::write(&path, text).map_err(|e| Error::from(e).subject(path))).await
}
