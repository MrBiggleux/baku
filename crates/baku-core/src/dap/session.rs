//! A running debug session: the adapter process, the start sequence, the event pump, the
//! breakpoints that Baku completes itself, the child sessions of js-debug, and the stop.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::client::{DapClient, DapError, DapEvent, ReverseHandler};
use super::{
    js, probe, AdapterKind, DebugConfig, DebugEvent, DebugRequest, DebugSink,
    ExceptionFilterOption, FunctionBreakpoint, OutputSink, Runtime, SourceBreakpoint,
    SourceBreakpoints,
};
use crate::process::{self, ExitInfo, OutputDecoder, OutputEntry, ProcessEvent};
use crate::symbols::SymbolMap;
use crate::{Error, ErrorCode};

/// `initialize` answered (netcoredbg: a few milliseconds).
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(20);
/// `initialized` event after `launch` / `attach`.
const INITIALIZED_TIMEOUT: Duration = Duration::from_secs(20);
/// `launch` / `attach` answered once the configuration is done (process started).
const LAUNCH_TIMEOUT: Duration = Duration::from_secs(60);
/// Requests of the configuration and of the event pump.
const CONFIGURATION_TIMEOUT: Duration = Duration::from_secs(20);
/// Requests of the UI (an evaluation can run user code).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// `disconnect` before the adapter is stopped anyway (netcoredbg does not exit by itself).
const DISCONNECT_TIMEOUT: Duration = Duration::from_secs(3);
/// js-debug's server prints its port (Node.js starts in ~100 ms; slow disks, antivirus).
const SERVER_TIMEOUT: Duration = Duration::from_secs(20);
/// A connection to js-debug's server (local).
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// Longest wait before program output is sent to the UI (as the processes' output).
const FLUSH_EVERY: Duration = Duration::from_millis(50);
/// probe-rs writes the ELF to the board before it is ready (`initialized`, the answer of
/// `launch`): a large sketch through a slow probe.
const FLASH_TIMEOUT: Duration = Duration::from_secs(180);
/// Lines of the adapter's stderr kept for error reports.
const STDERR_LINES: usize = 40;
/// Wait for an adapter that failed the start to exit, for its exit code in the error.
const EXIT_WAIT: Duration = Duration::from_millis(800);

/// A failure of a start step: the step named, unless the adapter's message already says it
/// (`launch: …`).
fn step(command: &str, error: &DapError) -> String {
    match error {
        DapError::Failed { .. } => error.to_string(),
        _ => format!("{command}: {error}"),
    }
}

/// How an adapter ended, for the error of a start it failed: its exit code, with what the usual
/// Windows codes mean. `None` for a normal exit (code 0) or a status without a code.
pub(crate) fn exit_description(status: &std::process::ExitStatus) -> Option<String> {
    let code = status.code()?;
    if code == 0 {
        return None;
    }
    let hex = code as u32;
    let meaning = match hex {
        0xC000_0005 => " (access violation: the adapter crashed)",
        0xC000_0135 => " (a DLL it needs was not found)",
        0xC000_0409 => " (fail-fast: the adapter stopped itself)",
        0xC000_00FD => " (stack overflow)",
        0xE043_4352 => " (unhandled .NET exception)",
        _ => "",
    };
    Some(if hex >= 0x8000_0000 {
        format!("exit code 0x{hex:08X}{meaning}")
    } else {
        format!("exit code {code}{meaning}")
    })
}

/// How the adapter speaks DAP.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Transport {
    /// On its stdin / stdout (netcoredbg).
    #[default]
    Stdio,
    /// As a TCP server on a local port it prints on its stdout (js-debug): each session, the
    /// first one and its children, is a connection.
    Server,
}

/// How to start the adapter.
#[derive(Debug, Clone, Default)]
pub struct AdapterCommand {
    /// Name in the errors (`netcoredbg`, `js-debug`).
    pub name: String,
    pub program: PathBuf,
    pub args: Vec<String>,
    pub transport: Transport,
    /// Added to the adapter's environment (js-debug: `PATH` with the folder of Node.js, for
    /// `npm`).
    pub env: Vec<(String, String)>,
}

/// Arguments of `launch` / `attach` for netcoredbg (`type: coreclr`, as VS Code's C# extension
/// writes them). An `.dll` program is started by `dotnet` (`dotnet` when not given).
pub fn launch_arguments(config: &DebugConfig, dotnet: Option<&Path>) -> Value {
    match config.request {
        DebugRequest::Attach => json!({
            "name": config.name,
            "type": "coreclr",
            "request": "attach",
            "processId": config.process_id,
            "justMyCode": config.just_my_code,
        }),
        DebugRequest::Launch => {
            let dll = config.program.to_ascii_lowercase().ends_with(".dll");
            let (program, args) = if dll {
                let dotnet = dotnet
                    .map(|d| d.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "dotnet".into());
                let mut args = vec![config.program.clone()];
                args.extend(config.args.iter().cloned());
                (dotnet, args)
            } else {
                (config.program.clone(), config.args.clone())
            };
            json!({
                "name": config.name,
                "type": "coreclr",
                "request": "launch",
                "program": program,
                "args": args,
                "cwd": config.cwd,
                "env": config.env,
                "stopAtEntry": config.stop_at_entry,
                "justMyCode": config.just_my_code,
                "console": "internalConsole",
            })
        }
    }
}

/// Arguments of `setExceptionBreakpoints` (issue #73): the filters, and the filters with a
/// condition as `filterOptions` when the adapter supports them. Without that capability a
/// condition cannot be given: a filter without one joins `filters`, one with a condition is
/// left out (never a stop on every exception the user did not ask for).
pub fn exception_arguments(
    filters: &[String],
    options: &[ExceptionFilterOption],
    supports_options: bool,
) -> Value {
    if options.is_empty() {
        return json!({ "filters": filters });
    }
    if supports_options {
        return json!({ "filters": filters, "filterOptions": options });
    }
    let mut all = filters.to_vec();
    for option in options {
        if option.condition.is_none() && !all.contains(&option.filter_id) {
            all.push(option.filter_id.clone());
        }
    }
    json!({ "filters": all })
}

/// `filters` and `filterOptions` of a `setExceptionBreakpoints` body.
fn exceptions_of(arguments: &Value) -> (Vec<String>, Vec<ExceptionFilterOption>) {
    let filters = arguments
        .get("filters")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|f| f.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default();
    let options = arguments
        .get("filterOptions")
        .cloned()
        .and_then(|o| serde_json::from_value(o).ok())
        .unwrap_or_default();
    (filters, options)
}

/// Is a hit count reached? `5` and `== 5`: the fifth hit only; `>= 5`, `> 5`, `<= 5`, `< 5`;
/// `% 5`: every fifth hit. A condition that cannot be read stops every time.
pub fn hit_condition_met(condition: &str, hits: u64) -> bool {
    let condition = condition.trim();
    let (operator, rest) = [">=", "<=", "==", ">", "<", "%", "="]
        .iter()
        .find_map(|op| condition.strip_prefix(op).map(|rest| (*op, rest)))
        .unwrap_or(("==", condition));
    let Ok(count) = rest.trim().parse::<u64>() else {
        return true;
    };
    match operator {
        ">=" => hits >= count,
        ">" => hits > count,
        "<=" => hits <= count,
        "<" => hits < count,
        "%" => count > 0 && hits.is_multiple_of(count),
        _ => hits == count,
    }
}

/// Text of a logpoint: each `{expression}` replaced by its value (`evaluate`), `\{` and `\}`
/// kept as braces; nested braces stay inside their expression (`{new { A = 1 }}`).
pub fn log_message(template: &str, mut evaluate: impl FnMut(&str) -> String) -> String {
    let mut out = String::new();
    let mut chars = template.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' if matches!(chars.peek(), Some('{') | Some('}')) => {
                out.push(chars.next().unwrap_or_default());
            }
            '{' => {
                let mut depth = 1;
                let mut expression = String::new();
                for c in chars.by_ref() {
                    match c {
                        '{' => depth += 1,
                        '}' => {
                            depth -= 1;
                            if depth == 0 {
                                break;
                            }
                        }
                        _ => {}
                    }
                    expression.push(c);
                }
                if depth == 0 {
                    out.push_str(&evaluate(expression.trim()));
                } else {
                    // Unclosed: kept as written.
                    out.push('{');
                    out.push_str(&expression);
                }
            }
            c => out.push(c),
        }
    }
    out
}

/// Comparable form of a path: `/` separators, without case on Windows and macOS.
fn path_key(path: &str) -> String {
    let path = path.replace('\\', "/");
    if cfg!(any(windows, target_os = "macos")) {
        path.to_lowercase()
    } else {
        path
    }
}

/// A breakpoint whose hit count or log message Baku handles.
struct Emulated {
    /// Adapter id, to follow `breakpoint` events.
    id: Option<i64>,
    /// Line where the adapter put it (a line with code).
    line: i64,
    hit_condition: Option<String>,
    log_message: Option<String>,
    hits: u64,
}

/// What a stop at an emulated breakpoint becomes.
enum Decision {
    Stop,
    /// Hit count not reached: continue silently.
    Resume,
    /// Logpoint: print the message, then continue.
    Log {
        message: String,
        frame_id: i64,
    },
}

/// What a session starts: its `launch` / `attach`, and what is sent before
/// `configurationDone`.
#[derive(Debug, Clone)]
struct Plan {
    /// `adapterID` of `initialize` (`coreclr`, `pwa-node`…).
    adapter_id: String,
    /// `launch` or `attach`.
    command: String,
    arguments: Value,
    /// `disconnect` ends the program (a launch); an attached one is only detached.
    terminate: bool,
    breakpoints: Vec<SourceBreakpoints>,
    function_breakpoints: Vec<FunctionBreakpoint>,
    exception_filters: Vec<String>,
    exception_options: Vec<ExceptionFilterOption>,
    /// The adapter may ask for child sessions (`startDebugging`: js-debug).
    children: bool,
    /// Generated symbols whose paths are translated (.NET, ADR 0015).
    symbols: SymbolMap,
    /// Wait for `initialized` and for the answer of `launch` / `attach` (longer while probe-rs
    /// flashes the board).
    initialized_timeout: Duration,
    launch_timeout: Duration,
}

