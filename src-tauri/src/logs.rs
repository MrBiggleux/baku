//! Structured logs (issues #57, #60): views of `baku_core::logs` (Output channels in the
//! structured view, log files, folders and network streams in the viewer), owned by a main tab
//! (ADR 0009) and closed with it. Followed sources send `baku://logs` updates, one batch per
//! follower tick; heavy calls (opening, filters) run on the blocking pool. Also the network
//! reception (`baku_core::logs_ingest`), Loginu's .NET companion (`logs_dotnet`) and "Open in
//! Loginu" (`baku_core::loginu`).

use std::path::Path;

use baku_core::files::resolve_inside;
use baku_core::logs::{LogFacets, LogInfo, LogQuery, LogRow, LogStore, LogUpdate};
use baku_core::logs_dotnet::{CompanionSession, Companions, DotnetProcess, SqlLaunch};
use baku_core::logs_ingest::{self, Ingest, IngestSettings};
use baku_core::logs_view::{LogSourceKind, LogSourceSpec, LogSources, LogTrace};
use baku_core::{loginu, Error, ErrorCode};
use bestiaire_logingest::listen::IngestStatus;
use bestiaire_logingest::StreamInfo;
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

/// A source of a root: a relative file or folder path is resolved inside `root` (an absolute
/// one, picked in the system dialog, is kept: logs often live outside the workspace).
fn resolve(root: &str, mut spec: LogSourceSpec) -> Result<LogSourceSpec, Error> {
    if matches!(spec.kind, LogSourceKind::File | LogSourceKind::Folder)
        && !Path::new(&spec.path).is_absolute()
    {
        spec.path = resolve_inside(Path::new(root), &spec.path)?
            .display()
            .to_string();
    }
    Ok(spec)
}

/// Opens a view of several sources (files, folders, network streams), followed until closed.
#[tauri::command]
pub async fn logs_open(
    logs: State<'_, LogStore>,
    tab_id: String,
    root: String,
    sources: Vec<LogSourceSpec>,
) -> Result<LogInfo, Error> {
    let logs = logs.inner().clone();
    blocking(move || {
        let sources = sources
            .into_iter()
            .map(|s| resolve(&root, s))
            .collect::<Result<Vec<_>, _>>()?;
        logs.open(&tab_id, &sources)
    })
    .await
}

#[tauri::command]
pub async fn logs_add_source(
    logs: State<'_, LogStore>,
    id: String,
    root: String,
    source: LogSourceSpec,
) -> Result<LogUpdate, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.add_source(&id, &resolve(&root, source)?)).await
}

/// Removes a source (`source`) or a followed folder and its files (`folder`).
#[tauri::command]
pub async fn logs_remove_source(
    logs: State<'_, LogStore>,
    id: String,
    source: Option<usize>,
    folder: Option<usize>,
) -> Result<LogUpdate, Error> {
    let logs = logs.inner().clone();
    blocking(move || match (source, folder) {
        (_, Some(folder)) => logs.remove_folder(&id, folder),
        (Some(source), None) => logs.remove_source(&id, source),
        (None, None) => Err(Error::new(ErrorCode::InvalidData)),
    })
    .await
}

/// Clock offset (minutes) of a source, or of a folder and its files.
#[tauri::command]
pub async fn logs_set_offset(
    logs: State<'_, LogStore>,
    id: String,
    source: Option<usize>,
    folder: Option<usize>,
    minutes: i32,
) -> Result<LogUpdate, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.set_offset(&id, source, folder, minutes)).await
}

#[tauri::command]
pub async fn logs_sources(logs: State<'_, LogStore>, id: String) -> Result<LogSources, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.sources(&id)).await
}

/// Position of an event in the filtered view (selection and scroll kept while data arrives).
#[tauri::command]
pub async fn logs_locate(
    logs: State<'_, LogStore>,
    id: String,
    source: u16,
    index: u32,
) -> Result<Option<u32>, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.locate(&id, source, index)).await
}

#[tauri::command]
pub async fn logs_trace(
    logs: State<'_, LogStore>,
    id: String,
    source: u16,
    index: u32,
) -> Result<Option<LogTrace>, Error> {
    let logs = logs.inner().clone();
    blocking(move || logs.trace(&id, source, index)).await
}

/* ── Network reception and .NET companion (issue #60) ─────────────────────── */

/// Applies the reception settings (off by default; loopback unless `network`).
#[tauri::command]
pub async fn logs_ingest_configure(
    app: tauri::AppHandle,
    settings: IngestSettings,
) -> Result<IngestStatus, Error> {
    blocking(move || {
        use tauri::Manager;
        app.state::<Ingest>().configure(&settings)
    })
    .await
}

#[tauri::command]
pub fn logs_ingest_status(ingest: State<'_, Ingest>) -> IngestStatus {
    ingest.status()
}

/// Streams received (one per sender).
#[tauri::command]
pub fn logs_streams() -> Vec<StreamInfo> {
    logs_ingest::streams()
}

#[tauri::command]
pub fn logs_remove_stream(name: String) -> bool {
    logs_ingest::remove_stream(&name)
}

fn ingest_url(ingest: &Ingest) -> Result<String, Error> {
    ingest
        .local_url()
        .ok_or_else(|| Error::new(ErrorCode::IngestOff))
}

/// .NET processes the profiler can attach to (`path`: companion set in Settings, or empty).
#[tauri::command]
pub async fn logs_dotnet_processes(
    app: tauri::AppHandle,
    path: String,
) -> Result<Vec<DotnetProcess>, Error> {
    blocking(move || {
        use tauri::Manager;
        app.state::<Companions>().processes(&path)
    })
    .await
}

/// Profiles a .NET process: its stacks arrive as a stream through the HTTP reception.
#[tauri::command]
pub async fn logs_dotnet_profile(
    app: tauri::AppHandle,
    path: String,
    pid: u32,
    name: String,
) -> Result<CompanionSession, Error> {
    blocking(move || {
        use tauri::Manager;
        let url = ingest_url(&app.state::<Ingest>())?;
        app.state::<Companions>().profile(&path, pid, &name, &url)
    })
    .await
}

/// Starts a .NET application with SQL capture (EF queries as a stream).
#[tauri::command]
pub async fn logs_dotnet_launch(
    app: tauri::AppHandle,
    path: String,
    request: SqlLaunch,
) -> Result<CompanionSession, Error> {
    blocking(move || {
        use tauri::Manager;
        let url = ingest_url(&app.state::<Ingest>())?;
        app.state::<Companions>().launch(&path, &request, &url)
    })
    .await
}

#[tauri::command]
pub async fn logs_dotnet_stop(app: tauri::AppHandle, id: u32) -> Result<(), Error> {
    blocking(move || {
        use tauri::Manager;
        app.state::<Companions>().stop(id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub fn logs_dotnet_sessions(companions: State<'_, Companions>) -> Vec<CompanionSession> {
    companions.list()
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
