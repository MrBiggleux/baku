//! End to end (ADR 0015): breakpoints in decompiled code. A library built in Release, its PDB
//! deleted, used by a console program; the real diagnostics host generates the library's
//! symbols (a PDB next to it, its C# sources in Baku's cache), then real netcoredbg stops at a
//! breakpoint set in an extracted source, the frame coming back as that file with its locals.
//!
//! Ignored by default (it builds the host and two projects, and downloads netcoredbg):
//!
//! ```bash
//! cargo test -p baku-core --test decompiled_breakpoints -- --ignored --nocapture
//! ```
//!
//! netcoredbg comes from `BAKU_NETCOREDBG`, or is installed in `BAKU_TOOLS_DIR` or a temporary
//! folder (as in `tests/netcoredbg.rs`).

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dap::{
    netcoredbg_args, AdapterCommand, DebugConfig, DebugEvent, DebugSessions, Runtime,
    SourceBreakpoint, SourceBreakpoints, NETCOREDBG,
};
use baku_core::diagnostics::{DiagnosticsHost, HOST_DLL};
use baku_core::dotnet::{locate, DotnetInstall};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

const LIB_PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <AssemblyName>Lib</AssemblyName>
    <RootNamespace>Shop.Lib</RootNamespace>
  </PropertyGroup>
</Project>
"#;

const LIB: &str = r#"namespace Shop.Lib;

public static class Pricing
{
    public static decimal Total(decimal price, int quantity)
    {
        var gross = price * quantity;
        var discount = quantity > 10 ? gross * 0.1m : 0m;
        return gross - discount;
    }
}
"#;

const APP_PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="../Lib/Lib.csproj" />
  </ItemGroup>
</Project>
"#;

const APP: &str = "System.Console.WriteLine(Shop.Lib.Pricing.Total(2.5m, 12));\n";

fn dotnet_command(dotnet: &DotnetInstall) -> Command {
    let mut command = Command::new(&dotnet.executable);
    command
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1");
    command
}

fn build_host(dotnet: &DotnetInstall) -> PathBuf {
    let out = Path::new(env!("CARGO_TARGET_TMPDIR")).join("diagnostics-host-symbols");
    let project = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../dotnet/Baku.DiagnosticsHost/Baku.DiagnosticsHost.csproj");
    let output = dotnet_command(dotnet)
        .args(["build", "-c", "Release", "--nologo", "-v", "q", "-o"])
        .arg(&out)
        .arg(&project)
        .output()
        .expect("dotnet build");
    assert!(
        output.status.success(),
        "the diagnostics host does not build:\n{}",
        String::from_utf8_lossy(&output.stdout)
    );
    out.join(HOST_DLL)
}

fn netcoredbg() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("BAKU_NETCOREDBG") {
        return Some(PathBuf::from(path));
    }
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(NETCOREDBG)?;
    let dir = std::env::var_os("BAKU_TOOLS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("baku-tools-{}", std::process::id())));
    ToolStore::new(dir)
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .map_err(|e| eprintln!("netcoredbg not installed: {e:?}"))
        .ok()
}

fn wait(
    events: &Mutex<Vec<DebugEvent>>,
    timeout: Duration,
    found: impl Fn(&[DebugEvent]) -> bool,
) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if found(&events.lock().unwrap()) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    false
}

