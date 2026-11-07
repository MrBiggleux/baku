//! Integration test of the Rust and C/C++ servers (ADR 0020) through the LSP manager: the
//! machine's rust-analyzer on a Cargo workspace (completion, `cargo check` diagnostics on
//! save) and clangd on a CMake project configured with its compile commands (completion,
//! a diagnostic).
//!
//! Ignored by default: it needs cargo with the rust-analyzer component, clangd and cmake:
//!
//! ```text
//! cargo test -p baku-core --test native_servers -- --ignored --nocapture
//! ```

use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::{native, EventSink, LspEvent, LspManager, Starter};
use serde_json::{json, Value};

struct Events(Mutex<Vec<LspEvent>>);

impl Events {
    fn diagnostics(&self, path: &str, found: impl Fn(&[Value]) -> bool, wait: u64) -> Vec<Value> {
        let deadline = Instant::now() + Duration::from_secs(wait);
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
            std::thread::sleep(Duration::from_millis(100));
        }
        let all: Vec<String> = self
            .0
            .lock()
            .unwrap()
            .iter()
            .filter_map(|e| match e {
                LspEvent::Diagnostics {
                    path, diagnostics, ..
                } => Some(format!("{path}: {diagnostics}")),
                _ => None,
            })
            .collect();
        panic!("no diagnostics for {path}: {all:?}");
    }
}

fn labels(answer: &Value) -> Vec<String> {
    answer
        .get("items")
        .or(Some(answer))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|i| i["label"].as_str().map(|l| l.trim().to_owned()))
        .collect()
}

fn write(root: &Path, path: &str, text: &str) {
    let file = root.join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text).unwrap();
}

fn manager(events: &Arc<Events>) -> LspManager {
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let rust: Starter = Arc::new(|request, _| {
        let program = baku_core::native::rust_analyzer()?;
        Ok(native::rust_config(&program, &request.root, &[], false))
    });
    let cpp: Starter = Arc::new(|request, _| {
        let program = baku_core::native::clangd()?;
        let commands = baku_core::native::compile_commands_dir(&request.root);
        Ok(native::clangd_config(
            &program,
            &request.root,
            commands.as_deref(),
        ))
    });
    LspManager::new(
        HashMap::from([
            (native::RUST.to_owned(), rust),
            (native::CPP.to_owned(), cpp),
        ]),
        sink,
    )
}

#[test]
#[ignore = "needs cargo with rust-analyzer"]
fn rust_analyzer_completes_and_reports_cargo_check() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    write(
        &root,
        "Cargo.toml",
        "[package]\nname = \"demo\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
    );
    let main = "struct Order { total: u32 }\n\nfn main() {\n    let order = Order { total: 3 };\n    let text: String = order.total;\n    order.\n}\n";
    write(&root, "src/main.rs", main);

    let workspaces = baku_core::cargo::discover(&root).expect("cargo metadata");
    assert_eq!(workspaces[0].packages[0].name, "demo");

    let events = Arc::new(Events(Mutex::default()));
    let manager = manager(&events);
    let start = Instant::now();
    manager
        .open("tab", "rust", &root, &root, "src/main.rs", 1, main)
        .expect("rust-analyzer started");
    eprintln!(
        "rust-analyzer: opened in {:.2} s",
        start.elapsed().as_secs_f64()
    );
    let cancel = AtomicBool::new(false);
    // Completion once the workspace is loaded (asked again while it indexes).
    let deadline = Instant::now() + Duration::from_secs(120);
    loop {
        let answer = manager
            .request(
                "tab",
                "rust",
                Some("src/main.rs"),
                Some(1),
                "textDocument/completion",
                json!({ "position": { "line": 5, "character": 10 }, "context": { "triggerKind": 2, "triggerCharacter": "." } }),
                &cancel,
            )
            .unwrap();
        if labels(&answer).iter().any(|l| l == "total") {
            break;
        }
        assert!(Instant::now() < deadline, "no completion: {answer}");
        std::thread::sleep(Duration::from_millis(500));
    }
    eprintln!(
        "rust-analyzer: completion after {:.2} s",
        start.elapsed().as_secs_f64()
    );
    // The type mismatch: rust-analyzer's own diagnostic, or cargo check's E0308.
    let found = events.diagnostics(
        "src/main.rs",
        |d| {
            d.iter().any(|x| {
                x["message"].as_str().is_some_and(|m| {
                    m.contains("mismatched types") || m.contains("expected String")
                })
            })
        },
        180,
    );
    eprintln!("rust-analyzer: {} diagnostics", found.len());
}

#[test]
#[ignore = "needs clangd and cmake"]
fn clangd_reads_the_compile_commands_of_cmake() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    write(
        &root,
        "CMakeLists.txt",
        "cmake_minimum_required(VERSION 3.16)\nproject(Engine CXX)\nadd_executable(engine src/main.cpp)\ntarget_include_directories(engine PRIVATE include)\n",
    );
    write(
        &root,
        "include/engine/order.hpp",
        "#pragma once\nstruct Order { int total; int count; };\n",
    );
    let main = "#include <engine/order.hpp>\n\nint main() {\n    Order order{3, 1};\n    order.\n    return undefined_name;\n}\n";
    write(&root, "src/main.cpp", main);
    let projects = baku_core::cmake::discover(&root).unwrap();
    assert_eq!(projects[0].name.as_deref(), Some("Engine"));
    let status = Command::new(baku_core::native::cmake().expect("cmake"))
        .args([
            "-S",
            ".",
            "-B",
            "build",
            "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON",
        ])
        .current_dir(&root)
        .output()
        .unwrap();
    assert!(
        status.status.success(),
        "{}",
        String::from_utf8_lossy(&status.stderr)
    );
    assert_eq!(
        baku_core::native::compile_commands_dir(&root).unwrap(),
        root.join("build")
    );

    let events = Arc::new(Events(Mutex::default()));
    let manager = manager(&events);
    manager
        .open("tab", "cpp", &root, &root, "src/main.cpp", 1, main)
        .expect("clangd started");
    let cancel = AtomicBool::new(false);
    // The first answers may be clangd's identifier-based fallback, while its preamble builds.
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let answer = manager
            .request(
                "tab",
                "cpp",
                Some("src/main.cpp"),
                Some(1),
                "textDocument/completion",
                json!({ "position": { "line": 4, "character": 10 }, "context": { "triggerKind": 2, "triggerCharacter": "." } }),
                &cancel,
            )
            .unwrap();
        // `total` from the header found through the include folder of compile_commands.json.
        if labels(&answer).iter().any(|l| l.starts_with("total")) {
            break;
        }
        assert!(Instant::now() < deadline, "no member completion: {answer}");
        std::thread::sleep(Duration::from_millis(300));
    }
    let found = events.diagnostics(
        "src/main.cpp",
        // `order.` before `return`: clang's "Expected unqualified-id".
        |d| d.iter().any(|x| x["source"] == "clang"),
        60,
    );
    assert!(!found.is_empty());
}
