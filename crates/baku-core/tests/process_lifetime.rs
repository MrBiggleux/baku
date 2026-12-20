//! No process of Baku outlives its manager, nor Baku itself (issue #59): each manager starts a
//! child that starts a grandchild, is ended (stopped, dropped, or killed with `kill -9`), and no
//! process of the tree may survive. Unix only (the trees are process groups there); the Windows
//! job objects are checked by hand (docs/ARCHITECTURE.md, "Process lifetime").
#![cfg(unix)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use baku_core::dotnet::{DotnetInstall, HostProcess};
use baku_core::lsp::{LanguageServer, ServerConfig};
use baku_core::process::{ProcessSpec, Processes};
use baku_core::ErrorCode;
use serde_json::Value;

const FAKE_SERVER: &str = include_str!("fixtures/lifetime/fake-server.sh");

/// Running, zombies excluded (a zombie is dead; nobody may reap it in a container).
fn alive(pid: i32) -> bool {
    if cfg!(target_os = "linux") {
        return std::fs::read_to_string(format!("/proc/{pid}/stat"))
            .ok()
            .and_then(|s| s.rsplit(") ").next().map(|r| !r.starts_with('Z')))
            .unwrap_or(false);
    }
    // SAFETY: signal 0 only checks that the process exists.
    unsafe { libc::kill(pid, 0) == 0 }
}

/// Waits up to five seconds for every pid to be gone.
fn assert_gone(pids: &[i32]) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while pids.iter().any(|&p| alive(p)) && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    let left: Vec<i32> = pids.iter().copied().filter(|&p| alive(p)).collect();
    assert!(left.is_empty(), "still running: {left:?}");
}

/// The pids written to `file` ("<pid> <pid>…"), once there.
fn read_pids(file: &Path) -> Vec<i32> {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Ok(text) = std::fs::read_to_string(file) {
            let pids: Vec<i32> = text
                .split_whitespace()
                .filter_map(|p| p.parse().ok())
                .collect();
            if text.ends_with('\n') && !pids.is_empty() {
                return pids;
            }
        }
        assert!(Instant::now() < deadline, "no pids in {}", file.display());
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn kill(pids: &[i32]) {
    for &pid in pids {
        // SAFETY: only sends a signal.
        unsafe {
            libc::kill(pid, libc::SIGKILL);
        }
    }
}

/// A shell command that starts `sleep 600` in the background, writes "<shell> <sleep>" to
/// `pids`, then runs `then`.
fn tree_script(pids: &Path, then: &str) -> ProcessSpec {
    ProcessSpec {
        program: "/bin/sh".into(),
        args: vec![
            "-c".into(),
            format!("sleep 600 & echo \"$$ $!\" > '{}'; {then}", pids.display()),
        ],
        cwd: "/".into(),
        ..Default::default()
    }
}

fn fake_server(dir: &Path) -> PathBuf {
    let script = dir.join("fake-server.sh");
    std::fs::write(&script, FAKE_SERVER).unwrap();
    script
}

#[test]
fn tasks_are_killed_with_their_tree_when_baku_exits() {
    let dir = tempfile::tempdir().unwrap();
    let processes = Processes::new(|_| {});
    // A tree that ignores SIGTERM: only the SIGKILL after the grace ends it, and `stop_all`
    // must not leave that to a thread that would die with Baku.
    let stubborn = dir.path().join("stubborn");
    let mut spec = tree_script(&stubborn, "wait");
    spec.args[1] = format!("trap '' TERM; {}", spec.args[1]);
    processes.start("tab", spec).unwrap();
    let polite = dir.path().join("polite");
    processes
        .start("tab", tree_script(&polite, "wait"))
        .unwrap();
    let pids = [read_pids(&stubborn), read_pids(&polite)].concat();
    let started = Instant::now();
    processes.stop_all();
    assert!(started.elapsed() < Duration::from_secs(4));
    assert_gone(&pids);
}

/// A descendant that left the group (`setsid`, as js-debug starts a browser) is stopped too.
#[cfg(target_os = "linux")]
#[test]
fn a_stopped_task_takes_its_detached_descendants() {
    let dir = tempfile::tempdir().unwrap();
    let processes = Processes::new(|_| {});
    let file = dir.path().join("pids");
    let mut spec = tree_script(&file, "wait");
    spec.args[1] = spec.args[1].replace("sleep 600 &", "setsid sleep 600 &");
    processes.start("tab", spec).unwrap();
    let pids = read_pids(&file);
    processes.stop_all();
    assert_gone(&pids);
}

#[test]
fn a_task_that_ends_by_itself_releases_what_it_left() {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    let tx = std::sync::Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let file = dir.path().join("pids");
    let id = processes
        .start("tab", tree_script(&file, "exit 0"))
        .unwrap();
    let pids = read_pids(&file);
    let deadline = Instant::now() + Duration::from_secs(10);
    while processes.is_running(&id) {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(20));
    }
    // A build server started by a build serves the next one: not killed.
    std::thread::sleep(Duration::from_millis(200));
    assert!(alive(pids[1]));
    processes.stop_all();
    assert!(alive(pids[1]));
    kill(&pids[1..]);
    drop(rx);
}

