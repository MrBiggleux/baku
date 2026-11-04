//! Integration test of the TypeScript / JavaScript server (`typescript-language-server` with
//! the pinned TypeScript, issue #27) through the LSP manager: a temporary project with a
//! `tsconfig.json` in the main root, and an attached folder with its own (server key
//! `typescript@ui`).
//!
//! Skipped (passes without doing anything) unless both tools are in `BAKU_TOOLS_DIR` (a Baku
//! tools folder: `<name>/<version>/`); with `BAKU_TOOLS_DOWNLOAD=1` they are downloaded there
//! first from the npm registry, with the checks of the manifest. Needs the system Node.js the
//! manifest asks for. Timings are printed (`-- --nocapture`) and recorded in
//! docs/performance.md:
//!
//! ```text
//! BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
//!   cargo test -p baku-core --test typescript -- --nocapture
//! ```

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::{typescript, EventSink, LspEvent, LspManager, Starter, TextChange};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

const TSCONFIG: &str = r#"{
  "compilerOptions": {
    "target": "es2022",
    "module": "es2022",
    "moduleResolution": "bundler",
    "lib": ["es2022"],
    "strict": true
  },
  "include": ["src"]
}
"#;

/// Line 0 declares `greet`.
const UTIL: &str = "export function greet(name: string): string {
  return `Hello, ${name}!`;
}

export const farewell = 'Goodbye';
";

/// Line 3 calls `greet` (character 23); line 4 is `[].` (completion at character 3).
const MAIN: &str = "import { greet } from './util';

const names: readonly string[] = ['Ada', 'Grace'];
export const message = greet(names[0]);
[].
";

/// The attached folder: a class and its use (line 3, character 30: `price`).
const MODEL: &str = "export class Product {
  constructor(readonly id: string, public price: number) {}
}
";
const SHOP: &str = "import { Product } from './model';

export const product = new Product('p1', 12);
export const price = product.price;
";

/// Entry points of the pinned tools in `BAKU_TOOLS_DIR`, downloaded first if asked.
fn tools() -> Option<(PathBuf, PathBuf, Option<String>)> {
    let dir = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR")?);
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let server = manifest.get(typescript::SERVER_TOOL)?;
    let ts = manifest.get(typescript::TYPESCRIPT_TOOL)?;
    let store = ToolStore::new(&dir);
    if std::env::var_os("BAKU_TOOLS_DOWNLOAD").is_some() {
        for spec in [server, ts] {
            let start = Instant::now();
            if store.installed(spec).is_none() {
                store
                    .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
                    .expect("download");
                eprintln!(
                    "{} {} downloaded and unpacked in {:.2} s",
                    spec.name,
                    spec.version,
                    start.elapsed().as_secs_f64()
                );
            }
        }
    }
    Some((
        store.installed(server)?,
        store.installed(ts)?,
        server.node_runtime.clone(),
    ))
}

struct Events(Mutex<Vec<LspEvent>>);

impl Events {
    fn wait(&self, timeout: Duration, found: impl Fn(&LspEvent) -> bool) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if self.0.lock().unwrap().iter().any(&found) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }
}

