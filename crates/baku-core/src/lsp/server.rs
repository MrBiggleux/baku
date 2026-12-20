//! A running language server: process, `initialize` handshake, documents, diagnostics.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::{
    add_paths, normalise_answer, normalise_workspace_edit, path_to_uri, relative_path, uri_to_path,
    EventSink, LoadProblem, LspEvent,
};
use super::{ServerState, TextChange};
use crate::dotnet::quiet;
use crate::dotnet::rpc::{Handler, Incoming, RpcClient, RpcError, REQUEST_CANCELLED};
use crate::process::lifetime::Supervised;
use crate::{Error, ErrorCode};

/// Lines of stderr kept for error reports.
const STDERR_LINES: usize = 40;
/// Roslyn needs a few seconds when cold (JIT, MEF composition).
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(90);
/// Quiet time after the last change before diagnostics are pulled.
const PULL_DELAY: Duration = Duration::from_millis(300);
/// LSP: the document changed while the request ran.
const CONTENT_MODIFIED: i64 = -32801;
/// `shutdown` answered, then the end of the process after `exit`: each waited this long at most
/// before the process tree is killed.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(2);
/// LSP: the server is not ready for the request.
const SERVER_CANCELLED: i64 = -32802;

/// Answers a `workspace/configuration` item (`csharp|completion.…` for Roslyn).
pub type Configuration = Arc<dyn Fn(&str) -> Value + Send + Sync>;

/// Answers the server's own requests that the generic handler does not know (the JSON server's
/// `vscode/content`, issue #72); `None`: unsupported. Runs on the reader thread: it must return
/// at once, and can use the [`Notifier`] later (another thread) to tell the server what changed.
pub type RequestHook =
    Arc<dyn Fn(&str, &Value, &Notifier) -> Option<Result<Value, (i64, String)>> + Send + Sync>;

/// Sends notifications to a running server from outside a request.
#[derive(Clone, Default)]
pub struct Notifier(Arc<OnceLock<Weak<RpcClient>>>);

impl Notifier {
    /// `false` when the server is gone.
    pub fn notify(&self, method: &str, params: Value) -> bool {
        self.0
            .get()
            .and_then(Weak::upgrade)
            .is_some_and(|client| client.notify(method, params).is_ok())
    }
}

/// How to start and drive a server.
pub struct ServerConfig {
    /// Language of the server (`csharp`, `typescript`).
    pub language: String,
    /// Key of the server in its tab, the `language` of its events: the language, or
    /// `<language>@<folder id>` for the server of an attached folder (`typescript@ui`). Set by
    /// the manager.
    pub key: String,
    /// LSP `languageId` of a document, from its path (`typescriptreact` for `.tsx`).
    pub language_id: fn(&str) -> &'static str,
    /// Name shown in the status bar and the errors (`Roslyn`).
    pub name: String,
    pub program: PathBuf,
    pub args: Vec<String>,
    /// Working directory of the process (the workspace root).
    pub cwd: PathBuf,
    pub env: Vec<(String, PathBuf)>,
    /// Workspace root: `rootUri`, and base of the relative paths given to the UI.
    pub root: PathBuf,
    pub initialization_options: Value,
    pub configuration: Configuration,
    /// Notifications sent right after `initialized` (Roslyn: `solution/open`).
    pub after_initialized: Vec<(String, Value)>,
    /// Notification meaning "projects loaded" (Roslyn:
    /// `workspace/projectInitializationComplete`); `None`: ready after `initialized`.
    pub ready_notification: Option<String>,
    /// Request sent about a document, and awaited, before its first completion (opt-in; Roslyn:
    /// `textDocument/diagnostic`, see `roslyn.rs`). Asked again after `open` and after each
    /// ready notification.
    pub completion_warm_up: Option<String>,
    /// The server's own requests answered by its language (`None`: the generic ones only).
    pub requests: Option<RequestHook>,
    /// What the server can be asked (`None`: everything): arduino-language-server stops on a
    /// method it does not implement, or on a request clangd sends back for a capability.
    pub limits: Option<Limits>,
}

/// Requests and client capabilities a server supports (see [`ServerConfig::limits`]).
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Methods sent to the server; any other request is answered `null` by Baku.
    pub methods: &'static [&'static str],
    /// Client capabilities left out of `initialize`, as JSON pointers
    /// (`/workspace/semanticTokens`).
    pub without_capabilities: &'static [&'static str],
}

