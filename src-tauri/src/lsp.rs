//! Language servers (issues #24–#27, #51): the manager of `baku_core::lsp` with the starters of
//! each language (C#, TypeScript / JavaScript, Angular), the tools downloaded on first use (`baku_core::tools`, manifest
//! `tools.json` compiled in), and the commands of the Monaco bridge (src/editor/lsp.ts).
//! Events go to the UI on `baku://lsp`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use baku_core::dotnet::{netfx, DotnetInstall};
use baku_core::lsp::schemas::SchemaStore;
use baku_core::lsp::{
    angular, arduino, native, roslyn, typescript, web, EventSink, LspEvent, LspManager,
    ServerState, StartRequest, Starter, TextChange,
};
use baku_core::node::NodeInstall;
use baku_core::tools::{InstallProgress, Manifest, ToolSpec, ToolStatus, ToolStore};
use baku_core::{Error, ErrorCode};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::dotnet_host::DotnetHosts;

/// Pinned tools (ADR 0003): versions, URLs and SHA-256 digests.
const MANIFEST: &str = include_str!("../tools.json");

/// Methods the UI may send (requests about documents, completion resolution, symbols of the
/// workspace, code actions resolved and their commands run, and the type and call hierarchies
/// of the diagrams, issue #54).
fn allowed(method: &str) -> bool {
    method.starts_with("textDocument/")
        || matches!(
            method,
            "completionItem/resolve"
                | "workspace/symbol"
                | "codeAction/resolve"
                | "codeAction/resolveFixAll"
                | "codeLens/resolve"
                | "workspace/executeCommand"
                | "typeHierarchy/supertypes"
                | "typeHierarchy/subtypes"
                | "callHierarchy/incomingCalls"
                | "callHierarchy/outgoingCalls"
        )
}

#[derive(Default)]
pub struct LanguageServers {
    manifest: OnceLock<Manifest>,
    store: OnceLock<ToolStore>,
    manager: OnceLock<LspManager>,
    /// Cancellation flags of the requests in flight, by id given by the UI.
    requests: Mutex<HashMap<u64, Arc<AtomicBool>>>,
    /// Node.js found for the Node servers (looked for again while there is none).
    node: Mutex<Option<NodeInstall>>,
    /// JSON schemas of the JSON server (SchemaStore, issue #72), cached in the app cache.
    schemas: OnceLock<Arc<SchemaStore>>,
    /// Options of the C# servers from the settings (decompiled sources, issue #78).
    roslyn: roslyn::Options,
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

impl LanguageServers {
    pub(crate) fn manifest(&self) -> &Manifest {
        self.manifest.get_or_init(|| {
            Manifest::parse(MANIFEST).unwrap_or_else(|e| {
                log::error!("invalid tools.json: {e}");
                Manifest { tools: Vec::new() }
            })
        })
    }

    /// `<app data>/tools`.
    pub(crate) fn store(&self, app: &AppHandle) -> &ToolStore {
        self.store.get_or_init(|| {
            let root = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
                .join("tools");
            ToolStore::new(root)
        })
    }

    fn manager(&self, app: &AppHandle) -> &LspManager {
        self.manager.get_or_init(|| {
            let emitter = app.clone();
            let sink: EventSink = Arc::new(move |event: LspEvent| {
                let _ = emitter.emit("baku://lsp", event);
            });
            let starters = HashMap::from([
                ("csharp".to_owned(), roslyn_starter(app.clone())),
                ("typescript".to_owned(), typescript_starter(app.clone())),
                ("angular".to_owned(), angular_starter(app.clone())),
                // Rust and C/C++ (ADR 0021): the machine's rust-analyzer and clangd.
                (native::RUST.to_owned(), rust_starter()),
                (native::CPP.to_owned(), clangd_starter()),
                // Arduino sketches (ADR 0019, E-M3): one server per sketch folder.
                (arduino::ARDUINO.to_owned(), arduino_starter(app.clone())),
            ]);
            // HTML, CSS and JSON (issue #72).
            let web = web::LANGUAGES
                .iter()
                .map(|language| (language.to_string(), web_starter(app.clone(), language)));
            LspManager::new(starters.into_iter().chain(web).collect(), sink)
        })
    }

    /// `<app cache>/schemas`, shared by the JSON servers of every tab.
    pub(crate) fn schemas(&self, app: &AppHandle) -> &Arc<SchemaStore> {
        self.schemas.get_or_init(|| {
            let dir = app
                .path()
                .app_cache_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
                .join("schemas");
            Arc::new(SchemaStore::new(dir))
        })
    }

