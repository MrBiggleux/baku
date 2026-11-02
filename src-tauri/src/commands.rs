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

/// One directory level of the Files view (`.gitignore`-aware, expanded on demand).
#[tauri::command]
pub async fn files_list(
    root: String,
    relative: String,
    exclusions: Vec<String>,
    show_ignored: bool,
) -> Result<Vec<baku_core::files::FileEntry>, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::files::list_dir(
            std::path::Path::new(&root),
            &relative,
            &exclusions,
            show_ignored,
        )
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Reads a text file of the workspace for the editor (`relative` to `root`).
#[tauri::command]
pub async fn files_read(
    root: String,
    path: String,
) -> Result<baku_core::files::TextFile, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::files::read_text(std::path::Path::new(&root), &path)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Saves a text file of the workspace (atomic write, encoding of the existing file kept).
#[tauri::command]
pub async fn files_write(root: String, path: String, text: String) -> Result<(), baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::files::write_text(std::path::Path::new(&root), &path, &text)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}
