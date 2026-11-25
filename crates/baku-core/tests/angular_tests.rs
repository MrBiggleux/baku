//! Real runs of Angular's test builders through `baku_core::testing` (issue #48), on apps made
//! by the Angular CLI with each one's default unit-test runner, a failing spec added:
//!
//! - Angular 22 (`@angular/build:unit-test`, Vitest under the builder): discovery (the builder
//!   read in `angular.json`), a run of the whole project and of one test (`--include`,
//!   `--filter`), the JSON report read back; then the same test debugged through js-debug (the
//!   command launched as `pwa-node`, a breakpoint in the `.spec.ts` file held past Vitest's
//!   timeout).
//! - Angular 20 (`@angular/build:karma`): a run in a headless Chrome, Karma's output read
//!   back; then a debug run: `ng test --no-browsers` with Baku's Karma config, Karma's page
//!   opened by js-debug in Chrome (`pwa-chrome`, Karma's served folders mapped to the
//!   workspace), a breakpoint in the `.spec.ts` file held past Karma's 30 s inactivity timeout.
//!
//! `ng new --minimal` leaves the test runner out (no `test` target, no Vitest or Karma): the
//! apps are made with `--defaults`, without installing, then `npm install`.
//!
//! Ignored by default: they need the network (npm), Node.js, Chrome for Karma (`CHROME_PATH`,
//! else the one Baku finds) and js-debug for the debug parts (the pinned archive of
//! `src-tauri/tools.json`, in `BAKU_TOOLS_DIR` or a temporary folder). Timings are printed
//! (`-- --nocapture`) and recorded in docs/performance.md. `BAKU_ANGULAR_VITEST_APP` and
//! `BAKU_ANGULAR_KARMA_APP` name apps made and installed before, to run again without the
//! network; `BAKU_ANGULAR_CLI` (22) and `BAKU_ANGULAR_KARMA_CLI` (20) choose the versions.
//!
//! ```bash
//! cargo test -p baku-core --test angular_tests -- --ignored --nocapture --test-threads 1
//! ```

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dap::js::{self, JS_DEBUG};
use baku_core::dap::{
    AdapterCommand, AdapterKind, DebugConfig, DebugEvent, DebugSessions, Runtime, SourceBreakpoint,
    SourceBreakpoints, Transport,
};
use baku_core::process::{ExitInfo, ProcessEvent, ProcessSpec, Processes};
use baku_core::testing::command::{debug_page, run_spec, RunRequest};
use baku_core::testing::report::{read, TestOutcome, TestRunReport};
use baku_core::testing::{
    discover, AngularBuilder, DiscoverRequest, DiscoveryCache, TestFramework, TestProject,
};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::json;

/// A spec with a passing and a failing test; line 3 (1-based) is the breakpoint.
const MATH_SPEC: &str = "describe('math', () => {
  it('adds', () => {
    const sum = 1 + 1;
    expect(sum).toBe(2);
  });
  it('fails on purpose', () => {
    expect(2 * 2).toBe(5);
  });
});
";

fn npx() -> &'static str {
    if cfg!(windows) {
        "npx.cmd"
    } else {
        "npx"
    }
}

fn npm() -> &'static str {
    if cfg!(windows) {
        "npm.cmd"
    } else {
        "npm"
    }
}

/// `ng new <name> --defaults` of an Angular CLI version in `parent`, installed; its folder.
/// `reuse`: an environment variable naming an app made before (kept between runs).
fn new_app(parent: &Path, cli: &str, name: &str, reuse: &str) -> PathBuf {
    if let Some(dir) = std::env::var_os(reuse).map(PathBuf::from) {
        let dir = std::fs::canonicalize(dir).unwrap();
        std::fs::write(dir.join("src/app/math.spec.ts"), MATH_SPEC).unwrap();
        return dir;
    }
    let started = Instant::now();
    let status = std::process::Command::new(npx())
        .args([
            "-y",
            &format!("@angular/cli@{cli}"),
            "new",
            name,
            "--defaults",
            "--skip-git",
            "--skip-install",
            "--ssr=false",
            "--style=css",
        ])
        .current_dir(parent)
        .status()
        .unwrap();
    assert!(status.success(), "ng new ({cli})");
    let created = started.elapsed();
    let dir = parent.join(name);
    let started = Instant::now();
    let status = std::process::Command::new(npm())
        .args(["install", "--no-audit", "--no-fund"])
        .current_dir(&dir)
        .status()
        .unwrap();
    assert!(status.success(), "npm install");
    println!(
        "Angular {cli}: ng new {:.1} s, npm install {:.1} s",
        created.as_secs_f64(),
        started.elapsed().as_secs_f64()
    );
    std::fs::write(dir.join("src/app/math.spec.ts"), MATH_SPEC).unwrap();
    dir
}

