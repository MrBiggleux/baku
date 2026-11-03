//! Integration tests of the JavaScript debugger (vscode-js-debug over DAP, issue #43): a small
//! TypeScript program compiled with source maps, launched on the system Node.js by a session of
//! the manager as Baku starts it; js-debug spawns a child session for the Node process, which
//! stops at a breakpoint set on the `.ts` file; its stack, variables and an evaluation are read,
//! then it runs to its end. A second test does the same with a page in a headless Chrome.
//!
//! Ignored by default (they download js-debug and need Node.js, and a browser for the second):
//!
//! ```bash
//! cargo test -p baku-core --test js_debug -- --ignored --nocapture --test-threads 1
//! ```
//!
//! js-debug is installed in `BAKU_TOOLS_DIR` (kept between runs) or a temporary folder, from
//! the pinned archive of `src-tauri/tools.json` (SHA-256 checked). TypeScript comes from the
//! repository's `node_modules` (`npm ci`). The browser: `CHROME_PATH`, else the one Baku finds.
//! Timings are printed and recorded in docs/performance.md.

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::dap::js::{self, JS_DEBUG};
use baku_core::dap::{
    AdapterCommand, AdapterKind, DebugConfig, DebugEvent, DebugSessions, Runtime, SourceBreakpoint,
    SourceBreakpoints, Transport,
};
use baku_core::process::ProcessEvent;
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

/// Line 5 (1-based) is the breakpoint.
const PROGRAM: &str = r#"interface Order { id: number; customer: string; total: number }

function place(order: Order): number {
  const tax = order.total * 0.2;
  const total = order.total + tax;
  console.log(`order ${order.id}: ${total}`);
  return total;
}

const order: Order = { id: 42, customer: 'Contoso', total: 100 };
const result = place(order);
console.log(`result ${result}`);
"#;

struct Tools {
    node: PathBuf,
    entry: PathBuf,
}