impl Limits {
    pub fn allows(&self, method: &str) -> bool {
        self.methods.contains(&method)
    }

    /// The client capabilities without the left-out ones.
    pub fn capabilities(&self, mut capabilities: Value) -> Value {
        for pointer in self.without_capabilities {
            let Some((parent, key)) = pointer.rsplit_once('/') else {
                continue;
            };
            if let Some(Value::Object(map)) = capabilities.pointer_mut(parent) {
                map.remove(key);
            }
        }
        capabilities
    }
}

/// Open documents: URI → version last sent to the server.
#[derive(Default)]
struct Documents {
    versions: Mutex<HashMap<String, i32>>,
    synced: Condvar,
}

enum Pull {
    Document(String),
    All,
    Stop,
}

pub struct LanguageServer {
    pub config: Arc<ServerConfig>,
    pub tab_id: String,
    child: Mutex<Supervised>,
    client: Arc<RpcClient>,
    stderr: Arc<Mutex<VecDeque<String>>>,
    /// `capabilities` of the `initialize` answer.
    pub capabilities: Value,
    documents: Arc<Documents>,
    pull: Mutex<Option<mpsc::Sender<Pull>>>,
    ready: Arc<Mutex<bool>>,
    /// Documents (URIs) warmed up for completion (`ServerConfig::completion_warm_up`).
    warmed: Arc<Mutex<HashSet<String>>>,
    /// What the server asks the client to do while a `workspace/executeCommand` runs
    /// (`Some`), given to the UI with its answer.
    command_effects: Effects,
    stopping: AtomicBool,
    sink: EventSink,
}

/// Requests of the server during a command (code actions, issue #50): `workspace/applyEdit`
/// (accepted, applied by the UI once the command answers; refused outside a command), and
/// typescript-language-server's `_typescript.rename` after an extraction (the UI then renames
/// the new symbol, as VS Code does).
#[derive(Default)]
struct CommandEffects {
    edits: Vec<Value>,
    rename: Option<Value>,
}

type Effects = Arc<Mutex<Option<CommandEffects>>>;

/// What Baku can do with the answers (LSP 3.17 client capabilities).
fn client_capabilities() -> Value {
    let token_types = [
        "namespace",
        "type",
        "class",
        "enum",
        "interface",
        "struct",
        "typeParameter",
        "parameter",
        "variable",
        "property",
        "enumMember",
        "event",
        "function",
        "method",
        "macro",
        "keyword",
        "modifier",
        "comment",
        "string",
        "number",
        "regexp",
        "operator",
        "decorator",
    ];
    let token_modifiers = [
        "declaration",
        "definition",
        "readonly",
        "static",
        "deprecated",
        "abstract",
        "async",
        "modification",
        "documentation",
        "defaultLibrary",
    ];
    json!({
        "general": { "positionEncodings": ["utf-16"] },
        "workspace": {
            "configuration": true,
            "workspaceFolders": true,
            // Edits of a command run by `workspace/executeCommand` (code actions, issue #50):
            // collected while it runs and given to the UI with its answer (`CommandEffects`).
            "applyEdit": true,
            "executeCommand": {},
            // Rename (issue #41): edits per document, shown in a preview before Baku applies them.
            "workspaceEdit": { "documentChanges": true },
            // Go to symbol in workspace (issue #41).
            "symbol": { "symbolKind": { "valueSet": (1..=26).collect::<Vec<_>>() } },
            "diagnostics": { "refreshSupport": true },
            "semanticTokens": { "refreshSupport": true },
            "inlayHint": { "refreshSupport": true },
            "codeLens": { "refreshSupport": true },
        },
        "window": { "workDoneProgress": true },
        "textDocument": {
            "synchronization": { "didSave": true },
            "completion": {
                "contextSupport": true,
                "completionItem": {
                    "snippetSupport": true,
                    "commitCharactersSupport": true,
                    "documentationFormat": ["markdown", "plaintext"],
                    "deprecatedSupport": true,
                    "tagSupport": { "valueSet": [1] },
                    "insertReplaceSupport": true,
                    "labelDetailsSupport": true,
                    "resolveSupport": {
                        "properties": ["documentation", "detail", "additionalTextEdits"],
                    },
                },
                "completionItemKind": { "valueSet": (1..=25).collect::<Vec<_>>() },
            },
            "hover": { "contentFormat": ["markdown", "plaintext"] },
            "signatureHelp": {
                "contextSupport": true,
                "signatureInformation": {
                    "documentationFormat": ["markdown", "plaintext"],
                    "parameterInformation": { "labelOffsetSupport": true },
                    "activeParameterSupport": true,
                },
            },
            "definition": { "linkSupport": true },
            "implementation": { "linkSupport": true },
            "typeDefinition": { "linkSupport": true },
            "references": {},
            // Class and usage diagrams (issue #54); typescript-language-server offers its call
            // hierarchy only to a client that declares it.
            "typeHierarchy": {},
            "callHierarchy": {},
            "rename": { "prepareSupport": true },
            // Code actions (issue #50): literals with lazy edits (`codeAction/resolve`), and
            // formatting of the document or of a range.
            "codeAction": {
                "codeActionLiteralSupport": {
                    "codeActionKind": { "valueSet": [
                        "", "quickfix", "refactor", "refactor.extract", "refactor.inline",
                        "refactor.rewrite", "refactor.move", "source", "source.organizeImports",
                        "source.fixAll",
                    ] },
                },
                "isPreferredSupport": true,
                "disabledSupport": true,
                "dataSupport": true,
                "resolveSupport": { "properties": ["edit"] },
            },
            "formatting": {},
            "rangeFormatting": {},
            // Parameter names and inferred types in the code (the editor's setting).
            "inlayHint": {},
            // "N references" above types and members (editor/lsp.ts).
            "codeLens": {},
            "documentSymbol": {
                "hierarchicalDocumentSymbolSupport": true,
                "symbolKind": { "valueSet": (1..=26).collect::<Vec<_>>() },
            },
            "publishDiagnostics": {
                "relatedInformation": true,
                "tagSupport": { "valueSet": [1, 2] },
                "versionSupport": true,
            },
            "diagnostic": { "dynamicRegistration": false, "relatedDocumentSupport": false },
            "semanticTokens": {
                "requests": { "range": false, "full": { "delta": true } },
                "tokenTypes": token_types,
                "tokenModifiers": token_modifiers,
                "formats": ["relative"],
                "overlappingTokenSupport": false,
                "multilineTokenSupport": false,
            },
        },
    })
}

