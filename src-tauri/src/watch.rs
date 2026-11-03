//! Live sync with the file system (issues #14 and #16): one `baku_core::watch` watcher per main
//! tab (ADR 0009), started by `watch_start` once the tab's workspace is loaded, stopped by
//! `watch_stop` when the tab closes and when Baku exits. Each batch of changes is sent as a
//! `baku://fs` event `{ tabId, dirs, files }`. Mirrored in `src/lib/backend/*.ts`
//! (`watchWorkspace`, `unwatchWorkspace`, `onFsEvent`).
//!
//! The watcher of a root also keeps its file index up to date (`baku_core::file_index`, "Go to
//! file", issue #41): built when the watch starts, given each batch before the UI, released
//! when the watch stops (`files_find` queries it).
//!
//! From Gitsune ae9906a (`src-tauri/src/watch.rs`, its `Watchers`); differences: keyed by main
//! tab rather than by repository path, a tab whose workspace changes gets a new watcher, the
//! watcher itself lives in `baku-core`, comments in English.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use baku_core::file_index::{FileIndexes, FileMatch};
use baku_core::watch::{Changes, WorkspaceWatcher};
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Event carrying the changes of a workspace.
pub const FS_EVENT: &str = "baku://fs";

/// Payload of `baku://fs`; `dirs` / `files` are `null` when everything may have changed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FsEvent<'a> {
    tab_id: &'a str,
    #[serde(flatten)]
    changes: Changes,
}

/// Watcher of a tab; `None` while it starts.
struct Entry {
    root: String,
    /// Identifies this start: a watcher finished after a stop or a newer start is dropped.
    token: u64,
    watcher: Option<WorkspaceWatcher>,
}

/// Watchers of the open main tabs, and the file indexes of their roots.
#[derive(Default)]
pub struct Watchers {
    next: AtomicU64,
    tabs: Mutex<HashMap<String, Entry>>,
    indexes: std::sync::Arc<FileIndexes>,
}

impl Watchers {
    fn tabs(&self) -> std::sync::MutexGuard<'_, HashMap<String, Entry>> {
        self.tabs.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Walks the index of a root again (its exclusions changed, issue #72).
    pub(crate) fn rebuild_index(&self, root: &str) {
        self.indexes.rebuild(Path::new(root));
    }

    /// Watches the workspace of a tab (no effect if it already watches this root).
    fn watch(&self, app: &AppHandle, tab_id: &str, root: &str) -> Result<(), Error> {
        let token = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        {
            let mut tabs = self.tabs();
            if tabs.get(tab_id).is_some_and(|e| e.root == root) {
                return Ok(());
            }
            // A previous workspace of the tab stops here (dropped).
            let previous = tabs.insert(
                tab_id.to_owned(),
                Entry {
                    root: root.to_owned(),
                    token,
                    watcher: None,
                },
            );
            if let Some(previous) = previous {
                self.indexes.release(Path::new(&previous.root));
            }
            // Its file index starts walking now, in the background.
            self.indexes.acquire(Path::new(root));
        }
        // Set up outside the lock: on a very large workspace it walks many folders, and
        // stopping another tab must not wait for it.
        let (app, key) = (app.clone(), tab_id.to_owned());
        let (indexes, index_root) = (self.indexes.clone(), Path::new(root).to_owned());
        let started = WorkspaceWatcher::start(Path::new(root), move |changes| {
            indexes.apply(&index_root, &changes);
            let _ = app.emit(
                FS_EVENT,
                FsEvent {
                    tab_id: &key,
                    changes,
                },
            );
        });
        let mut tabs = self.tabs();
        match started {
            Ok(watcher) => {
                // Still wanted (not stopped nor restarted meanwhile)? Otherwise dropped.
                if let Some(entry) = tabs.get_mut(tab_id).filter(|e| e.token == token) {
                    entry.watcher = Some(watcher);
                }
                Ok(())
            }
            Err(error) => {
                if tabs.get(tab_id).is_some_and(|e| e.token == token) {
                    tabs.remove(tab_id);
                    self.indexes.release(Path::new(root));
                }
                Err(error)
            }
        }
    }

    fn unwatch(&self, tab_id: &str) {
        let entry = self.tabs().remove(tab_id);
        if let Some(entry) = &entry {
            self.indexes.release(Path::new(&entry.root));
        }
        drop(entry);
    }

    /// Stops every watcher (Baku exits).
    pub fn stop_all(&self) {
        let entries: Vec<Entry> = self.tabs().drain().map(|(_, e)| e).collect();
        drop(entries);
    }
}

/// Starts watching the workspace of a main tab; changes come as `baku://fs` events.
#[tauri::command]
pub async fn watch_start(app: AppHandle, tab_id: String, root: String) -> Result<(), Error> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Watchers>().watch(&app, &tab_id, &root)
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Stops watching the workspace of a main tab (the tab was closed).
#[tauri::command]
pub fn watch_stop(watchers: State<'_, Watchers>, tab_id: String) {
    watchers.unwatch(&tab_id);
}

/// A file found by `files_find`: in which root, and its match.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootMatch {
    root: String,
    #[serde(flatten)]
    file: FileMatch,
}

/// Answer of `files_find`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FindResult {
    matches: Vec<RootMatch>,
    /// A root is still being indexed: asking again later finds more.
    indexing: bool,
}

/// "Go to file": the `limit` best files of the roots (the main root of a workspace and its
/// attached folders) for a fuzzy `query`, from their indexes (started if needed).
#[tauri::command]
pub async fn files_find(
    app: AppHandle,
    roots: Vec<String>,
    query: String,
    limit: usize,
) -> Result<FindResult, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let watchers = app.state::<Watchers>();
        let mut indexing = false;
        let mut matches = Vec::new();
        for root in roots {
            let (found, building) = watchers.indexes.get(Path::new(&root)).query(&query, limit);
            indexing |= building;
            matches.extend(found.into_iter().map(|file| RootMatch {
                root: root.clone(),
                file,
            }));
        }
        matches.sort_by(|a, b| {
            b.file
                .score
                .cmp(&a.file.score)
                .then(a.file.path.len().cmp(&b.file.path.len()))
        });
        matches.truncate(limit);
        FindResult { matches, indexing }
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))
}
