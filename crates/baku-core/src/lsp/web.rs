//! HTML, CSS (SCSS, Less) and JSON servers (issue #72): VS Code's own servers as published by
//! `vscode-langservers-extracted` (MIT, npm), run with the system Node.js (ADR 0007). The
//! package is not bundled: its runtime packages are pinned beside it in `src-tauri/tools.json`
//! (`dependencies`) and installed into the `node_modules` of its tool folder (ADR 0003).
//!
//! One server per main tab and language (`html`, `css`, `json`), rooted in the main root: the
//! three know nothing of projects, so attached folders send their documents by absolute path.
//!
//! Behaviour found with 4.10.0:
//! - formatting only with `initializationOptions.provideFormatter`; the HTML and CSS servers
//!   read their options through `workspace/configuration` (sections `html`, `css`, `scss`,
//!   `less`), the JSON server only through `workspace/didChangeConfiguration` (sent once, after
//!   `initialized`: validation, formatting and the SchemaStore associations);
//! - diagnostics are **pulled** (LSP 3.17) by the CSS and JSON servers, and by the HTML server
//!   for the `<style>` and `<script>` blocks; HTML itself has no diagnostics;
//! - the HTML server's JavaScript mode loads TypeScript 4.9 (a dependency) but not its
//!   `lib.*.d.ts` (it looks for them outside its package): scripts get syntax checks and
//!   local completions, no DOM types;
//! - the JSON server fetches the schemas through the client (`vscode/content`, with
//!   `handledSchemaProtocols: ["file"]`): Baku downloads and caches them (schemas.rs).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::schemas::SchemaStore;
use super::server::ServerConfig;

/// Name of the package in the manifest.
pub const TOOL: &str = "vscode-langservers-extracted";

/// Languages of the package (server keys).
pub const LANGUAGES: [&str; 3] = ["html", "css", "json"];

/// Entry point of a server in the tool folder (`<tool>/lib/<language>-language-server/…`).
pub fn entry(tool_dir: &Path, language: &str) -> PathBuf {
    tool_dir
        .join("lib")
        .join(format!("{language}-language-server"))
        .join("node")
        .join(format!("{language}ServerMain.js"))
}

/// Lower-case extension of a path.
fn extension(path: &str) -> String {
    path.rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default()
}

/// Lower-case file name of a path.
fn file_name(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .next()
        .unwrap_or(path)
        .to_ascii_lowercase()
}

/// Files read as JSON with comments (same list as `jsonc` in src/editor/languages.ts).
const JSONC_FILES: &[&str] = &[
    "tsconfig.json",
    "jsconfig.json",
    "appsettings.json",
    "appsettings.development.json",
    "appsettings.production.json",
    "launchsettings.json",
    "devcontainer.json",
    "settings.json",
    "tasks.json",
    "launch.json",
];

/// `languageId` of a stylesheet.
pub fn css_language_id(path: &str) -> &'static str {
    match extension(path).as_str() {
        "scss" => "scss",
        "less" => "less",
        _ => "css",
    }
}

fn html_language_id(_path: &str) -> &'static str {
    "html"
}

/// `languageId` of a JSON document: `jsonc` (comments allowed) for `.jsonc` and the
/// configuration files that accept comments.
pub fn json_language_id(path: &str) -> &'static str {
    if extension(path) == "jsonc" || JSONC_FILES.contains(&file_name(path).as_str()) {
        "jsonc"
    } else {
        "json"
    }
}

/// Options of the CSS, SCSS and Less services (VS Code's defaults).
fn css_settings() -> Value {
    json!({
        "validate": true,
        "completion": {
            "triggerPropertyValueCompletion": true,
            "completePropertyWithSemicolon": true,
        },
        "hover": { "documentation": true, "references": true },
        "format": {
            "enable": true,
            "newlineBetweenSelectors": true,
            "newlineBetweenRules": true,
            "spaceAroundSelectorSeparator": false,
            "braceStyle": "collapse",
            "preserveNewLines": true,
        },
    })
}

/// Options of the HTML service (VS Code's defaults).
fn html_settings() -> Value {
    json!({
        "format": {
            "enable": true,
            "wrapLineLength": 120,
            "unformatted": "wbr",
            "contentUnformatted": "pre,code,textarea",
            "indentInnerHtml": false,
            "preserveNewLines": true,
            "indentHandlebars": false,
            "endWithNewline": false,
            "extraLiners": "head, body, /html",
            "wrapAttributes": "auto",
        },
        "suggest": { "html5": true },
        "validate": { "scripts": true, "styles": true },
        "autoClosingTags": true,
        "hover": { "documentation": true, "references": true },
    })
}

/// Answers of `workspace/configuration` for the HTML and CSS servers.
fn configuration(section: &str) -> Value {
    match section {
        "css" | "scss" | "less" => css_settings(),
        "html" => html_settings(),
        _ => json!({}),
    }
}

