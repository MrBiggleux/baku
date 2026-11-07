//! Integration test of the .NET debugger (netcoredbg over DAP, issue #42): a temporary console
//! project built with `dotnet build`, launched under netcoredbg by a session of the manager as
//! Baku starts it, stopped at a breakpoint, its stack and variables read, a hit count and a
//! logpoint done by Baku, then run to its end.
//!
//! Ignored by default (it downloads netcoredbg and builds a project):
//!
//! ```bash
//! cargo test -p baku-core --test netcoredbg -- --ignored --nocapture
//! ```
//!
//! netcoredbg comes from `BAKU_NETCOREDBG` (the executable), or is installed in
//! `BAKU_TOOLS_DIR` (a Baku tools folder, kept between runs) or in a temporary folder, from
//! the pinned archive of `src-tauri/tools.json` (SHA-256 checked). A .NET SDK is needed
//! (`DOTNET_ROOT`, `PATH`…). Timings are printed and recorded in docs/performance.md.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dap::{
    netcoredbg_args, AdapterCommand, DebugConfig, DebugEvent, DebugSessions, Runtime,
    SourceBreakpoint, SourceBreakpoints, NETCOREDBG,
};
use baku_core::process::ProcessEvent;
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

const PROJECT: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
"#;

/// Line 12 (1-based) is the breakpoint, line 16 the hit count, line 17 the logpoint.
const PROGRAM: &str = r#"namespace Hello;

public sealed record Order(int Id, string Customer, decimal Total);

public static class Program
{
    public static int Main(string[] args)
    {
        var order = new Order(42, "Contoso", 99.5m);
        var lines = new List<string> { "keyboard", "mouse" };
        var total = 0;
        Console.WriteLine($"order {order.Id} for {order.Customer}, args={args.Length}, env={Environment.GetEnvironmentVariable("BAKU_DEBUG_TEST")}");
        for (var i = 1; i <= 5; i++)
        {
            total += i;
            Console.WriteLine($"step {i}");
            Console.Error.WriteLine($"total {total}");
        }
        return total == 15 ? 3 : 1;
    }
}
"#;

fn netcoredbg() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("BAKU_NETCOREDBG") {
        return Some(PathBuf::from(path));
    }
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(NETCOREDBG)?;
    let dir = std::env::var_os("BAKU_TOOLS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("baku-tools-{}", std::process::id())));
    let store = ToolStore::new(dir);
    let started = Instant::now();
    let installed = store.installed(spec).is_some();
    let entry = store
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .map_err(|e| eprintln!("netcoredbg not installed: {e:?}"))
        .ok()?;
    if !installed {
        println!(
            "download + check + unpack of netcoredbg: {:.2} s",
            started.elapsed().as_secs_f64()
        );
    }
    Some(entry)
}

fn runtime(dotnet: &Path) -> Runtime {
    Runtime {
        dotnet: Some(dotnet.to_path_buf()),
        ..Default::default()
    }
}

#[derive(Default)]
struct Seen {
    debug: Vec<DebugEvent>,
    output: Vec<ProcessEvent>,
}

fn wait(seen: &Mutex<Seen>, timeout: Duration, found: impl Fn(&Seen) -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if found(&seen.lock().unwrap()) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    false
}

fn stops(seen: &Seen) -> usize {
    seen.debug
        .iter()
        .filter(|e| matches!(e, DebugEvent::Stopped { .. }))
        .count()
}

fn last_thread(seen: &Seen) -> i64 {
    seen.debug
        .iter()
        .rev()
        .find_map(|e| match e {
            DebugEvent::Stopped { thread_id, .. } => *thread_id,
            _ => None,
        })
        .expect("a stop with its thread")
}

fn write_project(dir: &Path) {
    std::fs::write(dir.join("Hello.csproj"), PROJECT).unwrap();
    std::fs::write(dir.join("Program.cs"), PROGRAM).unwrap();
}