impl Plan {
    fn of(config: &DebugConfig, runtime: &Runtime) -> Self {
        let attach = config.request == DebugRequest::Attach;
        let flashes = config.kind == AdapterKind::Arduino && !attach;
        let (adapter_id, arguments) = if config.kind.is_js() {
            (
                js::adapter_type(config.kind).to_owned(),
                js::launch_arguments(config, runtime),
            )
        } else if config.kind == AdapterKind::Arduino {
            (
                probe::ADAPTER_ID.to_owned(),
                probe::launch_arguments(config),
            )
        } else {
            (
                "coreclr".to_owned(),
                launch_arguments(config, runtime.dotnet.as_deref()),
            )
        };
        Self {
            adapter_id,
            command: if attach { "attach" } else { "launch" }.into(),
            arguments,
            terminate: !attach,
            breakpoints: config.breakpoints.clone(),
            function_breakpoints: config.function_breakpoints.clone(),
            exception_filters: config.exception_filters.clone(),
            exception_options: config.exception_filter_options.clone(),
            children: config.kind.is_js(),
            symbols: if config.kind == AdapterKind::Dotnet {
                SymbolMap::new(runtime.symbols.clone())
            } else {
                SymbolMap::default()
            },
            initialized_timeout: if flashes {
                FLASH_TIMEOUT
            } else {
                INITIALIZED_TIMEOUT
            },
            launch_timeout: if flashes {
                FLASH_TIMEOUT
            } else {
                LAUNCH_TIMEOUT
            },
        }
    }
}

/// Who a session is.
struct Identity<'a> {
    id: &'a str,
    tab_id: &'a str,
    /// The adapter, in the errors (`netcoredbg`).
    adapter: &'a str,
    /// Shown in the UI (the profile, a page's title).
    title: &'a str,
}

/// Where a session stands among the others.
#[derive(Debug, Clone)]
struct Link {
    parent_id: Option<String>,
    /// Id of its program output: its own, or its root's for a child session (the UI shows the
    /// output of a compound member in one channel).
    output_id: String,
    kind: AdapterKind,
    /// js-debug's server, where the child sessions connect.
    server: Option<SocketAddr>,
}

/// The sessions by id (the manager's): child sessions register themselves.
pub(crate) type Registry = Arc<Mutex<HashMap<String, Arc<DebugSession>>>>;

/// Where a session sends what happens.
#[derive(Clone)]
pub(crate) struct Hooks {
    pub debug: DebugSink,
    pub output: OutputSink,
    pub registry: Option<Registry>,
}

/// The adapter process.
struct Adapter {
    tree: Arc<process::lifetime::Tree>,
    /// Set by the waiter thread when the process has exited.
    done: Arc<AtomicBool>,
    stderr: Arc<Mutex<VecDeque<String>>>,
}

/// Breakpoints and exception filters last sent: a child session starts with them.
#[derive(Default)]
struct Current {
    breakpoints: BTreeMap<String, Vec<SourceBreakpoint>>,
    filters: Vec<String>,
    options: Vec<ExceptionFilterOption>,
}

type Waiting = (mpsc::Receiver<DapEvent>, Vec<DapEvent>);
/// The two ends of a connection to the adapter, and the server's address (js-debug).
type Connection = (
    Box<dyn Write + Send>,
    Box<dyn Read + Send>,
    Option<SocketAddr>,
);