    /// Stops every server (Baku exits).
    pub fn stop_all(&self) {
        if let Some(manager) = self.manager.get() {
            manager.stop_all();
        }
    }

    pub(crate) fn spec(&self, name: &str) -> Result<ToolSpec, Error> {
        self.manifest()
            .get(name)
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::ToolUnavailable).subject(name))
    }

    /// Node.js of the machine, `minimum` or newer (ADR 0007).
    pub(crate) fn node(&self, minimum: &str) -> Result<NodeInstall, Error> {
        let mut node = self.node.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(found) = node
            .as_ref()
            .filter(|n| baku_core::node::at_least(&n.version, minimum))
        {
            return Ok(found.clone());
        }
        let found = baku_core::node::locate(minimum)?;
        log::info!(
            "Node.js {} at {}",
            found.version,
            found.executable.display()
        );
        *node = Some(found.clone());
        Ok(found)
    }
}

/// Entry point of a tool, downloaded first if needed (progress in the status bar of the tab
/// that asked for it, cancellable).
fn ensure_tool(
    app: &AppHandle,
    spec: &ToolSpec,
    request: &StartRequest,
    sink: &EventSink,
) -> Result<PathBuf, Error> {
    let state = app.state::<LanguageServers>();
    let store = state.store(app);
    if let Some(entry) = store.installed(spec) {
        return Ok(entry);
    }
    let emit = |download: Option<InstallProgress>| {
        sink(LspEvent::State {
            tab_id: request.tab_id.clone(),
            language: request.language.clone(),
            state: ServerState::Downloading,
            server: spec.display_name.clone(),
            error: None,
            restarted: false,
            download,
        })
    };
    emit(None);
    // At most one event every 150 ms, and the phase changes.
    let mut last: Option<(Instant, InstallProgress)> = None;
    store.ensure(
        spec,
        &mut |progress| {
            let due = last
                .as_ref()
                .is_none_or(|(t, p)| t.elapsed().as_millis() >= 150 || p.phase != progress.phase);
            if due {
                emit(Some(progress.clone()));
                last = Some((Instant::now(), progress));
            }
        },
        &request.cancel,
    )
}

/// C#: a `dotnet` with an SDK and the runtime Roslyn LS needs, then Roslyn LS itself
/// (downloaded on first use, progress in the status bar).
fn roslyn_starter(app: AppHandle) -> Starter {
    Arc::new(move |request, sink| {
        // Restricted mode: the projects are loaded by design-time builds, which run their targets.
        baku_core::trust::require(&request.root)?;
        let state = app.state::<LanguageServers>();
        let spec = state.spec(roslyn::TOOL)?;
        let dotnet = app
            .state::<DotnetHosts>()
            .install()
            .filter(|i| !i.sdks.is_empty())
            .cloned()
            .ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        // Checked before the download: no 60 MB for a server that cannot run.
        if let Some(runtime) = &spec.dotnet_runtime {
            if !dotnet.runs(runtime) {
                return Err(Error::new(ErrorCode::DotnetRuntimeMissing)
                    .subject(runtime)
                    .detail(dotnet.runtimes().join(", ")));
            }
        }
        let entry = ensure_tool(&app, &spec, request, sink)?;
        let logs = app
            .path()
            .app_log_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
            .join("roslyn");
        let mut config = roslyn::config(
            &dotnet,
            &entry,
            &request.root,
            &request.workspace,
            &logs,
            &state.roslyn,
        );
        // .NET Framework projects: the reference assemblies (and Visual Studio's stand-ins)
        // for Roslyn's build hosts. Without them the projects still load, badly: say why.
        match netfx_language_service(&app, &dotnet, request, sink) {
            Ok(env) => config
                .env
                .extend(env.into_iter().map(|(k, v)| (k, PathBuf::from(v)))),
            Err(e) => log::warn!(
                "C# language server: .NET Framework support of {} unavailable: {e:?}",
                request.workspace.display()
            ),
        }
        Ok(config)
    })
}

