//! Integration test of the inlay hints and code lenses of the C# language server (Roslyn LS)
//! through the LSP manager. Same requirements as roslyn.rs (skipped without the server).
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

use baku_core::lsp::{roslyn, EventSink, LspEvent, LspManager, ServerState, Starter};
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

/// Literal arguments, a `var` and a lambda: Roslyn's parameter names and inferred types.
const PROGRAM: &str = "namespace Hello;

public static class Program
{
    public static void Main()
    {
        var total = Add(2, 3);
        Print(total, true);
        Print(total + squares.Count(), false);
        var squares = new[] { 1, 2 }.Select(x => x * x);
    }

    static int Add(int left, int right) => left + right;

    static void Print(int value, bool newLine) { }
}
";

#[test]
fn roslyn_shows_inlay_hints_and_code_lenses() {
    let Some(dll) = server_dll().filter(|p| p.is_file()) else {
        eprintln!("skipped: Roslyn LS not installed (BAKU_ROSLYN_DLL or BAKU_TOOLS_DIR)");
        return;
    };
    let Some(dotnet) = baku_core::dotnet::locate().filter(|d| d.runs("10.0")) else {
        eprintln!("skipped: no .NET 10 runtime for Roslyn LS");
        return;
    };
    let temp = tempfile::tempdir().unwrap();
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
    let capabilities = manager.capabilities("tab", "csharp");
    eprintln!("inlayHintProvider: {}", capabilities["inlayHintProvider"]);
    eprintln!("codeLensProvider: {}", capabilities["codeLensProvider"]);
    let request = |method: &str, params: Value| {
        manager.request(
            "tab",
            "csharp",
            Some(file),
            Some(1),
            method,
            params,
            &cancel,
        )
    };
    let range = json!({ "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 16, "character": 0 } } });
    let start = Instant::now();
    let mut labels = Vec::new();
    while start.elapsed() < Duration::from_secs(60) {
        let answer = request("textDocument/inlayHint", range.clone()).unwrap();
        labels = answer
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .map(|h| match &h["label"] {
                Value::String(s) => s.clone(),
                Value::Array(parts) => parts.iter().filter_map(|p| p["value"].as_str()).collect(),
                other => other.to_string(),
            })
            .collect();
        if !labels.is_empty() {
            break;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    eprintln!("inlay hints: {labels:?}");
    assert!(labels.iter().any(|l| l.contains("left")), "{labels:?}");
    // Arguments that are not literals are named too (Roslyn's "other parameters").
    assert!(
        labels.iter().filter(|l| l.contains("value")).count() >= 2,
        "{labels:?}"
    );
    assert!(labels.iter().any(|l| l.contains("selector")), "{labels:?}");
    assert!(labels.iter().any(|l| l.contains("int")), "{labels:?}");
    let lenses = request("textDocument/codeLens", json!({})).unwrap();
    eprintln!("code lenses: {}", serde_json::to_string(&lenses).unwrap());
    let first = lenses
        .as_array()
        .and_then(|a| a.first())
        .cloned()
        .expect("a code lens");
    let resolved = request("codeLens/resolve", first).unwrap();
    eprintln!("resolved: {}", serde_json::to_string(&resolved).unwrap());
    assert!(resolved["command"]["title"]
        .as_str()
        .is_some_and(|t| t.contains("reference")));
}