/// The only test project of an app.
fn project_of(dir: &Path) -> TestProject {
    let started = Instant::now();
    let request = DiscoverRequest {
        dotnet: Vec::new(),
        js: true,
    };
    let mut projects = discover(dir, &request, &DiscoveryCache::default()).unwrap();
    println!("discovery: {} ms", started.elapsed().as_millis());
    assert_eq!(projects.len(), 1, "{projects:?}");
    projects.remove(0)
}

fn request(
    project: &TestProject,
    tests: Vec<baku_core::testing::TestCase>,
    debug: bool,
) -> RunRequest {
    RunRequest {
        project: TestProject {
            tests: Vec::new(),
            ..project.clone()
        },
        tests,
        configuration: None,
        target_framework: None,
        no_build: false,
        debug,
        coverage: false,
        assembly: None,
    }
}

/// Runs a command to its end through `Processes` (as the app does); its exit and output.
fn run(spec: ProcessSpec) -> (ExitInfo, String) {
    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let id = processes.start("tab", spec).unwrap();
    let mut text = String::new();
    loop {
        match rx.recv_timeout(Duration::from_secs(600)).expect("event") {
            ProcessEvent::Output { id: from, entries } if from == id => {
                for entry in entries {
                    text.push_str(&entry.text);
                    text.push('\n');
                }
            }
            ProcessEvent::Exit { id: from, exit } if from == id => return (exit, text),
            _ => {}
        }
    }
}

fn outcomes(report: &TestRunReport) -> Vec<(String, TestOutcome)> {
    let mut found: Vec<_> = report
        .results
        .iter()
        .map(|r| (r.name.clone(), r.outcome))
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

/* ── js-debug ──────────────────────────────────────────────────────────── */

struct Tools {
    node: PathBuf,
    entry: PathBuf,
}

fn tools() -> Option<Tools> {
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(JS_DEBUG)?;
    let node = baku_core::node::locate(spec.node_runtime.as_deref().unwrap_or("0"))
        .map_err(|e| eprintln!("debugging skipped: {e:?}"))
        .ok()?;
    let dir = std::env::var_os("BAKU_TOOLS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("baku-tools-{}", std::process::id())));
    let entry = ToolStore::new(dir)
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .map_err(|e| eprintln!("js-debug not installed: {e:?}"))
        .ok()?;
    Some(Tools {
        node: node.executable,
        entry,
    })
}

fn adapter(tools: &Tools) -> AdapterCommand {
    let mut path = vec![tools.node.parent().unwrap().to_path_buf()];
    path.extend(std::env::split_paths(
        &std::env::var_os("PATH").unwrap_or_default(),
    ));
    AdapterCommand {
        name: JS_DEBUG.into(),
        program: tools.node.clone(),
        args: js::server_args(&tools.entry),
        transport: Transport::Server,
        env: vec![(
            "PATH".into(),
            std::env::join_paths(path)
                .unwrap()
                .to_string_lossy()
                .into_owned(),
        )],
    }
}

#[derive(Default)]
struct Seen {
    debug: Vec<DebugEvent>,
    output: Vec<ProcessEvent>,
}

fn sessions(seen: &Arc<Mutex<Seen>>) -> DebugSessions {
    let (debug_seen, output_seen) = (seen.clone(), seen.clone());
    DebugSessions::new(
        Arc::new(move |event| debug_seen.lock().unwrap().debug.push(event)),
        Arc::new(move |event| output_seen.lock().unwrap().output.push(event)),
    )
}

fn wait<T>(seen: &Mutex<T>, timeout: Duration, found: impl Fn(&T) -> bool) -> bool {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if found(&seen.lock().unwrap()) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    false
}

fn first_stop(seen: &Seen) -> Option<(String, i64)> {
    seen.debug.iter().find_map(|e| match e {
        DebugEvent::Stopped {
            session_id,
            thread_id,
            ..
        } => Some((session_id.clone(), thread_id.unwrap_or(0))),
        _ => None,
    })
}

fn exit_of(seen: &Seen, id: &str) -> Option<ExitInfo> {
    seen.output.iter().find_map(|e| match e {
        ProcessEvent::Exit { id: from, exit } if from == id => Some(*exit),
        _ => None,
    })
}

fn output_of(seen: &Seen, id: &str) -> String {
    seen.output
        .iter()
        .filter_map(|e| match e {
            ProcessEvent::Output { id: from, entries } if from == id => Some(
                entries
                    .iter()
                    .map(|e| format!("{}\n", e.text))
                    .collect::<String>(),
            ),
            _ => None,
        })
        .collect()
}

fn breakpoint(source: &str, line: u32) -> Vec<SourceBreakpoints> {
    vec![SourceBreakpoints {
        path: source.to_owned(),
        breakpoints: vec![SourceBreakpoint {
            line,
            ..Default::default()
        }],
    }]
}

/// The frame of the first stop: its session, thread, file and line.
fn stopped_frame(manager: &DebugSessions, seen: &Mutex<Seen>) -> (String, i64, String, i64) {
    let (child, thread) = first_stop(&seen.lock().unwrap()).unwrap();
    let trace = manager
        .get(&child)
        .unwrap()
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 20 }),
            None,
        )
        .unwrap();
    let frame = &trace["stackFrames"][0];
    (
        child,
        thread,
        frame["source"]["path"].as_str().unwrap_or("").to_owned(),
        frame["line"].as_i64().unwrap_or(0),
    )
}

