//! Tauri commands. Each one is mirrored in `src/lib/backend/{index,tauri,demo}.ts`.

use serde::Serialize;

/// Information shown in "About" and used to adapt the UI to the platform.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    /// `windows`, `macos` or `linux`.
    pub platform: &'static str,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: baku_core::VERSION.to_owned(),
        platform: std::env::consts::OS,
    }
}

/// Opens a folder, a `.sln`, a `.slnx` or a project file (fast Rust stage of the explorer).
/// File reads run on the blocking pool, never on the UI or async threads.
#[tauri::command]
pub async fn workspace_open(
    path: String,
) -> Result<baku_core::workspace::Workspace, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::workspace::open(std::path::Path::new(&path))
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}