fn base(language: &str, name: &str, node: &Path, entry: &Path, root: &Path) -> ServerConfig {
    ServerConfig {
        language: language.into(),
        key: language.into(),
        language_id: html_language_id,
        name: name.into(),
        program: node.to_owned(),
        args: vec![entry.display().to_string(), "--stdio".into()],
        cwd: root.to_owned(),
        env: Vec::new(),
        root: root.to_owned(),
        initialization_options: json!({ "provideFormatter": true }),
        configuration: Arc::new(configuration),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

/// HTML server: `node htmlServerMain.js --stdio`, with its CSS and JavaScript modes.
pub fn html_config(node: &Path, entry: &Path, root: &Path) -> ServerConfig {
    let mut config = base("html", "HTML", node, entry, root);
    config.initialization_options = json!({
        "provideFormatter": true,
        "embeddedLanguages": { "css": true, "javascript": true },
    });
    config
}

/// CSS server, for `.css`, `.scss` and `.less` documents.
pub fn css_config(node: &Path, entry: &Path, root: &Path) -> ServerConfig {
    ServerConfig {
        language_id: css_language_id,
        ..base("css", "CSS", node, entry, root)
    }
}

/// Settings sent to the JSON server once it is initialised: validation and formatting on,
/// the schema associations of the SchemaStore catalogue (`[{ fileMatch, url }]`).
pub fn json_settings(associations: Vec<Value>) -> Value {
    json!({
        "settings": {
            "json": {
                "validate": { "enable": true },
                "format": { "enable": true },
                "keepLines": { "enable": false },
                "schemas": associations,
            },
        },
    })
}

/// JSON server: schemas fetched through Baku (`vscode/content`, cached by `schemas`).
pub fn json_config(
    node: &Path,
    entry: &Path,
    root: &Path,
    schemas: Arc<SchemaStore>,
    associations: Vec<Value>,
) -> ServerConfig {
    ServerConfig {
        language_id: json_language_id,
        initialization_options: json!({
            "provideFormatter": true,
            "handledSchemaProtocols": ["file"],
        }),
        after_initialized: vec![(
            "workspace/didChangeConfiguration".into(),
            json_settings(associations),
        )],
        requests: Some(Arc::new(move |method, params, notifier| match method {
            // The URI, sent by position (`["https://…"]`).
            "vscode/content" => {
                let uri = params.as_str().or_else(|| params.get(0)?.as_str());
                Some(schemas.content(uri.unwrap_or_default(), notifier))
            }
            _ => None,
        })),
        ..base("json", "JSON", node, entry, root)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_ids_of_the_documents() {
        assert_eq!(css_language_id("src/app.SCSS"), "scss");
        assert_eq!(css_language_id("theme.less"), "less");
        assert_eq!(css_language_id("@ui/site.css"), "css");
        assert_eq!(json_language_id("package.json"), "json");
        assert_eq!(
            json_language_id("src/Api/appsettings.Development.json"),
            "jsonc"
        );
        assert_eq!(json_language_id("C:\\w\\tsconfig.json"), "jsonc");
        assert_eq!(json_language_id(".vscode/extensions.jsonc"), "jsonc");
    }

    #[test]
    fn entry_points_of_the_three_servers() {
        let tool = Path::new("/tools/web/4.10.0");
        assert!(entry(tool, "json").ends_with("lib/json-language-server/node/jsonServerMain.js"));
        assert!(entry(tool, "css").ends_with("lib/css-language-server/node/cssServerMain.js"));
        assert!(entry(tool, "html").ends_with("lib/html-language-server/node/htmlServerMain.js"));
    }

    #[test]
    fn configures_formatting_and_schemas() {
        let store = Arc::new(SchemaStore::new(
            std::env::temp_dir().join("baku-test-schemas"),
        ));
        let associations =
            vec![json!({ "fileMatch": ["package.json"], "url": "https://x/p.json" })];
        let config = json_config(
            Path::new("node"),
            Path::new("json.js"),
            Path::new("/w"),
            store,
            associations,
        );
        assert_eq!(config.initialization_options["provideFormatter"], true);
        assert_eq!(
            config.initialization_options["handledSchemaProtocols"],
            json!(["file"])
        );
        let (method, settings) = &config.after_initialized[0];
        assert_eq!(method, "workspace/didChangeConfiguration");
        assert_eq!(
            settings["settings"]["json"]["schemas"][0]["url"],
            "https://x/p.json"
        );
        assert_eq!(settings["settings"]["json"]["validate"]["enable"], true);
        assert!(config.requests.is_some());
        let css = css_config(Path::new("node"), Path::new("css.js"), Path::new("/w"));
        assert_eq!((css.configuration)("scss")["validate"], true);
        assert_eq!((css.language_id)("a.less"), "less");
        let html = html_config(Path::new("node"), Path::new("html.js"), Path::new("/w"));
        assert_eq!((html.configuration)("html")["format"]["enable"], true);
        assert_eq!((html.configuration)("javascript"), json!({}));
    }
}
