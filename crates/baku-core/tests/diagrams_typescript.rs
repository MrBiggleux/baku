//! What the class and usage diagrams (issue #54) ask typescript-language-server, on a small
//! temporary project: the call hierarchy (prepare, incoming and outgoing calls), and, as the
//! server has no type hierarchy, the fallback of `src/lib/diagrams/classes.ts`: document symbols,
//! `implementation` of a base type (its subtypes) and `definition` of a name of an `extends`
//! clause (its supertype). Item parameters are sent back with the `path` the engine adds, as the
//! UI does. With `BAKU_RECORD_DIAGRAMS=<file>`, the answers are written there (the fixture of
//! `src/lib/diagrams/classes.test.ts` and `usages.test.ts`).
//!
//! Skipped unless the tools are in `BAKU_TOOLS_DIR` (see tests/typescript.rs); timings printed
//! with `-- --nocapture` and recorded in docs/performance.md:
//!
//! ```text
//! BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
//!   cargo test -p baku-core --test diagrams_typescript -- --nocapture
//! ```

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use baku_core::lsp::{typescript, EventSink, LspManager, Starter};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

const TSCONFIG: &str = r#"{
  "compilerOptions": { "target": "es2022", "module": "es2022", "moduleResolution": "bundler", "strict": true },
  "include": ["src"]
}
"#;

/// Line 0: `Shape`; line 4: `Base` (character 22); lines 9 and 15: `Circle`, `Square`.
const SHAPES: &str = "export interface Shape {
  area(): number;
}

export abstract class Base implements Shape {
  abstract area(): number;
  describe(): string { return `${this.area()}`; }
}

export class Circle extends Base {
  constructor(private radius: number) { super(); }
  area(): number { return Math.PI * this.radius ** 2; }
}

export class Square extends Base {
  side = 2;
  area(): number { return this.side * this.side; }
}
";

/// Line 2: `total` (character 16); line 6: `run`.
const MAIN: &str = "import { Circle, Square, type Shape } from './shapes';

export function total(shapes: Shape[]): number {
  return shapes.reduce((sum, s) => sum + s.area(), 0);
}

export function run(): number {
  return total([new Circle(1), new Square()]);
}
";

fn tools() -> Option<(PathBuf, PathBuf, Option<String>)> {
    let dir = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR")?);
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let server = manifest.get(typescript::SERVER_TOOL)?;
    let ts = manifest.get(typescript::TYPESCRIPT_TOOL)?;
    let store = ToolStore::new(&dir);
    if std::env::var_os("BAKU_TOOLS_DOWNLOAD").is_some() {
        for spec in [server, ts] {
            if store.installed(spec).is_none() {
                store
                    .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
                    .expect("download");
            }
        }
    }
    Some((
        store.installed(server)?,
        store.installed(ts)?,
        server.node_runtime.clone(),
    ))
}

fn write(root: &Path, files: &[(&str, &str)]) {
    for (path, text) in files {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
}

/// Names of the items of a hierarchy answer (`from` or `to` of each call).
fn names(answer: &Value, side: &str) -> Vec<String> {
    let mut out: Vec<String> = answer
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|call| call[side]["name"].as_str().map(str::to_owned))
        .collect();
    out.sort();
    out
}

fn paths_and_lines(answer: &Value) -> Vec<(String, u64)> {
    let mut out: Vec<(String, u64)> = answer
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| {
            let path = l.get("targetPath").or_else(|| l.get("path"))?.as_str()?;
            let range = l.get("targetSelectionRange").or_else(|| l.get("range"))?;
            Some((path.to_owned(), range["start"]["line"].as_u64()?))
        })
        .collect();
    out.sort();
    out
}

