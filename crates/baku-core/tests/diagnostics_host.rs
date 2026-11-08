//! End to end: builds the real diagnostics host (ADR 0012), starts a second copy as the process
//! to follow (a .NET process waiting on its input), lists it, follows its counters and checks that
//! the kit's errors arrive coded; its decompiler reads and decompiles one of its own assemblies.
//! Skipped (with a message) when no .NET SDK is installed.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::Duration;

use baku_core::diagnostics::{DiagnosticsHost, HOST_DLL};
use baku_core::dotnet::{locate, DotnetInstall};
use baku_core::ErrorCode;
use serde_json::json;

/// Builds the host once for the tests of this file (they run in parallel).
fn build_host(dotnet: &DotnetInstall) -> PathBuf {
    static BUILT: OnceLock<PathBuf> = OnceLock::new();
    BUILT.get_or_init(|| build(dotnet)).clone()
}

fn build(dotnet: &DotnetInstall) -> PathBuf {
    let out = Path::new(env!("CARGO_TARGET_TMPDIR")).join("diagnostics-host");
    let project = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../dotnet/Baku.DiagnosticsHost/Baku.DiagnosticsHost.csproj");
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
        "the diagnostics host does not build:\n{}",
        String::from_utf8_lossy(&output.stdout)
    );
    out.join(HOST_DLL)
}