/// Environment of Roslyn LS for the .NET Framework projects of a workspace
/// (`netfx::language_service`): empty without one; downloads what is missing first (the
/// server waits: its projects would load without `mscorlib`).
fn netfx_language_service(
    app: &AppHandle,
    dotnet: &DotnetInstall,
    request: &StartRequest,
    sink: &EventSink,
) -> Result<Vec<(String, String)>, Error> {
    let workspace: &Path = &request.workspace;
    let host = netfx::Host::detect(Some(dotnet));
    let Some(check) = netfx::plan(workspace, &host)? else {
        return Ok(Vec::new());
    };
    let cache = crate::process::netfx_cache(app)?;
    let options = netfx::CheckOptions {
        cache: &cache,
        configuration: None,
        host,
        env: netfx::ChainedEnvironment::current(),
    };
    // Roslyn LS uses Visual Studio's MSBuild for legacy projects when it finds it (Windows).
    let visual_studio = host.windows && netfx::msbuild::locate().is_some();
    let service = netfx::language_service(&dotnet.executable, &check, &options, visual_studio)?;
    if let Some(restore) = &service.restore {
        let started = Instant::now();
        // In the status bar: "C# · Restoring the .NET Framework packages…".
        sink(LspEvent::State {
            tab_id: request.tab_id.clone(),
            language: request.language.clone(),
            state: ServerState::Starting,
            server: "Roslyn".into(),
            error: None,
            restarted: false,
            download: None,
        });
        let progress = |done: bool| {
            sink(LspEvent::Progress {
                tab_id: request.tab_id.clone(),
                language: request.language.clone(),
                token: "baku-netfx-restore".into(),
                title: "Restoring the .NET Framework packages".into(),
                message: None,
                percentage: None,
                done,
            })
        };
        progress(false);
        let result = netfx::run_restore(restore);
        progress(true);
        match result {
            Ok(()) => log::info!(
                "C# language server: .NET Framework reference assemblies ready in {:?}",
                started.elapsed()
            ),
            Err(e) => log::warn!("C# language server: download of the .NET Framework reference assemblies failed: {e:?}"),
        }
    }
    Ok(service.env)
}

/// TypeScript / JavaScript: the system Node.js (checked before any download), then
/// `typescript-language-server`, and TypeScript itself unless the workspace has its own.
fn typescript_starter(app: AppHandle) -> Starter {
    Arc::new(move |request, sink| {
        let state = app.state::<LanguageServers>();
        let spec = state.spec(typescript::SERVER_TOOL)?;
        let node = state.node(spec.node_runtime.as_deref().unwrap_or("0"))?;
        let cli = ensure_tool(&app, &spec, request, sink)?;
        // The workspace's own TypeScript is code of the repository: Baku's in restricted mode.
        let own = baku_core::trust::is_trusted(&request.root)
            .then(|| typescript::workspace_tsserver(&request.root))
            .flatten();
        let tsserver = match own {
            Some(tsserver) => tsserver,
            None => ensure_tool(
                &app,
                &state.spec(typescript::TYPESCRIPT_TOOL)?,
                request,
                sink,
            )?,
        };
        Ok(typescript::config(
            &node.executable,
            &cli,
            &tsserver,
            &request.root,
        ))
    })
}

/// Rust: the toolchain's rust-analyzer (rustup component), with the Cargo workspaces it would
/// not find alone (`cargo metadata`, no build script run).
fn rust_starter() -> Starter {
    Arc::new(move |request, _sink| {
        // Restricted mode: rust-analyzer runs build scripts, macros and the toolchain the
        // repository names (`rust-toolchain.toml`, `.cargo/config.toml`).
        baku_core::trust::require(&request.root)?;
        let program = baku_core::native::rust_analyzer()?;
        let manifests: Vec<PathBuf> = baku_core::cargo::discover(&request.root)
            .unwrap_or_default()
            .iter()
            .map(|w| request.root.join(&w.manifest))
            .collect();
        let linked = native::linked_projects(&request.root, &manifests);
        Ok(native::rust_config(&program, &request.root, &linked, false))
    })
}

/// C and C++: the machine's clangd, with the newest `compile_commands.json` of the workspace's
/// build folders (or of its CMake projects' build folders).
fn clangd_starter() -> Starter {
    Arc::new(move |request, _sink| {
        // Restricted mode: `compile_commands.json` gives clangd its command lines.
        baku_core::trust::require(&request.root)?;
        let program = baku_core::native::clangd()?;
        let commands = baku_core::native::compile_commands_dir(&request.root).or_else(|| {
            baku_core::cmake::discover(&request.root)
                .unwrap_or_default()
                .iter()
                .find_map(|p| baku_core::native::compile_commands_dir(&request.root.join(&p.dir)))
        });
        Ok(native::clangd_config(
            &program,
            &request.root,
            commands.as_deref(),
        ))
    })
}