fn write(root: &Path, files: &[(&str, &str)]) {
    for (path, text) in files {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
}

#[test]
fn typescript_completes_and_navigates_across_files() {
    let Some((cli, tsserver, node_runtime)) = tools() else {
        eprintln!("skipped: typescript-language-server not installed (BAKU_TOOLS_DIR)");
        return;
    };
    let node = match baku_core::node::locate(node_runtime.as_deref().unwrap_or("0")) {
        Ok(node) => node,
        Err(e) => {
            eprintln!("skipped: {e}");
            return;
        }
    };

    let temp = tempfile::tempdir().unwrap();
    // Canonical: the server answers with resolved paths (/tmp may be a link).
    let base = temp.path().canonicalize().unwrap();
    let root = base.join("shop");
    let ui = base.join("ui");
    write(
        &root,
        &[
            ("tsconfig.json", TSCONFIG),
            ("src/util.ts", UTIL),
            ("src/main.ts", MAIN),
        ],
    );
    write(
        &ui,
        &[
            ("tsconfig.json", TSCONFIG),
            ("src/model.ts", MODEL),
            ("src/shop.ts", SHOP),
        ],
    );

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starter: Starter = Arc::new(move |request, _sink| {
        Ok(typescript::config(
            &node.executable,
            &cli,
            &tsserver,
            &request.root,
        ))
    });
    let manager = LspManager::new(HashMap::from([("typescript".to_owned(), starter)]), sink);
    let cancel = AtomicBool::new(false);
    let request = |key: &str, file: &str, method: &str, params: Value, version: i32| {
        manager
            .request(
                "tab",
                key,
                Some(file),
                Some(version),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };

    let file = "src/main.ts";
    let start = Instant::now();
    manager
        .open("tab", "typescript", &root, &root, file, 1, MAIN)
        .expect("server started");
    let started = start.elapsed();

    // Completion after `[].`: the members of an array (the first answer loads the project).
    let completion = Instant::now();
    let answer = request(
        "typescript",
        file,
        "textDocument/completion",
        json!({
            "position": { "line": 4, "character": 3 },
            "context": { "triggerKind": 2, "triggerCharacter": "." },
        }),
        1,
    );
    let first_completion = completion.elapsed();
    let items = answer
        .get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let map = items
        .iter()
        .find(|i| i["label"] == "map")
        .unwrap_or_else(|| panic!("no map in {} items", items.len()))
        .clone();
    // A second one, project loaded.
    let again = Instant::now();
    request(
        "typescript",
        file,
        "textDocument/completion",
        json!({ "position": { "line": 4, "character": 3 }, "context": { "triggerKind": 1 } }),
        1,
    );
    let warm_completion = again.elapsed();
    let resolved = request("typescript", file, "completionItem/resolve", map, 1);
    assert!(
        resolved.to_string().contains("callbackfn"),
        "resolve: {resolved}"
    );

    // Definition of `greet` in the other file: the relative path is added next to the URI.
    let definition_start = Instant::now();
    let definition = request(
        "typescript",
        file,
        "textDocument/definition",
        json!({ "position": { "line": 3, "character": 24 } }),
        1,
    );
    let definition_time = definition_start.elapsed();
    let location = &definition[0];
    let path = location
        .get("targetPath")
        .or_else(|| location.get("path"))
        .cloned();
    assert_eq!(path, Some(json!("src/util.ts")), "{definition}");
    let range = location
        .get("targetSelectionRange")
        .or_else(|| location.get("range"))
        .unwrap();
    assert_eq!(range["start"]["line"], 0, "{definition}");

    let hover = request(
        "typescript",
        file,
        "textDocument/hover",
        json!({ "position": { "line": 3, "character": 24 } }),
        1,
    );
    assert!(
        hover.to_string().contains("greet(name: string): string"),
        "hover: {hover}"
    );

    // Semantic tokens: `names` is a readonly variable declaration in the server's legend.
    let tokens = request(
        "typescript",
        file,
        "textDocument/semanticTokens/full",
        json!({}),
        1,
    );
    let data = tokens["data"].as_array().cloned().unwrap_or_default();
    assert!(data.len() >= 5 && data.len().is_multiple_of(5), "{tokens}");
    let legend = &manager.capabilities("tab", "typescript")["semanticTokensProvider"]["legend"];
    assert!(legend["tokenModifiers"]
        .as_array()
        .is_some_and(|m| m.contains(&json!("readonly"))));

    // A type error typed in the editor comes back as a published diagnostic.
    manager
        .change(
            "tab",
            "typescript",
            file,
            2,
            &[TextChange {
                start_line: 4,
                start_character: 0,
                end_line: 4,
                end_character: 3,
                text: "const count: number = 'three';".into(),
            }],
        )
        .unwrap();
    let change = Instant::now();
    let error_found = |e: &LspEvent| match e {
        LspEvent::Diagnostics {
            language,
            path,
            diagnostics,
            ..
        } => language == "typescript" && path == file && diagnostics.to_string().contains("2322"),
        _ => false,
    };
    assert!(
        events.wait(Duration::from_secs(30), error_found),
        "no TS2322 diagnostic"
    );
    let diagnostics = change.elapsed();

    // Auto-import: completing an export of another file adds its `import` once resolved.
    let other = "src/other.ts";
    // On disk first: a file the project does not include goes to an inferred project.
    write(&root, &[(other, "farew")]);
    manager
        .open("tab", "typescript", &root, &root, other, 1, "farew")
        .unwrap();
    let answer = request(
        "typescript",
        other,
        "textDocument/completion",
        json!({ "position": { "line": 0, "character": 5 }, "context": { "triggerKind": 1 } }),
        1,
    );
    let item = answer["items"]
        .as_array()
        .and_then(|items| items.iter().find(|i| i["label"] == "farewell"))
        .unwrap_or_else(|| panic!("no farewell: {answer}"))
        .clone();
    let resolved = request("typescript", other, "completionItem/resolve", item, 1);
    assert!(
        resolved["additionalTextEdits"]
            .to_string()
            .contains("import { farewell } from"),
        "auto-import: {resolved}"
    );

    let symbols = request(
        "typescript",
        file,
        "textDocument/documentSymbol",
        json!({}),
        2,
    );
    assert!(symbols.to_string().contains("message"), "{symbols}");

    // The attached folder has its own server, rooted in it: relative paths are its own.
    let attached = Instant::now();
    manager
        .open("tab", "typescript@ui", &ui, &root, "src/shop.ts", 1, SHOP)
        .expect("server of the attached folder");
    // First request of a new server: its semantic tokens, as the editor asks (a definition
    // asked before the project is loaded answers nothing: see lsp/typescript.rs).
    let tokens = request(
        "typescript@ui",
        "src/shop.ts",
        "textDocument/semanticTokens/full",
        json!({}),
        1,
    );
    assert!(tokens["data"].as_array().is_some_and(|d| !d.is_empty()));
    let definition = request(
        "typescript@ui",
        "src/shop.ts",
        "textDocument/definition",
        json!({ "position": { "line": 3, "character": 30 } }),
        1,
    );
    let attached_time = attached.elapsed();
    let location = &definition[0];
    assert_eq!(
        location
            .get("targetPath")
            .or_else(|| location.get("path"))
            .cloned(),
        Some(json!("src/model.ts")),
        "{definition}"
    );
    // Events of that server carry its key.
    assert!(events.wait(Duration::from_secs(10), |e| matches!(
        e,
        LspEvent::State { language, .. } if language == "typescript@ui"
    )));
    let references = request(
        "typescript@ui",
        "src/shop.ts",
        "textDocument/references",
        json!({ "position": { "line": 2, "character": 28 }, "context": { "includeDeclaration": true } }),
        1,
    );
    assert!(
        references.as_array().is_some_and(|r| r.len() >= 3),
        "{references}"
    );

    eprintln!(
        "typescript-language-server: started in {:.2} s, first completion (project load) \
         {:.2} s, then {:.0} ms; definition {:.0} ms; diagnostics {:.2} s after a change; \
         attached folder server + definition {:.2} s",
        started.as_secs_f64(),
        first_completion.as_secs_f64(),
        warm_completion.as_secs_f64() * 1000.0,
        definition_time.as_secs_f64() * 1000.0,
        diagnostics.as_secs_f64(),
        attached_time.as_secs_f64(),
    );
    let stop = Instant::now();
    manager.stop_all();
    eprintln!("stopped in {:.2} s", stop.elapsed().as_secs_f64());
}

/// A call of `greet` without its import (line 0, characters 21–32 are `greet('Ada')`), and a
/// badly spaced constant (line 1).
const USE: &str = "export const text = greet('Ada');
export const   twice=text+text ;
";

/// Code actions and formatting (issue #50): an import added by a quick fix (the edit comes with
/// the action), a constant extracted by a refactoring (a command: its edit comes back through
/// `workspace/applyEdit`), the imports organised, the document formatted.
#[test]
fn typescript_code_actions_and_formatting() {
    let Some((cli, tsserver, node_runtime)) = tools() else {
        eprintln!("skipped: typescript-language-server not installed (BAKU_TOOLS_DIR)");
        return;
    };
    let Ok(node) = baku_core::node::locate(node_runtime.as_deref().unwrap_or("0")) else {
        eprintln!("skipped: no Node.js");
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let file = "src/use.ts";
    write(
        &root,
        &[
            ("tsconfig.json", TSCONFIG),
            ("src/util.ts", UTIL),
            (file, USE),
        ],
    );
    // `BAKU_LSP_RECORD=<dir>`: the answers saved there (temporary root as `/w`), the fixtures
    // of src/editor/codeActions.test.ts.
    let root_uri = baku_core::lsp::path_to_uri(&root);
    let record = |name: &str, value: &Value| {
        if let Some(dir) = std::env::var_os("BAKU_LSP_RECORD") {
            let text = serde_json::to_string_pretty(value)
                .unwrap()
                .replace(&root_uri, "file:///w")
                .replace(&root.display().to_string(), "/w");
            std::fs::write(PathBuf::from(dir).join(format!("{name}.json")), text).unwrap();
        }
    };
    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starter: Starter = Arc::new(move |request, _sink| {
        Ok(typescript::config(
            &node.executable,
            &cli,
            &tsserver,
            &request.root,
        ))
    });
    let manager = LspManager::new(HashMap::from([("typescript".to_owned(), starter)]), sink);
    let cancel = AtomicBool::new(false);
    let request = |method: &str, params: Value| {
        manager
            .request(
                "tab",
                "typescript",
                Some(file),
                Some(1),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };
    let at = |line: u32, start: u32, end: u32| json!({ "start": { "line": line, "character": start }, "end": { "line": line, "character": end } });
    manager
        .open("tab", "typescript", &root, &root, file, 1, USE)
        .expect("server started");
    let missing = |e: &LspEvent| match e {
        LspEvent::Diagnostics { diagnostics, .. } => diagnostics.to_string().contains("2304"),
        _ => false,
    };
    assert!(
        events.wait(Duration::from_secs(30), missing),
        "no TS2304 diagnostic"
    );
    let diagnostic = events
        .0
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find_map(|e| match e {
            LspEvent::Diagnostics { diagnostics, .. } => diagnostics
                .as_array()
                .and_then(|d| d.iter().find(|d| d["code"] == 2304).cloned()),
            _ => None,
        })
        .unwrap();

    let fixes_start = Instant::now();
    let fixes = request(
        "textDocument/codeAction",
        json!({ "range": at(0, 20, 25), "context": { "diagnostics": [diagnostic], "triggerKind": 1 } }),
    );
    let fixes_time = fixes_start.elapsed();
    record("typescript-quickfixes", &fixes);
    let import = fixes
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|a| a["title"].as_str().is_some_and(|t| t.contains("./util")))
        })
        .unwrap_or_else(|| panic!("no import fix in {fixes}"));
    let change = &import["edit"]["documentChanges"][0];
    assert_eq!(change["textDocument"]["path"], file, "{import}");
    assert!(change["edits"].to_string().contains("import { greet }"));

    // Refactorings of `greet('Ada')`: a command, run by the server, which applies its edit.
    let refactors = request(
        "textDocument/codeAction",
        json!({ "range": at(0, 20, 32), "context": { "diagnostics": [], "only": ["refactor"], "triggerKind": 1 } }),
    );
    record("typescript-refactors", &refactors);
    let extract = refactors
        .as_array()
        .and_then(|a| {
            a.iter().find(|a| {
                a["kind"]
                    .as_str()
                    .is_some_and(|k| k.starts_with("refactor.extract.constant"))
            })
        })
        .unwrap_or_else(|| panic!("no constant extraction in {refactors}"));
    let command = &extract["command"];
    let command_start = Instant::now();
    let answer = request(
        "workspace/executeCommand",
        json!({ "command": command["command"], "arguments": command["arguments"] }),
    );
    let command_time = command_start.elapsed();
    record("typescript-command", &answer);
    let edits = answer["edits"].as_array().cloned().unwrap_or_default();
    assert_eq!(edits.len(), 1, "{answer}");
    assert_eq!(edits[0]["documentChanges"][0]["textDocument"]["path"], file);
    // Then the server asks to rename the new constant (`_typescript.rename`).
    assert_eq!(answer["rename"]["textDocument"]["path"], file, "{answer}");

    // Organise the imports of a file: typescript-language-server sorts and combines them (its
    // "remove unused" is a kind of its own), and only when asked for that kind (`only`).
    let other = "src/imports.ts";
    let imports = "import { greet, farewell } from './util';\nexport const x = greet('a');\n";
    write(&root, &[(other, imports)]);
    manager
        .open("tab", "typescript", &root, &root, other, 1, imports)
        .unwrap();
    let organize = manager
        .request(
            "tab",
            "typescript",
            Some(other),
            Some(1),
            "textDocument/codeAction",
            json!({ "range": at(0, 0, 0), "context": { "diagnostics": [], "only": ["source.organizeImports"], "triggerKind": 1 } }),
            &cancel,
        )
        .unwrap();
    record("typescript-organize", &organize);
    let action = &organize[0];
    assert!(
        action["kind"]
            .as_str()
            .is_some_and(|k| k.starts_with("source.organizeImports")),
        "{organize}"
    );
    assert!(
        action
            .to_string()
            .contains("import { farewell, greet } from"),
        "{organize}"
    );

    let format_start = Instant::now();
    let format = request(
        "textDocument/formatting",
        json!({ "options": { "tabSize": 2, "insertSpaces": true } }),
    );
    let format_time = format_start.elapsed();
    record("typescript-formatting", &format);
    assert!(format.as_array().is_some_and(|e| !e.is_empty()), "{format}");
    let range = request(
        "textDocument/rangeFormatting",
        json!({ "range": at(0, 0, 32), "options": { "tabSize": 2, "insertSpaces": true } }),
    );
    assert_eq!(range, json!([]), "line 0 is formatted already");

    eprintln!(
        "typescript-language-server code actions: quick fixes {:.0} ms, command with its edit \
         {:.0} ms, formatting {:.0} ms",
        fixes_time.as_secs_f64() * 1000.0,
        command_time.as_secs_f64() * 1000.0,
        format_time.as_secs_f64() * 1000.0,
    );
    manager.stop_all();
}
