//! .NET workspace host per main tab (ADR 0009): started on the first evaluation of the tab, in
//! the workspace root, stopped when the tab closes (`dotnet_stop`) and when Baku exits. The
//! process, protocol and cache live in `baku_core::dotnet`; this module keeps one host per tab,
//! finds `dotnet` (once) and the host DLL, and exposes the commands.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use baku_core::dotnet::templates::{self, ProjectTemplate};
use baku_core::dotnet::{
    locate, DotnetInstall, EvaluateRequest, EvaluatedProject, EvaluationCache, EvaluationKey,
    HostProcess, LoadedSolution, MsbuildInfo, HOST_DLL,
};
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::Manager;

/// Host of a tab; locked while it starts, so that two evaluations of the same tab never start
/// two hosts.
type Slot = Arc<Mutex<Option<Arc<HostProcess>>>>;

/// Hosts of the open tabs, and what is known of the machine.
#[derive(Default)]
pub struct DotnetHosts {
    /// `dotnet` found on the machine, looked for once (`dotnet --list-sdks`).
    install: OnceLock<Option<DotnetInstall>>,
    /// One slot per tab.
    tabs: Mutex<HashMap<String, Slot>>,
    /// Project templates of `dotnet new`, listed once (a few seconds).
    templates: Mutex<Option<Vec<ProjectTemplate>>>,
}

/// State of .NET for a tab (`dotnet_status`), shown in the status bar.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DotnetStatus {
    /// A `dotnet` with at least one SDK was found.
    pub sdk_found: bool,
    pub dotnet_path: Option<String>,
    /// Installed SDK versions, oldest first.
    pub sdks: Vec<String>,
    /// The host DLL is installed with Baku.
    pub host_available: bool,
    /// The host of this tab is running.
    pub host_running: bool,
    /// MSBuild of the running host.
    pub msbuild: Option<MsbuildInfo>,
}

/// Result of `dotnet_evaluate_projects`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DotnetEvaluation {
    /// One per requested project, in order.
    pub projects: Vec<EvaluatedProject>,
    /// MSBuild of the host, when it had to be started or was running.
    pub msbuild: Option<MsbuildInfo>,
    pub duration_ms: u64,
}

impl DotnetHosts {
    /// `dotnet` of the machine, looked for on first use (also by the builds, `process.rs`, and
    /// the language servers, `lsp.rs`).
    pub fn install(&self) -> Option<&DotnetInstall> {
        self.install.get_or_init(locate).as_ref()
    }

    fn slot(&self, tab_id: &str) -> Slot {
        let mut tabs = self.tabs.lock().unwrap_or_else(|e| e.into_inner());
        tabs.entry(tab_id.to_owned()).or_default().clone()
    }

    fn running(&self, tab_id: &str) -> Option<Arc<HostProcess>> {
        let tabs = self.tabs.lock().unwrap_or_else(|e| e.into_inner());
        let slot = tabs.get(tab_id)?.clone();
        drop(tabs);
        let host = slot.try_lock().ok()?.clone();
        host.filter(|h| h.is_running())
    }

    /// Host of the tab, started in `cwd` if needed (restarted if it died or if the tab now
    /// shows another workspace).
    fn host(&self, tab_id: &str, cwd: &Path, host_dll: &Path) -> Result<Arc<HostProcess>, Error> {
        // Checked at each call, not only when the host starts: the trust may be withdrawn.
        baku_core::trust::require(cwd)?;
        let slot = self.slot(tab_id);
        let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(host) = slot.as_ref() {
            if host.is_running() && host.cwd == cwd {
                return Ok(host.clone());
            }
            host.stop();
        }
        let install = self
            .install()
            .filter(|i| !i.sdks.is_empty())
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let host = Arc::new(HostProcess::start(install, host_dll, cwd)?);
        log::info!(
            "workspace host started for {tab_id} in {} (MSBuild {:?})",
            cwd.display(),
            host.info.msbuild.as_ref().map(|m| &m.version)
        );
        *slot = Some(host.clone());
        Ok(host)
    }

    /// Stops the host of a tab (tab closed).
    pub fn stop(&self, tab_id: &str) {
        let slot = self
            .tabs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(tab_id);
        if let Some(host) = slot.and_then(|s| s.lock().ok()?.take()) {
            host.stop();
        }
    }