/// Arduino sketches (E-M3): arduino-cli installed first (the title bar offers it), the board
/// of the sketch (`default_fqbn` of its `sketch.yaml`, written when a board is chosen) with its
/// core installed, then arduino-language-server and Arduino's clangd (downloaded on first use).
/// The request's root is the sketch folder.
fn arduino_starter(app: AppHandle) -> Starter {
    Arc::new(move |request, sink| {
        // Restricted mode: arduino-cli compiles the sketch.
        baku_core::trust::require(&request.root)?;
        let state = app.state::<LanguageServers>();
        let cli = crate::arduino::cli_of(&app, &app.state::<crate::arduino::Boards>())?;
        let sketch = &request.root;
        let name = || {
            sketch
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default()
        };
        let fqbn = std::fs::read_to_string(sketch.join(baku_core::arduino::sketch::PROJECT_FILE))
            .ok()
            .and_then(|text| baku_core::arduino::sketch::parse_defaults(&text).fqbn)
            .ok_or_else(|| Error::new(ErrorCode::ArduinoBoardMissing).subject(name()))?;
        let platform = arduino::platform_of(&fqbn);
        let installed = cli
            .cores()?
            .iter()
            .any(|c| c.id == platform && c.installed_version.is_some());
        if !installed {
            return Err(Error::new(ErrorCode::ArduinoCoreMissing).subject(platform));
        }
        let server = ensure_tool(&app, &state.spec(arduino::SERVER_TOOL)?, request, sink)?;
        let clangd = ensure_tool(&app, &state.spec(arduino::CLANGD_TOOL)?, request, sink)?;
        let cli_config = cli.language_server_config(&crate::arduino::private_dir(&app))?;
        Ok(arduino::config(&arduino::Setup {
            server: &server,
            clangd: &clangd,
            cli: &cli.program,
            cli_config: &cli_config,
            fqbn: &fqbn,
            sketch,
        }))
    })
}

/// Angular: the system Node.js, then `@angular/language-server`, and the workspace's own
/// language service and TypeScript, or Baku's pinned pair (both downloaded on first use).
fn angular_starter(app: AppHandle) -> Starter {
    Arc::new(move |request, sink| {
        let state = app.state::<LanguageServers>();
        let spec = state.spec(angular::SERVER_TOOL)?;
        let node = state.node(spec.node_runtime.as_deref().unwrap_or("0"))?;
        let server = ensure_tool(&app, &spec, request, sink)?;
        let own = baku_core::trust::is_trusted(&request.root)
            .then(|| angular::Probes::workspace(&angular::project_dirs(&request.root)))
            .flatten();
        let probes = match own {
            Some(probes) => probes,
            None => {
                let service = state.spec(angular::SERVICE_TOOL)?;
                let service = ensure_tool(&app, &service, request, sink)?;
                let ts = state.spec(typescript::TYPESCRIPT_TOOL)?;
                angular::Probes::bundled(&service, &ensure_tool(&app, &ts, request, sink)?)
            }
        };
        Ok(angular::config(
            &node.executable,
            &server,
            &probes,
            &request.root,
        ))
    })
}

/// HTML, CSS and JSON (issue #72): the system Node.js, then `vscode-langservers-extracted`
/// and its npm packages (downloaded on first use); for JSON, the SchemaStore associations.
fn web_starter(app: AppHandle, language: &'static str) -> Starter {
    Arc::new(move |request, sink| {
        let state = app.state::<LanguageServers>();
        let spec = state.spec(web::TOOL)?;
        let node = state.node(spec.node_runtime.as_deref().unwrap_or("0"))?;
        ensure_tool(&app, &spec, request, sink)?;
        let entry = web::entry(&state.store(&app).dir(&spec), language);
        let node = &node.executable;
        Ok(match language {
            "html" => web::html_config(node, &entry, &request.root),
            "css" => web::css_config(node, &entry, &request.root),
            _ => {
                let schemas = state.schemas(&app).clone();
                let associations = schemas.associations();
                web::json_config(node, &entry, &request.root, schemas, associations)
            }
        })
    })
}

/// "Download JSON schemas" (Settings › Languages): the SchemaStore catalogue and the schemas
/// of the JSON documents; off, only the schemas already cached are used.
#[tauri::command]
pub fn lsp_schema_downloads(app: AppHandle, state: tauri::State<'_, LanguageServers>, on: bool) {
    state.schemas(&app).set_download(on);
}

/// "Go to definition into assemblies shows decompiled C#" (Settings › Languages, issue #78): the
/// running C# servers ask for their configuration again.
#[tauri::command]
pub fn lsp_decompiled_sources(app: AppHandle, state: tauri::State<'_, LanguageServers>, on: bool) {
    if state.roslyn.decompiled_sources() == on {
        return;
    }
    state.roslyn.set_decompiled_sources(on);
    let manager = state.manager(&app).clone();
    // Off the command thread: a notification may wait for a busy server's input.
    std::thread::spawn(move || {
        manager.notify_all(
            "csharp",
            "workspace/didChangeConfiguration",
            serde_json::json!({ "settings": null }),
        )
    });
}

