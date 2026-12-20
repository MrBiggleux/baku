//! Language Server Protocol client (ADR 0001, 0003, 0009): one server process per main tab
//! and language, started on the first document of that language and stopped with the tab.
//!
//! - `server`: a running server (process, JSON-RPC over stdio with `dotnet::rpc`, the
//!   `initialize` handshake, open documents and their versions, diagnostics pulled after
//!   each change, `$/progress`);
//! - `manager`: the servers of all tabs, started lazily, restarted with a backoff after a
//!   crash, stopped with their tab;
//! - `roslyn`: the C# server (Roslyn LS) and its non-standard handshake (`solution/open`,
//!   `project/open`, `workspace/projectInitializationComplete`);
//! - `typescript`: the TypeScript / JavaScript server (`typescript-language-server` on the
//!   system Node.js), one per TypeScript root of a tab (server keys `typescript@<folder>`);
//! - `angular`: the Angular server (`@angular/language-server`) for templates and components,
//!   next to the TypeScript server (server keys `angular`, `angular@<folder>`);
//! - `decompiled`: the documents of compiled assemblies Roslyn LS answers (decompiled C#,
//!   metadata, embedded sources), read-only outside the workspace (issue #78);
//! - `arduino`: arduino-language-server in front of Arduino's clangd, one per sketch folder
//!   (server keys `arduino@<folder>`, ADR 0019, E-M3);
//! - `native`: rust-analyzer (`rust`) and clangd (`cpp`), the machine's (ADR 0021);
//! - `web`: the HTML, CSS (SCSS, Less) and JSON servers of `vscode-langservers-extracted`
//!   (server keys `html`, `css`, `json`), with the JSON schemas of `schemas` (SchemaStore).
//!
//! The UI (src/editor/lsp.ts) converts between LSP and Monaco; this module forwards the
//! requests as they are, adding the document URI and a relative `path` next to every URI of
//! the results.

pub mod angular;
pub mod arduino;
pub mod decompiled;
mod manager;
pub mod native;
pub mod roslyn;
pub mod schemas;
mod server;
pub mod typescript;
pub mod web;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;

use crate::tools::InstallProgress;
use crate::Error;

pub use manager::{base_language, LspManager, StartRequest, Starter};
pub use server::{LanguageServer, Limits, Notifier, RequestHook, ServerConfig};

/// Life of a language server, shown in the status bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ServerState {
    /// The server is being downloaded (first use, ADR 0003).
    Downloading,
    Starting,
    /// Started; loading the solution or the projects.
    Loading,
    Ready,
    /// Crashed; started again after a delay.
    Restarting,
    /// Could not start, or crashed too often: `error` says why.
    Failed,
    Stopped,
}

/// Event sent to the UI (`baku://lsp`).
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum LspEvent {
    #[serde(rename_all = "camelCase")]
    State {
        tab_id: String,
        language: String,
        state: ServerState,
        /// Name of the server (`Roslyn`).
        server: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<Error>,
        /// A new process replaces a crashed one: the UI opens its documents again.
        restarted: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        download: Option<InstallProgress>,
    },
    /// Work done progress of the server (`$/progress`: loading projects, restore…).
    #[serde(rename_all = "camelCase")]
    Progress {
        tab_id: String,
        language: String,
        token: String,
        title: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        message: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        percentage: Option<u32>,
        done: bool,
    },
    /// Diagnostics of a document (pulled or published), LSP `Diagnostic[]` as they are.
    #[serde(rename_all = "camelCase")]
    Diagnostics {
        tab_id: String,
        language: String,
        /// Relative to the workspace root (`/` separators), or absolute outside of it.
        path: String,
        diagnostics: Value,
    },
    /// Problems of the latest project load (Roslyn LS: `Warning while loading …` in its log),
    /// sent each time the projects are loaded; empty when they all loaded cleanly.
    #[serde(rename_all = "camelCase")]
    LoadProblems {
        tab_id: String,
        language: String,
        problems: Vec<LoadProblem>,
    },
    /// The server asks to refresh something (`semantic-tokens`).
    #[serde(rename_all = "camelCase")]
    Refresh {
        tab_id: String,
        language: String,
        what: String,
    },
}

