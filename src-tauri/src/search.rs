//! Find in files (issue #19): `search_start` runs `baku_core::search` on the blocking pool and
//! streams its results as `baku://search` events (a batch of files every 50 ms, then a final
//! event with the summary); `search_cancel` stops it. Mirrored in `src/lib/backend/*.ts`
//! (`startSearch`).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use baku_core::search::{FileMatches, SearchOptions, SearchStats};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Event carrying the results of the searches.
pub const SEARCH_EVENT: &str = "baku://search";
/// Interval between two batches of results.
const BATCH_INTERVAL: Duration = Duration::from_millis(50);

/// Searches in progress: their cancellation flags, by id.
#[derive(Default)]
pub struct Searches {
    next: AtomicU64,
    running: Mutex<HashMap<u64, Arc<AtomicBool>>>,
}

/// Payload of `baku://search`: a batch of files, or the end (`done`, with `stats` or `error`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchEvent {
    search_id: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    files: Vec<FileMatches>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    stats: Option<SearchStats>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<baku_core::Error>,
}

/// Starts a search under `root` and returns its id at once (a synchronous command: it only
/// spawns the search); results follow as events.
#[tauri::command]
pub fn search_start(
    app: AppHandle,
    searches: State<'_, Searches>,
    root: String,
    options: SearchOptions,
) -> u64 {
    let id = searches.next.fetch_add(1, Ordering::Relaxed) + 1;
    let cancel = Arc::new(AtomicBool::new(false));
    searches
        .running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(id, cancel.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let event = |files, done, stats, error| SearchEvent {
            search_id: id,
            files,
            done,
            stats,
            error,
        };
        let result = baku_core::search::search(
            std::path::Path::new(&root),
            &options,
            &cancel,
            BATCH_INTERVAL,
            |files| {
                let _ = app.emit(SEARCH_EVENT, event(files, false, None, None));
            },
        );
        let last = match result {
            Ok(stats) => event(Vec::new(), true, Some(stats), None),
            Err(error) => event(Vec::new(), true, None, Some(error)),
        };
        let _ = app.emit(SEARCH_EVENT, last);
        app.state::<Searches>()
            .running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id);
    });
    id
}

/// Stops a search (no effect when it is already finished).
#[tauri::command]
pub fn search_cancel(searches: State<'_, Searches>, search_id: u64) {
    if let Some(cancel) = searches
        .running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&search_id)
    {
        cancel.store(true, Ordering::Relaxed);
    }
}

/// Replace in files (issue #71): the occurrences and replacements of the search in `files`
/// (their editor text when given, else the disk's), on the blocking pool.
#[tauri::command]
pub async fn search_replace_preview(
    root: String,
    options: SearchOptions,
    replacement: String,
    files: Vec<baku_core::replace::ReplaceInput>,
) -> Result<Vec<baku_core::replace::FileReplacements>, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::replace::preview(std::path::Path::new(&root), &options, &replacement, &files)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Applies edits to a file not open in the editor, if unchanged since the preview; returns the
/// edits that undo them.
#[tauri::command]
pub async fn search_replace_apply(
    root: String,
    path: String,
    digest: String,
    edits: Vec<baku_core::replace::ReplaceEdit>,
) -> Result<baku_core::replace::ReplaceApplied, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::replace::apply(std::path::Path::new(&root), &path, &digest, &edits)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}