    /// Stops every host (Baku exits), in parallel: each one may take up to two seconds.
    pub fn stop_all(&self) {
        let tabs: Vec<_> = self
            .tabs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .drain()
            .collect();
        let threads: Vec<_> = tabs
            .into_iter()
            .filter_map(|(_, slot)| slot.lock().ok()?.take())
            .map(|host| std::thread::spawn(move || host.stop()))
            .collect();
        for thread in threads {
            let _ = thread.join();
        }
    }
}

/// `Baku.WorkspaceHost.dll`: `BAKU_WORKSPACE_HOST`, the bundled resources, or (development)
/// `src-tauri/resources/dotnet`, filled by `npm run dotnet:build`.
pub(crate) fn host_dll(app: &tauri::AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("BAKU_WORKSPACE_HOST") {
        return PathBuf::from(path);
    }
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("dotnet").join(HOST_DLL));
    let development = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("dotnet")
        .join(HOST_DLL);
    match bundled {
        Some(path) if path.is_file() || !development.is_file() => path,
        _ => development,
    }
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// State of .NET for a tab; never starts the host (the first call looks for `dotnet`).
#[tauri::command]
pub async fn dotnet_status(app: tauri::AppHandle, tab_id: String) -> Result<DotnetStatus, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let hosts = app.state::<DotnetHosts>();
        let install = hosts.install();
        let running = hosts.running(&tab_id);
        Ok(DotnetStatus {
            sdk_found: install.is_some_and(|i| !i.sdks.is_empty()),
            dotnet_path: install.map(|i| i.executable.display().to_string()),
            sdks: install.map(|i| i.sdks.clone()).unwrap_or_default(),
            host_available: host_dll(&app).is_file(),
            host_running: running.is_some(),
            msbuild: running.and_then(|h| h.info.msbuild.clone()),
        })
    })
    .await
    .map_err(internal)?
}

/// MSBuild evaluation of projects of a solution (paths relative to its directory, or
/// absolute): served from the disk cache when nothing changed, the rest by the tab's host,
/// started if needed. Runs on the blocking pool; the UI calls it in batches, after start-up.
#[tauri::command]
pub async fn dotnet_evaluate_projects(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_paths: Vec<String>,
    configuration: Option<String>,
) -> Result<DotnetEvaluation, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let start = std::time::Instant::now();
        let hosts = app.state::<DotnetHosts>();
        let solution = PathBuf::from(&solution_path);
        // A project opened alone is its own "solution": the root is its directory either way.
        let root = solution.parent().map(Path::to_owned).unwrap_or_default();
        let is_solution = solution
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("sln") || e.eq_ignore_ascii_case("slnx"));
        let solution_ref = is_solution.then_some(solution.as_path());
        let absolute: Vec<PathBuf> = project_paths.iter().map(|p| root.join(p)).collect();

        let cache_dir = app
            .path()
            .app_cache_dir()
            .map_err(internal)?
            .join("msbuild");
        let cache = EvaluationCache::new(cache_dir, hosts.install().map(DotnetInstall::sdk_dir));
        let key = |i: usize| EvaluationKey {
            project: &absolute[i],
            solution: solution_ref,
            configuration: configuration.as_deref(),
            target_framework: None,
        };

        let mut projects: Vec<Option<EvaluatedProject>> = (0..project_paths.len())
            .map(|i| cache.get(&key(i), &project_paths[i]))
            .collect();
        let missing: Vec<usize> = (0..projects.len())
            .filter(|&i| projects[i].is_none())
            .collect();
        let mut msbuild = hosts.running(&tab_id).and_then(|h| h.info.msbuild.clone());
        if !missing.is_empty() {
            let host = hosts.host(&tab_id, &root, &host_dll(&app))?;
            msbuild = host.info.msbuild.clone();
            let requests: Vec<EvaluateRequest> = missing
                .iter()
                .map(|&i| EvaluateRequest {
                    path: project_paths[i].clone(),
                    ..Default::default()
                })
                .collect();
            let result = host.evaluate_many(&requests, solution_ref, configuration.as_deref())?;
            for (&i, evaluated) in missing.iter().zip(result.projects) {
                cache.put(&key(i), &evaluated);
                projects[i] = Some(evaluated);
            }
        }
        Ok(DotnetEvaluation {
            projects: projects.into_iter().flatten().collect(),
            msbuild,
            duration_ms: start.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(internal)?
}

/// Stops the host of a tab (the tab was closed).
#[tauri::command]
pub async fn dotnet_stop(app: tauri::AppHandle, tab_id: String) -> Result<(), Error> {
    tauri::async_runtime::spawn_blocking(move || app.state::<DotnetHosts>().stop(&tab_id))
        .await
        .map_err(internal)
}

/// Root of a workspace (directory of the solution or project file) and the solution, if it is one.
pub(crate) fn workspace_of(solution_path: &str) -> (PathBuf, PathBuf, bool) {
    let solution = PathBuf::from(solution_path);
    let root = solution.parent().map(Path::to_owned).unwrap_or_default();
    let is_solution = solution
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("sln") || e.eq_ignore_ascii_case("slnx"));
    (root, solution, is_solution)
}

