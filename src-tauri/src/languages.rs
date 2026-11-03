//! The project's formatters (Prettier, `dotnet format`) and the user's exclusions (issue #72):
//! commands over `baku_core::formatters` and `baku_core::exclusions`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use baku_core::formatters::{self, FormatterInfo};
use baku_core::{Error, ErrorCode};
use tauri::{AppHandle, Manager};

use crate::dotnet_host::DotnetHosts;
use crate::lsp::LanguageServers;
use crate::watch::Watchers;

/// Longest a formatter may run (format on save waits for it).
const PRETTIER_TIMEOUT: Duration = Duration::from_secs(20);
const DOTNET_FORMAT_TIMEOUT: Duration = Duration::from_secs(90);

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Absolute path of a file of a root (`/` separators in `path`), never outside it.
fn file_of(root: &str, path: &str) -> Result<(PathBuf, PathBuf), Error> {
    let root = PathBuf::from(root);
    let file = baku_core::files::resolve_inside(&root, path)?;
    Ok((root, file))
}

/// What a file can be formatted with: the workspace's Prettier, a Prettier configuration.
#[tauri::command]
pub async fn format_detect(root: String, path: String) -> Result<FormatterInfo, Error> {
    blocking(move || {
        let (root, file) = file_of(&root, &path)?;
        Ok(formatters::detect(&root, &file))
    })
    .await
}

/// `text` formatted by the workspace's Prettier as the file `path`; `null` when the workspace
/// has none for it.
#[tauri::command]
pub async fn format_prettier(
    app: AppHandle,
    root: String,
    path: String,
    text: String,
) -> Result<Option<String>, Error> {
    blocking(move || {
        let (root, file) = file_of(&root, &path)?;
        if formatters::find_prettier(&root, &file).is_none() {
            return Ok(None);
        }
        let node = app.state::<LanguageServers>().node("14")?;
        formatters::prettier(&node.executable, &root, &file, &text, PRETTIER_TIMEOUT)
    })
    .await
}

/// `text` formatted by `dotnet format` (whitespace, and code style when `style`) as the file
/// `path`; the file on disk is left as it was.
#[tauri::command]
pub async fn format_dotnet(
    app: AppHandle,
    root: String,
    path: String,
    text: String,
    style: bool,
) -> Result<String, Error> {
    blocking(move || {
        let dotnet = app
            .state::<DotnetHosts>()
            .install()
            .filter(|i| !i.sdks.is_empty())
            .map(|i| i.executable.clone())
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        formatters::dotnet_format(
            &dotnet,
            Path::new(&root),
            &path,
            &text,
            style,
            DOTNET_FORMAT_TIMEOUT,
        )
    })
    .await
}

/// Exclusions of a root (user's and workspace's patterns): the explorer, the search, the file
/// index and the watcher leave the matching paths out; the index is walked again on a change.
#[tauri::command]
pub fn files_set_exclusions(app: AppHandle, root: String, patterns: Vec<String>) {
    if baku_core::exclusions::set(Path::new(&root), &patterns) {
        app.state::<Watchers>().rebuild_index(&root);
    }
}
