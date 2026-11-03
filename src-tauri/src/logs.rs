//! Structured logs (issue #57): documents of `baku_core::logs` (Output channels in the
//! structured view, log files opened in the viewer), owned by a main tab (ADR 0009) and closed
//! with it. A followed file sends `baku://logs` updates; heavy calls (opening a file, filters)
//! run on the blocking pool. Also "Open in Loginu" (`baku_core::loginu`).

use std::path::Path;

use baku_core::files::resolve_inside;
use baku_core::logs::{LogFacets, LogInfo, LogQuery, LogRow, LogStore, LogUpdate};
use baku_core::{loginu, Error, ErrorCode};
use tauri::{Emitter, State};

/// Event channel of the followed files (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://logs";

/// Documents of every tab (Tauri state), created in `setup` with the app's emitter.
pub fn state(app: &tauri::AppHandle) -> LogStore {
    let app = app.clone();
    LogStore::new(move |update| {
        let _ = app.emit(EVENT, update);
    })
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Opens a log file of a workspace root (`path` relative to `root`) and follows it; `profile`
/// names a profile of the kit, or nothing to detect it.
#[tauri::command]
pub async fn logs_open_file(
    logs: State<'_, LogStore>,
    tab_id: String,
    root: String,
    path: String,
    profile: Option<String>,
) -> Result<LogInfo, Error> {
    let logs = logs.inner().clone();
    blocking(move || {
        let file = resolve_inside(Path::new(&root), &path)?;
        logs.open_file(&tab_id, &file, profile.as_deref())
    })
    .await
}

/// A document fed with the lines of an Output channel.
#[tauri::command]
pub async fn logs_create(
    logs: State<'_, LogStore>,
    tab_id: String,
    profile: Option<String>,
) -> Result<LogInfo, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.create(&tab_id, profile.as_deref())).await
}

#[tauri::command]
pub async fn logs_append(
    logs: State<'_, LogStore>,
    id: String,
    lines: Vec<String>,
) -> Result<LogUpdate, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.append(&id, &lines)).await
}

/// Applies filters; `cancelled` when a newer query replaced this one.
#[tauri::command]
pub async fn logs_query(
    logs: State<'_, LogStore>,
    id: String,
    query: LogQuery,
) -> Result<LogInfo, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.query(&id, query)).await
}

#[tauri::command]
pub async fn logs_rows(
    logs: State<'_, LogStore>,
    id: String,
    start: u32,
    count: u32,
) -> Result<Vec<LogRow>, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.rows(&id, start, count)).await
}

#[tauri::command]
pub async fn logs_facets(logs: State<'_, LogStore>, id: String) -> Result<LogFacets, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.facets(&id)).await
}

#[tauri::command]
pub fn logs_close(logs: State<'_, LogStore>, id: String) {
    logs.close(&id);
}

/// Closes the documents of a closed main tab.
#[tauri::command]
pub fn logs_close_tab(logs: State<'_, LogStore>, tab_id: String) {
    logs.close_owner(&tab_id);
}

/// Loginu's executable when it is installed.
#[tauri::command]
pub async fn loginu_locate() -> Result<Option<String>, Error> {
    blocking(|| Ok(loginu::locate().map(|p| p.display().to_string()))).await
}

/// Starts Loginu with a file of a workspace root.
#[tauri::command]
pub async fn loginu_open(root: String, path: String) -> Result<(), Error> {
    blocking(move || loginu::open(&resolve_inside(Path::new(&root), &path)?)).await
}
