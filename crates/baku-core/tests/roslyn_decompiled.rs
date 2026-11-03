//! Real test of the decompiled sources (issue #78, ADR 0015) with Roslyn LS: go to definition of
//! `System.Console.WriteLine` and of a NuGet package type (Ardalis.GuardClauses, whose PDB has
//! SourceLink) answers a document of Roslyn's `MetadataAsSource` folder; opened like the editor
//! opens it, hover, symbols, references and definition work inside it; the workspace host reads
//! the package's PDB and SourceLink brings the original source.
//!
//! Ignored by default (network: NuGet restore and the SourceLink download). Needs Roslyn LS
//! (`BAKU_ROSLYN_DLL`, or `BAKU_TOOLS_DIR` holding the pinned version), a `dotnet` with an SDK and
//! the .NET 10 runtime (`DOTNET_ROOT`), then:
//!
//! ```sh
//! cargo test -p baku-core --test roslyn_decompiled -- --ignored --nocapture
//! ```
//!
//! Timings are printed and recorded in docs/performance.md.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dotnet::{HostProcess, HOST_DLL};
use baku_core::lsp::decompiled::{self, OriginKind};
use baku_core::lsp::{roslyn, EventSink, LspEvent, LspManager, ServerState, Starter};
use baku_core::tools::Manifest;
use serde_json::{json, Value};

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Ardalis.GuardClauses" Version="5.0.0" />
  </ItemGroup>
</Project>
"#;

/// Line 8 (0-based): `Console` at 8, `WriteLine` at 16, `Guard` at 26.
const PROGRAM: &str = "using Ardalis.GuardClauses;

namespace Hello;

public static class Program
{
    public static void Main(string[] args)
    {
        Console.WriteLine(Guard.Against.Null(args));
    }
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

fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

/// Position of the `nth` occurrence of `needle` (0-based line and character).
fn position_of(text: &str, needle: &str) -> Value {
    let at = text.find(needle).unwrap_or_else(|| panic!("no {needle}"));
    let line = text[..at].matches('\n').count();
    let character = at - text[..at].rfind('\n').map_or(0, |i| i + 1);
    json!({ "line": line, "character": character })
}

/// Builds the workspace host (as tests/dotnet_host.rs).
fn build_host(dotnet: &baku_core::dotnet::DotnetInstall) -> PathBuf {
    let out = Path::new(env!("CARGO_TARGET_TMPDIR")).join("workspace-host-decompiled");
    let project = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../dotnet/Baku.WorkspaceHost/Baku.WorkspaceHost.csproj");
    let output = Command::new(&dotnet.executable)
        .args(["build", "-c", "Release", "--nologo", "-v", "q", "-o"])
        .arg(&out)
        .arg(&project)
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1")
        .output()
        .expect("dotnet build");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stdout)
    );
    out.join(HOST_DLL)
}

