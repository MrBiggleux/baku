//! Entity Framework manager, read side (ADR 0018, P2-M2): projects and contexts of the workspace,
//! the model read by the probe (`dotnet/Baku.EfProbe`, run like `dotnet ef` runs `ef.dll`) or
//! from an `.edmx`, migrations and scaffolding through the user's `dotnet ef` / `ef6`, and the
//! diagram positions of `.baku/ef/`. The work is in `baku_core::ef`; these commands only find the
//! probe, the .NET installation and the tool, and run on the blocking pool.

use std::path::{Path, PathBuf};

use baku_core::ef::{
    self, probe, tool, DiagramPositions, EfDiscovery, EfModel, EfOperation, EfQuery, EfTarget,
    ProbeRequest, ProbeResult,
};
use baku_core::process::Processes;
use baku_core::{Error, ErrorCode};
use tauri::Manager;

use crate::dotnet_host::DotnetHosts;

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(internal)?
}

/// `Baku.EfProbe.dll`: `BAKU_EF_PROBE`, the bundled resources, or (development)
/// `src-tauri/resources/dotnet/efprobe`, filled by `npm run dotnet:build`.
fn probe_dll(app: &tauri::AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("BAKU_EF_PROBE") {
        return PathBuf::from(path);
    }
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("dotnet").join("efprobe").join(ef::PROBE_DLL));
    let development = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("dotnet")
        .join("efprobe")
        .join(ef::PROBE_DLL);
    match bundled {
        Some(path) if path.is_file() || !development.is_file() => path,
        _ => development,
    }
}

fn dotnet(app: &tauri::AppHandle) -> Result<baku_core::dotnet::DotnetInstall, Error> {
    app.state::<DotnetHosts>()
        .install()
        .cloned()
        .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))
}

/// The `dotnet-ef` a command of `target` would run (from the startup project's folder).
fn tool_for(target: &EfTarget) -> Option<tool::EfTool> {
    let dir = Path::new(&target.startup_project)
        .parent()
        .map(Path::to_owned)
        .unwrap_or_else(|| PathBuf::from(&target.root));
    tool::find_tool(&dir)
}

/// EF6: the folder of the EntityFramework package (its `tools/`), from the version the UI read.
fn with_ef6_tools(mut target: EfTarget) -> Result<EfTarget, Error> {
    let root = PathBuf::from(&target.root);
    if let Some(ef6) = target.ef6.as_mut() {
        if !Path::new(&ef6.package_dir).is_dir() {
            ef6.package_dir = ef::ef6_package_dir(&root, &ef6.version)
                .map(|p| p.display().to_string())
                .ok_or_else(|| Error::new(ErrorCode::EfToolMissing).subject("ef6"))?;
        }
    }
    Ok(target)
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Projects using EF, their contexts and migrations, `.edmx` files and `dotnet-ef`.
#[tauri::command]
pub async fn ef_discover(root: String, projects: Vec<String>) -> Result<EfDiscovery, Error> {
    blocking(move || ef::discover(Path::new(&root), &projects)).await
}

/// Runs the probe on built assemblies (the UI built the startup project first).
#[tauri::command]
pub async fn ef_probe(app: tauri::AppHandle, request: ProbeRequest) -> Result<ProbeResult, Error> {
    blocking(move || {
        let install = dotnet(&app)?;
        let temp = app.path().app_cache_dir().map_err(internal)?.join("ef");
        probe::run(
            &install,
            &probe_dll(&app),
            &request,
            &temp,
            probe::PROBE_TIMEOUT,
        )
    })
    .await
}

/// An `.edmx` file of the workspace, as a model.
#[tauri::command]
pub async fn ef_edmx_read(root: String, path: String) -> Result<EfModel, Error> {
    blocking(move || ef::read_edmx_file(Path::new(&root), &path)).await
}

/// Migrations of a context with their status (EF Core: `migrations list --json`; EF6: the
/// applied ones).
#[tauri::command]
pub async fn ef_migrations(
    app: tauri::AppHandle,
    target: EfTarget,
) -> Result<Vec<tool::EfMigration>, Error> {
    blocking(move || {
        let install = dotnet(&app)?;
        let target = with_ef6_tools(target)?;
        let spec = ef::command_spec(
            &install.executable,
            tool_for(&target).as_ref(),
            &target,
            &EfOperation::MigrationsList,
        )?;
        let EfQuery { output, .. } = ef::query(&spec, ef::QUERY_TIMEOUT)?;
        tool::parse_migrations(&output, target.ef6.is_some())
    })
    .await
}

/// Server and database of a context (`dbcontext info`), named before `database update`.
#[tauri::command]
pub async fn ef_context_info(
    app: tauri::AppHandle,
    target: EfTarget,
) -> Result<tool::EfContextInfo, Error> {
    blocking(move || {
        let install = dotnet(&app)?;
        let spec = ef::command_spec(
            &install.executable,
            tool_for(&target).as_ref(),
            &target,
            &EfOperation::DbContextInfo,
        )?;
        let EfQuery { output, .. } = ef::query(&spec, ef::QUERY_TIMEOUT)?;
        serde_json::from_str(output.data.trim()).map_err(|e| {
            Error::new(ErrorCode::EfCommandFailed)
                .subject("dbcontext info")
                .detail(e)
        })
    })
    .await
}

/// Starts an EF command for a tab (its output in an Output channel); returns the process id.
#[tauri::command]
pub async fn ef_run(
    app: tauri::AppHandle,
    tab_id: String,
    target: EfTarget,
    operation: EfOperation,
) -> Result<String, Error> {
    blocking(move || {
        let install = dotnet(&app)?;
        let target = with_ef6_tools(target)?;
        let spec = ef::command_spec(
            &install.executable,
            tool_for(&target).as_ref(),
            &target,
            &operation,
        )?;
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
}

/// Diagram positions of a context (`.baku/ef/<Context>.diagram.json`), `None` before the first
/// move.
#[tauri::command]
pub async fn ef_diagram_read(
    root: String,
    context: String,
) -> Result<Option<DiagramPositions>, Error> {
    blocking(move || ef::read_diagram(Path::new(&root), &context)).await
}

#[tauri::command]
pub async fn ef_diagram_write(root: String, positions: DiagramPositions) -> Result<(), Error> {
    blocking(move || ef::write_diagram(Path::new(&root), &positions)).await
}
