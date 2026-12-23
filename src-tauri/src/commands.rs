//! Tauri commands. Each one is mirrored in `src/lib/backend/{index,tauri,demo}.ts`.

use baku_core::workspace::AttachedStore;
use serde::Serialize;
use tauri::Manager;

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

/// Opens a folder, a `.sln`, a `.slnx` or a project file (fast Rust stage of the explorer),
/// with the folders attached to it (issue #38). File reads run on the blocking pool, never on
/// the UI or async threads.
#[tauri::command]
pub async fn workspace_open(
    app: tauri::AppHandle,
    path: String,
) -> Result<baku_core::workspace::Workspace, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut workspace = baku_core::workspace::open(std::path::Path::new(&path))?;
        workspace.attached = app.state::<AttachedStore>().load(&path);
        Ok(workspace)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Store of the attached folders: `workspaces.json` in the configuration folder of Baku
/// (never in the user's solution).
pub fn attached_store(app: &tauri::AppHandle) -> AttachedStore {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"));
    AttachedStore::new(dir.join("workspaces.json"))
}

/// Decisions of the user about the folders whose code may run (ADR 0023): `trust.json` in the
/// configuration folder of Baku, never in a workspace. Baku's caches are its own folders.
pub fn trust_store(app: &tauri::AppHandle) -> baku_core::trust::TrustStore {
    let paths = app.path();
    let dir = paths
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"));
    let own = [paths.app_cache_dir(), paths.app_data_dir()];
    baku_core::trust::TrustStore::new(dir.join("trust.json"), own.into_iter().flatten())
}

fn trust() -> Result<&'static baku_core::trust::TrustStore, baku_core::Error> {
    baku_core::trust::store()
        .ok_or_else(|| baku_core::Error::new(baku_core::ErrorCode::Internal).subject("trust"))
}

/// Trust of a root of a workspace being shown (`opened`: the folder or solution chosen, whose
/// download mark is looked at).
#[tauri::command]
pub async fn trust_status(
    root: String,
    opened: String,
) -> Result<baku_core::trust::TrustStatus, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(trust()?.open(std::path::Path::new(&root), std::path::Path::new(&opened)))
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Records the user's decision for a folder (`None`: forgotten, asked again).
#[tauri::command]
pub async fn trust_set(
    path: String,
    decision: Option<baku_core::trust::TrustDecision>,
) -> Result<(), baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        trust()?.set(std::path::Path::new(&path), decision)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Every folder decided about (Settings › Trusted folders).
#[tauri::command]
pub fn trust_list() -> Result<Vec<baku_core::trust::TrustedFolder>, baku_core::Error> {
    Ok(trust()?.list())
}

/// Saves the folders attached to a workspace (`path`: what was opened), replacing the list.
#[tauri::command]
pub async fn workspace_save_attached(
    app: tauri::AppHandle,
    path: String,
    attached: Vec<baku_core::workspace::AttachedFolder>,
) -> Result<(), baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AttachedStore>().save(&path, &attached)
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

/// Newer Baku version among its GitHub releases (`None`: up to date); prereleases if asked.
#[tauri::command]
pub async fn update_check(
    prerelease: bool,
) -> Result<Option<crate::updater::UpdateInfo>, baku_core::Error> {
    crate::updater::check(prerelease).await
}

/// Downloads and checks (digest, signature) the installer of `version`; progress is sent on
/// the `on_progress` channel.
#[tauri::command]
pub async fn update_download(
    version: String,
    on_progress: tauri::ipc::Channel<crate::updater::DownloadProgress>,
) -> Result<(), baku_core::Error> {
    // At most one message every 100 ms (a chunk is a few kilobytes), and always the last one.
    // (A mutex rather than a `Cell`: the command's future must be `Send`.)
    let last = std::sync::Mutex::new(None::<std::time::Instant>);
    crate::updater::download(&version, |received, total| {
        let now = std::time::Instant::now();
        let Ok(mut last) = last.lock() else { return };
        let due = last.is_none_or(|t| now.duration_since(t).as_millis() >= 100);
        if due || received >= total {
            *last = Some(now);
            let _ = on_progress.send(crate::updater::DownloadProgress { received, total });
        }
    })
    .await
}