#[test]
#[ignore = "builds the diagnostics host and two projects, downloads netcoredbg"]
fn stops_in_the_decompiled_code_of_a_library_without_pdb() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK");
        return;
    };
    let Some(adapter) = netcoredbg() else {
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    for (folder, project, file, text) in [
        ("Lib", LIB_PROJECT, "Pricing.cs", LIB),
        ("App", APP_PROJECT, "Program.cs", APP),
    ] {
        std::fs::create_dir_all(root.join(folder)).unwrap();
        std::fs::write(root.join(folder).join(format!("{folder}.csproj")), project).unwrap();
        std::fs::write(root.join(folder).join(file), text).unwrap();
    }
    let output = dotnet_command(&dotnet)
        .args(["build", "-c", "Release", "--nologo", "-v", "q"])
        .current_dir(root.join("App"))
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stdout)
    );
    let bin = root.join("App/bin/Release/net8.0");
    let lib = bin.join("Lib.dll");
    std::fs::remove_file(bin.join("Lib.pdb")).unwrap();

    // The symbols: a PDB next to the library, its sources and manifest in the cache.
    let host = DiagnosticsHost::start(&dotnet, &build_host(&dotnet)).expect("host starts");
    let explorer = root.join("cache/decompiled");
    let folder = baku_core::symbols::folder(&explorer, &lib);
    let started = Instant::now();
    let manifest = host
        .call(
            "assembly/symbols",
            json!({ "path": lib.display().to_string(), "folder": folder.display().to_string() }),
            Duration::from_secs(120),
        )
        .expect("symbols generated");
    println!(
        "symbols of Lib.dll: {:.2} s",
        started.elapsed().as_secs_f64()
    );
    assert_eq!(manifest["name"], "Lib");
    assert!(bin.join("Lib.pdb").is_file());
    let set = baku_core::symbols::of(&explorer, &lib).expect("the set is current");
    let source = set
        .file_of_type("Shop.Lib.Pricing")
        .expect("the type has a document");
    let text = std::fs::read_to_string(&source).unwrap();
    assert!(text.starts_with("// PDB and source generated by ICSharpCode.Decompiler"));
    let line = text
        .lines()
        .position(|l| l.contains("quantity > 10"))
        .expect("the discount line")
        + 1;

    // The member's line, from the PDB's sequence points.
    let members = host
        .call(
            "assembly/members",
            json!({ "path": lib.display().to_string(), "type": "Shop.Lib.Pricing" }),
            Duration::from_secs(60),
        )
        .unwrap();
    let total = members
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["name"] == "Total")
        .unwrap()["token"]
        .clone();
    let first = host
        .call(
            "assembly/symbolLine",
            json!({ "path": lib.display().to_string(), "pdb": set.pdb, "token": total }),
            Duration::from_secs(60),
        )
        .unwrap()["line"]
        .as_u64()
        .expect("a line") as usize;
    assert!(first < line && line - first <= 3, "{first} → {line}");

    // Generated again: Baku's own PDB is replaced. A PDB of the build is never overwritten.
    host.call(
        "assembly/symbols",
        json!({ "path": lib.display().to_string(), "folder": folder.display().to_string() }),
        Duration::from_secs(120),
    )
    .expect("generated again");

    // A breakpoint in the extracted source: netcoredbg stops there.
    let events: Arc<Mutex<Vec<DebugEvent>>> = Arc::default();
    let seen = events.clone();
    let sessions = DebugSessions::new(
        Arc::new(move |event| seen.lock().unwrap().push(event)),
        Arc::new(|_| {}),
    );
    let config = DebugConfig {
        name: "App".into(),
        program: bin.join("App.dll").display().to_string(),
        cwd: root.join("App").display().to_string(),
        just_my_code: false,
        breakpoints: vec![SourceBreakpoints {
            path: source.display().to_string(),
            breakpoints: vec![SourceBreakpoint {
                line: line as u32,
                ..Default::default()
            }],
        }],
        ..Default::default()
    };
    let command = AdapterCommand {
        name: NETCOREDBG.into(),
        program: adapter,
        args: netcoredbg_args(),
        ..Default::default()
    };
    let runtime = Runtime {
        dotnet: Some(dotnet.executable.clone()),
        symbols: baku_core::symbols::all(&explorer),
        ..Default::default()
    };
    let id = sessions
        .start("t1", "d1", &command, &config, &runtime)
        .unwrap();
    let session = sessions.get(&id).unwrap();
    assert!(
        wait(&events, Duration::from_secs(30), |e| e
            .iter()
            .any(|e| matches!(e, DebugEvent::Stopped { .. }))),
        "no stop: {:?}",
        events.lock().unwrap()
    );
    let thread = events
        .lock()
        .unwrap()
        .iter()
        .find_map(|e| match e {
            DebugEvent::Stopped { thread_id, .. } => *thread_id,
            _ => None,
        })
        .unwrap();
    let trace = session
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 5 }),
            None,
        )
        .unwrap();
    let frame = &trace["stackFrames"][0];
    assert_eq!(frame["line"], json!(line));
    assert_eq!(frame["source"]["path"], json!(source.display().to_string()));
    assert_eq!(frame["source"]["origin"], json!(baku_core::symbols::ORIGIN));
    let scopes = session
        .request("scopes", json!({ "frameId": frame["id"] }), None)
        .unwrap();
    let variables = session
        .request(
            "variables",
            json!({ "variablesReference": scopes["scopes"][0]["variablesReference"] }),
            None,
        )
        .unwrap();
    let quantity = variables["variables"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["name"] == "quantity")
        .cloned()
        .unwrap_or(Value::Null);
    assert_eq!(quantity["value"], "12", "{variables}");
    session.stop();

    // Removed: the PDB and the sources go; a PDB of the build then is never overwritten.
    baku_core::symbols::remove(&explorer, &lib).unwrap();
    assert!(!bin.join("Lib.pdb").exists());
    assert!(!folder.exists());
    std::fs::write(bin.join("Lib.pdb"), b"a build's pdb").unwrap();
    let refused = host
        .call(
            "assembly/symbols",
            json!({ "path": lib.display().to_string(), "folder": folder.display().to_string() }),
            Duration::from_secs(120),
        )
        .expect_err("a PDB of the build is kept");
    assert_eq!(
        refused.subject.as_deref(),
        Some("symbolsExist"),
        "{refused:?}"
    );
    assert_eq!(
        std::fs::read(bin.join("Lib.pdb")).unwrap(),
        b"a build's pdb"
    );
}