/* ── Vitest under @angular/build:unit-test ──────────────────────────────── */

#[test]
#[ignore = "needs the network (Angular CLI, npm install) and Node.js"]
fn runs_and_debugs_vitest_under_the_unit_test_builder() {
    let temp = tempfile::tempdir().unwrap();
    let parent = std::fs::canonicalize(temp.path()).unwrap();
    let cli = std::env::var("BAKU_ANGULAR_CLI").unwrap_or_else(|_| "22".into());
    let dir = new_app(&parent, &cli, "shop", "BAKU_ANGULAR_VITEST_APP");
    let name = dir.file_name().unwrap().to_string_lossy().into_owned();
    let project = project_of(&dir);
    assert_eq!(project.framework, TestFramework::Vitest);
    let target = project.angular.clone().expect("an Angular target");
    assert_eq!(target.builder, AngularBuilder::UnitTest);
    assert_eq!(target.project, name);
    assert_eq!(target.source_root, "src");
    assert!(target.major().unwrap() >= 21, "{:?}", target.version);
    // The CLI's spec and ours, found in the sources.
    assert_eq!(project.tests.len(), 4, "{:?}", project.tests);

    // 1. The whole project: the builder's JSON report.
    let results = tempfile::tempdir().unwrap();
    let spec = run_spec(
        None,
        &dir,
        &request(&project, Vec::new(), false),
        results.path(),
    )
    .unwrap();
    assert!(
        spec.args.contains(&"--watch=false".to_owned()),
        "{:?}",
        spec.args
    );
    let started = Instant::now();
    let (exit, text) = run(spec);
    let report = read(&dir, &project, results.path(), None);
    println!(
        "ng test (Vitest under the builder), 4 tests: {:.2} s, exit {:?}",
        started.elapsed().as_secs_f64(),
        exit.code
    );
    assert_ne!(exit.code, Some(0));
    assert!(report.found, "{text}");
    assert_eq!(report.results.len(), 4, "{text}");
    let failed: Vec<_> = report
        .results
        .iter()
        .filter(|r| r.outcome == TestOutcome::Failed)
        .collect();
    assert_eq!(failed.len(), 1);
    assert_eq!(failed[0].name, "fails on purpose");
    // The report's ids are the ones of the sources.
    assert!(
        project.tests.iter().any(|t| t.id == failed[0].id),
        "{}",
        failed[0].id
    );
    assert!(failed[0]
        .message
        .as_deref()
        .unwrap_or("")
        .contains("expected 4 to be 5"));

    // 2. One test: `--include` and `--filter`.
    let adds = project
        .tests
        .iter()
        .find(|t| t.name == "adds")
        .unwrap()
        .clone();
    let results = tempfile::tempdir().unwrap();
    let spec = run_spec(
        None,
        &dir,
        &request(&project, vec![adds.clone()], false),
        results.path(),
    )
    .unwrap();
    let started = Instant::now();
    let (exit, text) = run(spec);
    let report = read(&dir, &project, results.path(), None);
    println!(
        "ng test of one test: {:.2} s",
        started.elapsed().as_secs_f64()
    );
    assert_eq!(exit.code, Some(0), "{text}");
    let ran: Vec<_> = outcomes(&report)
        .into_iter()
        .filter(|(_, outcome)| *outcome != TestOutcome::Skipped)
        .collect();
    assert_eq!(ran, [("adds".to_owned(), TestOutcome::Passed)], "{text}");

    // 3. Debugged: a breakpoint in the spec, held longer than Vitest's 5 s timeout.
    let Some(tools) = tools() else {
        return;
    };
    let results = tempfile::tempdir().unwrap();
    let spec = run_spec(
        None,
        &dir,
        &request(&project, vec![adds], true),
        results.path(),
    )
    .unwrap();
    assert!(spec.args.iter().any(|a| a.starts_with("--runner-config=")));
    let source = dir
        .join("src/app/math.spec.ts")
        .to_string_lossy()
        .into_owned();
    let config = DebugConfig {
        name: "Tests: shop".into(),
        kind: AdapterKind::Node,
        runtime_executable: Some(spec.program.clone()),
        args: spec.args.clone(),
        cwd: spec.cwd.clone(),
        env: spec.env.clone(),
        workspace_folder: Some(dir.to_string_lossy().into_owned()),
        just_my_code: true,
        breakpoints: breakpoint(&source, 3),
        exception_filters: vec!["uncaught".into()],
        ..Default::default()
    };
    let runtime = Runtime {
        node: Some(tools.node.clone()),
        ..Default::default()
    };
    let seen: Arc<Mutex<Seen>> = Arc::default();
    let manager = sessions(&seen);
    let started = Instant::now();
    let id = manager
        .start("t1", "d-ng", &adapter(&tools), &config, &runtime)
        .unwrap();
    assert!(
        wait(&seen, Duration::from_secs(180), |s| first_stop(s).is_some()),
        "no stop: {}",
        output_of(&seen.lock().unwrap(), &id)
    );
    println!(
        "ng test under js-debug: breakpoint in math.spec.ts hit after {:.2} s",
        started.elapsed().as_secs_f64()
    );
    let (child, thread, path, line) = stopped_frame(&manager, &seen);
    assert_eq!(path, source);
    assert_eq!(line, 3);
    std::thread::sleep(Duration::from_millis(5_500));
    manager
        .get(&child)
        .unwrap()
        .request("continue", json!({ "threadId": thread }), None)
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(120), |s| exit_of(s, &id)
        .is_some()));
    let text = output_of(&seen.lock().unwrap(), &id);
    let report = read(&dir, &project, results.path(), None);
    assert!(report.found, "{text}");
    let passed: Vec<_> = outcomes(&report)
        .into_iter()
        .filter(|(_, outcome)| *outcome == TestOutcome::Passed)
        .collect();
    assert_eq!(passed, [("adds".to_owned(), TestOutcome::Passed)], "{text}");
    println!(
        "debugged run to its end: {:.2} s",
        started.elapsed().as_secs_f64()
    );
}

