//! Integration test of the HTML, CSS and JSON servers of `vscode-langservers-extracted`
//! (issue #72) through the LSP manager: completion and diagnostics in each language, a JSON
//! schema given by Baku (`vscode/content`, from the SchemaStore cache) and formatting.
//!
//! Ignored by default: it needs the pinned package and its npm dependencies in
//! `BAKU_TOOLS_DIR` (a Baku tools folder: `<name>/<version>/`; downloaded there first with
//! `BAKU_TOOLS_DOWNLOAD=1`, with the checks of the manifest) and the system Node.js:
//!
//! ```text
//! BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
//!   cargo test -p baku-core --test web_servers -- --ignored --nocapture
//! ```

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::schemas::SchemaStore;
use baku_core::lsp::{web, EventSink, LspEvent, LspManager, Starter};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

/// Folder of the installed package, downloaded first if asked.
fn tool_dir() -> PathBuf {
    let dir = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR").expect("BAKU_TOOLS_DIR"));
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).unwrap();
    let spec = manifest.get(web::TOOL).expect("manifest");
    let store = ToolStore::new(&dir);
    if store.installed(spec).is_none() && std::env::var_os("BAKU_TOOLS_DOWNLOAD").is_some() {
        let start = Instant::now();
        store
            .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
            .expect("download");
        eprintln!(
            "{} {} and {} packages installed in {:.2} s",
            spec.name,
            spec.version,
            spec.dependencies.len(),
            start.elapsed().as_secs_f64()
        );
    }
    store.installed(spec).expect("installed");
    store.dir(spec)
}

struct Events(Mutex<Vec<LspEvent>>);

