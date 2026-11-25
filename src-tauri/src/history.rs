//! Local history of the files (`baku_core::local_history`): a version of a document kept at each
//! save, in the application data (`<app data>/history`), listed and read by the history window.

use std::path::Path;
use std::sync::Mutex;

use baku_core::local_history::{Entry, History, Label};
use baku_core::{Error, ErrorCode};
use tauri::Manager;

/// The history store; one writer at a time (two saves of the same file never interleave).
pub struct HistoryState(Mutex<History>);

pub fn state(app: &tauri::AppHandle) -> HistoryState {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join("history");
    HistoryState(Mutex::new(History::new(dir)))
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Keeps `text` as the new version of a file, before the editor writes it (the first time, the
/// version on the disk is kept too). `None`: nothing kept (no change, or too large).
#[tauri::command]
pub async fn history_record(
    app: tauri::AppHandle,
    root: String,
    path: String,
    text: String,
    label: Label,
) -> Result<Option<Entry>, Error> {
    blocking(move || {
        let state = app.state::<HistoryState>();
        let history = state.0.lock().unwrap_or_else(|e| e.into_inner());
        history.record(Path::new(&root), &path, &text, label)
    })
    .await
}

/// The versions of a file, the most recent first.
#[tauri::command]
pub async fn history_list(
    app: tauri::AppHandle,
    root: String,
    path: String,
) -> Result<Vec<Entry>, Error> {
    blocking(move || {
        let state = app.state::<HistoryState>();
        let history = state.0.lock().unwrap_or_else(|e| e.into_inner());
        Ok(history.list(Path::new(&root), &path))
    })
    .await
}

/// The text of a version.
#[tauri::command]
pub async fn history_read(
    app: tauri::AppHandle,
    root: String,
    path: String,
    id: String,
) -> Result<String, Error> {
    blocking(move || {
        let state = app.state::<HistoryState>();
        let history = state.0.lock().unwrap_or_else(|e| e.into_inner());
        history.read(Path::new(&root), &path, &id)
    })
    .await
}