/// Host of a tab for the workspace of `solution_path`, started if needed.
pub(crate) fn host_for(
    app: &tauri::AppHandle,
    tab_id: &str,
    root: &Path,
) -> Result<Arc<HostProcess>, Error> {
    app.state::<DotnetHosts>()
        .host(tab_id, root, &host_dll(app))
}

fn not_a_solution(path: &Path) -> Error {
    Error::new(ErrorCode::InvalidData)
        .subject(path.display().to_string())
        .detail("not a .sln or .slnx")
}

/// Properties of a project (path relative to the workspace root) with where each value comes
/// from (issue #33): the properties window.
#[tauri::command]
pub async fn dotnet_project_properties(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let host = host_for(&app, &tab_id, &root)?;
        host.project_properties(
            &root.join(&project_path),
            is_solution.then_some(solution.as_path()),
        )
    })
    .await
    .map_err(internal)?
}

/// Regular expressions of the C# editor checked by .NET (`regex/check`): the reference for what
/// `new Regex` refuses; answers one result per pattern.
#[tauri::command]
pub async fn dotnet_check_regexes(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    patterns: serde_json::Value,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, _, _) = workspace_of(&solution_path);
        host_for(&app, &tab_id, &root)?.check_regexes(&patterns)
    })
    .await
    .map_err(internal)?
}

/// A new strong name key (`<name>.snk`) next to a project, for its Signing section; answers
/// `{ path, name }` (never over an existing file).
#[tauri::command]
pub async fn dotnet_create_key(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
    name: String,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, _, _) = workspace_of(&solution_path);
        host_for(&app, &tab_id, &root)?.create_key(&root.join(&project_path), &name)
    })
    .await
    .map_err(internal)?
}

/// Writes properties and project references of a project (`edit`: `changes`, `addReferences`,
/// `removeReferences`); answers the files written and the properties evaluated again. The
/// evaluation cache sees the new modification times; the file watcher reports the files.
#[tauri::command]
pub async fn dotnet_set_project_properties(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
    edit: serde_json::Value,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let host = host_for(&app, &tab_id, &root)?;
        host.set_project_properties(
            &root.join(&project_path),
            is_solution.then_some(solution.as_path()),
            &edit,
        )
    })
    .await
    .map_err(internal)?
}

/// Build action, copy to the output, custom tool and resource name of a file of a project (paths
/// relative to the workspace root): the file properties window.
#[tauri::command]
pub async fn dotnet_file_properties(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
    file: String,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        host_for(&app, &tab_id, &root)?.file_properties(
            &root.join(&project_path),
            is_solution.then_some(solution.as_path()),
            &root.join(&file),
        )
    })
    .await
    .map_err(internal)?
}

/// Changes them in the project file (`edit`: `buildAction`, `metadata`); answers the files
/// written and the properties read again.
#[tauri::command]
pub async fn dotnet_set_file_properties(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
    file: String,
    edit: serde_json::Value,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        host_for(&app, &tab_id, &root)?.set_file_properties(
            &root.join(&project_path),
            is_solution.then_some(solution.as_path()),
            &root.join(&file),
            &edit,
        )
    })
    .await
    .map_err(internal)?
}

/// Lists new files in a classic project (paths relative to the workspace root); no effect on an
/// SDK-style one, whose globs include them.
#[tauri::command]
pub async fn dotnet_include_files(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    project_path: String,
    files: Vec<String>,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let files: Vec<PathBuf> = files.iter().map(|f| root.join(f)).collect();
        host_for(&app, &tab_id, &root)?.include_files(
            &root.join(&project_path),
            is_solution.then_some(solution.as_path()),
            &files,
        )
    })
    .await
    .map_err(internal)?
}

/// The solution model of a tab (`solution/load`): its projects with the dependencies the
/// solution sets (Project Dependencies, build order).
#[tauri::command]
pub async fn dotnet_solution_load(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
) -> Result<LoadedSolution, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        if !is_solution {
            return Err(not_a_solution(&solution));
        }
        host_for(&app, &tab_id, &root)?.load_solution(&solution)
    })
    .await
    .map_err(internal)?
}