/// Launches the downloaded installer (Baku closes then restarts), or opens it.
#[tauri::command]
pub fn update_install(
    app: tauri::AppHandle,
) -> Result<crate::updater::InstallOutcome, baku_core::Error> {
    crate::updater::install(&app)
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

/// Paths Baku was asked to open (command line, a second launch, the system's "open with"),
/// waiting for the UI; `launch_paths_take` hands them over once.
#[derive(Default)]
pub struct LaunchPaths(std::sync::Mutex<Vec<baku_core::launch_args::LaunchPath>>);

impl LaunchPaths {
    pub fn push(&self, paths: Vec<baku_core::launch_args::LaunchPath>) {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        for path in paths {
            if !pending.contains(&path) {
                pending.push(path);
            }
        }
    }
}

/// The paths waiting to be opened (then forgotten): at start-up, and on each `baku://open`.
#[tauri::command]
pub fn launch_paths_take(
    state: tauri::State<'_, LaunchPaths>,
) -> Vec<baku_core::launch_args::LaunchPath> {
    std::mem::take(&mut *state.0.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Settings folders of the other IDEs of the machine (VS Code, Rider, Visual Studio), for
/// "Import settings"; their files are then read with `files_read`.
#[tauri::command]
pub async fn import_sources() -> Result<Vec<baku_core::ide_import::ImportSource>, baku_core::Error>
{
    tauri::async_runtime::spawn_blocking(|| {
        baku_core::ide_import::sources(&baku_core::ide_import::Places::current())
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))
}

/// Saves a text file of the workspace (atomic write; encoding of the existing file kept, or the
/// one given: "Save with encoding" and `.editorconfig` `charset`, issue #63).
#[tauri::command]
pub async fn files_write(
    root: String,
    path: String,
    text: String,
    encoding: Option<baku_core::files::Encoding>,
) -> Result<(), baku_core::Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::files::write_text_as(std::path::Path::new(&root), &path, &text, encoding)
    })
    .await
    .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// Runs a file operation of the core on the blocking pool (never on the UI or async threads).
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, baku_core::Error> + Send + 'static,
) -> Result<T, baku_core::Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

// File operations of the explorer (issue #31). Paths are relative to `root` and checked by the
// core: nothing is created, moved or deleted outside the workspace. The file watcher reports
// the changes to the views.

/// Creates a file with its content (template of the "New file" dialog); never replaces one.
#[tauri::command]
pub async fn files_create(
    root: String,
    path: String,
    text: String,
) -> Result<(), baku_core::Error> {
    blocking(move || baku_core::files::create_file(std::path::Path::new(&root), &path, &text)).await
}

/// Creates a folder.
#[tauri::command]
pub async fn files_create_dir(root: String, path: String) -> Result<(), baku_core::Error> {
    blocking(move || baku_core::files::create_dir(std::path::Path::new(&root), &path)).await
}

/// Renames or moves a file or folder to an exact path (inline rename).
#[tauri::command]
pub async fn files_rename(root: String, from: String, to: String) -> Result<(), baku_core::Error> {
    blocking(move || baku_core::files::rename(std::path::Path::new(&root), &from, &to)).await
}

/// Moves or copies entries into a folder (paste, drop), with free names on conflicts.
#[tauri::command]
pub async fn files_transfer(
    root: String,
    sources: Vec<String>,
    dir: String,
    copy: bool,
) -> Result<Vec<String>, baku_core::Error> {
    blocking(move || baku_core::files::transfer(std::path::Path::new(&root), &sources, &dir, copy))
        .await
}

/// Copies files and folders of the disk (absolute paths) into a folder of the workspace ("Add
/// existing" of the explorer), with free names on conflicts.
#[tauri::command]
pub async fn files_import(
    root: String,
    sources: Vec<String>,
    dir: String,
) -> Result<Vec<baku_core::additions::Imported>, baku_core::Error> {
    blocking(move || baku_core::additions::import(std::path::Path::new(&root), &sources, &dir))
        .await
}

/// Projects and loose files of a folder to add to the solution (relative to `root`, or absolute).
#[tauri::command]
pub async fn files_scan_folder(
    root: String,
    folder: String,
) -> Result<baku_core::additions::FolderScan, baku_core::Error> {
    blocking(move || baku_core::additions::scan(std::path::Path::new(&root), &folder)).await
}

/// Moves entries to the system trash (`trash-failed` when there is none for them).
#[tauri::command]
pub async fn files_trash(root: String, paths: Vec<String>) -> Result<(), baku_core::Error> {
    blocking(move || baku_core::files::trash(std::path::Path::new(&root), &paths)).await
}

