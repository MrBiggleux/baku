//! Integration test of the C# language server (Roslyn LS, issue #26) through the LSP manager:
//! a temporary SDK-style console project in a solution, opened like Baku opens it.
//!
//! Skipped (passes without doing anything) unless the server is installed:
//! - `BAKU_ROSLYN_DLL`: path of `Microsoft.CodeAnalysis.LanguageServer.dll`, or
//! - `BAKU_TOOLS_DIR`: a Baku tools folder holding the pinned version (`roslyn/<version>/`);
//!
//! and a `dotnet` with the runtime it needs is found (`DOTNET_ROOT`, `PATH`…). Timings are
//! printed (`-- --nocapture`) and recorded in docs/performance.md. Code actions, formatting and
//! "fix all" (issue #50) are checked on the same document.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::{roslyn, EventSink, LspEvent, LspManager, ServerState, Starter, TextChange};
use baku_core::tools::Manifest;
use serde_json::{json, Value};

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <!-- `Console` comes from the implicit global usings: covers the completion warm-up
         (lsp/roslyn.rs). -->
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
"#;

const SOLUTION: &str = "Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio Version 17
Project(\"{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}\") = \"Hello\", \"Hello\\Hello.csproj\", \"{6F1A5C7E-0000-4000-8000-000000000001}\"
EndProject
Global
\tGlobalSection(SolutionConfigurationPlatforms) = preSolution
\t\tDebug|Any CPU = Debug|Any CPU
\tEndGlobalSection
\tGlobalSection(ProjectConfigurationPlatforms) = postSolution
\t\t{6F1A5C7E-0000-4000-8000-000000000001}.Debug|Any CPU.ActiveCfg = Debug|Any CPU
\t\t{6F1A5C7E-0000-4000-8000-000000000001}.Debug|Any CPU.Build.0 = Debug|Any CPU
\tEndGlobalSection
EndGlobal
";

/// Line 8 (0-based) calls `Answer`, declared line 11. No `using System;`: `Console` comes from
/// the implicit global usings.
const PROGRAM: &str = "// Hello, world.

namespace Hello;

public static class Program
{
    public static void Main()
    {
        Console.WriteLine(Answer());
    }

    static int Answer() => 42;
}
";

fn server_dll() -> Option<PathBuf> {
    if let Some(dll) = std::env::var_os("BAKU_ROSLYN_DLL") {
        return Some(PathBuf::from(dll));
    }
    let tools = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR")?);
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(roslyn::TOOL)?;
    Some(tools.join(&spec.name).join(&spec.version).join(&spec.entry))
}

struct Events(Mutex<Vec<LspEvent>>);

impl Events {
    fn wait(&self, timeout: Duration, found: impl Fn(&LspEvent) -> bool) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if self.0.lock().unwrap().iter().any(&found) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }
}

/// Server messages in the test output: warnings, or everything with `BAKU_LSP_TRACE`.
struct Logger;
impl log::Log for Logger {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() <= log::Level::Warn || std::env::var_os("BAKU_LSP_TRACE").is_some()
    }
    fn log(&self, record: &log::Record) {
        let text = record.args().to_string();
        if self.enabled(record.metadata())
            && !text.contains("Loading assembly")
            && !text.contains("Resolving type")
        {
            eprintln!("LOG {}", text.chars().take(400).collect::<String>());
        }
    }
    fn flush(&self) {}
}