pub struct DebugSession {
    pub id: String,
    pub tab_id: String,
    /// The session that spawned this one (js-debug's `startDebugging`).
    pub parent_id: Option<String>,
    pub kind: AdapterKind,
    /// Capabilities of the adapter (`initialize` answer).
    pub capabilities: Value,
    /// The adapter's name, in the errors.
    name: String,
    title: String,
    client: Arc<DapClient>,
    terminate: bool,
    adapter: Option<Adapter>,
    output_id: String,
    server: Option<SocketAddr>,
    adapter_id: String,
    /// Breakpoints with a hit count or a log message, by file (`path_key`).
    emulated: Mutex<HashMap<String, Vec<Emulated>>>,
    current: Mutex<Current>,
    children: Mutex<Vec<Arc<DebugSession>>>,
    /// `continued` events of the resumes done by Baku itself (not shown).
    silent_resumes: AtomicUsize,
    stopping: AtomicBool,
    shut: AtomicBool,
    ended: AtomicBool,
    exit_code: Mutex<Option<i64>>,
    /// Modules the adapter reported (`module` events): id → file path, for the frames without
    /// source (decompiled, ADR 0015).
    modules: Mutex<HashMap<String, String>>,
    /// File of the CPU profile js-debug records (`profileStarted` event), ADR 0012.
    profile_file: Mutex<Option<String>>,
    /// Generated symbols (ADR 0015): their sources are known to the adapter by the PDB's
    /// document names, to the UI by the extracted files.
    symbols: SymbolMap,
    started: Instant,
    debug: DebugSink,
    output: OutputSink,
    registry: Option<Registry>,
    /// The adapter's events until `run` starts the pump.
    waiting: Mutex<Option<Waiting>>,
    /// Called once when the session ends (the manager forgets it).
    on_end: Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

fn flag(value: &Value, name: &str) -> bool {
    value.get(name).and_then(Value::as_bool).unwrap_or(false)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Keeps the last lines of a stream of the adapter (error reports), logged at debug level.
fn keep_lines(
    name: String,
    stream: impl Read + Send + 'static,
    tail: Arc<Mutex<VecDeque<String>>>,
    mut on_line: impl FnMut(&str) + Send + 'static,
) {
    let _ = std::thread::Builder::new()
        .name("dap-adapter-output".into())
        .spawn(move || {
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                log::debug!("{name}: {line}");
                on_line(&line);
                let mut lines = lock(&tail);
                if lines.len() == STDERR_LINES {
                    lines.pop_front();
                }
                lines.push_back(line);
            }
        });
}

impl DebugSession {
    /// Starts the adapter in its own process group (stopping the session stops the program it
    /// launched too), connects to it (its stdio, or js-debug's server), then runs the start
    /// sequence. `run` then announces the session and reads its events.
    pub(crate) fn start(
        id: &str,
        tab_id: &str,
        adapter: &AdapterCommand,
        config: &DebugConfig,
        runtime: &Runtime,
        hooks: Hooks,
        on_end: Box<dyn FnOnce() + Send>,
    ) -> Result<Arc<Self>, Error> {
        let failed = |detail: &dyn std::fmt::Display| {
            Error::new(ErrorCode::DebugFailed)
                .subject(&adapter.name)
                .detail(detail)
        };
        // Launched in its folder; an attached process already runs.
        if config.request == DebugRequest::Launch {
            if Path::new(&config.cwd).is_dir() {
                crate::trust::require(Path::new(&config.cwd))?;
            } else if Path::new(&config.program).is_absolute() {
                crate::trust::require(Path::new(&config.program))?;
            }
        }
        let server = adapter.transport == Transport::Server;
        let mut command = Command::new(&adapter.program);
        command
            .args(&adapter.args)
            .envs(adapter.env.iter().map(|(k, v)| (k, v)))
            .stdin(if server {
                Stdio::null()
            } else {
                Stdio::piped()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if Path::new(&config.cwd).is_dir() {
            command.current_dir(&config.cwd);
        }
        process::new_process_group(&mut command);
        let (mut child, tree) = process::lifetime::spawn(command).map_err(|e| failed(&e))?;
        let tree = Arc::new(tree);
        let done = Arc::new(AtomicBool::new(false));
        let (stdin, Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(failed(&"pipes unavailable"));
        };
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        keep_lines(adapter.name.clone(), stderr, tail.clone(), |_| {});
        let exited = done.clone();
        let waited = tree.clone();
        let status: Arc<Mutex<Option<std::process::ExitStatus>>> = Arc::default();
        let exit_status = status.clone();
        let _ = std::thread::Builder::new()
            .name("dap-waiter".into())
            .spawn(move || {
                if let Ok(code) = child.wait() {
                    *lock(&exit_status) = Some(code);
                }
                exited.store(true, Ordering::SeqCst);
                // What the adapter launched (the program, js-debug's Node targets and browser)
                // never outlives it.
                waited.kill();
                waited.release();
            });
        let stop = |error: Error| {
            // An adapter that went away on its own says how (a crash, a missing DLL), else the
            // error only reads "connection closed".
            let deadline = Instant::now() + EXIT_WAIT;
            while !done.load(Ordering::SeqCst) && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
            let exit = lock(&status).as_ref().and_then(exit_description);
            tree.kill();
            let mut lines: Vec<String> = lock(&tail).iter().cloned().collect();
            lines.extend(exit);
            if lines.is_empty() {
                return error;
            }
            let mut error = error;
            let detail = error.detail.take().unwrap_or_default();
            error.detail(format!("{detail}\n{}", lines.join("\n")))
        };
        let connection: Result<Connection, Error> = if server {
            // js-debug: `Debug server listening at 127.0.0.1:<port>`, then a connection.
            let (found, address) = mpsc::channel();
            keep_lines(adapter.name.clone(), stdout, tail.clone(), move |line| {
                if let Some(found_address) = js::listening_address(line) {
                    let _ = found.send(found_address);
                }
            });
            address
                .recv_timeout(SERVER_TIMEOUT)
                .map_err(|_| failed(&"the debug server did not start"))
                .and_then(|address| {
                    let stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT)
                        .map_err(|e| failed(&e))?;
                    let _ = stream.set_nodelay(true);
                    let writer = stream.try_clone().map_err(|e| failed(&e))?;
                    Ok((
                        Box::new(writer) as Box<dyn Write + Send>,
                        Box::new(stream) as Box<dyn Read + Send>,
                        Some(address),
                    ))
                })
        } else {
            match stdin {
                Some(stdin) => Ok((
                    Box::new(stdin) as Box<dyn Write + Send>,
                    Box::new(stdout) as Box<dyn Read + Send>,
                    None,
                )),
                None => Err(failed(&"pipes unavailable")),
            }
        };
        let (writer, reader, address) = connection.map_err(stop)?;
        let process = Adapter {
            tree: tree.clone(),
            done: done.clone(),
            stderr: tail.clone(),
        };
        let result = Self::connect(
            Identity {
                id,
                tab_id,
                adapter: &adapter.name,
                title: &config.name,
            },
            writer,
            reader,
            Some(process),
            &Plan::of(config, runtime),
            Link {
                parent_id: None,
                output_id: id.to_owned(),
                kind: config.kind,
                server: address,
            },
            hooks,
            on_end,
        );
        result.map_err(|error| {
            log::warn!("debug session {id} failed to start: {error:?}");
            stop(error)
        })
    }

    /// The start sequence over a connected adapter: `initialize`, `launch` / `attach`, the
    /// `initialized` event, breakpoints and exception filters, `configurationDone`, the answer
    /// of `launch` / `attach`. Child sessions asked for meanwhile start on their own thread.
    #[allow(clippy::too_many_arguments)]
    fn connect(
        who: Identity<'_>,
        writer: Box<dyn Write + Send>,
        reader: Box<dyn Read + Send>,
        adapter: Option<Adapter>,
        plan: &Plan,
        link: Link,
        hooks: Hooks,
        on_end: Box<dyn FnOnce() + Send>,
    ) -> Result<Arc<Self>, Error> {
        let Identity {
            id,
            tab_id,
            adapter: name,
            title,
        } = who;
        let failed = |detail: &dyn std::fmt::Display| {
            Error::new(ErrorCode::DebugFailed)
                .subject(name)
                .detail(detail)
        };
        // `startDebugging` (js-debug): answered at once, the child started by another thread.
        let (spawn, spawned) = mpsc::channel::<Value>();
        let reverse: Option<ReverseHandler> = plan.children.then(|| {
            Box::new(move |command: &str, arguments: &Value| {
                (command == "startDebugging").then(|| {
                    let _ = spawn.send(arguments.clone());
                    json!({})
                })
            }) as ReverseHandler
        });
        let (client, events) =
            DapClient::with_reverse(writer, reader, &format!("dap-{id}"), reverse);
        let client = Arc::new(client);
        let capabilities = client
            .request(
                "initialize",
                json!({
                    "clientID": "baku",
                    "clientName": "Baku",
                    "adapterID": plan.adapter_id,
                    "locale": "en",
                    "linesStartAt1": true,
                    "columnsStartAt1": true,
                    "pathFormat": "path",
                    "supportsVariableType": true,
                    "supportsVariablePaging": false,
                    "supportsRunInTerminalRequest": false,
                    "supportsStartDebuggingRequest": plan.children,
                    "supportsProgressReporting": false,
                    "supportsInvalidatedEvent": false,
                }),
                INITIALIZE_TIMEOUT,
            )
            .map_err(|e| failed(&format!("initialize: {e}")))?;
        client.set_cancellable(flag(&capabilities, "supportsCancelRequest"));
        let launch = client
            .send(&plan.command, plan.arguments.clone())
            .map_err(|e| failed(&e))?;

        // `initialized`: the adapter accepts the configuration. Events before it are replayed
        // by the pump, in order.
        let mut early = Vec::new();
        let deadline = Instant::now() + plan.initialized_timeout;
        loop {
            match events.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(event) if event.event == "initialized" => break,
                Ok(event) => early.push(event),
                Err(_) => {
                    // A launch refused at once explains better than a timeout.
                    return Err(
                        match client.wait(launch, Duration::from_millis(500), None) {
                            Err(e @ DapError::Failed { .. }) => failed(&e),
                            _ => failed(&"no `initialized` event"),
                        },
                    );
                }
            }
        }

        let session = Arc::new(Self {
            id: id.to_owned(),
            tab_id: tab_id.to_owned(),
            parent_id: link.parent_id,
            kind: link.kind,
            capabilities: capabilities.clone(),
            name: name.to_owned(),
            title: title.to_owned(),
            client: client.clone(),
            terminate: plan.terminate,
            adapter,
            output_id: link.output_id,
            server: link.server,
            adapter_id: plan.adapter_id.clone(),
            emulated: Mutex::default(),
            current: Mutex::default(),
            children: Mutex::default(),
            silent_resumes: AtomicUsize::new(0),
            stopping: AtomicBool::new(false),
            shut: AtomicBool::new(false),
            ended: AtomicBool::new(false),
            exit_code: Mutex::new(None),
            modules: Mutex::default(),
            profile_file: Mutex::default(),
            symbols: plan.symbols.clone(),
            started: Instant::now(),
            debug: hooks.debug,
            output: hooks.output,
            registry: hooks.registry,
            waiting: Mutex::new(Some((events, early))),
            on_end: Mutex::new(Some(on_end)),
        });
        if plan.children {
            // Weak: the thread ends with the connection (the handler's sender goes with it).
            let parent = Arc::downgrade(&session);
            std::thread::Builder::new()
                .name(format!("dap-{id}-children"))
                .spawn(move || {
                    for arguments in spawned {
                        match parent.upgrade() {
                            Some(parent) => parent.spawn_child(arguments),
                            None => break,
                        }
                    }
                })
                .map_err(|e| failed(&e))?;
        }
        session.lock_filters(&plan.exception_filters, &plan.exception_options);
        for file in &plan.breakpoints {
            // A file the adapter refuses does not prevent the session.
            if let Err(e) = session.set_breakpoints(&file.path, &file.breakpoints) {
                log::warn!("breakpoints of {}: {e:?}", file.path);
            }
        }
        if !plan.function_breakpoints.is_empty()
            && flag(&capabilities, "supportsFunctionBreakpoints")
        {
            let _ = session.request(
                "setFunctionBreakpoints",
                json!({ "breakpoints": plan.function_breakpoints }),
                None,
            );
        }
        let _ = session.request(
            "setExceptionBreakpoints",
            exception_arguments(
                &plan.exception_filters,
                &plan.exception_options,
                flag(&capabilities, "supportsExceptionFilterOptions"),
            ),
            None,
        );
        if flag(&capabilities, "supportsConfigurationDoneRequest") {
            if let Err(e) = client.request("configurationDone", json!({}), CONFIGURATION_TIMEOUT) {
                session.stopping.store(true, Ordering::SeqCst);
                session.shutdown();
                return Err(failed(&step("configurationDone", &e)));
            }
        }
        if let Err(e) = client.wait(launch, plan.launch_timeout, None) {
            session.stopping.store(true, Ordering::SeqCst);
            session.shutdown();
            return Err(failed(&step(&plan.command, &e)));
        }
        Ok(session)
    }

    /// Announces the session (`Started`) and reads its events until it ends. Called once it is
    /// registered, so that the UI's first requests find it.
    pub(crate) fn run(self: &Arc<Self>) {
        let Some((events, early)) = lock(&self.waiting).take() else {
            return;
        };
        self.emit(DebugEvent::Started {
            session_id: self.id.clone(),
            tab_id: self.tab_id.clone(),
            parent_id: self.parent_id.clone(),
            name: self.title.clone(),
            kind: self.kind,
            capabilities: self.capabilities.clone(),
        });
        let pump = self.clone();
        let spawned = std::thread::Builder::new()
            .name(format!("dap-{}-events", self.id))
            .spawn(move || pump.pump(events, early));
        if spawned.is_err() {
            self.stop();
        }
    }

    fn hooks(&self) -> Hooks {
        Hooks {
            debug: self.debug.clone(),
            output: self.output.clone(),
            registry: self.registry.clone(),
        }
    }

    /// A child session asked by js-debug (`startDebugging` with its `configuration`): a new
    /// connection to the server, the start sequence with the breakpoints of this session.
    fn spawn_child(self: &Arc<Self>, arguments: Value) {
        if self.stopping.load(Ordering::SeqCst) || self.is_ended() {
            return;
        }
        let Some(server) = self.server else {
            return;
        };
        let configuration = arguments
            .get("configuration")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let command = match arguments.get("request").and_then(Value::as_str) {
            Some("attach") => "attach",
            _ => "launch",
        };
        let title = configuration
            .get("name")
            .and_then(Value::as_str)
            .filter(|n| !n.is_empty())
            .unwrap_or(&self.title)
            .to_owned();
        let (breakpoints, filters, options) = {
            let current = lock(&self.current);
            (
                current
                    .breakpoints
                    .iter()
                    .map(|(path, breakpoints)| SourceBreakpoints {
                        path: path.clone(),
                        breakpoints: breakpoints.clone(),
                    })
                    .collect(),
                current.filters.clone(),
                current.options.clone(),
            )
        };
        let plan = Plan {
            adapter_id: self.adapter_id.clone(),
            command: command.into(),
            arguments: configuration,
            terminate: self.terminate,
            breakpoints,
            function_breakpoints: Vec::new(),
            exception_filters: filters,
            exception_options: options,
            children: true,
            symbols: SymbolMap::default(),
            initialized_timeout: INITIALIZED_TIMEOUT,
            launch_timeout: LAUNCH_TIMEOUT,
        };
        let id = super::next_session_id();
        let report = |error: &dyn std::fmt::Display| {
            log::warn!("child session {title} of {}: {error}", self.id);
            self.emit(DebugEvent::Output {
                session_id: self.id.clone(),
                tab_id: self.tab_id.clone(),
                category: "important".into(),
                output: format!("{title}: {error}\n"),
            });
        };
        let stream = match TcpStream::connect_timeout(&server, CONNECT_TIMEOUT) {
            Ok(stream) => stream,
            Err(e) => return report(&e),
        };
        let _ = stream.set_nodelay(true);
        let writer = match stream.try_clone() {
            Ok(writer) => writer,
            Err(e) => return report(&e),
        };
        let registry = self.registry.clone();
        let parent = Arc::downgrade(self);
        let forget = id.clone();
        let on_end = Box::new(move || {
            if let Some(registry) = &registry {
                lock(registry).remove(&forget);
            }
            if let Some(parent) = parent.upgrade() {
                lock(&parent.children).retain(|c| c.id != forget);
            }
        });
        let child = Self::connect(
            Identity {
                id: &id,
                tab_id: &self.tab_id,
                adapter: &self.name,
                title: &title,
            },
            Box::new(writer),
            Box::new(stream),
            None,
            &plan,
            Link {
                parent_id: Some(self.id.clone()),
                output_id: self.output_id.clone(),
                kind: self.kind,
                server: Some(server),
            },
            self.hooks(),
            on_end,
        );
        match child {
            Ok(child) => {
                if let Some(registry) = &self.registry {
                    lock(registry).insert(id, child.clone());
                }
                lock(&self.children).push(child.clone());
                // Stopped meanwhile: the child goes too.
                if self.stopping.load(Ordering::SeqCst) {
                    child.stop();
                } else {
                    child.run();
                }
            }
            Err(error) => report(&error),
        }
    }

