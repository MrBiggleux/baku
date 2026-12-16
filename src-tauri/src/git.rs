//! Git state of the workspaces and the Gitsune hand-off (issue #75): commands over
//! `baku_core::git`, all on the blocking pool, and a watcher of the Git directory per watched
//! root, which sends `baku://git` events `{ key }` (a commit, a checkout or a fetch done
//! elsewhere). Mirrored in `src/lib/backend/*.ts` (`git*`, `gitsune*`, `onGitEvent`).

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use baku_core::git::{
    self, blame::FileBlame, branches::BranchInfo, history::FileHistory, lines::LineChange,
    status::GitStatus, watch::GitWatcher, GitInfo,
};
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Event of a change in the Git directory of a watched root.
pub const GIT_EVENT: &str = "baku://git";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitEvent<'a> {
    key: &'a str,
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Watchers of the Git directories, by key (a main tab), with the root they watch.
#[derive(Default)]
pub struct GitWatchers(Mutex<HashMap<String, (String, Option<GitWatcher>)>>);

impl GitWatchers {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, (String, Option<GitWatcher>)>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Stops every watcher (Baku exits).
    pub fn stop_all(&self) {
        let all: Vec<_> = self.lock().drain().collect();
        drop(all);
    }
}

/// Branch, HEAD and ahead / behind of the repository of a workspace root; `null` outside one.
#[tauri::command]
pub async fn git_info(root: String) -> Result<Option<GitInfo>, Error> {
    blocking(move || git::info(Path::new(&root))).await
}

/// Status of the files of a workspace root, or of some of its paths (a batch of the watcher).
#[tauri::command]
pub async fn git_status(root: String, paths: Option<Vec<String>>) -> Result<GitStatus, Error> {
    blocking(move || git::status::status(Path::new(&root), paths.as_deref())).await
}

/// Lines of a document changed against HEAD (gutter).
#[tauri::command]
pub async fn git_line_changes(
    root: String,
    path: String,
    content: String,
) -> Result<Vec<LineChange>, Error> {
    blocking(move || git::lines::line_changes(Path::new(&root), &path, &content)).await
}

/// Blame of a document's text.
#[tauri::command]
pub async fn git_blame(root: String, path: String, content: String) -> Result<FileBlame, Error> {
    blocking(move || git::blame::blame(Path::new(&root), &path, &content)).await
}

/// Branches of the repository of a root (local ones first, newest first).
#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<BranchInfo>, Error> {
    blocking(move || git::branches::branches(Path::new(&root))).await
}

/// Checks out a branch (a remote one through its local branch); refused when local changes
/// would be overwritten.
#[tauri::command]
pub async fn git_checkout(root: String, name: String) -> Result<(), Error> {
    blocking(move || git::branches::checkout(Path::new(&root), &name)).await
}

/// Commits that changed a document, newest first, renames followed.
#[tauri::command]
pub async fn git_file_history(
    root: String,
    path: String,
    limit: usize,
) -> Result<FileHistory, Error> {
    blocking(move || git::history::file_history(Path::new(&root), &path, limit)).await
}

/// Text of a file (path in the repository) at a revision (`HEAD`, an id, `<id>^`); `null` when
/// the revision does not have it.
#[tauri::command]
pub async fn git_file_at(
    root: String,
    revision: String,
    path: String,
) -> Result<Option<String>, Error> {
    blocking(move || git::history::file_at(Path::new(&root), &revision, &path)).await
}

/// Watches the Git directory of a root for a key (no effect if it already watches this root;
/// nothing outside a repository).
#[tauri::command]
pub async fn git_watch_start(app: AppHandle, key: String, root: String) -> Result<(), Error> {
    blocking(move || {
        let watchers = app.state::<GitWatchers>();
        if watchers.lock().get(&key).is_some_and(|(r, _)| *r == root) {
            return Ok(());
        }
        watchers.lock().insert(key.clone(), (root.clone(), None));
        let (emitter, event_key) = (app.clone(), key.clone());
        let watcher = GitWatcher::start(Path::new(&root), move || {
            let _ = emitter.emit(GIT_EVENT, GitEvent { key: &event_key });
        });
        let mut all = watchers.lock();
        match watcher {
            Ok(watcher) => {
                // Still wanted (not stopped nor restarted meanwhile)?
                if let Some(entry) = all.get_mut(&key).filter(|(r, _)| *r == root) {
                    entry.1 = watcher;
                }
                Ok(())
            }
            Err(error) => {
                if all.get(&key).is_some_and(|(r, _)| *r == root) {
                    all.remove(&key);
                }
                Err(error)
            }
        }
    })
    .await
}

#[tauri::command]
pub fn git_watch_stop(watchers: State<'_, GitWatchers>, key: String) {
    let entry = watchers.lock().remove(&key);
    drop(entry);
}

/// Whether Gitsune is installed (its `gitsune:` scheme is registered).
#[tauri::command]
pub async fn gitsune_installed() -> Result<bool, Error> {
    blocking(|| Ok(git::gitsune::installed())).await
}

/// Opens a `gitsune://` link with the system (Gitsune comes to the front).
#[tauri::command]
pub fn gitsune_open(app: AppHandle, url: String) -> Result<(), Error> {
    use tauri_plugin_opener::OpenerExt;
    if !git::gitsune::is_link(&url) {
        return Err(Error::new(ErrorCode::InvalidData).subject("gitsune"));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| Error::new(ErrorCode::Io).subject("Gitsune").detail(e))
}