fn tools() -> Option<Tools> {
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let spec = manifest.get(JS_DEBUG)?;
    let node = baku_core::node::locate(spec.node_runtime.as_deref().unwrap_or("0"))
        .map_err(|e| eprintln!("skipped: {e:?}"))
        .ok()?;
    let dir = std::env::var_os("BAKU_TOOLS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("baku-tools-{}", std::process::id())));
    let store = ToolStore::new(dir);
    let started = Instant::now();
    let installed = store.installed(spec).is_some();
    let entry = store
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .map_err(|e| eprintln!("js-debug not installed: {e:?}"))
        .ok()?;
    if !installed {
        println!(
            "download + check + unpack of js-debug: {:.2} s",
            started.elapsed().as_secs_f64()
        );
    }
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

/// The first stop: its session (a child of js-debug) and thread.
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

fn by_name(list: &Value, name: &str) -> Value {
    list["variables"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["name"] == name)
        .cloned()
        .unwrap_or_else(|| panic!("{name} in {list}"))
}

fn sessions(seen: &Arc<Mutex<Seen>>) -> DebugSessions {
    let (debug_seen, output_seen) = (seen.clone(), seen.clone());
    DebugSessions::new(
        Arc::new(move |event| debug_seen.lock().unwrap().debug.push(event)),
        Arc::new(move |event| output_seen.lock().unwrap().output.push(event)),
    )
}

fn compile(dir: &Path) -> bool {
    let tsc = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../node_modules/typescript/bin/tsc");
    if !tsc.is_file() {
        eprintln!("skipped: no TypeScript in node_modules (npm ci)");
        return false;
    }
    std::fs::write(dir.join("app.ts"), PROGRAM).unwrap();
    let status = std::process::Command::new(baku_core::node::EXECUTABLE)
        .arg(&tsc)
        .args([
            "app.ts",
            "--sourceMap",
            "--target",
            "es2020",
            "--module",
            "commonjs",
            "--outDir",
            "out",
        ])
        .current_dir(dir)
        .status()
        .unwrap();
    assert!(status.success(), "tsc failed");
    dir.join("out/app.js.map").is_file()
}

#[test]
#[ignore = "downloads js-debug and needs Node.js"]
fn debugs_a_typescript_program_on_node() {
    let Some(tools) = tools() else {
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(temp.path()).unwrap();
    if !compile(&dir) {
        return;
    }
    let seen: Arc<Mutex<Seen>> = Arc::default();
    let sessions = sessions(&seen);
    let source = dir.join("app.ts").to_string_lossy().into_owned();
    let config = DebugConfig {
        name: "app".into(),
        kind: AdapterKind::Node,
        program: dir.join("out/app.js").to_string_lossy().into_owned(),
        cwd: dir.to_string_lossy().into_owned(),
        just_my_code: true,
        breakpoints: vec![SourceBreakpoints {
            path: source.clone(),
            breakpoints: vec![SourceBreakpoint {
                line: 5,
                ..Default::default()
            }],
        }],
        exception_filters: vec!["uncaught".into()],
        ..Default::default()
    };
    let runtime = Runtime {
        node: Some(tools.node.clone()),
        ..Default::default()
    };
    let started = Instant::now();
    let id = sessions
        .start("t1", "d-node", &adapter(&tools), &config, &runtime)
        .unwrap();
    let launched = started.elapsed();
    assert!(
        wait(&seen, Duration::from_secs(30), |s| first_stop(s).is_some()),
        "no stop: {:?}",
        seen.lock().unwrap().debug
    );
    let stopped = started.elapsed();
    println!(
        "js-debug session start (server, initialize → launch answered): {:.2} s; breakpoint in app.ts hit: {:.2} s",
        launched.as_secs_f64(),
        stopped.as_secs_f64()
    );
    let (child, thread) = first_stop(&seen.lock().unwrap()).unwrap();
    assert_ne!(child, id, "the stop belongs to the child session");
    {
        let seen = seen.lock().unwrap();
        assert!(seen.debug.iter().any(|e| matches!(e,
            DebugEvent::Started { session_id, parent_id: Some(parent), .. }
                if *session_id == child && *parent == id)));
    }
    let session = sessions.get(&child).unwrap();
    let timed = Instant::now();
    let trace = session
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 20 }),
            None,
        )
        .unwrap();
    let frame = &trace["stackFrames"][0];
    // Source maps: the frame is in the TypeScript file, at the line of the breakpoint.
    assert_eq!(frame["source"]["path"].as_str().unwrap(), source);
    assert_eq!(frame["line"], 5);
    assert!(frame["name"].as_str().unwrap().contains("place"));
    let scopes = session
        .request("scopes", json!({ "frameId": frame["id"] }), None)
        .unwrap();
    let locals = scopes["scopes"][0]["variablesReference"].clone();
    let variables = session
        .request("variables", json!({ "variablesReference": locals }), None)
        .unwrap();
    assert_eq!(by_name(&variables, "tax")["value"], "20");
    let evaluated = session
        .request(
            "evaluate",
            json!({ "expression": "order.customer", "frameId": frame["id"], "context": "watch" }),
            None,
        )
        .unwrap();
    assert_eq!(evaluated["result"], "'Contoso'");
    println!(
        "stack + scopes + variables + evaluate: {} ms",
        timed.elapsed().as_millis()
    );

    let resumed = Instant::now();
    session
        .request("continue", json!({ "threadId": thread }), None)
        .unwrap();
    assert!(wait(&seen, Duration::from_secs(30), |s| s
        .debug
        .iter()
        .any(
            |e| matches!(e, DebugEvent::Ended { session_id, .. } if *session_id == id)
        )));
    println!(
        "continue → end of the program and of the sessions: {:.2} s",
        resumed.elapsed().as_secs_f64()
    );
    let seen = seen.lock().unwrap();
    let text: Vec<String> = seen
        .output
        .iter()
        .filter_map(|e| match e {
            ProcessEvent::Output {
                id: output,
                entries,
            } if *output == id => Some(entries.iter().map(|e| e.text.clone()).collect::<Vec<_>>()),
            _ => None,
        })
        .flatten()
        .collect();
    assert!(text.iter().any(|l| l.contains("result 120")), "{text:?}");
    assert!(sessions.of_tab("t1").is_empty());
}