/// Deletes entries permanently (asked by the user after a `trash-failed`).
#[tauri::command]
pub async fn files_delete(root: String, paths: Vec<String>) -> Result<(), baku_core::Error> {
    blocking(move || baku_core::files::delete(std::path::Path::new(&root), &paths)).await
}

/// Shows a file or folder of the workspace (`''`: the root) in the file manager of the system,
/// selected (Explorer, Finder, the default file manager on Linux).
#[tauri::command]
pub async fn files_reveal(root: String, path: String) -> Result<(), baku_core::Error> {
    blocking(move || {
        let target = baku_core::files::plain_path(baku_core::files::existing(
            std::path::Path::new(&root),
            &path,
        )?);
        tauri_plugin_opener::reveal_item_in_dir(&target).map_err(|e| {
            baku_core::Error::new(baku_core::ErrorCode::Io)
                .subject(path)
                .detail(e)
        })
    })
    .await
}

/// Folder of the user's pattern templates (issue #55): `templates/` in the configuration folder
/// of Baku, created on first use. The dialog reads it with `files_list` / `files_read`.
#[tauri::command]
pub async fn templates_user_dir(app: tauri::AppHandle) -> Result<String, baku_core::Error> {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join("templates");
    blocking(move || {
        std::fs::create_dir_all(&dir)?;
        Ok(dir.to_string_lossy().into_owned())
    })
    .await
}

/// The tools Baku and the projects need, found or not (Settings › Prerequisites).
#[tauri::command]
pub async fn prerequisites_check() -> Result<Vec<baku_core::prerequisites::Probe>, baku_core::Error>
{
    tauri::async_runtime::spawn_blocking(baku_core::prerequisites::check)
        .await
        .map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))
}

fn npm_blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, baku_core::Error> + Send + 'static,
) -> tauri::async_runtime::JoinHandle<Result<T, baku_core::Error>> {
    tauri::async_runtime::spawn_blocking(f)
}

fn joined<T>(
    result: Result<Result<T, baku_core::Error>, tauri::Error>,
) -> Result<T, baku_core::Error> {
    result.map_err(|e| baku_core::Error::new(baku_core::ErrorCode::Internal).detail(e))?
}

/// npm packages: a search of the folder's registry (`.npmrc`), `size` results from `from`.
#[tauri::command]
pub async fn npm_search(
    folder: String,
    query: String,
    size: Option<usize>,
    from: Option<usize>,
) -> Result<Vec<baku_core::npm::NpmSearchHit>, baku_core::Error> {
    joined(
        npm_blocking(move || {
            baku_core::npm::search_from(
                std::path::Path::new(&folder),
                &query,
                size.unwrap_or(30),
                from.unwrap_or(0),
            )
        })
        .await,
    )
}

/// npm packages: the registries and `.npmrc` files of a folder (tokens never answered).
#[tauri::command]
pub async fn npm_sources(folder: String) -> Result<baku_core::npm::NpmSources, baku_core::Error> {
    joined(npm_blocking(move || Ok(baku_core::npm::sources(std::path::Path::new(&folder)))).await)
}

/// npm packages: versions, dist-tags and deprecations of each package.
#[tauri::command]
pub async fn npm_metadata(
    folder: String,
    names: Vec<String>,
) -> Result<Vec<baku_core::npm::NpmVersions>, baku_core::Error> {
    joined(
        npm_blocking(move || {
            Ok(baku_core::npm::metadata(
                std::path::Path::new(&folder),
                &names,
            ))
        })
        .await,
    )
}

/// npm packages: the details of one version.
#[tauri::command]
pub async fn npm_version(
    folder: String,
    name: String,
    version: String,
) -> Result<baku_core::npm::NpmVersionDetails, baku_core::Error> {
    joined(
        npm_blocking(move || {
            baku_core::npm::version_details(std::path::Path::new(&folder), &name, &version)
        })
        .await,
    )
}

/// npm packages: known vulnerabilities of the given versions (as `npm audit`).
#[tauri::command]
pub async fn npm_advisories(
    folder: String,
    packages: std::collections::BTreeMap<String, Vec<String>>,
) -> Result<std::collections::BTreeMap<String, Vec<baku_core::npm::NpmAdvisory>>, baku_core::Error>
{
    joined(
        npm_blocking(move || baku_core::npm::advisories(std::path::Path::new(&folder), &packages))
            .await,
    )
}
