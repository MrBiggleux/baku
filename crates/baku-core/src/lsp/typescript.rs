//! TypeScript and JavaScript server (issue #27): `typescript-language-server` (Apache-2.0 and
//! MIT, npm), an LSP front of `tsserver`, run with the system Node.js (ADR 0007). Both are
//! pinned in `src-tauri/tools.json` and downloaded on first use; the TypeScript of the
//! workspace (`node_modules/typescript`) is preferred when it has a `tsserver.js`, as VS Code
//! does with "Use Workspace Version": the diagnostics then match the project's `tsc`.
//!
//! One server per main tab and TypeScript root (the main root, and each attached folder with
//! its own `tsconfig.json`, `jsconfig.json` or `package.json`): `tsserver` finds the
//! `tsconfig.json` of each file itself, the root only decides the TypeScript used and the base
//! of the relative paths.
//!
//! Quirks found with 6.0.2 and TypeScript 6.0.3 (docs/performance.md):
//! - TypeScript 7 (the native port) has no `tsserver.js`: a workspace on TypeScript 7 gets
//!   Baku's TypeScript 6 (the server says so in a warning, logged);
//! - diagnostics are **published** (after a short delay), never pulled;
//! - the first request on a document waits for its project to load (a few seconds for a large
//!   Angular workspace); later ones answer in milliseconds. Except `definition`: asked first,
//!   before the project is loaded, it answers `[]` (the editor asks for the symbols and the
//!   semantic tokens first, which load it);
//! - semantic tokens only exist for TypeScript and JavaScript (not for `.json` or `.html`), with
//!   its own legend (`member` for methods) and modifiers (`readonly`, `declaration`,
//!   `defaultLibrary`…), mapped by the UI (src/editor/semantic.ts).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::server::ServerConfig;

/// Name of the server in the manifest.
pub const SERVER_TOOL: &str = "typescript-language-server";
/// Name of TypeScript in the manifest (used when the workspace has none).
pub const TYPESCRIPT_TOOL: &str = "typescript";
/// Oldest TypeScript of a workspace that is used instead of Baku's.
const MIN_WORKSPACE_TYPESCRIPT: [u32; 3] = [4, 0, 0];

/// LSP `languageId` of a document, from its extension.
pub fn language_id(path: &str) -> &'static str {
    let extension = path
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "tsx" => "typescriptreact",
        "jsx" => "javascriptreact",
        "js" | "mjs" | "cjs" => "javascript",
        _ => "typescript",
    }
}

/// `tsserver.js` of the workspace's own TypeScript, in `root` or a parent folder (a monorepo
/// installs it at its top), if it is recent enough. TypeScript 7 has none.
pub fn workspace_tsserver(root: &Path) -> Option<PathBuf> {
    for dir in root.ancestors() {
        let package = dir.join("node_modules").join("typescript");
        let tsserver = package.join("lib").join("tsserver.js");
        if !tsserver.is_file() {
            continue;
        }
        let version = std::fs::read_to_string(package.join("package.json"))
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .and_then(|json| json.get("version")?.as_str().map(str::to_owned))?;
        return (crate::node::version_key(&version) >= MIN_WORKSPACE_TYPESCRIPT)
            .then_some(tsserver);
    }
    None
}

/// Answers of `workspace/configuration`: the server asks for `formattingOptions` per file
/// (organize imports, auto-imports); `null` keeps its defaults (4 spaces) until Baku has
/// per-language editor settings.
fn configuration(_section: &str) -> Value {
    Value::Null
}

/// Configuration of the server for a root: `node <cli.mjs> --stdio`, with the `tsserver.js`
/// to use (the workspace's, or Baku's).
pub fn config(node: &Path, cli: &Path, tsserver: &Path, root: &Path) -> ServerConfig {
    ServerConfig {
        language: "typescript".into(),
        key: "typescript".into(),
        language_id,
        name: "TypeScript".into(),
        program: node.to_owned(),
        args: vec![
            cli.display().to_string(),
            "--stdio".into(),
            // Warnings and errors only (`window/logMessage`, in Baku's log).
            "--log-level".into(),
            if std::env::var_os("BAKU_LSP_TRACE").is_some() {
                "4"
            } else {
                "2"
            }
            .into(),
        ],
        cwd: root.to_owned(),
        env: Vec::new(),
        root: root.to_owned(),
        initialization_options: json!({
            "hostInfo": "baku",
            "tsserver": { "path": tsserver },
            // No `npm install` of `@types/*` packages behind the user's back.
            "disableAutomaticTypingAcquisition": true,
            "preferences": {
                "includeCompletionsForModuleExports": true,
                "includeCompletionsForImportStatements": true,
                "includeCompletionsWithSnippetText": true,
                "includeAutomaticOptionalChainCompletions": true,
                "importModuleSpecifierPreference": "shortest",
                "quotePreference": "auto",
                // Inlay hints (shown as the editor's setting says): parameter names of
                // literals, types of parameters, returns and properties the code leaves out.
                "includeInlayParameterNameHints": "literals",
                "includeInlayParameterNameHintsWhenArgumentMatchesName": false,
                "includeInlayFunctionParameterTypeHints": true,
                "includeInlayVariableTypeHints": true,
                "includeInlayVariableTypeHintsWhenTypeMatchesName": false,
                "includeInlayPropertyDeclarationTypeHints": true,
                "includeInlayFunctionLikeReturnTypeHints": true,
                "includeInlayEnumMemberValueHints": true,
            },
        }),
        configuration: Arc::new(configuration),
        after_initialized: Vec::new(),
        ready_notification: None,
        // Not needed: tsserver loads the project on the first request.
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_ids_of_the_documents() {
        assert_eq!(language_id("src/app/app.component.ts"), "typescript");
        assert_eq!(language_id("@ui/src/main.mts"), "typescript");
        assert_eq!(language_id("App.TSX"), "typescriptreact");
        assert_eq!(language_id("index.cjs"), "javascript");
        assert_eq!(language_id("view.jsx"), "javascriptreact");
    }

    #[test]
    fn prefers_the_typescript_of_the_workspace() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("apps/web");
        std::fs::create_dir_all(&root).unwrap();
        assert_eq!(workspace_tsserver(&root), None);

        // Installed at the top of a monorepo.
        let package = temp.path().join("node_modules/typescript");
        std::fs::create_dir_all(package.join("lib")).unwrap();
        std::fs::write(package.join("lib/tsserver.js"), "").unwrap();
        std::fs::write(package.join("package.json"), r#"{ "version": "5.7.3" }"#).unwrap();
        assert_eq!(
            workspace_tsserver(&root),
            Some(package.join("lib/tsserver.js"))
        );

        // Too old: Baku's own.
        std::fs::write(package.join("package.json"), r#"{ "version": "3.9.7" }"#).unwrap();
        assert_eq!(workspace_tsserver(&root), None);
    }

    #[test]
    fn starts_with_the_chosen_tsserver() {
        let config = config(
            Path::new("/usr/bin/node"),
            Path::new("/tools/tls/lib/cli.mjs"),
            Path::new("/w/node_modules/typescript/lib/tsserver.js"),
            Path::new("/w"),
        );
        assert_eq!(config.args[..2], ["/tools/tls/lib/cli.mjs", "--stdio"]);
        assert_eq!(
            config.initialization_options["tsserver"]["path"],
            "/w/node_modules/typescript/lib/tsserver.js"
        );
        assert_eq!(
            config.initialization_options["disableAutomaticTypingAcquisition"],
            true
        );
        assert!(config.ready_notification.is_none());
    }
}