#[test]
fn typescript_answers_the_diagram_requests() {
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
    let root = temp.path().canonicalize().unwrap();
    write(
        &root,
        &[
            ("tsconfig.json", TSCONFIG),
            ("src/shapes.ts", SHAPES),
            ("src/main.ts", MAIN),
        ],
    );
    let sink: EventSink = Arc::new(|_| {});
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
    let timings = Mutex::new(Vec::<(String, f64)>::new());
    let recorded = Mutex::new(Vec::<Value>::new());
    let request = |file: Option<&str>, method: &str, params: Value| {
        let start = Instant::now();
        let answer = manager
            .request(
                "tab",
                "typescript",
                file,
                file.map(|_| 1),
                method,
                params.clone(),
                &cancel,
            )
            .unwrap();
        recorded.lock().unwrap().push(json!({
            "file": file,
            "method": method,
            "params": params,
            "answer": answer.clone(),
        }));
        timings
            .lock()
            .unwrap()
            .push((method.to_owned(), start.elapsed().as_secs_f64() * 1000.0));
        answer
    };

    for (file, text) in [("src/shapes.ts", SHAPES), ("src/main.ts", MAIN)] {
        manager
            .open("tab", "typescript", &root, &root, file, 1, text)
            .expect("server started");
    }
    let capabilities = manager.capabilities("tab", "typescript");
    assert_eq!(capabilities["callHierarchyProvider"], json!(true));
    // No type hierarchy in typescript-language-server: the diagram falls back.
    assert!(capabilities.get("typeHierarchyProvider").is_none());

    // Class diagram fallback: the types of a file…
    let symbols = request(
        Some("src/shapes.ts"),
        "textDocument/documentSymbol",
        json!({}),
    );
    let mut types: Vec<(String, u64)> = symbols
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            (
                s["name"].as_str().unwrap().to_owned(),
                s["kind"].as_u64().unwrap(),
            )
        })
        .collect();
    types.sort();
    // Class 5, interface 11.
    assert_eq!(
        types,
        [
            ("Base".to_owned(), 5),
            ("Circle".to_owned(), 5),
            ("Shape".to_owned(), 11),
            ("Square".to_owned(), 5)
        ],
        "{symbols}"
    );
    // …the subtypes of `Base` (implementation; an abstract class is its own first answer, which
    // the diagram leaves out)…
    let subtypes = request(
        Some("src/shapes.ts"),
        "textDocument/implementation",
        json!({ "position": { "line": 4, "character": 22 } }),
    );
    assert_eq!(
        paths_and_lines(&subtypes),
        [
            ("src/shapes.ts".to_owned(), 4),
            ("src/shapes.ts".to_owned(), 9),
            ("src/shapes.ts".to_owned(), 14)
        ],
        "{subtypes}"
    );
    // …and the supertype named in `extends Base` (definition).
    let base = request(
        Some("src/shapes.ts"),
        "textDocument/definition",
        json!({ "position": { "line": 9, "character": 29 } }),
    );
    assert_eq!(
        paths_and_lines(&base),
        [("src/shapes.ts".to_owned(), 4)],
        "{base}"
    );

    // Usage diagram: the call hierarchy of `total`.
    let prepared = request(
        Some("src/main.ts"),
        "textDocument/prepareCallHierarchy",
        json!({ "position": { "line": 2, "character": 17 } }),
    );
    let item = prepared[0].clone();
    assert_eq!(item["name"], "total", "{prepared}");
    assert_eq!(item["path"], "src/main.ts", "{prepared}");
    let incoming = request(None, "callHierarchy/incomingCalls", json!({ "item": item }));
    assert_eq!(names(&incoming, "from"), ["run"], "{incoming}");
    assert_eq!(incoming[0]["from"]["path"], "src/main.ts");
    let outgoing = request(None, "callHierarchy/outgoingCalls", json!({ "item": item }));
    assert!(
        names(&outgoing, "to").contains(&"reduce".to_owned()),
        "{outgoing}"
    );
    let run = request(
        Some("src/main.ts"),
        "textDocument/prepareCallHierarchy",
        json!({ "position": { "line": 6, "character": 17 } }),
    );
    let calls = request(
        None,
        "callHierarchy/outgoingCalls",
        json!({ "item": run[0].clone() }),
    );
    let called = names(&calls, "to");
    assert!(called.contains(&"total".to_owned()), "{calls}");
    assert!(
        called.iter().any(|n| n == "Circle" || n == "constructor"),
        "{calls}"
    );
    // References of `area` in the interface: its implementations and its calls.
    let references = request(
        Some("src/shapes.ts"),
        "textDocument/references",
        json!({ "position": { "line": 1, "character": 3 }, "context": { "includeDeclaration": false } }),
    );
    let files: std::collections::BTreeSet<String> = paths_and_lines(&references)
        .into_iter()
        .map(|(path, _)| path)
        .collect();
    assert_eq!(
        files.into_iter().collect::<Vec<_>>(),
        ["src/main.ts", "src/shapes.ts"],
        "{references}"
    );

    // What the class diagram asks in the UI's replayed test: the definition of every base name
    // of shapes.ts, the implementations of every type, the symbols of main.ts.
    for (line, character) in [(4, 38), (9, 28), (14, 28)] {
        let answer = request(
            Some("src/shapes.ts"),
            "textDocument/definition",
            json!({ "position": { "line": line, "character": character } }),
        );
        assert!(!paths_and_lines(&answer).is_empty(), "{answer}");
    }
    for (line, character) in [(0, 17), (4, 22), (9, 13), (14, 13)] {
        request(
            Some("src/shapes.ts"),
            "textDocument/implementation",
            json!({ "position": { "line": line, "character": character } }),
        );
    }
    request(
        Some("src/main.ts"),
        "textDocument/documentSymbol",
        json!({}),
    );

    let timings = timings.into_inner().unwrap();
    let text: Vec<String> = timings
        .iter()
        .map(|(method, ms)| format!("{method} {ms:.0} ms"))
        .collect();
    eprintln!("typescript-language-server diagrams: {}", text.join(", "));
    // The answers, for the replayed test of the UI (src/lib/diagrams/fixtures/typescript.json).
    if let Some(out) = std::env::var_os("BAKU_RECORD_DIAGRAMS") {
        let record = json!({ "files": { "src/shapes.ts": SHAPES, "src/main.ts": MAIN },
            "capabilities": { "callHierarchyProvider": true }, "requests": recorded.into_inner().unwrap() });
        std::fs::write(out, serde_json::to_string_pretty(&record).unwrap()).unwrap();
    }
    manager.stop_all();
}