#[test]
fn a_test_listing_that_times_out_is_killed_with_its_tree() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("pids");
    let error = baku_core::testing::listing::capture(
        &tree_script(&file, "sleep 600"),
        Duration::from_millis(500),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Timeout);
    assert_gone(&read_pids(&file));
}

fn server_config(dir: &Path) -> ServerConfig {
    ServerConfig {
        language: "fake".into(),
        key: "fake".into(),
        language_id: |_| "plaintext",
        name: "Fake".into(),
        program: "/bin/sh".into(),
        args: vec![fake_server(dir).display().to_string()],
        cwd: dir.to_owned(),
        env: Vec::new(),
        root: dir.to_owned(),
        initialization_options: Value::Null,
        configuration: Arc::new(|_| Value::Null),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

#[test]
fn a_language_server_stops_with_its_children() {
    // Graceful: `shutdown`, `exit`; the server ends, its child (tsserver) is killed.
    let dir = tempfile::tempdir().unwrap();
    let server =
        LanguageServer::start(server_config(dir.path()), "tab", Arc::new(|_| {}), false).unwrap();
    let pids = read_pids(&dir.path().join("pids"));
    let started = Instant::now();
    server.stop();
    assert!(started.elapsed() < Duration::from_secs(3));
    assert!(!server.is_running());
    assert_gone(&pids);
    // Dropped without a stop (its manager went away): killed too.
    let dir = tempfile::tempdir().unwrap();
    let server =
        LanguageServer::start(server_config(dir.path()), "tab", Arc::new(|_| {}), false).unwrap();
    let pids = read_pids(&dir.path().join("pids"));
    drop(server);
    assert_gone(&pids);
}

#[test]
fn the_workspace_host_stops_with_its_children() {
    let dir = tempfile::tempdir().unwrap();
    let dotnet = DotnetInstall {
        executable: "/bin/sh".into(),
        root: dir.path().to_owned(),
        sdks: Vec::new(),
    };
    let script = fake_server(dir.path());
    let host = HostProcess::start(&dotnet, &script, dir.path()).unwrap();
    let pids = read_pids(&dir.path().join("pids"));
    host.stop();
    assert!(!host.is_running());
    assert_gone(&pids);
    let host = HostProcess::start(&dotnet, &script, dir.path()).unwrap();
    let pids = read_pids(&dir.path().join("pids"));
    drop(host);
    assert_gone(&pids);
}

/// Run as a separate process by `trees_die_with_a_killed_baku`: holds a task's tree until it is
/// killed. Does nothing in a normal run.
#[test]
fn helper_holding_a_tree() {
    let Ok(file) = std::env::var("BAKU_LIFETIME_HELPER") else {
        return;
    };
    let processes = Processes::new(|_| {});
    let pids = PathBuf::from(&file);
    let spec = tree_script(&pids.with_extension("tmp"), "wait");
    // Started from a thread that ends at once, as Tauri's blocking pool threads do.
    let starter = processes.clone();
    std::thread::spawn(move || starter.start("tab", spec).unwrap())
        .join()
        .unwrap();
    let mut tree = read_pids(&pids.with_extension("tmp"));
    if std::env::var_os("BAKU_LIFETIME_NO_WATCHDOG").is_some() {
        // Only the death signal is left (Linux).
        let watchdog = baku_core::process::lifetime::watchdog_pid().unwrap() as i32;
        kill(&[watchdog]);
        tree.push(watchdog);
    }
    let text: Vec<String> = tree.iter().map(i32::to_string).collect();
    std::fs::write(&pids, format!("{}\n", text.join(" "))).unwrap();
    loop {
        std::thread::sleep(Duration::from_secs(1));
    }
}

/// Starts the helper, waits for its tree, kills it with SIGKILL; returns the tree's pids.
fn kill_a_helper(dir: &Path, env: &[(&str, &str)]) -> Vec<i32> {
    let file = dir.join("pids");
    let mut helper = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "helper_holding_a_tree", "--test-threads=1"])
        .env("BAKU_LIFETIME_HELPER", &file)
        .envs(env.iter().copied().collect::<BTreeMap<_, _>>())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let pids = read_pids(&file);
    helper.kill().unwrap();
    helper.wait().unwrap();
    pids
}

/// `kill -9` of Baku: the watchdog kills the whole tree, the grandchild included.
#[test]
fn trees_die_with_a_killed_baku() {
    let dir = tempfile::tempdir().unwrap();
    assert_gone(&kill_a_helper(dir.path(), &[]));
}

/// Linux: even without the watchdog, the root dies with Baku (`PR_SET_PDEATHSIG`), although it
/// was started from a thread that ended long before.
#[cfg(target_os = "linux")]
#[test]
fn the_root_dies_with_a_killed_baku_without_the_watchdog() {
    let dir = tempfile::tempdir().unwrap();
    let pids = kill_a_helper(dir.path(), &[("BAKU_LIFETIME_NO_WATCHDOG", "1")]);
    assert_gone(&pids[..1]);
    kill(&pids[1..]);
}
