//! Assembly explorer (ADR 0015, P2-M8): the diagnostics host's decompiler (ICSharpCode.Decompiler)
//! reads an assembly's types and members, and decompiles a type or a member to C# or IL into
//! `<app cache>/decompiled`, opened by the UI as a read-only `decompiled:` document
//! (`decompiled.rs` reads that folder too).

use std::path::{Path, PathBuf};
use std::time::Duration;

use baku_core::lsp::decompiled::{explorer_document, EXPLORER_FOLDER};
use baku_core::{Error, ErrorCode};
use serde_json::{json, Value};
use tauri::Manager;

use crate::diagnostics::call;

/// Loading a large assembly resolves its references; decompiling a large type takes seconds.
const TIMEOUT: Duration = Duration::from_secs(120);

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// `<app cache>/decompiled`: the explorer's documents.
pub fn explorer_folder(app: &tauri::AppHandle) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join(EXPLORER_FOLDER)
}

/// The newest build output of each project of a workspace (`projects` relative to `root`).
#[tauri::command]
pub async fn decompiler_outputs(root: String, projects: Vec<String>) -> Result<Vec<String>, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::assemblies::project_outputs(Path::new(&root), &projects)
            .into_iter()
            .map(|p| p.display().to_string())
            .collect()
    })
    .await
    .map_err(internal)
}

/// An assembly: name, version, target framework, references and types, and the debugging
/// symbols Baku generated for it (`symbols`, while its PDB is Baku's).
#[tauri::command]
pub async fn decompiler_load(app: tauri::AppHandle, path: String) -> Result<Value, Error> {
    let mut answer = call(
        app.clone(),
        "assembly/load",
        json!({ "path": path }),
        TIMEOUT,
    )
    .await?;
    let explorer = explorer_folder(&app);
    let symbols = tauri::async_runtime::spawn_blocking(move || {
        baku_core::symbols::of(&explorer, Path::new(&path))
    })
    .await
    .map_err(internal)?;
    if let (Some(set), Some(object)) = (symbols, answer.as_object_mut()) {
        object.insert(
            "symbols".into(),
            serde_json::to_value(set).map_err(internal)?,
        );
    }
    Ok(answer)
}

/// Generates debugging symbols for an assembly without its own (ADR 0015): a PDB of the
/// decompiled assembly written next to it, its sources in `<app cache>/decompiled/symbols`.
/// The debug sessions started afterwards stop in those sources.
#[tauri::command]
pub async fn decompiler_symbols(app: tauri::AppHandle, path: String) -> Result<Value, Error> {
    let folder = baku_core::symbols::folder(&explorer_folder(&app), Path::new(&path));
    call(
        app,
        "assembly/symbols",
        json!({ "path": path, "folder": folder.display().to_string() }),
        Duration::from_secs(900),
    )
    .await?;
    let set = baku_core::symbols::read(&folder).ok_or_else(|| internal("no manifest"))?;
    serde_json::to_value(set).map_err(internal)
}

/// Removes the debugging symbols generated for an assembly (its PDB only while it is Baku's).
#[tauri::command]
pub async fn decompiler_symbols_remove(app: tauri::AppHandle, path: String) -> Result<(), Error> {
    let explorer = explorer_folder(&app);
    tauri::async_runtime::spawn_blocking(move || {
        baku_core::symbols::remove(&explorer, Path::new(&path))
    })
    .await
    .map_err(internal)?
}

/// Members of the assemblies whose name contains `query` (200 at most).
#[tauri::command]
pub async fn decompiler_search(
    app: tauri::AppHandle,
    paths: Vec<String>,
    query: String,
) -> Result<Value, Error> {
    call(
        app,
        "assembly/search",
        json!({ "paths": paths, "query": query, "limit": 200 }),
        TIMEOUT,
    )
    .await
}

