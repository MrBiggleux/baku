//! Notes (`baku_core::notes`): untitled texts in the application data (`<app data>/notes`),
//! written as they are typed; and "Open in Baku" in the file manager's context menu
//! (`baku_core::shell_integration`, Settings › General).

use baku_core::notes::{NoteFile, Notes};
use baku_core::shell_integration::{self, ShellIntegration};
use baku_core::{Error, ErrorCode};
use tauri::Manager;

/// The notes folder of the application.
pub struct NotesState(Notes);

pub fn state(app: &tauri::AppHandle) -> NotesState {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join("notes");
    NotesState(Notes::new(dir))
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

fn notes(app: &tauri::AppHandle) -> Notes {
    app.state::<NotesState>().0.clone()
}

/// Every note, the most recently written first.
#[tauri::command]
pub async fn notes_list(app: tauri::AppHandle) -> Result<Vec<NoteFile>, Error> {
    let notes = notes(&app);
    blocking(move || notes.list()).await
}

/// The text of a note (empty when it was never written).
#[tauri::command]
pub async fn notes_read(app: tauri::AppHandle, id: String) -> Result<String, Error> {
    let notes = notes(&app);
    blocking(move || notes.read(&id)).await
}

/// Writes the text of a note (the editor, shortly after each change).
#[tauri::command]
pub async fn notes_write(app: tauri::AppHandle, id: String, text: String) -> Result<(), Error> {
    let notes = notes(&app);
    blocking(move || notes.write(&id, &text)).await
}

/// Deletes a note.
#[tauri::command]
pub async fn notes_remove(app: tauri::AppHandle, id: String) -> Result<(), Error> {
    let notes = notes(&app);
    blocking(move || notes.remove(&id)).await
}

/// Whether "Open in Baku" can be added here, and is.
#[tauri::command]
pub fn shell_integration_status() -> ShellIntegration {
    shell_integration::status()
}

/// Adds "Open in Baku" (`label`: in the language of the UI), or removes it.
#[tauri::command]
pub async fn shell_integration_set(
    enabled: bool,
    label: String,
) -> Result<ShellIntegration, Error> {
    blocking(move || {
        if enabled {
            shell_integration::install(&label)
        } else {
            shell_integration::uninstall()
        }
    })
    .await
}