#[test]
#[ignore = "downloads netcoredbg and builds a .NET project"]
fn debugs_a_console_program() {
    let Some(dotnet) = baku_core::dotnet::locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("skipped: no .NET SDK");
        return;
    };
    let Some(adapter) = netcoredbg() else {
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    write_project(dir);

    let started = Instant::now();
    let build = std::process::Command::new(&dotnet.executable)
        .args(["build", "-nologo", "-v", "q", "-c", "Debug"])
        .current_dir(dir)
        .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
        .env("DOTNET_NOLOGO", "1")
        .output()
        .unwrap();
    assert!(
        build.status.success(),
        "dotnet build failed: {}",
        String::from_utf8_lossy(&build.stdout)
    );
    println!("dotnet build: {:.2} s", started.elapsed().as_secs_f64());
    let program = dir.join("bin/Debug/net8.0/Hello.dll");
    assert!(program.is_file());

    let seen: Arc<Mutex<Seen>> = Arc::default();
    let (debug_seen, output_seen) = (seen.clone(), seen.clone());
    let sessions = DebugSessions::new(
        Arc::new(move |event| debug_seen.lock().unwrap().debug.push(event)),
        Arc::new(move |event| output_seen.lock().unwrap().output.push(event)),
    );
    let source = dir.join("Program.cs").to_string_lossy().into_owned();
    let config = DebugConfig {
        name: "Hello".into(),
        program: program.to_string_lossy().into_owned(),
        args: vec!["one".into()],
        cwd: dir.to_string_lossy().into_owned(),
        env: [("BAKU_DEBUG_TEST".to_owned(), "yes".to_owned())].into(),
        just_my_code: true,
        breakpoints: vec![SourceBreakpoints {
            path: source.clone(),
            breakpoints: vec![
                SourceBreakpoint {
                    line: 12,
                    ..Default::default()
                },
                // Third pass of the loop only (Baku's hit count: netcoredbg has none).
                SourceBreakpoint {
                    line: 16,
                    hit_condition: Some("3".into()),
                    ..Default::default()
                },
                // A logpoint (Baku's too).
                SourceBreakpoint {
                    line: 17,
                    log_message: Some("i={i}, total={total}".into()),
                    ..Default::default()
                },
            ],
        }],
        exception_filters: vec!["user-unhandled".into()],
        ..Default::default()
    };
    let command = AdapterCommand {
        name: NETCOREDBG.into(),
        program: adapter,
        args: netcoredbg_args(),
        ..Default::default()
    };

    let started = Instant::now();
    let id = sessions
        .start("t1", "d1", &command, &config, &runtime(&dotnet.executable))
        .unwrap();
    let launched = started.elapsed();
    let session = sessions.get(&id).unwrap();
    assert!(wait(&seen, Duration::from_secs(30), |s| stops(s) == 1));
    let first_stop = started.elapsed();
    println!(
        "session start (initialize → launch answered): {:.2} s; breakpoint hit: {:.2} s",
        launched.as_secs_f64(),
        first_stop.as_secs_f64()
    );
    let thread = last_thread(&seen.lock().unwrap());

    // Stack, scopes, variables, evaluation, at line 12.
    let timed = Instant::now();
    let trace = session
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 20 }),
            None,
        )
        .unwrap();
    let frame = &trace["stackFrames"][0];
    assert_eq!(frame["line"], 12);
    assert!(frame["name"].as_str().unwrap().contains("Main"));
    assert_eq!(frame["source"]["path"].as_str().unwrap(), source);
    // Modules (ADR 0015): the session knows the file of each frame's module, what a frame
    // without source is decompiled from.
    let module = match &frame["moduleId"] {
        Value::String(id) => id.clone(),
        other => other.to_string(),
    };
    let module_path = session
        .module_path(&module)
        .expect("the frame's module is known");
    assert!(module_path.ends_with(".dll"), "{module_path}");
    let scopes = session
        .request("scopes", json!({ "frameId": frame["id"] }), None)
        .unwrap();
    let locals = scopes["scopes"][0]["variablesReference"].clone();
    let variables = session
        .request("variables", json!({ "variablesReference": locals }), None)
        .unwrap();
    let by_name = |list: &Value, name: &str| -> Value {
        list["variables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["name"] == name)
            .cloned()
            .unwrap_or_else(|| panic!("{name} in {list}"))
    };
    let order = by_name(&variables, "order");
    assert!(order["variablesReference"].as_i64().unwrap() > 0);
    let fields = session
        .request(
            "variables",
            json!({ "variablesReference": order["variablesReference"] }),
            None,
        )
        .unwrap();
    assert_eq!(by_name(&fields, "Customer")["value"], "\"Contoso\"");
    assert_eq!(by_name(&fields, "Id")["value"], "42");
    let evaluated = session
        .request(
            "evaluate",
            json!({ "expression": "order.Total * 2", "frameId": frame["id"], "context": "hover" }),
            None,
        )
        .unwrap();
    assert_eq!(evaluated["result"], "199.0");
    println!(
        "stackTrace + scopes + variables (2 levels) + evaluate: {:.0} ms",
        timed.elapsed().as_secs_f64() * 1000.0
    );

    // Step over the WriteLine: its output reaches the output sink.
    let timed = Instant::now();
    session
        .request("next", json!({ "threadId": thread }), None)
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(10), |s| stops(s) == 2));
    println!(
        "step over: {:.0} ms",
        timed.elapsed().as_secs_f64() * 1000.0
    );

    // Continue: the hit count skips the first two passes, the logpoint prints twice.
    let timed = Instant::now();
    session
        .request("continue", json!({ "threadId": thread }), None)
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(20), |s| stops(s) == 3));
    println!(
        "continue to the third pass (2 silent stops, 2 logpoints): {:.0} ms",
        timed.elapsed().as_secs_f64() * 1000.0
    );
    let thread = last_thread(&seen.lock().unwrap());
    let trace = session
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 1 }),
            None,
        )
        .unwrap();
    assert_eq!(trace["stackFrames"][0]["line"], 16);
    let i = session
        .request(
            "evaluate",
            json!({ "expression": "i", "frameId": trace["stackFrames"][0]["id"], "context": "watch" }),
            None,
        )
        .unwrap();
    assert_eq!(i["result"], "3");

    session
        .request("continue", json!({ "threadId": thread }), None)
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(20), |s| s
        .debug
        .iter()
        .any(|e| matches!(e, DebugEvent::Ended { .. }))));
    println!("whole session: {:.2} s", started.elapsed().as_secs_f64());

    let seen = seen.lock().unwrap();
    let logpoints: Vec<&str> = seen
        .debug
        .iter()
        .filter_map(|e| match e {
            DebugEvent::Output {
                category, output, ..
            } if category == "logpoint" => Some(output.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(
        logpoints,
        [
            "i=1, total=1\n",
            "i=2, total=3\n",
            "i=3, total=6\n",
            "i=4, total=10\n",
            "i=5, total=15\n"
        ]
    );
    let ended = seen
        .debug
        .iter()
        .find_map(|e| match e {
            DebugEvent::Ended {
                exit_code, error, ..
            } => Some((*exit_code, error.clone())),
            _ => None,
        })
        .unwrap();
    assert_eq!(ended, (Some(3), None));
    // Program output, decoded by the log engine: stdout and stderr lines, then the exit.
    let lines: Vec<(String, bool)> = seen
        .output
        .iter()
        .flat_map(|e| match e {
            ProcessEvent::Output { entries, .. } => entries
                .iter()
                .map(|e| (e.text.clone(), e.stderr))
                .collect::<Vec<_>>(),
            ProcessEvent::Exit { .. } => Vec::new(),
        })
        .collect();
    assert!(lines.contains(&("order 42 for Contoso, args=1, env=yes".into(), false)));
    assert!(lines.contains(&("step 5".into(), false)));
    assert!(lines.contains(&("total 15".into(), true)));
    assert!(matches!(
        seen.output.last(),
        Some(ProcessEvent::Exit { .. })
    ));
    drop(seen);

    // The adapter is gone with the session.
    std::thread::sleep(Duration::from_millis(500));
    if let Some(pid) = session.adapter_pid() {
        assert!(!Path::new(&format!("/proc/{pid}")).exists() || !cfg!(target_os = "linux"));
    }
}

/// Stopping a session (the user, or its tab closed) ends the program and the adapter.
#[test]
#[ignore = "downloads netcoredbg and builds a .NET project"]
fn stopping_a_session_ends_the_program() {
    let Some(dotnet) = baku_core::dotnet::locate().filter(|d| !d.sdks.is_empty()) else {
        return;
    };
    let Some(adapter) = netcoredbg() else {
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    write_project(dir);
    let build = std::process::Command::new(&dotnet.executable)
        .args(["build", "-nologo", "-v", "q"])
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(build.status.success());
    let seen: Arc<Mutex<Seen>> = Arc::default();
    let debug_seen = seen.clone();
    let sessions = DebugSessions::new(
        Arc::new(move |event| debug_seen.lock().unwrap().debug.push(event)),
        Arc::new(|_| {}),
    );
    let config = DebugConfig {
        name: "Hello".into(),
        program: dir
            .join("bin/Debug/net8.0/Hello.dll")
            .to_string_lossy()
            .into_owned(),
        cwd: dir.to_string_lossy().into_owned(),
        just_my_code: true,
        breakpoints: vec![SourceBreakpoints {
            path: dir.join("Program.cs").to_string_lossy().into_owned(),
            breakpoints: vec![SourceBreakpoint {
                line: 12,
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
    let id = sessions
        .start("t2", "d2", &command, &config, &runtime(&dotnet.executable))
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(30), |s| stops(s) == 1));
    let pid = sessions.get(&id).unwrap().adapter_pid();
    let timed = Instant::now();
    sessions.stop_tab("t2");
    println!("stop: {:.0} ms", timed.elapsed().as_secs_f64() * 1000.0);
    assert!(sessions.get(&id).is_err());
    assert!(seen
        .lock()
        .unwrap()
        .debug
        .iter()
        .any(|e| matches!(e, DebugEvent::Ended { error: None, .. })));
    std::thread::sleep(Duration::from_millis(1500));
    if let (Some(pid), true) = (pid, cfg!(target_os = "linux")) {
        // Gone, or a zombie waiting for its waiter thread.
        let status = std::fs::read_to_string(format!("/proc/{pid}/status")).unwrap_or_default();
        assert!(
            status.is_empty() || status.contains("State:\tZ"),
            "{status}"
        );
    }
}