/// Serves the files of `dir` over HTTP until the test ends (one request per connection).
fn serve(dir: PathBuf) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for stream in listener.incoming().map_while(Result::ok) {
            let dir = dir.clone();
            std::thread::spawn(move || {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).is_err() {
                    return;
                }
                let path = line
                    .split(' ')
                    .nth(1)
                    .unwrap_or("/")
                    .trim_start_matches('/');
                let path = if path.is_empty() { "index.html" } else { path };
                let mut stream = stream;
                match std::fs::read(dir.join(path)) {
                    Ok(body) => {
                        let kind = if path.ends_with(".html") {
                            "text/html"
                        } else {
                            "text/javascript"
                        };
                        let _ = write!(
                            stream,
                            "HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = stream.write_all(&body);
                    }
                    Err(_) => {
                        let _ = stream.write_all(
                            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                    }
                }
            });
        }
    });
    port
}

#[test]
#[ignore = "downloads js-debug and needs Node.js and Chrome"]
fn debugs_a_page_in_chrome() {
    let Some(tools) = tools() else {
        return;
    };
    let Ok(browser) = baku_core::browsers::locate(AdapterKind::Chrome) else {
        eprintln!("skipped: no Chrome");
        return;
    };
    let temp = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(temp.path()).unwrap();
    if !compile(&dir) {
        return;
    }
    std::fs::write(
        dir.join("index.html"),
        "<!doctype html><title>Shop</title><script>setTimeout(() => { const s = document.createElement('script'); s.src = 'out/app.js'; document.head.append(s); }, 500);</script>",
    )
    .unwrap();
    let port = serve(dir.clone());
    let seen: Arc<Mutex<Seen>> = Arc::default();
    let sessions = sessions(&seen);
    let source = dir.join("app.ts").to_string_lossy().into_owned();
    let config = DebugConfig {
        name: "Chrome".into(),
        kind: AdapterKind::Chrome,
        url: Some(format!("http://127.0.0.1:{port}/")),
        web_root: Some(dir.to_string_lossy().into_owned()),
        cwd: dir.to_string_lossy().into_owned(),
        runtime_args: vec!["--headless=new".into(), "--no-sandbox".into()],
        breakpoints: vec![SourceBreakpoints {
            path: source.clone(),
            breakpoints: vec![SourceBreakpoint {
                line: 5,
                ..Default::default()
            }],
        }],
        ..Default::default()
    };
    let runtime = Runtime {
        node: Some(tools.node.clone()),
        browser: Some(browser),
        ..Default::default()
    };
    let started = Instant::now();
    let id = sessions
        .start("t2", "d-chrome", &adapter(&tools), &config, &runtime)
        .unwrap();
    let launched = started.elapsed();
    assert!(wait(&seen, Duration::from_secs(60), |s| first_stop(s).is_some()));
    println!(
        "browser session start (server, Chrome launched): {:.2} s; breakpoint in app.ts hit: {:.2} s",
        launched.as_secs_f64(),
        started.elapsed().as_secs_f64()
    );
    let (child, thread) = first_stop(&seen.lock().unwrap()).unwrap();
    assert_ne!(child, id);
    let trace = sessions
        .get(&child)
        .unwrap()
        .request(
            "stackTrace",
            json!({ "threadId": thread, "startFrame": 0, "levels": 20 }),
            None,
        )
        .unwrap();
    assert_eq!(
        trace["stackFrames"][0]["source"]["path"].as_str().unwrap(),
        source
    );
    assert_eq!(trace["stackFrames"][0]["line"], 5);
    let stopping = Instant::now();
    sessions.stop(&id);
    assert!(sessions.of_tab("t2").is_empty());
    println!(
        "stop (browser closed, server stopped): {} ms",
        stopping.elapsed().as_millis()
    );
}
