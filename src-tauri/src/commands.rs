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
