//! Diagrams (issue #54): the project files read for the dependency diagram, and the binary
//! export (PNG) written where the user chose in the save dialog. The class and usage diagrams
//! only use the language servers (lsp.rs).

use base64::Engine;
use baku_core::diagrams::ProjectFacts;
use baku_core::{Error, ErrorCode};

/// Project references, frameworks and packages of the projects (paths relative to `root`), as
/// written in their files; on the blocking pool.
#[tauri::command]
pub async fn diagram_projects(
    root: String,
    projects: Vec<String>,
) -> Result<Vec<ProjectFacts>, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(baku_core::diagrams::project_facts(
            std::path::Path::new(&root),
            &projects,
        ))
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Writes a binary file chosen by the user in the save dialog (`data` in base64: an exported
/// PNG).
#[tauri::command]
pub async fn files_save_base64(path: String, data: String) -> Result<(), Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data.as_bytes())
            .map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
        std::fs::write(&path, bytes).map_err(|e| Error::from(e).subject(path))
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}