    fn fail(&self, command: &str, error: DapError) -> Error {
        match error {
            DapError::Cancelled => Error::new(ErrorCode::Cancelled).subject(command),
            DapError::Timeout => Error::new(ErrorCode::Timeout).subject(&self.name),
            DapError::Failed { message, .. } => Error::new(ErrorCode::DebugFailed)
                .subject(command)
                .detail(message),
            other => Error::new(ErrorCode::DebugFailed)
                .subject(&self.name)
                .detail(other),
        }
    }

    fn lock_filters(&self, filters: &[String], options: &[ExceptionFilterOption]) {
        let mut current = lock(&self.current);
        current.filters = filters.to_vec();
        current.options = options.to_vec();
    }

    /// A request of the UI (`stackTrace`, `evaluate`…); its body as it is.
    pub fn request(
        &self,
        command: &str,
        arguments: Value,
        cancel: Option<&AtomicBool>,
    ) -> Result<Value, Error> {
        let arguments = if command == "setExceptionBreakpoints" {
            // Kept for the child sessions to come, and adapted to the adapter's capabilities.
            let (filters, options) = exceptions_of(&arguments);
            self.lock_filters(&filters, &options);
            exception_arguments(
                &filters,
                &options,
                flag(&self.capabilities, "supportsExceptionFilterOptions"),
            )
        } else {
            self.to_adapter(arguments)
        };
        let pending = self
            .client
            .send(command, arguments)
            .map_err(|e| self.fail(command, e))?;
        let mut answer = self
            .client
            .wait(pending, REQUEST_TIMEOUT, cancel)
            .map_err(|e| self.fail(command, e))?;
        if command == "stackTrace" {
            self.symbols.frames(&mut answer, &lock(&self.modules));
        }
        Ok(answer)
    }

    /// A request's `source.path` that is an extracted file of generated symbols, under the
    /// name the adapter knows (`gotoTargets` of "set next statement"…).
    fn to_adapter(&self, mut arguments: Value) -> Value {
        if self.symbols.is_empty() {
            return arguments;
        }
        let document = arguments
            .pointer("/source/path")
            .and_then(Value::as_str)
            .and_then(|path| self.symbols.to_adapter(path));
        if let Some(document) = document {
            arguments["source"]["path"] = Value::String(document);
        }
        arguments
    }