/// A problem met by the server while loading a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadProblem {
    /// The project file, relative to the workspace root (`/` separators) or absolute outside.
    pub project: String,
    /// An error (the project is not loaded) rather than a warning.
    pub error: bool,
    pub message: String,
}

/// Receives the events of every server (the Tauri layer emits them).
pub type EventSink = Arc<dyn Fn(LspEvent) + Send + Sync>;

/// A text change of a document (LSP `TextDocumentContentChangeEvent`, incremental): 0-based
/// lines and UTF-16 columns, as Monaco's (minus one).
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextChange {
    pub start_line: u32,
    pub start_character: u32,
    pub end_line: u32,
    pub end_character: u32,
    pub text: String,
}

impl TextChange {
    fn to_lsp(&self) -> Value {
        serde_json::json!({
            "range": {
                "start": { "line": self.start_line, "character": self.start_character },
                "end": { "line": self.end_line, "character": self.end_character },
            },
            "text": self.text,
        })
    }
}

/// Characters kept as they are in a `file:` URI path (RFC 3986 unreserved, and `/`).
fn keep(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'/')
}

/// `file:` URI of an absolute path, as VS Code writes them (`file:///C:/a%20b/c.cs`).
pub fn path_to_uri(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let mut out = String::from("file://");
    // `C:/x` → `/C:/x`; UNC `//server/share` keeps its host.
    let (prefix, rest) = match text.as_bytes() {
        [drive, b':', ..] if drive.is_ascii_alphabetic() => (
            format!("/{}:", drive.to_ascii_uppercase() as char),
            &text[2..],
        ),
        _ if text.starts_with("//") => (String::new(), &text[1..]),
        _ => (String::new(), text.as_str()),
    };
    out.push_str(&prefix);
    for byte in rest.bytes() {
        if keep(byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Path of a `file:` URI (`None` for other schemes).
pub fn uri_to_path(uri: &str) -> Option<PathBuf> {
    let rest = uri.strip_prefix("file://")?;
    let bytes = rest.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let digit = |b: u8| (b as char).to_digit(16);
            if let (Some(high), Some(low)) = (digit(bytes[i + 1]), digit(bytes[i + 2])) {
                decoded.push((high * 16 + low) as u8);
                i += 3;
                continue;
            }
        }
        decoded.push(bytes[i]);
        i += 1;
    }
    let text = String::from_utf8_lossy(&decoded).into_owned();
    // `/c:/x` (drive) → `c:/x`; `localhost/x` → `/x`; `server/share` → `//server/share`.
    let text = match text.as_bytes() {
        [b'/', drive, b':', ..] if drive.is_ascii_alphabetic() => text[1..].to_owned(),
        [b'/', ..] => text,
        _ => match text.split_once('/') {
            Some(("localhost", path)) => format!("/{path}"),
            Some(_) => format!("//{text}"),
            None => return None,
        },
    };
    Some(if cfg!(windows) {
        PathBuf::from(text.replace('/', "\\"))
    } else {
        PathBuf::from(text)
    })
}

/// Comparable form of a path: `/` separators, upper-case drive letter.
fn normalised(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    match text.as_bytes() {
        [drive, b':', ..] if drive.is_ascii_alphabetic() => {
            format!("{}{}", drive.to_ascii_uppercase() as char, &text[1..])
        }
        _ => text,
    }
}

/// Path shown to the UI: relative to `root` (`/` separators) when inside it, else absolute.
pub fn relative_path(root: &Path, path: &Path) -> String {
    let root = normalised(root);
    let path = normalised(path);
    let root = root.trim_end_matches('/');
    let inside = if cfg!(any(windows, target_os = "macos")) {
        // Case-insensitive file systems (by default).
        path.len() > root.len()
            && path.as_bytes()[root.len()] == b'/'
            && path[..root.len()].eq_ignore_ascii_case(root)
    } else {
        path.len() > root.len() && path.as_bytes()[root.len()] == b'/' && path.starts_with(root)
    };
    if inside {
        path[root.len() + 1..].to_owned()
    } else {
        path
    }
}

/// A `WorkspaceEdit` (answer of `textDocument/rename`, issue #41) in one shape for the UI: the
/// edits of its `changes` map (keyed by URI) become `documentChanges` entries
/// (`{ textDocument: { uri, version: null }, edits }`), whose URIs get their `path` like any
/// other. Resource operations (create, rename, delete a file) are not asked for by Baku.
pub fn normalise_workspace_edit(value: &mut Value) {
    let Value::Object(edit) = value else { return };
    let Some(Value::Object(changes)) = edit.remove("changes") else {
        return;
    };
    let mut documents = match edit.remove("documentChanges") {
        Some(Value::Array(documents)) => documents,
        _ => Vec::new(),
    };
    for (uri, edits) in changes {
        documents.push(serde_json::json!({
            "textDocument": { "uri": uri, "version": null },
            "edits": edits,
        }));
    }
    edit.insert("documentChanges".into(), Value::Array(documents));
}

/// Answers in the shapes the UI expects: the `WorkspaceEdit`s of a rename, of the code actions
/// (`textDocument/codeAction`, each action's `edit`) and of a resolved action
/// (`codeAction/resolve`) as `documentChanges` (`normalise_workspace_edit`).
pub fn normalise_answer(method: &str, result: &mut Value) {
    match method {
        "textDocument/rename" => normalise_workspace_edit(result),
        // `resolveFixAll`: Roslyn's "fix all" for a scope (`roslyn.client.fixAllCodeAction`).
        "codeAction/resolve" | "codeAction/resolveFixAll" => {
            if let Some(edit) = result.get_mut("edit") {
                normalise_workspace_edit(edit);
            }
        }
        "textDocument/codeAction" => {
            if let Value::Array(actions) = result {
                for edit in actions.iter_mut().filter_map(|a| a.get_mut("edit")) {
                    normalise_workspace_edit(edit);
                }
            }
        }
        _ => {}
    }
}

/// Adds `path` next to every `uri` (and `targetPath` next to every `targetUri`) of a result,
/// relative to the workspace root: the UI never parses URIs.
pub fn add_paths(value: &mut Value, root: &Path) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|v| add_paths(v, root)),
        Value::Object(map) => {
            for (key, target) in [("uri", "path"), ("targetUri", "targetPath")] {
                let path = map
                    .get(key)
                    .and_then(Value::as_str)
                    .and_then(uri_to_path)
                    .map(|p| relative_path(root, &p));
                if let Some(path) = path {
                    map.insert(target.into(), Value::String(path));
                }
            }
            map.values_mut().for_each(|v| add_paths(v, root));
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn converts_paths_and_uris() {
        assert_eq!(
            path_to_uri(Path::new("/tmp/a b/Prog#1.cs")),
            "file:///tmp/a%20b/Prog%231.cs"
        );
        assert_eq!(
            path_to_uri(Path::new("C:\\src\\é.cs")),
            "file:///C:/src/%C3%A9.cs"
        );
        let back = uri_to_path("file:///tmp/a%20b/Prog%231.cs").unwrap();
        assert_eq!(normalised(&back), "/tmp/a b/Prog#1.cs");
        let windows = uri_to_path("file:///c%3A/src/%C3%A9.cs").unwrap();
        assert_eq!(normalised(&windows), "C:/src/é.cs");
        assert_eq!(
            normalised(&uri_to_path("file://localhost/x/y").unwrap()),
            "/x/y"
        );
        assert_eq!(
            normalised(&uri_to_path("file://server/share/x").unwrap()),
            "//server/share/x"
        );
        assert!(uri_to_path("https://x/y").is_none());
        // Truncated escapes are kept as they are.
        assert_eq!(normalised(&uri_to_path("file:///a%2").unwrap()), "/a%2");
    }

    #[test]
    fn workspace_edits_in_one_shape() {
        let mut edit = json!({
            "changes": { "file:///w/A.cs": [{ "newText": "B" }] },
            "documentChanges": [{ "textDocument": { "uri": "file:///w/C.cs", "version": 3 }, "edits": [] }],
        });
        normalise_workspace_edit(&mut edit);
        add_paths(&mut edit, Path::new("/w"));
        assert!(edit.get("changes").is_none());
        let documents = edit["documentChanges"].as_array().unwrap();
        assert_eq!(documents.len(), 2);
        assert_eq!(documents[0]["textDocument"]["path"], "C.cs");
        assert_eq!(documents[1]["textDocument"]["path"], "A.cs");
        assert_eq!(documents[1]["edits"][0]["newText"], "B");
        let mut null = Value::Null;
        normalise_workspace_edit(&mut null);
        assert!(null.is_null());
    }

    #[test]
    fn code_action_edits_in_one_shape() {
        let mut actions = json!([
            { "title": "Add import", "edit": { "changes": { "file:///w/a.ts": [] } } },
            { "title": "Organize", "command": "_typescript.organizeImports" },
        ]);
        normalise_answer("textDocument/codeAction", &mut actions);
        assert_eq!(
            actions[0]["edit"]["documentChanges"][0]["textDocument"]["uri"],
            "file:///w/a.ts"
        );
        assert!(actions[1].get("edit").is_none());
        let mut resolved = json!({ "title": "Extract", "edit": { "changes": {} } });
        normalise_answer("codeAction/resolve", &mut resolved);
        assert_eq!(resolved["edit"], json!({ "documentChanges": [] }));
        let mut other = json!({ "changes": {} });
        normalise_answer("textDocument/hover", &mut other);
        assert!(other.get("changes").is_some());
    }

    #[test]
    fn relative_paths_inside_the_root_only() {
        let root = Path::new("/w/shop");
        assert_eq!(
            relative_path(root, Path::new("/w/shop/src/A.cs")),
            "src/A.cs"
        );
        assert_eq!(
            relative_path(root, Path::new("/w/shopping/A.cs")),
            "/w/shopping/A.cs"
        );
        // Drive letters compare in any case (Roslyn writes `c:`).
        assert_eq!(
            relative_path(Path::new("C:\\w"), Path::new("c:/w/A.cs")),
            "A.cs"
        );
    }

    #[test]
    fn adds_paths_next_to_uris() {
        let mut value = json!([
            { "uri": "file:///w/a.cs", "range": {} },
            { "targetUri": "file:///other/b.cs", "nested": [{ "uri": "untitled:x" }] },
        ]);
        add_paths(&mut value, Path::new("/w"));
        assert_eq!(value[0]["path"], "a.cs");
        assert_eq!(value[1]["targetPath"], "/other/b.cs");
        assert!(value[1]["nested"][0].get("path").is_none());
    }

    #[test]
    fn serialises_events_for_the_ui() {
        let event = LspEvent::Progress {
            tab_id: "t1".into(),
            language: "csharp".into(),
            token: "1".into(),
            title: "Loading projects".into(),
            message: None,
            percentage: Some(40),
            done: false,
        };
        assert_eq!(
            serde_json::to_value(event).unwrap(),
            json!({
                "kind": "progress", "tabId": "t1", "language": "csharp", "token": "1",
                "title": "Loading projects", "percentage": 40, "done": false,
            })
        );
    }
}
