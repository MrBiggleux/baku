//! Windows Workflow Foundation 3 migration assistant (ADR 0020, WF-M1): the workflow model of a
//! project, read statically by `dotnet/Baku.Wf3` (`baku_core::wf3`). This command only finds the
//! reader and the .NET installation, and runs on the blocking pool.

use std::path::{Path, PathBuf};

use baku_core::wf3::{
    self, Wf3Conversion, Wf3ConvertRequest, Wf3HostsRequest, Wf3HostsResult, Wf3ReadResult,
};
use baku_core::{Error, ErrorCode};
use tauri::Manager;

use crate::dotnet_host::DotnetHosts;

/// `Baku.Wf3.dll`: `BAKU_WF3_READER`, the bundled resources, or (development)
/// `src-tauri/resources/dotnet/wf3`, filled by `npm run dotnet:build`.
fn reader_dll(app: &tauri::AppHandle) -> PathBuf {
    if let Some(path) = std::env::var_os("BAKU_WF3_READER") {
        return PathBuf::from(path);
    }
    let bundled = app
        .path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("dotnet").join("wf3").join(wf3::READER_DLL));
    let development = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("dotnet")
        .join("wf3")
        .join(wf3::READER_DLL);
    match bundled {
        Some(path) if path.is_file() || !development.is_file() => path,
        _ => development,
    }
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// The workflows of a project (`.csproj` / `.vbproj`, absolute path).
#[tauri::command]
pub async fn wf3_read(app: tauri::AppHandle, project: String) -> Result<Wf3ReadResult, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let install = app
            .state::<DotnetHosts>()
            .install()
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let temp = app
            .path()
            .app_cache_dir()
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
            .join("wf3");
        wf3::read(
            &install,
            &reader_dll(&app),
            Path::new(&project),
            &temp,
            wf3::READ_TIMEOUT,
        )
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Converts workflows of a project (WF-M2): the files to write, previewed by the UI first.
#[tauri::command]
pub async fn wf3_convert(
    app: tauri::AppHandle,
    request: Wf3ConvertRequest,
) -> Result<Wf3Conversion, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let install = app
            .state::<DotnetHosts>()
            .install()
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let temp = app
            .path()
            .app_cache_dir()
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
            .join("wf3");
        wf3::convert(
            &install,
            &reader_dll(&app),
            &request,
            &temp,
            wf3::CONVERT_TIMEOUT,
        )
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// The WF3 host code of the projects of a solution (WF-M4), for the migration report.
#[tauri::command]
pub async fn wf3_hosts(
    app: tauri::AppHandle,
    request: Wf3HostsRequest,
) -> Result<Wf3HostsResult, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let install = app
            .state::<DotnetHosts>()
            .install()
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let temp = app
            .path()
            .app_cache_dir()
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
            .join("wf3");
        wf3::hosts(
            &install,
            &reader_dll(&app),
            &request,
            &temp,
            wf3::CONVERT_TIMEOUT,
        )
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}