/// Text of a `$/progress` token (a string or a number).
fn token_text(token: &Value) -> String {
    match token {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

impl LanguageServer {
    /// Starts the process and runs the handshake (`initialize`, `initialized`, then the
    /// notifications of the configuration). Emits `starting`, then `loading` or `ready`.
    pub fn start(
        config: ServerConfig,
        tab_id: &str,
        sink: EventSink,
        restarted: bool,
    ) -> Result<Arc<Self>, Error> {
        let config = Arc::new(config);
        let failed = |detail: &dyn std::fmt::Display| {
            Error::new(ErrorCode::LspFailed)
                .subject(&config.name)
                .detail(detail)
        };
        let mut command = Command::new(&config.program);
        quiet(&mut command)
            .args(&config.args)
            .current_dir(&config.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (name, value) in &config.env {
            command.env(name, value);
        }
        let mut child = Supervised::spawn(command).map_err(|e| failed(&e))?;
        let pipes = child.child();
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (pipes.stdin.take(), pipes.stdout.take(), pipes.stderr.take())
        else {
            return Err(failed(&"pipes unavailable"));
        };
        let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let lines = tail.clone();
        let name = config.name.clone();
        let _ = std::thread::Builder::new()
            .name(format!("lsp-{}-stderr", config.language))
            .spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    log::debug!("{name}: {line}");
                    if let Ok(mut lines) = lines.lock() {
                        if lines.len() == STDERR_LINES {
                            lines.pop_front();
                        }
                        lines.push_back(line);
                    }
                }
            });

        let documents: Arc<Documents> = Arc::default();
        let ready = Arc::new(Mutex::new(false));
        let warmed: Arc<Mutex<HashSet<String>>> = Arc::default();
        let command_effects: Effects = Arc::default();
        let (pull_sender, pull_receiver) = mpsc::channel();
        let notifier = Notifier::default();
        let handler = Self::handler(
            config.clone(),
            tab_id.to_owned(),
            sink.clone(),
            ready.clone(),
            warmed.clone(),
            pull_sender.clone(),
            command_effects.clone(),
            notifier.clone(),
        );
        let client = Arc::new(RpcClient::with_handler(
            Box::new(stdin),
            Box::new(stdout),
            &format!("lsp-{}", config.language),
            Some(handler),
        ));
        let _ = notifier.0.set(Arc::downgrade(&client));
        let mut server = Self {
            config: config.clone(),
            tab_id: tab_id.to_owned(),
            child: Mutex::new(child),
            client,
            stderr: tail,
            capabilities: Value::Null,
            documents,
            pull: Mutex::new(None),
            ready,
            warmed,
            command_effects,
            stopping: AtomicBool::new(false),
            sink,
        };
        server.emit_state(ServerState::Starting, restarted);

        let root_uri = path_to_uri(&config.root);
        let folder = config
            .root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let params = json!({
            "processId": std::process::id(),
            "clientInfo": { "name": "Baku", "version": crate::VERSION },
            "locale": "en",
            "rootUri": root_uri,
            "rootPath": config.root,
            "workspaceFolders": [{ "uri": root_uri, "name": folder }],
            "capabilities": match &config.limits {
                Some(limits) => limits.capabilities(client_capabilities()),
                None => client_capabilities(),
            },
            "initializationOptions": config.initialization_options,
            "trace": "off",
        });
        let answer = server
            .client
            .request("initialize", params, INITIALIZE_TIMEOUT)
            .map_err(|e| server.error("initialize", e));
        let answer = match answer {
            Ok(answer) => answer,
            Err(e) => {
                server.kill();
                return Err(e);
            }
        };
        server.capabilities = answer.get("capabilities").cloned().unwrap_or(Value::Null);
        let notify = |method: &str, params: Value| {
            server
                .client
                .notify(method, params)
                .map_err(|e| server.error(method, e))
        };
        if let Err(e) = notify("initialized", json!({})).and_then(|()| {
            config
                .after_initialized
                .iter()
                .try_for_each(|(method, params)| notify(method, params.clone()))
        }) {
            server.kill();
            return Err(e);
        }

        // Pulled diagnostics (LSP 3.17), if the server offers them.
        if server.capabilities.get("diagnosticProvider").is_some() {
            *server.pull.lock().unwrap_or_else(|e| e.into_inner()) = Some(pull_sender);
        }
        let server = Arc::new(server);
        if server
            .capabilities
            .get("diagnosticProvider")
            .is_some_and(|p| !p.is_null())
        {
            let weak = Arc::downgrade(&server);
            let _ = std::thread::Builder::new()
                .name(format!("lsp-{}-diagnostics", config.language))
                .spawn(move || pull_loop(weak, pull_receiver));
        }
        {
            // Under the lock: the ready notification may arrive meanwhile, and its event must
            // come after this one.
            let mut ready = server.ready.lock().unwrap_or_else(|e| e.into_inner());
            if config.ready_notification.is_none() {
                *ready = true;
            }
            let state = if *ready {
                ServerState::Ready
            } else {
                ServerState::Loading
            };
            server.emit_state(state, restarted);
        }
        Ok(server)
    }

    /// Notifications and requests of the server (reader thread: never blocks).
    #[allow(clippy::too_many_arguments)]
    fn handler(
        config: Arc<ServerConfig>,
        tab_id: String,
        sink: EventSink,
        ready: Arc<Mutex<bool>>,
        warmed: Arc<Mutex<HashSet<String>>>,
        pull: mpsc::Sender<Pull>,
        command_effects: Effects,
        notifier: Notifier,
    ) -> Handler {
        let titles: Mutex<HashMap<String, String>> = Mutex::default();
        // Load problems logged since the latest `ready_notification`.
        let problems: Mutex<Vec<LoadProblem>> = Mutex::default();
        let language = config.key.clone();
        Arc::new(move |incoming| match incoming {
            Incoming::Request { method, params } => match method.as_str() {
                "workspace/configuration" => {
                    let items = params.get("items").and_then(Value::as_array);
                    let answers: Vec<Value> = items
                        .map(|items| {
                            items
                                .iter()
                                .map(|item| {
                                    let section = item
                                        .get("section")
                                        .and_then(Value::as_str)
                                        .unwrap_or_default();
                                    (config.configuration)(section)
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    Some(Ok(Value::Array(answers)))
                }
                "workspace/diagnostic/refresh" => {
                    let _ = pull.send(Pull::All);
                    Some(Ok(Value::Null))
                }
                "workspace/semanticTokens/refresh" => {
                    sink(LspEvent::Refresh {
                        tab_id: tab_id.clone(),
                        language: language.clone(),
                        what: "semantic-tokens".into(),
                    });
                    Some(Ok(Value::Null))
                }
                "workspace/inlayHint/refresh" => {
                    sink(LspEvent::Refresh {
                        tab_id: tab_id.clone(),
                        language: language.clone(),
                        what: "inlay-hints".into(),
                    });
                    Some(Ok(Value::Null))
                }
                "workspace/codeLens/refresh" => {
                    sink(LspEvent::Refresh {
                        tab_id: tab_id.clone(),
                        language: language.clone(),
                        what: "code-lenses".into(),
                    });
                    Some(Ok(Value::Null))
                }
                "window/workDoneProgress/create"
                | "client/registerCapability"
                | "client/unregisterCapability"
                | "window/showMessageRequest" => Some(Ok(Value::Null)),
                "workspace/applyEdit" | "_typescript.rename" => {
                    let mut effects = command_effects.lock().unwrap_or_else(|e| e.into_inner());
                    let Some(effects) = effects.as_mut() else {
                        return Some(Ok(
                            json!({ "applied": false, "failureReason": "no command running" }),
                        ));
                    };
                    let mut value = if method == "workspace/applyEdit" {
                        params.get("edit").cloned().unwrap_or(Value::Null)
                    } else {
                        params
                    };
                    normalise_workspace_edit(&mut value);
                    add_paths(&mut value, &config.root);
                    Some(Ok(if method == "workspace/applyEdit" {
                        effects.edits.push(value);
                        json!({ "applied": true })
                    } else {
                        effects.rename = Some(value);
                        Value::Null
                    }))
                }
                _ => {
                    let answer = config
                        .requests
                        .as_ref()
                        .and_then(|hook| hook(&method, &params, &notifier));
                    if answer.is_none() {
                        log::debug!("{}: unsupported request {method}", config.name);
                    }
                    answer
                }
            },
            Incoming::Notification { method, params } => {
                match method.as_str() {
                    "$/progress" => {
                        let token = token_text(params.get("token").unwrap_or(&Value::Null));
                        let value = params.get("value").cloned().unwrap_or(Value::Null);
                        let kind = value.get("kind").and_then(Value::as_str).unwrap_or("");
                        let mut titles = titles.lock().unwrap_or_else(|e| e.into_inner());
                        let title = match kind {
                            "begin" => {
                                let title = value
                                    .get("title")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_owned();
                                titles.insert(token.clone(), title.clone());
                                title
                            }
                            "end" => titles.remove(&token).unwrap_or_default(),
                            _ => titles.get(&token).cloned().unwrap_or_default(),
                        };
                        sink(LspEvent::Progress {
                            tab_id: tab_id.clone(),
                            language: language.clone(),
                            token,
                            title,
                            message: value
                                .get("message")
                                .and_then(Value::as_str)
                                .map(str::to_owned),
                            percentage: value
                                .get("percentage")
                                .and_then(Value::as_u64)
                                .map(|p| p.min(100) as u32),
                            done: kind == "end",
                        });
                    }
                    "textDocument/publishDiagnostics" => {
                        let path = params
                            .get("uri")
                            .and_then(Value::as_str)
                            .and_then(uri_to_path);
                        if let Some(path) = path {
                            sink(LspEvent::Diagnostics {
                                tab_id: tab_id.clone(),
                                language: language.clone(),
                                path: relative_path(&config.root, &path),
                                diagnostics: params
                                    .get("diagnostics")
                                    .cloned()
                                    .unwrap_or(json!([])),
                            });
                        }
                    }
                    // typescript-language-server: the TypeScript it uses (workspace or Baku's).
                    "$/typescriptVersion" => log::info!(
                        "{} ({tab_id}, {language}): TypeScript {} ({})",
                        config.name,
                        params.get("version").and_then(Value::as_str).unwrap_or("?"),
                        params.get("source").and_then(Value::as_str).unwrap_or("?"),
                    ),
                    "window/logMessage" | "window/showMessage" => {
                        let message = params.get("message").and_then(Value::as_str);
                        if let Some((project, error, text)) =
                            message.and_then(super::roslyn::load_problem)
                        {
                            let problem = LoadProblem {
                                project: relative_path(&config.root, &project),
                                error,
                                message: text,
                            };
                            let mut problems = problems.lock().unwrap_or_else(|e| e.into_inner());
                            if !problems.contains(&problem) {
                                problems.push(problem);
                            }
                        }
                        match params.get("type").and_then(Value::as_u64) {
                            Some(1) => log::warn!("{}: {}", config.name, message.unwrap_or("")),
                            Some(2) => log::info!("{}: {}", config.name, message.unwrap_or("")),
                            _ => log::debug!("{}: {}", config.name, message.unwrap_or("")),
                        }
                    }
                    _ if Some(&method) == config.ready_notification.as_ref() => {
                        // New compilations: the documents are warmed up again.
                        warmed.lock().unwrap_or_else(|e| e.into_inner()).clear();
                        let mut ready = ready.lock().unwrap_or_else(|e| e.into_inner());
                        if !std::mem::replace(&mut *ready, true) {
                            sink(LspEvent::State {
                                tab_id: tab_id.clone(),
                                language: language.clone(),
                                state: ServerState::Ready,
                                server: config.name.clone(),
                                error: None,
                                restarted: false,
                                download: None,
                            });
                        }
                        let found = std::mem::take(
                            &mut *problems.lock().unwrap_or_else(|e| e.into_inner()),
                        );
                        sink(LspEvent::LoadProblems {
                            tab_id: tab_id.clone(),
                            language: language.clone(),
                            problems: found,
                        });
                        // Diagnostics of the documents opened while loading are now meaningful.
                        let _ = pull.send(Pull::All);
                    }
                    _ => {}
                }
                None
            }
        })
    }

    fn emit_state(&self, state: ServerState, restarted: bool) {
        (self.sink)(LspEvent::State {
            tab_id: self.tab_id.clone(),
            language: self.config.key.clone(),
            state,
            server: self.config.name.clone(),
            error: None,
            restarted,
            download: None,
        });
    }

    pub fn is_ready(&self) -> bool {
        *self.ready.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The process runs and the connection is open.
    pub fn is_running(&self) -> bool {
        !self.client.is_closed()
            && self
                .child
                .lock()
                .map(|mut c| c.is_running())
                .unwrap_or(false)
    }

    /// `stop` was called: an exit is expected, not a crash.
    pub fn is_stopping(&self) -> bool {
        self.stopping.load(Ordering::SeqCst)
    }

    /// Last lines the server wrote on stderr.
    pub fn stderr_tail(&self) -> String {
        self.stderr
            .lock()
            .map(|l| l.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_default()
    }

    fn error(&self, method: &str, error: RpcError) -> Error {
        match error {
            RpcError::Timeout => Error::new(ErrorCode::Timeout).subject(&self.config.name),
            RpcError::Cancelled => Error::new(ErrorCode::Cancelled).subject(method.to_owned()),
            RpcError::Remote { code, .. }
                if code == REQUEST_CANCELLED
                    || code == CONTENT_MODIFIED
                    || code == SERVER_CANCELLED =>
            {
                Error::new(ErrorCode::Cancelled).subject(method.to_owned())
            }
            RpcError::Remote { message, .. } => Error::new(ErrorCode::LspFailed)
                .subject(&self.config.name)
                .detail(format!("{method}: {message}")),
            RpcError::Closed | RpcError::Io(_) => {
                std::thread::sleep(Duration::from_millis(50));
                let tail = self.stderr_tail();
                Error::new(ErrorCode::LspFailed)
                    .subject(&self.config.name)
                    .detail(if tail.is_empty() {
                        error.to_string()
                    } else {
                        tail
                    })
            }
        }
    }

    pub fn uri(&self, path: &str) -> String {
        let path = Path::new(path);
        if path.is_absolute() {
            path_to_uri(path)
        } else {
            path_to_uri(&self.config.root.join(path))
        }
    }

    fn schedule_pull(&self, uri: &str) {
        if let Some(pull) = self.pull.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            let _ = pull.send(Pull::Document(uri.to_owned()));
        }
    }

    /// `textDocument/didOpen` (again: `didClose` first, the text may have changed).
    pub fn open(&self, path: &str, version: i32, text: &str) -> Result<(), Error> {
        let uri = self.uri(path);
        let mut versions = self
            .documents
            .versions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if versions.remove(&uri).is_some() {
            let _ = self.client.notify(
                "textDocument/didClose",
                json!({ "textDocument": { "uri": uri } }),
            );
        }
        self.client
            .notify(
                "textDocument/didOpen",
                json!({ "textDocument": {
                    "uri": uri,
                    "languageId": (self.config.language_id)(path),
                    "version": version,
                    "text": text,
                } }),
            )
            .map_err(|e| self.error("textDocument/didOpen", e))?;
        versions.insert(uri.clone(), version);
        drop(versions);
        self.warmed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&uri);
        self.documents.synced.notify_all();
        self.schedule_pull(&uri);
        Ok(())
    }

    /// `textDocument/didChange`, incremental; ignored for a document that is not open.
    pub fn change(&self, path: &str, version: i32, changes: &[TextChange]) -> Result<(), Error> {
        let uri = self.uri(path);
        let mut versions = self
            .documents
            .versions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let Some(current) = versions.get_mut(&uri) else {
            return Ok(());
        };
        let content: Vec<Value> = changes.iter().map(TextChange::to_lsp).collect();
        self.client
            .notify(
                "textDocument/didChange",
                json!({
                    "textDocument": { "uri": uri, "version": version },
                    "contentChanges": content,
                }),
            )
            .map_err(|e| self.error("textDocument/didChange", e))?;
        *current = version;
        drop(versions);
        self.documents.synced.notify_all();
        self.schedule_pull(&uri);
        Ok(())
    }

    /// `textDocument/didSave`.
    pub fn saved(&self, path: &str) -> Result<(), Error> {
        let uri = self.uri(path);
        if !self.is_open(&uri) {
            return Ok(());
        }
        self.client
            .notify(
                "textDocument/didSave",
                json!({ "textDocument": { "uri": uri } }),
            )
            .map_err(|e| self.error("textDocument/didSave", e))
    }

    /// A notification outside of a document (`workspace/didChangeConfiguration`).
    pub fn notify(&self, method: &str, params: Value) -> Result<(), Error> {
        self.client
            .notify(method, params)
            .map_err(|e| self.error(method, e))
    }

    /// `textDocument/didClose`.
    pub fn close(&self, path: &str) -> Result<(), Error> {
        let uri = self.uri(path);
        let open = self
            .documents
            .versions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&uri)
            .is_some();
        if !open {
            return Ok(());
        }
        self.client
            .notify(
                "textDocument/didClose",
                json!({ "textDocument": { "uri": uri } }),
            )
            .map_err(|e| self.error("textDocument/didClose", e))
    }

    fn is_open(&self, uri: &str) -> bool {
        self.documents
            .versions
            .lock()
            .map(|v| v.contains_key(uri))
            .unwrap_or(false)
    }

    /// Open documents (URIs).
    fn open_documents(&self) -> Vec<String> {
        self.documents
            .versions
            .lock()
            .map(|v| v.keys().cloned().collect())
            .unwrap_or_default()
    }

    /// Waits (a little) until the server has received `version` of a document: the UI sends
    /// changes and requests through separate calls, which may overtake each other.
    fn wait_for(&self, uri: &str, version: i32) {
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut versions = self
            .documents
            .versions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        loop {
            match versions.get(uri) {
                Some(&v) if v < version => {}
                _ => return,
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            versions = match self.documents.synced.wait_timeout(versions, left) {
                Ok((guard, _)) => guard,
                Err(e) => e.into_inner().0,
            };
        }
    }

    /// Request about a document (`path`, at `version`): `textDocument` is added to the
    /// parameters of `textDocument/…` methods, `path` next to every URI of the answer.
    pub fn request(
        &self,
        path: Option<&str>,
        version: Option<i32>,
        method: &str,
        mut params: Value,
        cancel: &AtomicBool,
        timeout: Duration,
    ) -> Result<Value, Error> {
        if self
            .config
            .limits
            .is_some_and(|limits| !limits.allows(method))
        {
            return Ok(Value::Null);
        }
        if let Some(path) = path {
            let uri = self.uri(path);
            if let Some(version) = version {
                self.wait_for(&uri, version);
            }
            if method.starts_with("textDocument/") {
                if let Value::Object(map) = &mut params {
                    map.insert("textDocument".into(), json!({ "uri": uri }));
                }
            }
            if method == "textDocument/completion" {
                self.warm_up(&uri, cancel, timeout)?;
            }
        }
        let command = method == "workspace/executeCommand";
        if command {
            *self
                .command_effects
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(CommandEffects::default());
        }
        let answer = self
            .client
            .request_with(method, params, timeout, Some(cancel))
            .map_err(|e| self.error(method, e));
        let effects = command
            .then(|| {
                self.command_effects
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .take()
            })
            .flatten();
        let mut result = answer?;
        normalise_answer(method, &mut result);
        add_paths(&mut result, &self.config.root);
        // A command's answer, with what it asked for (paths already added).
        Ok(match effects {
            Some(CommandEffects { edits, rename }) => {
                json!({ "result": result, "edits": edits, "rename": rename })
            }
            None => result,
        })
    }

    /// Sends the warm-up request of the configuration before the first completion of a
    /// document (`completion_warm_up`), and waits for its answer. Only a cancellation stops the
    /// completion: any other failure leaves the server to answer as it can.
    fn warm_up(&self, uri: &str, cancel: &AtomicBool, timeout: Duration) -> Result<(), Error> {
        let Some(method) = &self.config.completion_warm_up else {
            return Ok(());
        };
        if self
            .warmed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(uri)
        {
            return Ok(());
        }
        let params = json!({ "textDocument": { "uri": uri } });
        match self
            .client
            .request_with(method, params, timeout, Some(cancel))
        {
            Err(RpcError::Cancelled) => {
                return Err(Error::new(ErrorCode::Cancelled).subject(method.clone()))
            }
            Err(e) => log::debug!("{}: warm-up {method} failed: {e}", self.config.name),
            Ok(_) => {}
        }
        self.warmed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(uri.to_owned());
        Ok(())
    }

    /// Diagnostics of documents, pulled (`textDocument/diagnostic`).
    fn pull_diagnostics(&self, uris: &[String], result_ids: &mut HashMap<String, String>) {
        for uri in uris {
            if !self.is_open(uri) || self.is_stopping() {
                continue;
            }
            let mut params = json!({ "textDocument": { "uri": uri } });
            if let Some(previous) = result_ids.get(uri) {
                params["previousResultId"] = json!(previous);
            }
            let cancel = AtomicBool::new(false);
            let answer = self.client.request_with(
                "textDocument/diagnostic",
                params,
                Duration::from_secs(60),
                Some(&cancel),
            );
            let Ok(answer) = answer else { continue };
            if let Some(id) = answer.get("resultId").and_then(Value::as_str) {
                result_ids.insert(uri.clone(), id.to_owned());
            }
            if answer.get("kind").and_then(Value::as_str) != Some("full") {
                continue;
            }
            let Some(path) = uri_to_path(uri) else {
                continue;
            };
            (self.sink)(LspEvent::Diagnostics {
                tab_id: self.tab_id.clone(),
                language: self.config.key.clone(),
                path: relative_path(&self.config.root, &path),
                diagnostics: answer.get("items").cloned().unwrap_or(json!([])),
            });
        }
    }

    /// Asks the server to stop (`shutdown`, `exit`: [`SHUTDOWN_TIMEOUT`] each), then kills its
    /// process tree: what it started (tsserver under typescript-language-server) ends with it.
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        if let Some(pull) = self.pull.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = pull.send(Pull::Stop);
        }
        if !self.client.is_closed() {
            let _ = self
                .client
                .request("shutdown", Value::Null, SHUTDOWN_TIMEOUT);
            let _ = self.client.notify("exit", Value::Null);
        }
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        child.wait_exit(SHUTDOWN_TIMEOUT);
        child.kill();
    }

    fn kill(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        self.child.lock().unwrap_or_else(|e| e.into_inner()).kill();
    }
}

/// Pulls the diagnostics of the changed documents once the typing pauses, and of every
/// document when the server asks for it or has loaded the projects. Ends with the server.
fn pull_loop(server: std::sync::Weak<LanguageServer>, receiver: mpsc::Receiver<Pull>) {
    let mut pending: HashSet<String> = HashSet::new();
    let mut all = false;
    let mut result_ids = HashMap::new();
    loop {
        let message = if pending.is_empty() && !all {
            receiver.recv().map_err(|_| ())
        } else {
            match receiver.recv_timeout(PULL_DELAY) {
                Ok(message) => Ok(message),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    let Some(server) = server.upgrade() else {
                        return;
                    };
                    // Before the projects are loaded, a document is a "miscellaneous file":
                    // its errors (missing references) would be wrong.
                    if server.is_ready() {
                        let uris: Vec<String> = if all {
                            result_ids.clear();
                            server.open_documents()
                        } else {
                            pending.iter().cloned().collect()
                        };
                        pending.clear();
                        all = false;
                        server.pull_diagnostics(&uris, &mut result_ids);
                    }
                    continue;
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => Err(()),
            }
        };
        match message {
            Ok(Pull::Document(uri)) => {
                pending.insert(uri);
            }
            Ok(Pull::All) => all = true,
            Ok(Pull::Stop) | Err(()) => return,
        }
    }
}