/* ── Karma ─────────────────────────────────────────────────────────────── */

/// `Karma v6.4.4 server started at http://localhost:9876/`: the page's address.
fn karma_url(text: &str) -> Option<String> {
    let (_, rest) = text.split_once("server started at ")?;
    Some(rest.split_whitespace().next()?.to_owned())
}

#[test]
#[ignore = "needs the network (Angular CLI, npm install), Node.js and Chrome"]
fn runs_and_debugs_karma_specs() {
    let Ok(browser) = baku_core::browsers::locate(AdapterKind::Chrome) else {
        eprintln!("skipped: no Chrome");
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let parent = std::fs::canonicalize(temp.path()).unwrap();
    let cli = std::env::var("BAKU_ANGULAR_KARMA_CLI").unwrap_or_else(|_| "20".into());
    let dir = new_app(&parent, &cli, "store", "BAKU_ANGULAR_KARMA_APP");
    let project = project_of(&dir);
    assert_eq!(project.framework, TestFramework::Karma);
    let target = project.angular.clone().expect("an Angular target");
    assert_ne!(target.builder, AngularBuilder::UnitTest);
    // The CLI's specs (2 or 3 tests) and ours.
    let total = project.tests.len() as u32;

    // 1. A run in a headless Chrome (the builder's own launcher, without the sandbox that a
    //    root user cannot have).
    let results = tempfile::tempdir().unwrap();
    let mut spec = run_spec(
        None,
        &dir,
        &request(&project, Vec::new(), false),
        results.path(),
    )
    .unwrap();
    spec.args.push("--browsers=ChromeHeadlessNoSandbox".into());
    spec.env
        .insert("CHROME_BIN".into(), browser.to_string_lossy().into_owned());
    let started = Instant::now();
    let (exit, text) = run(spec);
    println!(
        "ng test (Karma, headless Chrome), {total} tests: {:.2} s, exit {:?}",
        started.elapsed().as_secs_f64(),
        exit.code
    );
    let report = read(&dir, &project, results.path(), Some(&text));
    assert!(report.found, "{text}");
    let summary = report.summary.unwrap();
    assert_eq!((summary.executed, summary.failed), (total, 1), "{text}");
    assert_eq!(report.results[0].name, "math fails on purpose");

    // 2. Debugged: Karma without a browser, its page opened by js-debug in Chrome.
    let Some(tools) = tools() else {
        return;
    };
    let results = tempfile::tempdir().unwrap();
    let run_request = request(&project, Vec::new(), true);
    let spec = run_spec(None, &dir, &run_request, results.path()).unwrap();
    assert!(
        spec.args.contains(&"--no-browsers".to_owned()),
        "{:?}",
        spec.args
    );
    let page = debug_page(&dir, &run_request).expect("a page to open");
    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let started = Instant::now();
    let process = processes.start("tab", spec).unwrap();
    let mut text = String::new();
    let url = loop {
        match rx
            .recv_timeout(Duration::from_secs(180))
            .expect("Karma's start")
        {
            ProcessEvent::Output { id, entries } if id == process => {
                for entry in entries {
                    text.push_str(&entry.text);
                    text.push('\n');
                }
                if let Some(url) = karma_url(&text) {
                    break url;
                }
            }
            ProcessEvent::Exit { id, .. } if id == process => panic!("Karma ended: {text}"),
            _ => {}
        }
    };
    println!(
        "Karma without a browser: {url} after {:.2} s",
        started.elapsed().as_secs_f64()
    );
    let source = dir
        .join("src/app/math.spec.ts")
        .to_string_lossy()
        .into_owned();
    let config = DebugConfig {
        name: "Tests: store".into(),
        kind: AdapterKind::Chrome,
        url: Some(url),
        web_root: Some(page.web_root.clone()),
        path_mapping: page.path_mapping.clone(),
        cwd: dir.to_string_lossy().into_owned(),
        workspace_folder: Some(dir.to_string_lossy().into_owned()),
        runtime_args: vec!["--headless=new".into(), "--no-sandbox".into()],
        breakpoints: breakpoint(&source, 3),
        exception_filters: vec!["uncaught".into()],
        ..Default::default()
    };
    let runtime = Runtime {
        node: Some(tools.node.clone()),
        browser: Some(browser),
        ..Default::default()
    };
    let seen: Arc<Mutex<Seen>> = Arc::default();
    let manager = sessions(&seen);
    let opened = Instant::now();
    let id = manager
        .start("t2", "d-karma", &adapter(&tools), &config, &runtime)
        .unwrap();
    assert!(
        wait(&seen, Duration::from_secs(120), |s| first_stop(s).is_some()),
        "no stop: {text}"
    );
    println!(
        "Karma's page under js-debug: breakpoint in math.spec.ts hit {:.2} s after the launch",
        opened.elapsed().as_secs_f64()
    );
    let (child, thread, path, line) = stopped_frame(&manager, &seen);
    assert_eq!(path, source);
    assert_eq!(line, 3);
    // Longer than Karma's default inactivity timeout (30 s) and Jasmine's (5 s).
    let held = std::env::var("BAKU_KARMA_HOLD_SECONDS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(35);
    std::thread::sleep(Duration::from_secs(held));
    manager
        .get(&child)
        .unwrap()
        .request("continue", json!({ "threadId": thread }), None)
        .unwrap();
    let exit = loop {
        match rx
            .recv_timeout(Duration::from_secs(120))
            .expect("Karma's end")
        {
            ProcessEvent::Output { id, entries } if id == process => {
                for entry in entries {
                    text.push_str(&entry.text);
                    text.push('\n');
                }
            }
            ProcessEvent::Exit { id, exit } if id == process => break exit,
            _ => {}
        }
    };
    manager.stop(&id);
    println!(
        "debugged Karma run to its end: {:.2} s (held {held} s), exit {:?}",
        started.elapsed().as_secs_f64(),
        exit.code
    );
    let report = read(&dir, &project, results.path(), Some(&text));
    assert!(report.found, "{text}");
    let summary = report.summary.unwrap();
    assert_eq!((summary.executed, summary.failed), (total, 1), "{text}");
    // No inactivity disconnection while paused (Karma's own browser timeout); the
    // "Disconnected … server shutting down" of the end is Karma closing its server.
    assert!(!text.contains("no message in"), "{text}");
}