#[test]
#[ignore = "real Roslyn LS, NuGet restore and SourceLink download (see the module comment)"]
fn go_to_definition_into_assemblies() {
    let Some(dll) = server_dll().filter(|p| p.is_file()) else {
        panic!("Roslyn LS not installed (BAKU_ROSLYN_DLL or BAKU_TOOLS_DIR)");
    };
    let dotnet = baku_core::dotnet::locate()
        .filter(|d| d.runs("10.0") && !d.sdks.is_empty())
        .expect("a dotnet with an SDK and the .NET 10 runtime (DOTNET_ROOT)");

    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join("Hello")).unwrap();
    std::fs::write(root.join("Hello/Hello.csproj"), PROJECT).unwrap();
    std::fs::write(root.join("Hello/Program.cs"), PROGRAM).unwrap();
    let logs = root.join(".logs");
    let options = roslyn::Options::default();

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starter: Starter = {
        let (dotnet, options) = (dotnet.clone(), options.clone());
        Arc::new(move |request, _sink| {
            Ok(roslyn::config(
                &dotnet,
                &dll,
                &request.root,
                &request.workspace,
                &logs,
                &options,
            ))
        })
    };
    let manager = LspManager::new(HashMap::from([("csharp".to_owned(), starter)]), sink);
    let file = "Hello/Program.cs";
    let cancel = AtomicBool::new(false);
    let request = |path: &str, method: &str, params: Value| {
        manager
            .request(
                "tab",
                "csharp",
                Some(path),
                Some(1),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };
    let workspace = root.join("Hello/Hello.csproj");
    let start = Instant::now();
    manager
        .open("tab", "csharp", &root, &workspace, file, 1, PROGRAM)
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
        events.wait(Duration::from_secs(240), ready),
        "project not loaded"
    );
    let loaded = start.elapsed();

    // Definition of a framework method, retried while the server restores and reloads: the
    // answer, the time until it came and the time of the request that gave it.
    let definition_at = |path: &str, position: Value| -> (Value, Duration, Duration) {
        let started = Instant::now();
        loop {
            let asked = Instant::now();
            let answer = request(
                path,
                "textDocument/definition",
                json!({ "position": position }),
            );
            let last = asked.elapsed();
            let found = answer
                .as_array()
                .and_then(|a| a.first())
                .and_then(|l| l["path"].as_str())
                .is_some_and(|p| decompiled::is_metadata_path(Path::new(p)));
            if found || started.elapsed() > Duration::from_secs(90) {
                return (answer, started.elapsed(), last);
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    };
    let (console, console_wait, console_time) =
        definition_at(file, position_of(PROGRAM, "WriteLine"));
    eprintln!("definition of Console.WriteLine: {console:#}");
    let location = &console[0];
    let path = PathBuf::from(location["path"].as_str().expect("a location"));
    assert!(decompiled::is_metadata_path(&path), "{console}");
    let cache = root.join(".sourcelink");
    let document = decompiled::read(&path, &cache).expect("readable");
    eprintln!(
        "header: {}",
        document.text.lines().take(6).collect::<Vec<_>>().join("\n")
    );
    let origin = &document.origin;
    assert_eq!(origin.kind, Some(OriginKind::Decompiled), "{origin:?}");
    assert_eq!(origin.assembly.as_deref(), Some("System.Console"));
    assert!(origin.version.is_some());
    assert!(origin
        .file
        .as_deref()
        .is_some_and(|f| f.ends_with("System.Console.dll")));
    assert_eq!(origin.type_name.as_deref(), Some("System.Console"));
    let line = location["range"]["start"]["line"].as_u64().unwrap() as usize;
    assert!(
        document
            .text
            .lines()
            .nth(line)
            .unwrap()
            .contains("WriteLine"),
        "line {line} of the decompiled document"
    );

    // Opened like the editor opens it: Roslyn serves it from its metadata workspace.
    let decompiled_path = path.to_string_lossy().into_owned();
    let open = Instant::now();
    manager
        .open(
            "tab",
            "csharp",
            &root,
            &workspace,
            &decompiled_path,
            1,
            &document.text,
        )
        .unwrap();
    let hover_position = location["range"]["start"].clone();
    let hover = request(
        &decompiled_path,
        "textDocument/hover",
        json!({ "position": hover_position }),
    );
    let hover_time = open.elapsed();
    eprintln!("hover in the decompiled document: {hover}");
    assert!(hover.to_string().contains("WriteLine"), "hover: {hover}");
    let symbols_start = Instant::now();
    let symbols = request(&decompiled_path, "textDocument/documentSymbol", json!({}));
    let symbols_time = symbols_start.elapsed();
    assert!(symbols.to_string().contains("WriteLine"), "{symbols}");
    let references_start = Instant::now();
    let references = request(
        &decompiled_path,
        "textDocument/references",
        json!({ "position": hover_position, "context": { "includeDeclaration": true } }),
    );
    let references_time = references_start.elapsed();
    eprintln!(
        "references from the decompiled document: {} locations",
        references.as_array().map_or(0, Vec::len)
    );
    assert!(
        references
            .as_array()
            .is_some_and(|r| r.iter().any(|l| l["path"] == file)),
        "the call of Program.cs among the references: {references}"
    );
    // A type named in the decompiled document leads to another one (`TextWriter`).
    let (inner, _, inner_time) =
        definition_at(&decompiled_path, position_of(&document.text, "TextWriter"));
    eprintln!("definition inside: {inner}");
    assert!(
        inner[0]["path"]
            .as_str()
            .is_some_and(|p| decompiled::is_metadata_path(Path::new(p))),
        "{inner}"
    );

    // A NuGet package type.
    let (guard, _, guard_time) = definition_at(file, position_of(PROGRAM, "Guard."));
    let guard_path = PathBuf::from(guard[0]["path"].as_str().expect("a location"));
    let guard_document = decompiled::read(&guard_path, &cache).unwrap();
    eprintln!(
        "Guard ({:?}): {}",
        guard_document.origin.kind,
        guard_document
            .text
            .lines()
            .take(5)
            .collect::<Vec<_>>()
            .join("\n")
    );
    let guard_origin = guard_document.origin.clone();
    assert_eq!(
        guard_origin.assembly.as_deref(),
        Some("Ardalis.GuardClauses")
    );
    assert_eq!(
        guard_origin.type_name.as_deref(),
        Some("Ardalis.GuardClauses.Guard")
    );

    // Its PDB (beside the package's assembly) names the files and the repository.
    let host_dll = build_host(&dotnet);
    let host = HostProcess::start(&dotnet, &host_dll, &root).unwrap();
    let pdb_start = Instant::now();
    let answer: Value = host
        .call(
            "pdb/sources",
            json!({ "assembly": guard_origin.file, "type": guard_origin.type_name }),
            Duration::from_secs(30),
        )
        .unwrap();
    let pdb_time = pdb_start.elapsed();
    let sources = baku_core::sourcelink::documents(
        &answer,
        "Ardalis.GuardClauses",
        "Ardalis.GuardClauses.Guard",
    )
    .unwrap_or_else(|e| panic!("{e}: {answer}"));
    eprintln!("SourceLink of Guard: {sources:#?}");
    let first = &sources.documents[0];
    assert!(first.allowed, "{first:?}");
    let download = Instant::now();
    let original = baku_core::sourcelink::fetch(
        &cache,
        first.url.as_deref().unwrap(),
        &first.name,
        &guard_origin,
        None,
    )
    .unwrap();
    let download_time = download.elapsed();
    let original = decompiled::read(&original, &cache).unwrap();
    assert_eq!(original.origin.kind, Some(OriginKind::SourceLink));
    assert!(original.text.contains("class Guard"), "{}", original.text);
    host.stop();

    // Decompiled sources turned off: the signatures only (metadata).
    options.set_decompiled_sources(false);
    manager.notify_all(
        "csharp",
        "workspace/didChangeConfiguration",
        json!({ "settings": null }),
    );
    std::thread::sleep(Duration::from_secs(1));
    let (metadata, _, metadata_time) = definition_at(file, position_of(PROGRAM, "Console"));
    let metadata_path = PathBuf::from(metadata[0]["path"].as_str().expect("a location"));
    let metadata_document = decompiled::read(&metadata_path, &cache).unwrap();
    eprintln!(
        "decompiled sources off: {:?} {}",
        metadata_document.origin.kind,
        metadata_document
            .text
            .lines()
            .take(5)
            .collect::<Vec<_>>()
            .join("\n")
    );
    assert_eq!(
        metadata_document.origin.kind,
        Some(OriginKind::Metadata),
        "{}",
        metadata_document.text
    );

    eprintln!(
        "Roslyn LS decompiled sources: project loaded in {:.1} s; go to definition of \
         Console.WriteLine answered after {:.0} ms (its request {:.0} ms), of Guard (NuGet) \
         {:.0} ms, of TextWriter from the decompiled document {:.0} ms, metadata only {:.0} ms; in \
         the decompiled document: open + hover {:.0} ms, symbols {:.0} ms, references {:.0} ms; \
         PDB read by the host {:.0} ms, SourceLink download {:.0} ms",
        loaded.as_secs_f64(),
        ms(console_wait),
        ms(console_time),
        ms(guard_time),
        ms(inner_time),
        ms(metadata_time),
        ms(hover_time),
        ms(symbols_time),
        ms(references_time),
        ms(pdb_time),
        ms(download_time),
    );
    manager.stop_all();
}
