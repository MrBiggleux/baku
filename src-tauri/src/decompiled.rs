//! Documents of compiled assemblies (issue #78, ADR 0015): the decompiled, metadata or embedded
//! documents Roslyn LS answers (`baku_core::lsp::decompiled`), read-only outside the workspace,
//! and their original sources by SourceLink (`baku_core::sourcelink`): the workspace host of the
//! tab reads the PDB (`pdb/sources`), the engine downloads from well-known hosts only, after the
//! UI asked the user (setting or question), into `<app cache>/sourcelink`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use baku_core::lsp::decompiled::{self, ExternalDocument, Origin};
use baku_core::sourcelink::{self, SourceDocuments};
use baku_core::{Error, ErrorCode};
use serde_json::json;
use tauri::Manager;

use crate::dotnet_host::host_for;

/// Reading a PDB takes milliseconds; the host may have to start first.
const PDB_TIMEOUT: Duration = Duration::from_secs(60);

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// `<app cache>/sourcelink`: the original sources downloaded.
fn cache(app: &tauri::AppHandle) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join("sourcelink")
}

/// Text and origin of a document of an assembly (absolute path in Roslyn's `MetadataAsSource`
/// folder, the SourceLink cache or the assembly explorer's folder; any other path is refused).
#[tauri::command]
pub async fn decompiled_read(
    app: tauri::AppHandle,
    path: String,
) -> Result<ExternalDocument, Error> {
    let explorer = crate::decompiler::explorer_folder(&app);
    tauri::async_runtime::spawn_blocking(move || {
        decompiled::read_with_explorer(Path::new(&path), &cache(&app), &explorer)
    })
    .await
    .map_err(internal)?
}

/// Source files of a type of an assembly with their SourceLink addresses, from its PDB (read by
/// the workspace host of the tab, started in `root` if needed). No network.
#[tauri::command]
pub async fn source_link_documents(
    app: tauri::AppHandle,
    tab_id: String,
    root: String,
    assembly: String,
    file: String,
    type_name: String,
) -> Result<SourceDocuments, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let host = host_for(&app, &tab_id, Path::new(&root))?;
        let answer: serde_json::Value = host.call(
            "pdb/sources",
            json!({ "assembly": file, "type": type_name }),
            PDB_TIMEOUT,
        )?;
        sourcelink::documents(&answer, &assembly, &type_name)
    })
    .await
    .map_err(internal)?
}

/// Downloads (or finds in the cache) the original source at `url`, the PDB's document `name` of
/// the assembly document `origin`; answers the path of the cached file. The UI calls it only
/// after the user agreed (setting, or a question each time).
#[tauri::command]
pub async fn source_link_fetch(
    app: tauri::AppHandle,
    url: String,
    name: String,
    origin: Origin,
) -> Result<String, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        sourcelink::fetch(&cache(&app), &url, &name, &origin, None)
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(internal)?
}