#[test]
fn lists_processes_and_follows_counters_with_the_real_host() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK installed");
        return;
    };
    let dll = build_host(&dotnet);
    let host = DiagnosticsHost::start(&dotnet, &dll).expect("host starts");
    let timeout = Duration::from_secs(30);
    // The target: another copy of the host, idle until its input closes (it never lists itself).
    let mut target = Command::new(&dotnet.executable)
        .arg(&dll)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("target starts");
    let pid = i64::from(target.id());

    let mut listed = false;
    for _ in 0..40 {
        let processes = host
            .call("processes/list", json!({}), timeout)
            .expect("processes");
        listed = processes
            .as_array()
            .expect("an array")
            .iter()
            .any(|p| p["pid"].as_i64() == Some(pid));
        if listed {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    assert!(listed, "the target is listed");

    let session = host
        .call("counters/start", json!({ "pid": pid }), timeout)
        .expect("counters start");
    let id = session["id"].as_str().expect("a session id").to_owned();
    let mut series = 0;
    for _ in 0..20 {
        std::thread::sleep(Duration::from_millis(500));
        let read = host
            .call("counters/read", json!({ "id": id }), timeout)
            .expect("counters read");
        series = read["series"].as_array().map_or(0, Vec::len);
        if series > 0 {
            break;
        }
    }
    assert!(series > 0, "System.Runtime counters arrive");
    host.call("counters/stop", json!({ "id": id }), timeout)
        .expect("counters stop");

    // A session starts at once; a process that does not exist comes back in the next reads.
    let missing = host
        .call("counters/start", json!({ "pid": 999_999_999 }), timeout)
        .expect("counters start");
    let missing = missing["id"].as_str().expect("a session id").to_owned();
    let mut code = None;
    for _ in 0..20 {
        let read = host
            .call("counters/read", json!({ "id": missing }), timeout)
            .expect("counters read");
        code = read["error"]["code"].as_str().map(str::to_owned);
        if code.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    // (The kit reports a missing process as such, or as a failed attach, depending on the step.)
    assert!(
        matches!(code.as_deref(), Some("processNotFound" | "attachFailed")),
        "{code:?}"
    );

    // A kit error of a call itself arrives coded: no CPU session for a missing process either,
    // or an unknown session.
    let error = host
        .call("counters/read", json!({ "id": "nope" }), timeout)
        .expect_err("unknown session");
    assert!(
        matches!(
            error.code,
            ErrorCode::DiagnosticsFailed | ErrorCode::DotnetHostFailed
        ),
        "{error:?}"
    );
    let _ = target.kill();
    let _ = target.wait();
}

/// The assembly explorer (ADR 0015): the host decompiles one of its own assemblies.
/// A .NET process with its diagnostics closed is not in the host's list: Baku lists it with
/// why (ADR 0012, decision 5). Linux reads its environment; elsewhere the reason is generic.
#[test]
fn lists_a_process_without_diagnostics_with_why() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK installed");
        return;
    };
    let dll = build_host(&dotnet);
    let host = DiagnosticsHost::start(&dotnet, &dll).expect("host starts");
    let mut target = Command::new(&dotnet.executable)
        .arg(&dll)
        .env("DOTNET_EnableDiagnostics", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("target starts");
    let pid = target.id();
    std::thread::sleep(Duration::from_secs(2));
    let supported: std::collections::HashSet<u32> = host
        .call("processes/list", json!({}), Duration::from_secs(30))
        .expect("processes")
        .as_array()
        .expect("an array")
        .iter()
        .filter_map(|p| p["pid"].as_u64().map(|p| p as u32))
        .collect();
    assert!(!supported.contains(&pid), "its diagnostics are closed");
    let hidden = host.pid().into_iter().collect();
    let unsupported =
        baku_core::profiler_processes::unsupported(&supported, &hidden).expect("processes");
    let _ = target.kill();
    let _ = target.wait();
    assert!(
        unsupported.iter().all(|p| Some(p.pid) != host.pid()),
        "the host is left out"
    );
    let found = unsupported
        .iter()
        .find(|p| p.pid == pid)
        .unwrap_or_else(|| panic!("the target is listed: {unsupported:?}"));
    if cfg!(target_os = "linux") {
        assert_eq!(
            found.reason,
            baku_core::profiler_processes::Reason::DiagnosticsDisabled
        );
    }
}

#[test]
fn decompiles_an_assembly_with_the_real_host() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK installed");
        return;
    };
    let dll = build_host(&dotnet);
    let host = DiagnosticsHost::start(&dotnet, &dll).expect("host starts");
    let timeout = Duration::from_secs(60);
    let assembly = dll.with_file_name("Bestiaire.Diagnostics.dll");
    let path = assembly.display().to_string();

    let info = host
        .call("assembly/load", json!({ "path": path }), timeout)
        .expect("assembly loads");
    assert_eq!(info["name"], "Bestiaire.Diagnostics");
    assert!(info["targetFramework"]
        .as_str()
        .is_some_and(|f| f.starts_with(".NETCoreApp")));
    let types = info["types"].as_array().expect("types");
    let reader = types
        .iter()
        .find(|t| t["fullName"] == "GcDumpReader" || t["name"] == "GcDumpReader")
        .unwrap_or_else(|| panic!("GcDumpReader is listed: {types:?}"));
    // No type the compiler wrote, nor nested in one.
    assert!(types
        .iter()
        .all(|t| !t["fullName"].as_str().unwrap_or("").contains('<')));
    let type_name = reader["fullName"].as_str().unwrap().to_owned();

    let members = host
        .call(
            "assembly/members",
            json!({ "path": path, "type": type_name }),
            timeout,
        )
        .expect("members");
    let read = members
        .as_array()
        .expect("members")
        .iter()
        .find(|m| m["name"] == "Read")
        .expect("Read is a member");
    assert!(read["signature"].as_str().unwrap().contains("Read(string)"));

    let csharp = host
        .call(
            "assembly/decompile",
            json!({ "path": path, "type": type_name }),
            timeout,
        )
        .expect("C#");
    let text = csharp["text"].as_str().unwrap();
    assert!(text.starts_with("#region Assembly Bestiaire.Diagnostics"));
    assert!(text.contains("Decompiled with ICSharpCode.Decompiler"));
    assert!(text.contains("public static class GcDumpReader"));
    // Its header makes it a decompiled document for the banner.
    let origin = baku_core::lsp::decompiled::origin_of(text);
    assert_eq!(
        origin.kind,
        Some(baku_core::lsp::decompiled::OriginKind::Decompiled)
    );

    let il = host
        .call(
            "assembly/decompile",
            json!({ "path": path, "type": type_name, "member": read["token"], "language": "il" }),
            timeout,
        )
        .expect("IL");
    assert!(il["text"]
        .as_str()
        .unwrap()
        .contains(".method public hidebysig static"));

    // Search: the members of the assemblies by name.
    let hits = host
        .call(
            "assembly/search",
            json!({ "paths": [path], "query": "read" }),
            timeout,
        )
        .expect("search");
    assert!(hits
        .as_array()
        .unwrap()
        .iter()
        .any(|h| h["member"]["name"] == "Read" && h["type"]["fullName"] == type_name));

    // The assembly as a project, into an empty folder; a folder with files is refused.
    let folder = tempfile::tempdir().unwrap();
    let saved = host
        .call(
            "assembly/saveProject",
            json!({ "path": path, "directory": folder.path().join("out") }),
            Duration::from_secs(120),
        )
        .expect("project");
    let project = Path::new(saved["project"].as_str().unwrap());
    assert_eq!(project.extension().and_then(|e| e.to_str()), Some("csproj"));
    assert!(std::fs::read_to_string(project)
        .unwrap()
        .contains("<Project Sdk=\"Microsoft.NET.Sdk\">"));
    let refused = host
        .call(
            "assembly/saveProject",
            json!({ "path": path, "directory": folder.path().join("out") }),
            timeout,
        )
        .expect_err("not empty");
    assert_eq!(refused.subject.as_deref(), Some("folderNotEmpty"));

    // A debugger frame without source: the type decompiled, the line of its method.
    let frame = host
        .call(
            "assembly/frame",
            json!({ "path": path, "frame": format!("{type_name}.Read()") }),
            timeout,
        )
        .expect("frame");
    assert_eq!(frame["member"], "Read");
    let line = frame["line"].as_u64().expect("a line") as usize;
    let text = frame["text"].as_str().unwrap();
    assert!(
        text.lines().nth(line - 1).unwrap().contains("Read("),
        "line {line}"
    );
    let unknown = host
        .call(
            "assembly/frame",
            json!({ "path": path, "frame": "Nope.Missing.Method()" }),
            timeout,
        )
        .expect_err("no such type");
    assert_eq!(unknown.subject.as_deref(), Some("typeNotFound"));

    let error = host
        .call(
            "assembly/load",
            json!({ "path": dll.with_file_name("Baku.DiagnosticsHost.runtimeconfig.json").display().to_string() }),
            timeout,
        )
        .expect_err("not an assembly");
    assert_eq!(error.code, ErrorCode::DiagnosticsFailed);
    assert_eq!(error.subject.as_deref(), Some("notAnAssembly"));
}