/// The assembly decompiled as a project into `directory` (empty or new); answers the `.csproj`.
#[tauri::command]
pub async fn decompiler_save_project(
    app: tauri::AppHandle,
    path: String,
    directory: String,
) -> Result<String, Error> {
    let answer = call(
        app,
        "assembly/saveProject",
        json!({ "path": path, "directory": directory }),
        Duration::from_secs(600),
    )
    .await?;
    answer
        .get("project")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| internal("no project"))
}

/// Members of a type (its reflection name).
#[tauri::command]
pub async fn decompiler_members(
    app: tauri::AppHandle,
    path: String,
    type_name: String,
) -> Result<Value, Error> {
    call(
        app,
        "assembly/members",
        json!({ "path": path, "type": type_name }),
        TIMEOUT,
    )
    .await
}

/// A debugger frame without source (ADR 0015): the type of the frame's method decompiled to C#
/// (`frame`: its name as the debugger writes it), written like the explorer's documents; answers
/// the document's path and the line of the method.
#[tauri::command]
pub async fn decompiler_frame(
    app: tauri::AppHandle,
    path: String,
    frame: String,
) -> Result<Value, Error> {
    let answer = call(
        app.clone(),
        "assembly/frame",
        json!({ "path": path, "frame": frame }),
        TIMEOUT,
    )
    .await?;
    let text = answer
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| internal("no text"))?
        .to_owned();
    let type_name = answer
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| internal("no type"))?
        .to_owned();
    let target = explorer_document(
        &explorer_folder(&app),
        Path::new(&path),
        &type_name,
        None,
        "csharp",
    );
    let line = answer.get("line").cloned().unwrap_or(Value::Null);
    let member = answer.get("member").cloned().unwrap_or(Value::Null);
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(folder) = target.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(&target, text)?;
        Ok::<_, Error>(json!({
            "path": target.display().to_string(),
            "type": type_name,
            "member": member,
            "line": line,
        }))
    })
    .await
    .map_err(internal)?
}

/// Decompiles a type, or one of its members (`member`: metadata token and name), to C# or IL
/// (`language`: `csharp` | `il`); answers the absolute path of the document written
/// (`{ path, line? }`). In C#, an assembly with generated symbols opens their source of the
/// type instead (the lines the debugger knows), at the member's line.
#[tauri::command]
pub async fn decompiler_open(
    app: tauri::AppHandle,
    path: String,
    type_name: String,
    member: Option<i32>,
    member_name: Option<String>,
    language: String,
) -> Result<Value, Error> {
    let language = if language == "il" { "il" } else { "csharp" };
    if language == "csharp" {
        let explorer = explorer_folder(&app);
        let (assembly, wanted) = (path.clone(), type_name.clone());
        let found = tauri::async_runtime::spawn_blocking(move || {
            let set = baku_core::symbols::of(&explorer, Path::new(&assembly))?;
            let file = set.file_of_type(&wanted).filter(|f| f.is_file())?;
            Some((set.pdb, file))
        })
        .await
        .map_err(internal)?;
        if let Some((pdb, file)) = found {
            let line = match member {
                Some(token) => call(
                    app.clone(),
                    "assembly/symbolLine",
                    json!({ "path": path, "pdb": pdb, "token": token }),
                    TIMEOUT,
                )
                .await
                .ok()
                .and_then(|answer| answer.get("line").cloned())
                .unwrap_or(Value::Null),
                None => Value::Null,
            };
            return Ok(json!({ "path": file.display().to_string(), "line": line }));
        }
    }
    let answer = call(
        app.clone(),
        "assembly/decompile",
        json!({ "path": path, "type": type_name, "member": member, "language": language }),
        TIMEOUT,
    )
    .await?;
    let text = answer
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| internal("no text"))?
        .to_owned();
    let target = explorer_document(
        &explorer_folder(&app),
        Path::new(&path),
        &type_name,
        member.map(|token| (member_name.as_deref().unwrap_or("member"), token)),
        language,
    );
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(folder) = target.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(&target, text)?;
        Ok::<_, Error>(json!({ "path": target.display().to_string() }))
    })
    .await
    .map_err(internal)?
}