/// Applies operations to the solution of a tab (issue #34: projects, folders, items).
#[tauri::command]
pub async fn dotnet_solution_edit(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    operations: serde_json::Value,
) -> Result<LoadedSolution, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        if !is_solution {
            return Err(not_a_solution(&solution));
        }
        host_for(&app, &tab_id, &root)?.edit_solution(&solution, &operations)
    })
    .await
    .map_err(internal)?
}

/// The configuration manager's view of the solution of a tab: build types, platforms and each
/// project's mapping.
#[tauri::command]
pub async fn dotnet_solution_configurations(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        if !is_solution {
            return Err(not_a_solution(&solution));
        }
        host_for(&app, &tab_id, &root)?.solution_configurations(&solution)
    })
    .await
    .map_err(internal)?
}

/// Applies the configuration manager's operations (build types, platforms, mappings; created
/// in the projects when asked); answers the new view.
#[tauri::command]
pub async fn dotnet_edit_configurations(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    operations: serde_json::Value,
) -> Result<serde_json::Value, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        if !is_solution {
            return Err(not_a_solution(&solution));
        }
        host_for(&app, &tab_id, &root)?.edit_configurations(&solution, &operations)
    })
    .await
    .map_err(internal)?
}

/// Project templates of `dotnet new` (listed once per run of Baku).
#[tauri::command]
pub async fn dotnet_project_templates(
    app: tauri::AppHandle,
    solution_path: String,
) -> Result<Vec<ProjectTemplate>, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let hosts = app.state::<DotnetHosts>();
        if let Some(list) = hosts
            .templates
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            return Ok(list.clone());
        }
        let install = hosts
            .install()
            .filter(|i| !i.sdks.is_empty())
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let (root, _, _) = workspace_of(&solution_path);
        let list = templates::list_templates(install, &root)?;
        *hosts.templates.lock().unwrap_or_else(|e| e.into_inner()) = Some(list.clone());
        Ok(list)
    })
    .await
    .map_err(internal)?
}

/// New project from a `dotnet new` template in `directory` (relative to the workspace root),
/// added to the solution in `folder` (a solution folder path, root when absent); answers the
/// project path relative to the root.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn dotnet_new_project(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
    template: String,
    name: String,
    directory: String,
    language: Option<String>,
    folder: Option<String>,
) -> Result<String, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        if !is_solution {
            return Err(not_a_solution(&solution));
        }
        let install = app
            .state::<DotnetHosts>()
            .install()
            .filter(|i| !i.sdks.is_empty())
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let project = templates::new_project(
            &install,
            &root,
            &template,
            &name,
            Path::new(&directory),
            language.as_deref(),
        )?;
        let relative = project
            .strip_prefix(&root)
            .unwrap_or(&project)
            .to_string_lossy()
            .replace('\\', "/");
        host_for(&app, &tab_id, &root)?.edit_solution(
            &solution,
            &serde_json::json!([{ "op": "addProject", "project": relative, "to": folder }]),
        )?;
        Ok(relative)
    })
    .await
    .map_err(internal)?
}

/// Converts a `.sln` into a `.slnx` next to it (the `.sln` stays): `dotnet sln migrate` with
/// SDK 9.0.200 or newer, the workspace host otherwise. Answers the new solution's path.
#[tauri::command]
pub async fn dotnet_solution_migrate(
    app: tauri::AppHandle,
    tab_id: String,
    solution_path: String,
) -> Result<String, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let (root, solution, is_solution) = workspace_of(&solution_path);
        let is_sln = solution
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("sln"));
        if !is_solution || !is_sln {
            return Err(not_a_solution(&solution));
        }
        let target = solution.with_extension("slnx");
        if target.exists() {
            return Err(Error::new(ErrorCode::AlreadyExists).subject(target.display().to_string()));
        }
        let host = host_for(&app, &tab_id, &root)?;
        let sdk = host
            .info
            .msbuild
            .as_ref()
            .map(|m| m.sdk_version.clone())
            .unwrap_or_default();
        let install = app.state::<DotnetHosts>().install().cloned();
        match install {
            Some(install) if templates::cli_migrates(&sdk) => {
                templates::migrate_with_cli(&install, &root, &solution)?
            }
            _ => {
                host.migrate_solution(&solution)?;
            }
        }
        Ok(target.display().to_string())
    })
    .await
    .map_err(internal)?
}