#[test]
fn roslyn_opens_a_solution_and_answers() {
    let _ = log::set_logger(&Logger);
    log::set_max_level(log::LevelFilter::Debug);
    let Some(dll) = server_dll().filter(|p| p.is_file()) else {
        eprintln!("skipped: Roslyn LS not installed (BAKU_ROSLYN_DLL or BAKU_TOOLS_DIR)");
        return;
    };
    let Some(dotnet) = baku_core::dotnet::locate().filter(|d| d.runs("10.0")) else {
        eprintln!("skipped: no .NET 10 runtime for Roslyn LS");
        return;
    };

    let temp = tempfile::tempdir().unwrap();
    // Canonical: Roslyn answers with resolved paths (/tmp may be a link).
    let root = temp.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join("Hello")).unwrap();
    std::fs::write(root.join("Hello/Hello.csproj"), PROJECT).unwrap();
    std::fs::write(root.join("Hello/Program.cs"), PROGRAM).unwrap();
    std::fs::write(root.join("Hello.sln"), SOLUTION).unwrap();
    let logs = root.join(".logs");

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starter: Starter = Arc::new(move |request, _sink| {
        Ok(roslyn::config(
            &dotnet,
            &dll,
            &request.root,
            &request.workspace,
            &logs,
            &roslyn::Options::default(),
        ))
    });
    let manager = LspManager::new(HashMap::from([("csharp".to_owned(), starter)]), sink);
    let file = "Hello/Program.cs";
    let cancel = AtomicBool::new(false);
    let request = |method: &str, params: Value, version: i32| {
        manager
            .request(
                "tab",
                "csharp",
                Some(file),
                Some(version),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };

    let start = Instant::now();
    manager
        .open(
            "tab",
            "csharp",
            &root,
            &root.join("Hello.sln"),
            file,
            1,
            PROGRAM,
        )
        .expect("server started");
    let started = start.elapsed();
    let ready = |e: &LspEvent| {
        matches!(
            e,
            LspEvent::State {
                state: ServerState::Ready,
                ..
            }
        )
    };
    assert!(
        events.wait(Duration::from_secs(180), ready),
        "projects not loaded"
    );
    let loaded = start.elapsed();

    // Completion after `Console.` (line 8, `        Console.` is 16 characters). Retried a
    // few times: the server reloads the project after its automatic restore.
    let mut items = Vec::new();
    let completion_start = Instant::now();
    let mut first_completion = None;
    while completion_start.elapsed() < Duration::from_secs(60) {
        let answer = request(
            "textDocument/completion",
            json!({ "position": { "line": 8, "character": 16 }, "context": { "triggerKind": 1 } }),
            1,
        );
        first_completion.get_or_insert(completion_start.elapsed());
        items = answer
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if items.iter().any(|i| i["label"] == "WriteLine") {
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    let completion = completion_start.elapsed();
    assert!(
        items.iter().any(|i| i["label"] == "WriteLine"),
        "no WriteLine in {} items",
        items.len()
    );

    // Definition of the local method: the relative path is added next to the URI.
    let definition = request(
        "textDocument/definition",
        json!({ "position": { "line": 8, "character": 27 } }),
        1,
    );
    let location = &definition[0];
    assert_eq!(location["path"], file, "{definition}");
    assert_eq!(location["range"]["start"]["line"], 11);

    let hover = request(
        "textDocument/hover",
        json!({ "position": { "line": 8, "character": 27 } }),
        1,
    );
    assert!(
        hover.to_string().contains("Program.Answer()"),
        "hover: {hover}"
    );

    // An error typed in the editor (incremental change) comes back as a diagnostic.
    manager
        .change(
            "tab",
            "csharp",
            file,
            2,
            &[TextChange {
                start_line: 9,
                start_character: 0,
                end_line: 9,
                end_character: 0,
                text: "        int x = \"oops\";\n".into(),
            }],
        )
        .unwrap();
    let error_found = |e: &LspEvent| match e {
        LspEvent::Diagnostics {
            path, diagnostics, ..
        } => path == file && diagnostics.to_string().contains("CS0029"),
        _ => false,
    };
    let change = Instant::now();
    assert!(
        events.wait(Duration::from_secs(60), error_found),
        "no CS0029 diagnostic"
    );
    let diagnostics = change.elapsed();

    let symbols = request("textDocument/documentSymbol", json!({}), 2);
    assert!(symbols.to_string().contains("Answer"), "{symbols}");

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
    // Code actions (issue #50). A missing `using`: the quick fixes come without their edit
    // (`data` only), `codeAction/resolve` gives it.
    manager
        .change(
            "tab",
            "csharp",
            file,
            3,
            &[TextChange {
                start_line: 10,
                start_character: 0,
                end_line: 10,
                end_character: 0,
                text: "        var sb = new StringBuilder();\n".into(),
            }],
        )
        .unwrap();
    let missing = |e: &LspEvent| match e {
        LspEvent::Diagnostics { diagnostics, .. } => diagnostics.to_string().contains("CS0246"),
        _ => false,
    };
    assert!(
        events.wait(Duration::from_secs(60), missing),
        "no CS0246 diagnostic"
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
                .and_then(|d| d.iter().find(|d| d["code"] == "CS0246").cloned()),
            _ => None,
        })
        .unwrap();
    let at = |line: u32, start: u32, end: u32| json!({ "start": { "line": line, "character": start }, "end": { "line": line, "character": end } });
    let actions_start = Instant::now();
    let fixes = request(
        "textDocument/codeAction",
        json!({ "range": at(10, 25, 25), "context": { "diagnostics": [diagnostic], "triggerKind": 1 } }),
        3,
    );
    let actions_time = actions_start.elapsed();
    record("roslyn-quickfixes", &fixes);
    let using = fixes
        .as_array()
        .and_then(|a| a.iter().find(|a| a["title"] == "using System.Text;"))
        .cloned()
        .unwrap_or_else(|| panic!("no `using System.Text;` in {fixes}"));
    assert_eq!(using["kind"], "quickfix");
    assert!(using.get("edit").is_none() && using.get("data").is_some());
    let resolve_start = Instant::now();
    let resolved = request("codeAction/resolve", using, 3);
    let resolve_time = resolve_start.elapsed();
    record("roslyn-resolved", &resolved);
    let change = &resolved["edit"]["documentChanges"][0];
    assert_eq!(change["textDocument"]["path"], file, "{resolved}");
    assert!(change["edits"][0]["newText"]
        .as_str()
        .is_some_and(|t| t.contains("using System.Text;")));

    // Refactorings of `Answer()`: some are nested (`roslyn.client.nestedCodeAction`, the
    // client picks one of `NestedCodeActions`), each child resolved like any other action.
    let refactors = request(
        "textDocument/codeAction",
        json!({ "range": at(8, 26, 34), "context": { "diagnostics": [], "triggerKind": 1 } }),
        3,
    );
    record("roslyn-refactors", &refactors);
    let titles: Vec<&str> = refactors
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|a| a["title"].as_str())
        .collect();
    assert!(titles.contains(&"Extract method"), "{titles:?}");
    let nested = refactors
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["command"]["command"] == "roslyn.client.nestedCodeAction")
        .unwrap_or_else(|| panic!("no nested action in {titles:?}"));
    let child = nested["command"]["arguments"][0]["NestedCodeActions"][0].clone();
    let resolved = request("codeAction/resolve", child, 3);
    assert_eq!(
        resolved["edit"]["documentChanges"][0]["textDocument"]["path"], file,
        "{resolved}"
    );

    // Formatting of the document and of a line.
    manager
        .change(
            "tab",
            "csharp",
            file,
            4,
            &[TextChange {
                start_line: 13,
                start_character: 0,
                end_line: 13,
                end_character: 30,
                text: "    static int   Answer( ) =>42;".into(),
            }],
        )
        .unwrap();
    let options = json!({ "tabSize": 4, "insertSpaces": true });
    let format_start = Instant::now();
    let format = request("textDocument/formatting", json!({ "options": options }), 4);
    let format_time = format_start.elapsed();
    assert_eq!(format.as_array().map(Vec::len), Some(3), "{format}");
    let range_format = request(
        "textDocument/rangeFormatting",
        json!({ "range": at(13, 0, 32), "options": options }),
        4,
    );
    assert_eq!(range_format, format);

    // "Fix all" (`roslyn.client.fixAllCodeAction`): resolved for a scope chosen by the client
    // (`codeAction/resolveFixAll`).
    manager
        .change(
            "tab",
            "csharp",
            file,
            5,
            &[TextChange {
                start_line: 0,
                start_character: 0,
                end_line: 0,
                end_character: 0,
                text: "using System.Collections;\n".into(),
            }],
        )
        .unwrap();
    let mut fix_all = None;
    let fix_all_start = Instant::now();
    while fix_all.is_none() && fix_all_start.elapsed() < Duration::from_secs(30) {
        let usings = request(
            "textDocument/codeAction",
            json!({ "range": at(0, 6, 6), "context": { "diagnostics": [], "triggerKind": 1 } }),
            5,
        );
        fix_all = usings.as_array().and_then(|a| {
            a.iter()
                .find(|a| a["command"]["command"] == "roslyn.client.fixAllCodeAction")
                .cloned()
        });
        if fix_all.is_some() {
            record("roslyn-fixall", &usings);
        } else {
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    let fix_all = fix_all.expect("no fix all action");
    let arguments = &fix_all["command"]["arguments"][0];
    assert_eq!(arguments["FixAllFlavors"][0], "Document");
    let all = request(
        "codeAction/resolveFixAll",
        json!({ "title": fix_all["title"], "data": arguments, "scope": "Document" }),
        5,
    );
    let edits = &all["edit"]["documentChanges"][0]["edits"];
    assert_eq!(edits[0]["newText"], "", "{all}");

    let symbol_start = Instant::now();
    let symbols = manager
        .request(
            "tab",
            "csharp",
            None,
            None,
            "workspace/symbol",
            json!({ "query": "Answ" }),
            &cancel,
        )
        .unwrap();
    let symbol_time = symbol_start.elapsed();
    assert_eq!(symbols[0]["location"]["path"], file, "{symbols}");
    eprintln!(
        "Roslyn LS code actions: list {:.0} ms, resolve {:.0} ms, formatting {:.0} ms, first \
         workspace/symbol {:.0} ms",
        actions_time.as_secs_f64() * 1000.0,
        resolve_time.as_secs_f64() * 1000.0,
        format_time.as_secs_f64() * 1000.0,
        symbol_time.as_secs_f64() * 1000.0,
    );

    eprintln!(
        "Roslyn LS: server started in {:.2} s, solution loaded after {:.2} s, first completion \
         answer {:.2} s after load (WriteLine after {:.2} s), diagnostics {:.2} s after a change",
        started.as_secs_f64(),
        loaded.as_secs_f64(),
        first_completion.unwrap_or_default().as_secs_f64(),
        completion.as_secs_f64(),
        diagnostics.as_secs_f64(),
    );
    let stop = Instant::now();
    manager.stop_all();
    eprintln!("stopped in {:.2} s", stop.elapsed().as_secs_f64());
}