    /// Replaces the breakpoints of a file (absolute path); returns the adapter's answer
    /// (`{ breakpoints: [{ id, verified, line, message? }] }`, in the order given). Hit counts
    /// and log messages the adapter cannot handle are kept by Baku.
    pub fn set_breakpoints(
        &self,
        path: &str,
        breakpoints: &[SourceBreakpoint],
    ) -> Result<Value, Error> {
        {
            let mut current = lock(&self.current);
            if breakpoints.is_empty() {
                current.breakpoints.remove(path);
            } else {
                current
                    .breakpoints
                    .insert(path.to_owned(), breakpoints.to_vec());
            }
        }
        let hits_native = flag(&self.capabilities, "supportsHitConditionalBreakpoints");
        let logs_native = flag(&self.capabilities, "supportsLogPoints");
        let sent: Vec<Value> = breakpoints
            .iter()
            .map(|b| {
                let mut value = json!({ "line": b.line });
                if let Some(column) = b.column {
                    value["column"] = json!(column);
                }
                if let Some(condition) = b.condition.as_deref().filter(|c| !c.trim().is_empty()) {
                    value["condition"] = json!(condition);
                }
                if hits_native {
                    if let Some(hits) = &b.hit_condition {
                        value["hitCondition"] = json!(hits);
                    }
                }
                if logs_native {
                    if let Some(log) = &b.log_message {
                        value["logMessage"] = json!(log);
                    }
                }
                value
            })
            .collect();
        let name = Path::new(path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        // An extracted file of generated symbols: the PDB's document name (ADR 0015).
        let adapter_path = self
            .symbols
            .to_adapter(path)
            .unwrap_or_else(|| path.to_owned());
        let answer = self.request(
            "setBreakpoints",
            json!({
                "source": { "name": name, "path": adapter_path },
                "breakpoints": sent,
                "lines": breakpoints.iter().map(|b| b.line).collect::<Vec<_>>(),
            }),
            None,
        )?;
        let results = answer
            .get("breakpoints")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let key = path_key(path);
        let mut emulated = lock(&self.emulated);
        let previous = emulated.remove(&key).unwrap_or_default();
        let mut kept = Vec::new();
        for (index, breakpoint) in breakpoints.iter().enumerate() {
            let hit_condition = breakpoint
                .hit_condition
                .clone()
                .filter(|h| !hits_native && !h.trim().is_empty());
            let log_message = breakpoint
                .log_message
                .clone()
                .filter(|l| !logs_native && !l.is_empty());
            if hit_condition.is_none() && log_message.is_none() {
                continue;
            }
            let result = results.get(index);
            let line = result
                .and_then(|r| r.get("line"))
                .and_then(Value::as_i64)
                .unwrap_or(breakpoint.line as i64);
            // The same breakpoint keeps its count (as Visual Studio, until it changes).
            let hits = previous
                .iter()
                .find(|p| p.line == line && p.hit_condition == hit_condition)
                .map_or(0, |p| p.hits);
            kept.push(Emulated {
                id: result.and_then(|r| r.get("id")).and_then(Value::as_i64),
                line,
                hit_condition,
                log_message,
                hits,
            });
        }
        if !kept.is_empty() {
            emulated.insert(key, kept);
        }
        Ok(answer)
    }

    /// Breakpoints of all the files given (start of a session, or a file changed).
    pub fn set_all_breakpoints(&self, files: &[SourceBreakpoints]) {
        for file in files {
            let _ = self.set_breakpoints(&file.path, &file.breakpoints);
        }
    }

    /// What to do with a stop at a breakpoint: Baku's hit counts and logpoints.
    fn decide(&self, thread_id: Option<i64>) -> Decision {
        if lock(&self.emulated).is_empty() {
            return Decision::Stop;
        }
        let Some(thread_id) = thread_id else {
            return Decision::Stop;
        };
        let Ok(mut trace) = self.client.request(
            "stackTrace",
            json!({ "threadId": thread_id, "startFrame": 0, "levels": 1 }),
            CONFIGURATION_TIMEOUT,
        ) else {
            return Decision::Stop;
        };
        self.symbols.frames(&mut trace, &lock(&self.modules));
        let Some(frame) = trace.pointer("/stackFrames/0") else {
            return Decision::Stop;
        };
        let (Some(path), Some(line), Some(frame_id)) = (
            frame.pointer("/source/path").and_then(Value::as_str),
            frame.get("line").and_then(Value::as_i64),
            frame.get("id").and_then(Value::as_i64),
        ) else {
            return Decision::Stop;
        };
        let mut emulated = lock(&self.emulated);
        let Some(breakpoint) = emulated
            .get_mut(&path_key(path))
            .and_then(|list| list.iter_mut().find(|b| b.line == line))
        else {
            return Decision::Stop;
        };
        breakpoint.hits += 1;
        if let Some(condition) = &breakpoint.hit_condition {
            if !hit_condition_met(condition, breakpoint.hits) {
                return Decision::Resume;
            }
        }
        match &breakpoint.log_message {
            Some(message) => Decision::Log {
                message: message.clone(),
                frame_id,
            },
            None => Decision::Stop,
        }
    }

    /// Continues after a stop Baku does not show.
    fn resume_silently(&self, thread_id: Option<i64>) {
        self.silent_resumes.fetch_add(1, Ordering::SeqCst);
        let result = self.client.request(
            "continue",
            json!({ "threadId": thread_id.unwrap_or(0) }),
            CONFIGURATION_TIMEOUT,
        );
        if result.is_err() {
            self.silent_resumes.fetch_sub(1, Ordering::SeqCst);
        }
    }

    fn emit(&self, event: DebugEvent) {
        (self.debug)(event);
    }

    fn flush_output(&self, pending: &mut Vec<OutputEntry>) {
        if !pending.is_empty() {
            (self.output)(ProcessEvent::Output {
                id: self.output_id.clone(),
                entries: std::mem::take(pending),
            });
        }
    }

    /// Reads the adapter's events until the session ends. Program output is decoded and sent
    /// in batches (every [`FLUSH_EVERY`] at most), always before the next other event.
    fn pump(self: Arc<Self>, events: mpsc::Receiver<DapEvent>, early: Vec<DapEvent>) {
        let mut decoder = OutputDecoder::new(None).ok();
        let mut pending: Vec<OutputEntry> = Vec::new();
        let mut first_pending: Option<Instant> = None;
        let mut queue: VecDeque<DapEvent> = early.into();
        let mut terminated = false;
        let (id, tab_id) = (self.id.clone(), self.tab_id.clone());
        loop {
            let event = match queue.pop_front() {
                Some(event) => event,
                None => {
                    let received = match first_pending {
                        Some(at) => events.recv_timeout(
                            (at + FLUSH_EVERY).saturating_duration_since(Instant::now()),
                        ),
                        None => events.recv().map_err(|_| RecvTimeoutError::Disconnected),
                    };
                    match received {
                        Ok(event) => event,
                        Err(RecvTimeoutError::Timeout) => {
                            self.flush_output(&mut pending);
                            first_pending = None;
                            continue;
                        }
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }
            };
            let body = &event.body;
            let text = |name: &str| body.get(name).and_then(Value::as_str).map(str::to_owned);
            // probe-rs: what a sketch writes to its RTT channels is its output (E-M4).
            let rtt = event.event == probe::RTT_DATA;
            if event.event == "output" || rtt {
                let category = if rtt {
                    "stdout".to_owned()
                } else {
                    text("category").unwrap_or_else(|| "console".into())
                };
                let output = text(if rtt { "data" } else { "output" }).unwrap_or_default();
                match category.as_str() {
                    "stdout" | "stderr" => {
                        if let Some(decoder) = decoder.as_mut() {
                            let entries = decoder.push(&output, category == "stderr");
                            if !entries.is_empty() {
                                first_pending.get_or_insert_with(Instant::now);
                                pending.extend(entries);
                            }
                        }
                    }
                    "telemetry" => {}
                    _ => {
                        self.flush_output(&mut pending);
                        first_pending = None;
                        self.emit(DebugEvent::Output {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            category,
                            output,
                        });
                    }
                }
                continue;
            }
            self.flush_output(&mut pending);
            first_pending = None;
            let thread_id = body.get("threadId").and_then(Value::as_i64);
            match event.event.as_str() {
                "stopped" => {
                    let reason = text("reason").unwrap_or_default();
                    let decision = if reason == "breakpoint" {
                        self.decide(thread_id)
                    } else {
                        Decision::Stop
                    };
                    match decision {
                        Decision::Stop => self.emit(DebugEvent::Stopped {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            reason,
                            thread_id,
                            all_threads_stopped: flag(body, "allThreadsStopped"),
                            description: text("description"),
                            text: text("text"),
                        }),
                        Decision::Resume => self.resume_silently(thread_id),
                        Decision::Log { message, frame_id } => {
                            let line = log_message(&message, |expression| {
                                match self.client.request(
                                    "evaluate",
                                    json!({
                                        "expression": expression,
                                        "frameId": frame_id,
                                        "context": "watch",
                                    }),
                                    CONFIGURATION_TIMEOUT,
                                ) {
                                    Ok(answer) => answer
                                        .get("result")
                                        .and_then(Value::as_str)
                                        .unwrap_or_default()
                                        .to_owned(),
                                    Err(DapError::Failed { message, .. }) => format!("<{message}>"),
                                    Err(e) => format!("<{e}>"),
                                }
                            });
                            self.emit(DebugEvent::Output {
                                session_id: id.clone(),
                                tab_id: tab_id.clone(),
                                category: "logpoint".into(),
                                output: format!("{line}\n"),
                            });
                            self.resume_silently(thread_id);
                        }
                    }
                }
                "continued" => {
                    let silent = self
                        .silent_resumes
                        .try_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1))
                        .is_ok();
                    if !silent {
                        self.emit(DebugEvent::Continued {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            thread_id,
                            all_threads_continued: body
                                .get("allThreadsContinued")
                                .and_then(Value::as_bool)
                                .unwrap_or(true),
                        });
                    }
                }
                "breakpoint" => {
                    let breakpoint = body.get("breakpoint").cloned().unwrap_or(Value::Null);
                    // A breakpoint moved to the line with code: Baku's hit count follows it.
                    if let (Some(bp_id), Some(line)) = (
                        breakpoint.get("id").and_then(Value::as_i64),
                        breakpoint.get("line").and_then(Value::as_i64),
                    ) {
                        for b in lock(&self.emulated).values_mut().flatten() {
                            if b.id == Some(bp_id) {
                                b.line = line;
                            }
                        }
                    }
                    self.emit(DebugEvent::Breakpoint {
                        session_id: id.clone(),
                        tab_id: tab_id.clone(),
                        reason: text("reason").unwrap_or_default(),
                        breakpoint,
                    });
                }
                "thread" => {
                    if let Some(thread_id) = thread_id {
                        self.emit(DebugEvent::Thread {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            reason: text("reason").unwrap_or_default(),
                            thread_id,
                        });
                    }
                }
                "exited" => {
                    *lock(&self.exit_code) = body.get("exitCode").and_then(Value::as_i64);
                }
                "process" => {
                    if let Some(pid) = body
                        .get("systemProcessId")
                        .and_then(Value::as_u64)
                        .and_then(|pid| u32::try_from(pid).ok())
                    {
                        self.emit(DebugEvent::Process {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            pid,
                        });
                    }
                }
                "module" => remember_module(&mut lock(&self.modules), body),
                // js-debug's `startProfile`: the file `stopProfile` writes the profile to.
                "profileStarted" => {
                    *lock(&self.profile_file) = body["file"].as_str().map(str::to_owned);
                }
                "terminated" => {
                    terminated = true;
                    break;
                }
                // probe-rs sends no RTT data until the channel's window is open.
                probe::RTT_CHANNEL_CONFIG => {
                    if let Some(channel) = body.get("channelNumber").and_then(Value::as_u64) {
                        let _ = self.client.send(
                            probe::RTT_WINDOW_OPENED,
                            json!({ "channelNumber": channel, "windowIsOpen": true }),
                        );
                    }
                }
                probe::SHOW_MESSAGE => {
                    if let Some(message) = text("message").filter(|m| !m.trim().is_empty()) {
                        let severity = text("severity").unwrap_or_default();
                        self.emit(DebugEvent::Output {
                            session_id: id.clone(),
                            tab_id: tab_id.clone(),
                            category: if severity == "information" {
                                "console".into()
                            } else {
                                "important".into()
                            },
                            output: format!("{}\n", message.trim_end()),
                        });
                    }
                }
                _ => {}
            }
        }
        if let Some(decoder) = decoder.as_mut() {
            pending.extend(decoder.flush());
        }
        self.flush_output(&mut pending);
        // A child connection closed by js-debug is the end of its target, not a failure.
        let failed =
            !terminated && !self.stopping.load(Ordering::SeqCst) && self.parent_id.is_none();
        let error = failed.then(|| {
            let stderr = self
                .adapter
                .as_ref()
                .map(|a| lock(&a.stderr).iter().cloned().collect::<Vec<_>>())
                .unwrap_or_default();
            Error::new(ErrorCode::DebugFailed)
                .subject(&self.name)
                .detail(if stderr.is_empty() {
                    "the debug adapter exited".to_owned()
                } else {
                    stderr.join("\n")
                })
        });
        self.finish(error);
    }

    /// The session is over: last events, then the adapter stopped.
    fn finish(&self, error: Option<Error>) {
        if self.ended.swap(true, Ordering::SeqCst) {
            return;
        }
        let exit_code = *lock(&self.exit_code);
        // The output channel is the root's: it ends with it.
        if self.parent_id.is_none() {
            (self.output)(ProcessEvent::Exit {
                id: self.output_id.clone(),
                exit: ExitInfo {
                    code: exit_code.map(|c| c as i32),
                    killed: self.stopping.load(Ordering::SeqCst),
                    duration_ms: self.started.elapsed().as_millis() as u64,
                },
            });
        }
        self.emit(DebugEvent::Ended {
            session_id: self.id.clone(),
            tab_id: self.tab_id.clone(),
            exit_code,
            error,
        });
        self.shutdown();
        if let Some(on_end) = lock(&self.on_end).take() {
            on_end();
        }
    }

    /// The child sessions first, then `disconnect` (the program launched is terminated, an
    /// attached one only detached), then the adapter's process tree is stopped: netcoredbg does
    /// not exit by itself, js-debug's server serves until it is stopped.
    fn shutdown(&self) {
        if self.shut.swap(true, Ordering::SeqCst) {
            return;
        }
        let children = std::mem::take(&mut *lock(&self.children));
        for child in children {
            child.stop();
        }
        if !self.client.is_closed() {
            let _ = self.client.request(
                "disconnect",
                json!({ "restart": false, "terminateDebuggee": self.terminate }),
                DISCONNECT_TIMEOUT,
            );
        }
        if let Some(adapter) = &self.adapter {
            process::lifetime::stop_trees(&[(&adapter.tree, &adapter.done)], process::KILL_GRACE);
        }
    }

    /// Stops the session (the user, or its tab closed) and its children; `Ended` follows.
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        self.shutdown();
        self.finish(None);
    }

    pub fn is_ended(&self) -> bool {
        self.ended.load(Ordering::SeqCst)
    }

    /// Process id of the adapter (js-debug's server for its child sessions: none).
    pub fn adapter_pid(&self) -> Option<u32> {
        self.adapter.as_ref().map(|a| a.tree.pid())
    }

    /// Ids of the running child sessions.
    pub fn children(&self) -> Vec<String> {
        lock(&self.children).iter().map(|c| c.id.clone()).collect()
    }

    /// The session's title (the program or page debugged).
    pub fn title(&self) -> &str {
        &self.title
    }

    /// The file of the CPU profile js-debug is recording (or recorded last), if any.
    pub fn profile_file(&self) -> Option<String> {
        lock(&self.profile_file).clone()
    }

    /// File of a module the adapter reported (a frame's `moduleId`), for a frame without source.
    pub fn module_path(&self, id: &str) -> Option<String> {
        lock(&self.modules).get(id).cloned()
    }
}

