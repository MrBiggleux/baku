//! End to end: builds the real diagnostics host (ADR 0012), starts a second copy as the process
//! to follow (a .NET process waiting on its input), lists it, follows its counters and checks that
//! the kit's errors arrive coded.
//! Skipped (with a message) when no .NET SDK is installed.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use baku_core::diagnostics::{DiagnosticsHost, HOST_DLL};
use baku_core::dotnet::{locate, DotnetInstall};
use baku_core::ErrorCode;
use serde_json::json;

fn build_host(dotnet: &DotnetInstall) -> PathBuf {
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