/// Runs blocking work of the language servers off the async runtime.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(internal)?
}

/// Opens a document of a tab in the server of its language, started (and downloaded) if
/// needed: may take long the first time; the editor does not wait for it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn lsp_open(
    app: AppHandle,
    tab_id: String,
    language: String,
    root: String,
    workspace: String,
    path: String,
    version: i32,
    text: String,
) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.manager(&app).open(
            &tab_id,
            &language,
            &PathBuf::from(root),
            &PathBuf::from(workspace),
            &path,
            version,
            &text,
        )
    })
    .await
}

/// Incremental changes of an open document (batched per frame by the UI).
#[tauri::command]
pub async fn lsp_change(
    app: AppHandle,
    tab_id: String,
    language: String,
    path: String,
    version: i32,
    changes: Vec<TextChange>,
) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state
            .manager(&app)
            .change(&tab_id, &language, &path, version, &changes)
    })
    .await
}

#[tauri::command]
pub async fn lsp_saved(
    app: AppHandle,
    tab_id: String,
    language: String,
    path: String,
) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.manager(&app).saved(&tab_id, &language, &path)
    })
    .await
}

#[tauri::command]
pub async fn lsp_close(
    app: AppHandle,
    tab_id: String,
    language: String,
    path: String,
) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.manager(&app).close(&tab_id, &language, &path)
    })
    .await
}

/// A request to the server of a tab (`null` while it is not running); `request_id` lets the
/// UI cancel it (`lsp_cancel`).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn lsp_request(
    app: AppHandle,
    tab_id: String,
    language: String,
    path: Option<String>,
    version: Option<i32>,
    method: String,
    params: Value,
    request_id: u64,
) -> Result<Value, Error> {
    if !allowed(&method) {
        return Err(Error::new(ErrorCode::Internal).subject(method));
    }
    blocking(move || {
        let state = app.state::<LanguageServers>();
        let cancel = Arc::new(AtomicBool::new(false));
        state
            .requests
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(request_id, cancel.clone());
        let result = state.manager(&app).request(
            &tab_id,
            &language,
            path.as_deref(),
            version,
            &method,
            params,
            &cancel,
        );
        state
            .requests
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&request_id);
        result
    })
    .await
}

/// Cancels a request in flight (Monaco cancelled it: the user typed on).
#[tauri::command]
pub fn lsp_cancel(state: tauri::State<'_, LanguageServers>, request_id: u64) {
    if let Some(flag) = state
        .requests
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&request_id)
    {
        flag.store(true, Ordering::SeqCst);
    }
}

/// Capabilities of the running server (`null` when there is none): trigger characters,
/// semantic tokens legend.
#[tauri::command]
pub async fn lsp_capabilities(
    app: AppHandle,
    tab_id: String,
    language: String,
) -> Result<Value, Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        Ok(state.manager(&app).capabilities(&tab_id, &language))
    })
    .await
}

/// Stops the server of a tab and language and forgets its failure (the UI opens its
/// documents again, which starts it).
#[tauri::command]
pub async fn lsp_restart(app: AppHandle, tab_id: String, language: String) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.manager(&app).restart(&tab_id, &language);
        Ok(())
    })
    .await
}

/// Cancels the download that starts a server.
#[tauri::command]
pub fn lsp_cancel_start(
    app: AppHandle,
    state: tauri::State<'_, LanguageServers>,
    tab_id: String,
    language: String,
) {
    state.manager(&app).cancel_start(&tab_id, &language);
}

/// Stops the servers of a tab (closed).
#[tauri::command]
pub async fn lsp_stop(app: AppHandle, tab_id: String) -> Result<(), Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.manager(&app).stop_tab(&tab_id);
        Ok(())
    })
    .await
}

/// Tools of the manifest and whether they are installed.
#[tauri::command]
pub async fn tools_status(app: AppHandle) -> Result<Vec<ToolStatus>, Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        let store = state.store(&app);
        Ok(state
            .manifest()
            .tools
            .iter()
            .map(|t| store.status(t))
            .collect())
    })
    .await
}

/// Installs the tools of an offline bundle (`npm run tools:bundle`); returns their names.
#[tauri::command]
pub async fn tools_import(app: AppHandle, path: String) -> Result<Vec<String>, Error> {
    blocking(move || {
        let state = app.state::<LanguageServers>();
        state.store(&app).import_bundle(
            state.manifest(),
            &PathBuf::from(path),
            &mut |_, _| {},
            &AtomicBool::new(false),
        )
    })
    .await
}