/// A `module` event (netcoredbg: `{ reason, module: { id, name, path } }`): new and changed
/// modules are kept by id, removed ones forgotten.
fn remember_module(modules: &mut HashMap<String, String>, body: &Value) {
    let module = &body["module"];
    let id = match &module["id"] {
        Value::String(id) => id.clone(),
        Value::Number(n) => n.to_string(),
        _ => return,
    };
    match body["reason"].as_str() {
        Some("removed") => {
            modules.remove(&id);
        }
        _ => {
            if let Some(path) = module["path"].as_str().filter(|p| !p.is_empty()) {
                modules.insert(id, path.to_owned());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::client::tests::{pipe, FakeAdapter};
    use super::*;

    #[test]
    fn describes_how_an_adapter_ended() {
        #[cfg(unix)]
        let status = |code: i32| {
            use std::os::unix::process::ExitStatusExt;
            std::process::ExitStatus::from_raw(code << 8)
        };
        #[cfg(windows)]
        let status = |code: i32| {
            use std::os::windows::process::ExitStatusExt;
            std::process::ExitStatus::from_raw(code as u32)
        };
        assert_eq!(exit_description(&status(0)), None);
        assert_eq!(exit_description(&status(3)).as_deref(), Some("exit code 3"));
        #[cfg(windows)]
        assert_eq!(
            exit_description(&status(0xC000_0135_u32 as i32)).as_deref(),
            Some("exit code 0xC0000135 (a DLL it needs was not found)")
        );
        assert_eq!(
            step("launch", &DapError::Closed),
            "launch: connection closed"
        );
    }

    #[test]
    fn remembers_the_modules_of_the_adapter() {
        let mut modules = HashMap::new();
        let event = |reason: &str, id: Value, path: &str| json!({ "reason": reason, "module": { "id": id, "name": "System.Linq.dll", "path": path } });
        remember_module(
            &mut modules,
            &event("new", json!("14fd"), "/usr/lib/dotnet/System.Linq.dll"),
        );
        remember_module(&mut modules, &event("new", json!(7), "/w/bin/App.dll"));
        assert_eq!(
            modules.get("14fd").map(String::as_str),
            Some("/usr/lib/dotnet/System.Linq.dll")
        );
        assert_eq!(modules.get("7").map(String::as_str), Some("/w/bin/App.dll"));
        remember_module(&mut modules, &event("removed", json!("14fd"), ""));
        assert!(!modules.contains_key("14fd"));
        // Without a path (a dynamic module): nothing to decompile.
        remember_module(&mut modules, &event("new", json!("dyn"), ""));
        assert!(!modules.contains_key("dyn"));
    }

    #[test]
    fn exception_types_go_as_filter_options_when_supported() {
        let filters = vec!["user-unhandled".to_owned()];
        let options = vec![ExceptionFilterOption {
            filter_id: "all".into(),
            condition: Some("System.InvalidOperationException".into()),
        }];
        // netcoredbg 3.2 and js-debug both announce `supportsExceptionFilterOptions`.
        assert_eq!(
            exception_arguments(&filters, &options, true),
            json!({
                "filters": ["user-unhandled"],
                "filterOptions": [{ "filterId": "all", "condition": "System.InvalidOperationException" }],
            })
        );
        // Without it, a condition cannot be given: the conditional filter is left out.
        assert_eq!(
            exception_arguments(&filters, &options, false),
            json!({ "filters": ["user-unhandled"] })
        );
        let plain = vec![ExceptionFilterOption {
            filter_id: "all".into(),
            condition: None,
        }];
        assert_eq!(
            exception_arguments(&[], &plain, false),
            json!({ "filters": ["all"] })
        );
        assert_eq!(
            exceptions_of(&json!({ "filters": ["all"], "filterOptions": plain })).1,
            plain
        );
    }

    #[test]
    fn hit_conditions() {
        assert!(hit_condition_met("3", 3));
        assert!(!hit_condition_met("3", 4));
        assert!(hit_condition_met("== 2", 2));
        assert!(hit_condition_met(">= 2", 5));
        assert!(!hit_condition_met(">=2", 1));
        assert!(hit_condition_met("> 2", 3));
        assert!(!hit_condition_met("< 2", 2));
        assert!(hit_condition_met("<= 2", 2));
        assert!(hit_condition_met("% 3", 6));
        assert!(!hit_condition_met("%3", 7));
        assert!(!hit_condition_met("% 0", 1));
        // Unreadable: stops every time.
        assert!(hit_condition_met("often", 1));
    }

    #[test]
    fn logpoint_messages() {
        let value = |e: &str| match e {
            "total" => "7".to_owned(),
            "new { A = 1 }" => "{ A = 1 }".to_owned(),
            other => format!("?{other}"),
        };
        assert_eq!(log_message("total = {total}!", value), "total = 7!");
        assert_eq!(log_message("{ total }{total}", value), "77");
        assert_eq!(
            log_message(r"\{total\} {new { A = 1 }}", value),
            "{total} { A = 1 }"
        );
        assert_eq!(log_message("open {total", value), "open {total");
        assert_eq!(log_message("plain", value), "plain");
    }

    #[test]
    fn launch_and_attach_arguments() {
        let config = DebugConfig {
            name: "https".into(),
            program: "/w/bin/Debug/net8.0/Api.dll".into(),
            args: vec!["--port".into(), "5000".into()],
            cwd: "/w".into(),
            just_my_code: true,
            ..Default::default()
        };
        let launch = launch_arguments(&config, Some(Path::new("/usr/share/dotnet/dotnet")));
        assert_eq!(launch["request"], "launch");
        assert_eq!(launch["program"], "/usr/share/dotnet/dotnet");
        assert_eq!(
            launch["args"],
            json!(["/w/bin/Debug/net8.0/Api.dll", "--port", "5000"])
        );
        assert_eq!(launch["justMyCode"], true);
        // A native program (an apphost) is started as it is.
        let exe = DebugConfig {
            program: "/w/bin/Api".into(),
            ..config.clone()
        };
        assert_eq!(launch_arguments(&exe, None)["program"], "/w/bin/Api");
        assert_eq!(
            launch_arguments(&exe, None)["args"],
            json!(["--port", "5000"])
        );
        let attach = DebugConfig {
            request: DebugRequest::Attach,
            process_id: Some(4242),
            ..config
        };
        let attach = launch_arguments(&attach, None);
        assert_eq!(attach["request"], "attach");
        assert_eq!(attach["processId"], 4242);
    }

    /// A session over pipes (no adapter process), started and announced as the manager does.
    fn connect_fake(
        id: &str,
        config: &DebugConfig,
        writer: Box<dyn Write + Send>,
        reader: Box<dyn Read + Send>,
        debug: DebugSink,
        output: OutputSink,
        on_end: Box<dyn FnOnce() + Send>,
    ) -> Result<Arc<DebugSession>, Error> {
        let session = DebugSession::connect(
            Identity {
                id,
                tab_id: "t1",
                adapter: "fake",
                title: &config.name,
            },
            writer,
            reader,
            None,
            &Plan::of(config, &Runtime::default()),
            Link {
                parent_id: None,
                output_id: id.to_owned(),
                kind: config.kind,
                server: None,
            },
            Hooks {
                debug,
                output,
                registry: None,
            },
            on_end,
        )?;
        session.run();
        Ok(session)
    }

    /// A scripted adapter: answers the start sequence, then plays `script` with the requests of
    /// the session.
    struct Harness {
        events: Arc<Mutex<Vec<DebugEvent>>>,
        output: Arc<Mutex<Vec<ProcessEvent>>>,
        ended: Arc<AtomicBool>,
    }

    impl Harness {
        fn wait(&self, found: impl Fn(&[DebugEvent]) -> bool) -> bool {
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline {
                if found(&self.events.lock().unwrap()) {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            false
        }
    }

    fn start_with(
        config: DebugConfig,
        capabilities: Value,
        script: impl FnOnce(&mut FakeAdapter) + Send + 'static,
    ) -> (Result<Arc<DebugSession>, Error>, Harness) {
        let (client_out, adapter_in) = pipe();
        let (adapter_out, client_in) = pipe();
        let mut adapter = FakeAdapter::from_pipes(adapter_in, adapter_out);
        std::thread::spawn(move || {
            // initialize: capabilities first, as netcoredbg sends them.
            let initialize = adapter.read().unwrap();
            adapter.event(
                "capabilities",
                json!({ "capabilities": capabilities.clone() }),
            );
            adapter.respond(&initialize, capabilities);
            let launch = adapter.read().unwrap();
            assert_eq!(launch["command"], "launch");
            adapter.event("initialized", json!({}));
            // Configuration until `configurationDone`.
            loop {
                let request = adapter.read().unwrap();
                let command = request["command"].as_str().unwrap().to_owned();
                let body = match command.as_str() {
                    "setBreakpoints" => {
                        let list = request["arguments"]["breakpoints"].as_array().unwrap();
                        json!({ "breakpoints": list.iter().enumerate().map(|(i, b)| json!({
                            "id": i + 1, "verified": false, "line": b["line"],
                        })).collect::<Vec<_>>() })
                    }
                    _ => json!({}),
                };
                adapter.respond(&request, body);
                if command == "configurationDone" {
                    break;
                }
            }
            adapter.respond(&launch, json!({}));
            script(&mut adapter);
        });
        let events: Arc<Mutex<Vec<DebugEvent>>> = Arc::default();
        let output: Arc<Mutex<Vec<ProcessEvent>>> = Arc::default();
        let ended = Arc::new(AtomicBool::new(false));
        let (e, o, d) = (events.clone(), output.clone(), ended.clone());
        let session = connect_fake(
            "d1",
            &config,
            Box::new(client_out),
            Box::new(client_in),
            Arc::new(move |event| e.lock().unwrap().push(event)),
            Arc::new(move |event| o.lock().unwrap().push(event)),
            Box::new(move || d.store(true, Ordering::SeqCst)),
        );
        (
            session,
            Harness {
                events,
                output,
                ended,
            },
        )
    }

    fn breakpoints(list: Vec<SourceBreakpoint>) -> DebugConfig {
        DebugConfig {
            name: "test".into(),
            program: "/w/App.dll".into(),
            breakpoints: vec![SourceBreakpoints {
                path: "/w/Program.cs".into(),
                breakpoints: list,
            }],
            function_breakpoints: vec![FunctionBreakpoint {
                name: "Program.Main".into(),
                condition: None,
            }],
            exception_filters: vec!["user-unhandled".into()],
            ..Default::default()
        }
    }

    fn capabilities() -> Value {
        json!({ "supportsConfigurationDoneRequest": true, "supportsFunctionBreakpoints": true })
    }

    /// Answers the `stackTrace` asked about a stop at `line` of Program.cs.
    fn answer_frame(adapter: &mut FakeAdapter, line: i64) {
        let trace = adapter.read().unwrap();
        assert_eq!(trace["command"], "stackTrace");
        adapter.respond(
            &trace,
            json!({ "stackFrames": [{ "id": 0, "line": line, "column": 9, "name": "Main",
                "source": { "path": "/w/Program.cs" } }] }),
        );
    }

    #[test]
    fn runs_a_session_from_start_to_exit() {
        let (session, harness) = start_with(
            breakpoints(vec![SourceBreakpoint {
                line: 11,
                ..Default::default()
            }]),
            capabilities(),
            |adapter| {
                adapter.event(
                    "output",
                    json!({ "category": "stdout", "output": "hello\nwor" }),
                );
                adapter.event("output", json!({ "category": "stdout", "output": "ld\n" }));
                adapter.event(
                    "output",
                    json!({ "category": "console", "output": "Loaded App.dll\n" }),
                );
                adapter.event(
                    "stopped",
                    json!({ "reason": "breakpoint", "threadId": 7, "allThreadsStopped": true }),
                );
                adapter.event(
                    "continued",
                    json!({ "threadId": 7, "allThreadsContinued": true }),
                );
                adapter.event("exited", json!({ "exitCode": 3 }));
                adapter.event("terminated", json!({}));
                // disconnect
                if let Some(request) = adapter.read() {
                    adapter.respond(&request, json!({}));
                }
            },
        );
        let session = session.unwrap();
        assert!(harness.wait(|events| events.iter().any(|e| matches!(e, DebugEvent::Ended { .. }))));
        assert!(harness.ended.load(Ordering::SeqCst));
        assert!(session.is_ended());
        let events = harness.events.lock().unwrap();
        let kinds: Vec<&str> = events
            .iter()
            .map(|e| match e {
                DebugEvent::Started { .. } => "started",
                DebugEvent::Stopped { .. } => "stopped",
                DebugEvent::Continued { .. } => "continued",
                DebugEvent::Output { .. } => "output",
                DebugEvent::Ended { .. } => "ended",
                _ => "other",
            })
            .collect();
        assert_eq!(
            kinds,
            ["started", "output", "stopped", "continued", "ended"]
        );
        assert!(matches!(
            &events[4],
            DebugEvent::Ended {
                exit_code: Some(3),
                error: None,
                ..
            }
        ));
        // Program output: decoded lines, before the console message, then the exit.
        let output = harness.output.lock().unwrap();
        let ProcessEvent::Output { id, entries } = &output[0] else {
            panic!("output first");
        };
        assert_eq!(id, "d1");
        let lines: Vec<&str> = entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(lines, ["hello", "world"]);
        assert!(matches!(
            output.last(),
            Some(ProcessEvent::Exit {
                exit: ExitInfo {
                    code: Some(3),
                    killed: false,
                    ..
                },
                ..
            })
        ));
    }

    #[test]
    fn probe_rs_rtt_channels_and_messages() {
        let config = DebugConfig {
            name: "Blink".into(),
            kind: AdapterKind::Arduino,
            program: "/cache/Blink.ino.elf".into(),
            chip: Some("RP2040".into()),
            ..Default::default()
        };
        let (opened_tx, opened) = mpsc::channel::<Value>();
        let (session, harness) = start_with(config, capabilities(), move |adapter| {
            adapter.event(
                "probe-rs-rtt-channel-config",
                json!({ "channelNumber": 0, "channelName": "Terminal", "dataFormat": "String" }),
            );
            let request = adapter.read().unwrap();
            adapter.respond(&request, json!({}));
            opened_tx.send(request).unwrap();
            adapter.event(
                "probe-rs-rtt-data",
                json!({ "channelNumber": 0, "data": "count=1\ncount=2\n" }),
            );
            adapter.event(
                "probe-rs-show-message",
                json!({ "severity": "warning", "message": "Halted after reset" }),
            );
            adapter.event("terminated", json!({}));
            if let Some(request) = adapter.read() {
                adapter.respond(&request, json!({}));
            }
        });
        session.unwrap();
        let request = opened.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(request["command"], "rttWindowOpened");
        assert_eq!(
            request["arguments"],
            json!({ "channelNumber": 0, "windowIsOpen": true })
        );
        assert!(harness.wait(|events| events.iter().any(|e| matches!(e, DebugEvent::Ended { .. }))));
        let events = harness.events.lock().unwrap();
        assert!(events.iter().any(|e| matches!(e,
            DebugEvent::Output { category, output, .. }
                if category == "important" && output == "Halted after reset\n")));
        let output = harness.output.lock().unwrap();
        let ProcessEvent::Output { entries, .. } = &output[0] else {
            panic!("RTT text first");
        };
        let lines: Vec<&str> = entries.iter().map(|e| e.text.as_str()).collect();
        assert_eq!(lines, ["count=1", "count=2"]);
    }

    #[test]
    fn hit_counts_and_logpoints_done_by_baku() {
        let (session, harness) = start_with(
            breakpoints(vec![
                SourceBreakpoint {
                    line: 11,
                    hit_condition: Some("2".into()),
                    ..Default::default()
                },
                SourceBreakpoint {
                    line: 12,
                    log_message: Some("total = {total}".into()),
                    ..Default::default()
                },
            ]),
            capabilities(),
            |adapter| {
                // First hit of line 11: resumed silently.
                adapter.event("stopped", json!({ "reason": "breakpoint", "threadId": 7 }));
                answer_frame(adapter, 11);
                let resume = adapter.read().unwrap();
                assert_eq!(resume["command"], "continue");
                adapter.event("continued", json!({ "threadId": 7 }));
                adapter.respond(&resume, json!({}));
                // Logpoint of line 12: evaluated, printed, resumed.
                adapter.event("stopped", json!({ "reason": "breakpoint", "threadId": 7 }));
                answer_frame(adapter, 12);
                let evaluate = adapter.read().unwrap();
                assert_eq!(evaluate["command"], "evaluate");
                assert_eq!(evaluate["arguments"]["expression"], "total");
                adapter.respond(&evaluate, json!({ "result": "7" }));
                let resume = adapter.read().unwrap();
                assert_eq!(resume["command"], "continue");
                adapter.event("continued", json!({ "threadId": 7 }));
                adapter.respond(&resume, json!({}));
                // Second hit of line 11: shown.
                adapter.event("stopped", json!({ "reason": "breakpoint", "threadId": 7 }));
                answer_frame(adapter, 11);
                // Then the session's own requests.
                while let Some(request) = adapter.read() {
                    adapter.respond(&request, json!({}));
                }
            },
        );
        let _session = session.unwrap();
        assert!(harness.wait(|events| events
            .iter()
            .any(|e| matches!(e, DebugEvent::Stopped { .. }))));
        let events = harness.events.lock().unwrap();
        // No `continued` of the silent resumes; the logpoint in the debug console.
        assert!(!events
            .iter()
            .any(|e| matches!(e, DebugEvent::Continued { .. })));
        assert!(events.iter().any(|e| matches!(
            e,
            DebugEvent::Output { category, output, .. } if category == "logpoint" && output == "total = 7\n"
        )));
        assert_eq!(
            events
                .iter()
                .filter(|e| matches!(e, DebugEvent::Stopped { .. }))
                .count(),
            1
        );
    }

    #[test]
    fn the_adapter_receives_only_what_it_supports() {
        let config = breakpoints(vec![SourceBreakpoint {
            line: 11,
            condition: Some("total > 1".into()),
            hit_condition: Some(">= 2".into()),
            log_message: Some("x".into()),
            ..Default::default()
        }]);
        let seen: Arc<Mutex<Vec<Value>>> = Arc::default();
        let record = seen.clone();
        let (client_out, adapter_in) = pipe();
        let (adapter_out, client_in) = pipe();
        let mut adapter = FakeAdapter::from_pipes(adapter_in, adapter_out);
        std::thread::spawn(move || {
            while let Some(request) = adapter.read() {
                record.lock().unwrap().push(request.clone());
                match request["command"].as_str() {
                    Some("initialize") => adapter.respond(
                        &request,
                        json!({ "supportsConfigurationDoneRequest": true, "supportsLogPoints": true }),
                    ),
                    Some("launch") => adapter.event("initialized", json!({})),
                    Some("configurationDone") => {
                        adapter.respond(&request, json!({}));
                        let launch = record
                            .lock()
                            .unwrap()
                            .iter()
                            .find(|r| r["command"] == "launch")
                            .cloned()
                            .unwrap();
                        adapter.respond(&launch, json!({}));
                    }
                    _ => adapter.respond(&request, json!({ "breakpoints": [] })),
                }
            }
        });
        let session = connect_fake(
            "d2",
            &config,
            Box::new(client_out),
            Box::new(client_in),
            Arc::new(|_| {}),
            Arc::new(|_| {}),
            Box::new(|| {}),
        )
        .unwrap();
        let seen = seen.lock().unwrap();
        let set = seen
            .iter()
            .find(|r| r["command"] == "setBreakpoints")
            .unwrap();
        let sent = &set["arguments"]["breakpoints"][0];
        assert_eq!(sent["condition"], "total > 1");
        assert_eq!(sent["logMessage"], "x");
        assert!(sent.get("hitCondition").is_none());
        // No function breakpoints without the capability; exception filters always.
        assert!(!seen
            .iter()
            .any(|r| r["command"] == "setFunctionBreakpoints"));
        let filters = seen
            .iter()
            .find(|r| r["command"] == "setExceptionBreakpoints")
            .unwrap();
        assert_eq!(filters["arguments"]["filters"], json!(["user-unhandled"]));
        drop(seen);
        session.stop();
        assert!(session.is_ended());
    }

    /// js-debug's side of a TCP connection.
    struct TcpAdapter {
        input: BufReader<TcpStream>,
        output: TcpStream,
        seq: i64,
    }

    impl TcpAdapter {
        fn new(stream: TcpStream) -> Self {
            Self {
                input: BufReader::new(stream.try_clone().unwrap()),
                output: stream,
                seq: 0,
            }
        }
        fn read(&mut self) -> Option<Value> {
            let body = crate::dotnet::rpc::read_frame(&mut self.input).ok()??;
            serde_json::from_slice(&body).ok()
        }
        fn write(&mut self, mut message: Value) {
            self.seq += 1;
            message["seq"] = json!(self.seq);
            let body = serde_json::to_vec(&message).unwrap();
            let _ = crate::dotnet::rpc::write_frame(&mut self.output, &body);
        }
        fn respond(&mut self, request: &Value, body: Value) {
            self.write(json!({
                "type": "response", "request_seq": request["seq"], "command": request["command"],
                "success": true, "body": body,
            }));
        }
        /// The start sequence until `configurationDone`; returns `launch` (not answered) and
        /// the `setBreakpoints` received.
        fn configure(&mut self) -> (Value, Vec<Value>) {
            let initialize = self.read().unwrap();
            assert_eq!(initialize["command"], "initialize");
            assert_eq!(initialize["arguments"]["adapterID"], "pwa-node");
            assert_eq!(
                initialize["arguments"]["supportsStartDebuggingRequest"],
                true
            );
            self.respond(
                &initialize,
                json!({ "supportsConfigurationDoneRequest": true, "supportsLogPoints": true,
                    "supportsHitConditionalBreakpoints": true }),
            );
            self.write(json!({ "type": "event", "event": "initialized" }));
            let launch = self.read().unwrap();
            let mut breakpoints = Vec::new();
            loop {
                let request = self.read().unwrap();
                if request["command"] == "setBreakpoints" {
                    breakpoints.push(request.clone());
                }
                self.respond(
                    &request,
                    json!({ "breakpoints": [{ "id": 1, "verified": true, "line": 3 }] }),
                );
                if request["command"] == "configurationDone" {
                    break;
                }
            }
            (launch, breakpoints)
        }
    }

    #[test]
    fn js_debug_child_sessions_connect_to_the_same_server() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let (seen_tx, seen) = mpsc::channel::<(&'static str, Value)>();
        std::thread::spawn(move || {
            // The first connection: the launcher.
            let (stream, _) = listener.accept().unwrap();
            let mut root = TcpAdapter::new(stream);
            let (launch, _) = root.configure();
            assert_eq!(launch["arguments"]["type"], "pwa-node");
            root.write(json!({
                "type": "request", "command": "startDebugging",
                "arguments": { "request": "launch", "configuration": {
                    "type": "pwa-node", "name": "server.js [4242]", "__pendingTargetId": "target-1" } },
            }));
            let answer = root.read().unwrap();
            assert_eq!(answer["success"], true);
            root.respond(&launch, json!({}));
            // The child: a connection of its own, with the pending target and the breakpoints.
            let (stream, _) = listener.accept().unwrap();
            let mut child = TcpAdapter::new(stream);
            let (launch, breakpoints) = child.configure();
            seen_tx.send(("child-launch", launch.clone())).unwrap();
            seen_tx
                .send(("child-breakpoints", json!(breakpoints)))
                .unwrap();
            child.respond(&launch, json!({}));
            child.write(json!({ "type": "event", "event": "stopped",
                "body": { "reason": "breakpoint", "threadId": 1 } }));
            child.write(json!({ "type": "event", "event": "output",
                "body": { "category": "stdout", "output": "listening on 3000\n" } }));
            // Stop: the child is disconnected first, then the launcher.
            let disconnect = child.read().unwrap();
            seen_tx
                .send(("child-disconnect", disconnect.clone()))
                .unwrap();
            child.respond(&disconnect, json!({}));
            let disconnect = root.read().unwrap();
            seen_tx
                .send(("root-disconnect", disconnect.clone()))
                .unwrap();
            root.respond(&disconnect, json!({}));
        });
        let config = DebugConfig {
            name: "server".into(),
            kind: AdapterKind::Node,
            program: "/w/server.js".into(),
            breakpoints: vec![SourceBreakpoints {
                path: "/w/server.ts".into(),
                breakpoints: vec![SourceBreakpoint {
                    line: 3,
                    ..Default::default()
                }],
            }],
            exception_filters: vec!["uncaught".into()],
            ..Default::default()
        };
        let events: Arc<Mutex<Vec<DebugEvent>>> = Arc::default();
        let output: Arc<Mutex<Vec<ProcessEvent>>> = Arc::default();
        let registry: Registry = Arc::default();
        let (e, o) = (events.clone(), output.clone());
        let stream = TcpStream::connect(address).unwrap();
        let root = DebugSession::connect(
            Identity {
                id: "d1",
                tab_id: "t1",
                adapter: "js-debug",
                title: "server",
            },
            Box::new(stream.try_clone().unwrap()),
            Box::new(stream),
            None,
            &Plan::of(&config, &Runtime::default()),
            Link {
                parent_id: None,
                output_id: "d1".into(),
                kind: AdapterKind::Node,
                server: Some(address),
            },
            Hooks {
                debug: Arc::new(move |event| e.lock().unwrap().push(event)),
                output: Arc::new(move |event| o.lock().unwrap().push(event)),
                registry: Some(registry.clone()),
            },
            Box::new(|| {}),
        )
        .unwrap();
        lock(&registry).insert("d1".into(), root.clone());
        root.run();
        let wait = |found: &dyn Fn(&[DebugEvent]) -> bool| {
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline {
                if found(&events.lock().unwrap()) {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            false
        };
        assert!(wait(&|list| list
            .iter()
            .any(|e| matches!(e, DebugEvent::Stopped { .. }))));
        let (_, launch) = seen.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(launch["arguments"]["__pendingTargetId"], "target-1");
        let (_, breakpoints) = seen.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            breakpoints[0]["arguments"]["source"]["path"],
            "/w/server.ts"
        );
        let child_id = root.children().pop().expect("a child session");
        assert!(lock(&registry).contains_key(&child_id));
        {
            let events = events.lock().unwrap();
            let started: Vec<_> = events
                .iter()
                .filter_map(|e| match e {
                    DebugEvent::Started {
                        session_id,
                        parent_id,
                        name,
                        ..
                    } => Some((session_id.clone(), parent_id.clone(), name.clone())),
                    _ => None,
                })
                .collect();
            assert_eq!(started[0], ("d1".to_owned(), None, "server".to_owned()));
            assert_eq!(
                started[1],
                (
                    child_id.clone(),
                    Some("d1".to_owned()),
                    "server.js [4242]".to_owned()
                )
            );
            assert!(events.iter().any(
                |e| matches!(e, DebugEvent::Stopped { session_id, .. } if *session_id == child_id)
            ));
        }
        root.stop();
        assert_eq!(
            seen.recv_timeout(Duration::from_secs(5)).unwrap().0,
            "child-disconnect"
        );
        let (_, disconnect) = seen.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(disconnect["arguments"]["terminateDebuggee"], true);
        assert!(!lock(&registry).contains_key(&child_id));
        // The child's program output went to the root's channel; only the root ends it.
        let output = output.lock().unwrap();
        assert!(output.iter().all(|e| match e {
            ProcessEvent::Output { id, .. } | ProcessEvent::Exit { id, .. } => id == "d1",
        }));
        assert_eq!(
            output
                .iter()
                .filter(|e| matches!(e, ProcessEvent::Exit { .. }))
                .count(),
            1
        );
    }

    /// The adapter's process tree ends with the session (issue #59): netcoredbg and the program
    /// it debugs, js-debug and the Node targets or browser it launched. The fake adapter answers
    /// `disconnect`, then exits and leaves a child: that child is killed too.
    #[cfg(unix)]
    #[test]
    fn the_adapter_tree_ends_with_the_session() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("fake-adapter.sh");
        std::fs::write(
            &script,
            include_str!("../../tests/fixtures/lifetime/fake-server.sh"),
        )
        .unwrap();
        let adapter = AdapterCommand {
            name: "fake".into(),
            program: "/bin/sh".into(),
            args: vec![script.display().to_string()],
            ..Default::default()
        };
        let config = DebugConfig {
            name: "test".into(),
            program: "/w/App.dll".into(),
            cwd: dir.path().display().to_string(),
            ..Default::default()
        };
        let session = DebugSession::start(
            "d1",
            "t1",
            &adapter,
            &config,
            &Runtime::default(),
            Hooks {
                debug: Arc::new(|_| {}),
                output: Arc::new(|_| {}),
                registry: None,
            },
            Box::new(|| {}),
        )
        .unwrap();
        let pids: Vec<i32> = loop {
            if let Ok(text) = std::fs::read_to_string(dir.path().join("pids")) {
                if text.ends_with('\n') {
                    break text
                        .split_whitespace()
                        .filter_map(|p| p.parse().ok())
                        .collect();
                }
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        session.stop();
        let alive = |pid: i32| {
            std::fs::read_to_string(format!("/proc/{pid}/stat"))
                .map(|s| s.rsplit(") ").next().is_some_and(|r| !r.starts_with('Z')))
                // SAFETY: signal 0 only checks that the process exists (not Linux).
                .unwrap_or_else(|_| {
                    !cfg!(target_os = "linux") && unsafe { libc::kill(pid, 0) == 0 }
                })
        };
        let deadline = Instant::now() + Duration::from_secs(5);
        while pids.iter().any(|&p| alive(p)) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!pids.iter().any(|&p| alive(p)), "{pids:?}");
    }
}