impl Events {
    /// Diagnostics last received for `path` once `found` accepts them.
    fn diagnostics(&self, path: &str, found: impl Fn(&[Value]) -> bool) -> Vec<Value> {
        let deadline = Instant::now() + Duration::from_secs(30);
        while Instant::now() < deadline {
            let last = self.0.lock().unwrap().iter().rev().find_map(|e| match e {
                LspEvent::Diagnostics {
                    path: p,
                    diagnostics,
                    ..
                } if p == path => diagnostics.as_array().cloned(),
                _ => None,
            });
            if let Some(last) = last.filter(|d| found(d)) {
                return last;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("no diagnostics for {path}");
    }
}

fn labels(answer: &Value) -> Vec<String> {
    let items = answer
        .get("items")
        .or(Some(answer))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    items
        .iter()
        .filter_map(|i| i["label"].as_str().map(str::to_owned))
        .collect()
}

fn messages(diagnostics: &[Value]) -> String {
    diagnostics
        .iter()
        .filter_map(|d| d["message"].as_str())
        .collect::<Vec<_>>()
        .join(" | ")
}

#[test]
#[ignore = "needs vscode-langservers-extracted in BAKU_TOOLS_DIR and Node.js"]
fn html_css_and_json_complete_and_report_problems() {
    let tool = tool_dir();
    let node = baku_core::node::locate("14").expect("Node.js").executable;
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();

    // A schema "downloaded" before (SchemaStore cache) and associated with `config.json`.
    let schemas = Arc::new(SchemaStore::new(root.join(".cache")));
    schemas.set_download(false);
    let schema_url = "https://example.test/config.schema.json";
    std::fs::create_dir_all(root.join(".cache")).unwrap();
    let cached = cache_file(&root.join(".cache"), schema_url);
    std::fs::write(
        &cached,
        r#"{ "type": "object", "properties": { "port": { "type": "number" }, "name": { "type": "string" } } }"#,
    )
    .unwrap();

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starters: HashMap<String, Starter> = web::LANGUAGES
        .iter()
        .map(|language| {
            let (node, tool, schemas) = (node.clone(), tool.clone(), schemas.clone());
            let language = *language;
            let starter: Starter = Arc::new(move |request, _| {
                let entry = web::entry(&tool, language);
                Ok(match language {
                    "html" => web::html_config(&node, &entry, &request.root),
                    "css" => web::css_config(&node, &entry, &request.root),
                    _ => web::json_config(
                        &node,
                        &entry,
                        &request.root,
                        schemas.clone(),
                        vec![json!({ "fileMatch": ["config.json"], "url": schema_url })],
                    ),
                })
            });
            (language.to_owned(), starter)
        })
        .collect();
    let manager = LspManager::new(starters, sink);
    let cancel = AtomicBool::new(false);
    let request = |language: &str, file: &str, method: &str, params: Value| {
        manager
            .request(
                "tab",
                language,
                Some(file),
                Some(1),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };
    let open = |language: &str, file: &str, text: &str| {
        let start = Instant::now();
        manager
            .open("tab", language, &root, &root, file, 1, text)
            .expect("server started");
        eprintln!(
            "{language}: opened in {:.2} s",
            start.elapsed().as_secs_f64()
        );
    };

    // CSS: property names, and an unknown property.
    let css = "a {\n  colr: red;\n  col\n}\n";
    open("css", "site.css", css);
    let answer = request(
        "css",
        "site.css",
        "textDocument/completion",
        json!({ "position": { "line": 2, "character": 5 }, "context": { "triggerKind": 1 } }),
    );
    assert!(labels(&answer).iter().any(|l| l == "color"), "{answer}");
    let found = events.diagnostics("site.css", |d| !d.is_empty());
    assert!(messages(&found).contains("Unknown property"), "{found:?}");

    // SCSS through the same server.
    open("css", "theme.scss", "$accent: red;\n.a {\n  color: \n}\n");
    let answer = request(
        "css",
        "theme.scss",
        "textDocument/completion",
        json!({ "position": { "line": 2, "character": 9 }, "context": { "triggerKind": 1 } }),
    );
    assert!(labels(&answer).iter().any(|l| l == "$accent"), "{answer}");

    // HTML: elements, and the problems of an embedded style sheet.
    let html = "<!DOCTYPE html>\n<html>\n<head><style>p { colr: red; }</style></head>\n<body>\n<di\n</body>\n</html>\n";
    open("html", "index.html", html);
    let answer = request(
        "html",
        "index.html",
        "textDocument/completion",
        json!({ "position": { "line": 4, "character": 3 }, "context": { "triggerKind": 1 } }),
    );
    assert!(labels(&answer).iter().any(|l| l == "div"), "{answer}");
    let found = events.diagnostics("index.html", |d| !d.is_empty());
    assert!(messages(&found).contains("Unknown property"), "{found:?}");
    let formatted = request(
        "html",
        "index.html",
        "textDocument/formatting",
        json!({ "options": { "tabSize": 2, "insertSpaces": true } }),
    );
    assert!(
        formatted.as_array().is_some_and(|e| !e.is_empty()),
        "{formatted}"
    );

    // JSON: a syntax error, then the schema given by Baku (from its cache).
    open("json", "data.json", "{ \"a\": 1, }\n");
    let found = events.diagnostics("data.json", |d| !d.is_empty());
    assert!(messages(&found).contains("Trailing comma"), "{found:?}");
    let config = "{\n  \"port\": \"eighty\",\n  \"\"\n}\n";
    open("json", "config.json", config);
    let found = events.diagnostics("config.json", |d| messages(d).contains("Incorrect type"));
    assert!(messages(&found).contains("number"), "{found:?}");
    let answer = request(
        "json",
        "config.json",
        "textDocument/completion",
        json!({ "position": { "line": 2, "character": 3 }, "context": { "triggerKind": 1 } }),
    );
    assert!(labels(&answer).iter().any(|l| l == "name"), "{answer}");
    let formatted = request(
        "json",
        "data.json",
        "textDocument/formatting",
        json!({ "options": { "tabSize": 2, "insertSpaces": true } }),
    );
    assert!(formatted.as_array().is_some(), "{formatted}");
    manager.stop_all();
}

/// Cache file of a schema URL (`schemas.rs`: SHA-256 of the URL).
fn cache_file(dir: &Path, url: &str) -> PathBuf {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(url.as_bytes());
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    dir.join(format!("{hex}.json"))
}
