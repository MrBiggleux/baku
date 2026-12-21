//! Boards of the Arduino ecosystem (ADR 0019, E-M1): arduino-cli downloaded on first use like a
//! language server (progress on `baku://boards`), the sketches of a workspace, the boards of
//! the installed cores, the ports (arduino-cli's detection, watched by one `board list --watch`
//! process for the whole app, merged with the serial ports of the machine), and the Verify /
//! Upload runs (`baku_core::arduino::runs`: their output on `baku://process` like a task's,
//! their result on `baku://boards`). The logic is `baku_core::arduino`'s.

use std::collections::HashSet;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use baku_core::arduino::cli::{
    self, Board, Cli, CompileOptions, Core, CoreAction, DetectedPort, Library, UploadOptions,
};
use baku_core::arduino::ports::{self, BoardPort};
use baku_core::arduino::runs::{RunKind, RunResult, Runs};
use baku_core::arduino::sketch::{self, Sketch, SketchDefaults};
use baku_core::process::lifetime::Supervised;
use baku_core::process::Processes;
use baku_core::tools::InstallProgress;
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::lsp::LanguageServers;

/// Events of the boards (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://boards";

/// Marker written once the package indexes were downloaded after an installation.
const INDEX_MARKER: &str = ".index-updated";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum BoardsEvent {
    /// arduino-cli being downloaded for a tab (`progress`: `None` at the start).
    #[serde(rename_all = "camelCase")]
    Download {
        tab_id: String,
        progress: Option<InstallProgress>,
    },
    /// The ports changed (a board plugged or unplugged): the whole list.
    Ports { ports: Vec<BoardPort> },
    /// The watch process ended (arduino-cli missing, crashed): the UI lists on demand.
    #[serde(rename_all = "camelCase")]
    WatchStopped { error: Option<String> },
    /// A Verify or Upload ended, with its structured result.
    RunResult { result: RunResult },
}

/// What the UI needs to know about arduino-cli.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArduinoStatus {
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Baku keeps its own data folder (cores, libraries) instead of the standard Arduino15.
    pub private_data: bool,
    /// Where the cores and libraries go.
    pub data_dir: String,
}

/// The watch process and the tabs that asked for it.
struct Watch {
    process: Arc<Mutex<Supervised>>,
    tabs: HashSet<String>,
    /// Ports arduino-cli reported, kept up to date by its events.
    detected: Arc<Mutex<Vec<DetectedPort>>>,
}

/// Boards state (Tauri).
#[derive(Default)]
pub struct Boards {
    runs: OnceLock<Runs>,
    watch: Mutex<Option<Watch>>,
    /// Setting "private data folder" (decision E3), given by the UI.
    private_data: Mutex<bool>,
    /// Setting "additional board manager URLs", given by the UI.
    additional_urls: Mutex<Vec<String>>,
    /// Cancellation flags of the installations, by tab.
    installs: Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>,
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(internal)?
}

impl Boards {
    fn runs(&self, app: &AppHandle) -> &Runs {
        self.runs.get_or_init(|| {
            let output = app.clone();
            let results = app.clone();
            Runs::new(
                move |event| {
                    let _ = output.emit(crate::process::EVENT, event);
                },
                move |result| {
                    let _ = results.emit(EVENT, BoardsEvent::RunResult { result });
                },
            )
        })
    }

    /// Stops the runs and the watch (Baku exits).
    pub fn stop_all(&self) {
        if let Some(runs) = self.runs.get() {
            runs.stop_all();
        }
        if let Some(watch) = self.watch.lock().unwrap_or_else(|e| e.into_inner()).take() {
            watch
                .process
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .kill();
        }
    }
}

/// `<app data>/arduino`: Baku's own data folder and configuration file (decision E3, when
/// the setting asks for it).
pub(crate) fn private_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
        .join("arduino")
}

/// The standard Arduino15 folder of the machine (what arduino-cli uses without a
/// configuration file).
fn standard_data_dir() -> PathBuf {
    let env = |name: &str| {
        std::env::var_os(name)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    if cfg!(windows) {
        env("LOCALAPPDATA")
            .map(|d| d.join("Arduino15"))
            .unwrap_or_else(|| PathBuf::from("Arduino15"))
    } else if cfg!(target_os = "macos") {
        env("HOME")
            .map(|d| d.join("Library/Arduino15"))
            .unwrap_or_else(|| PathBuf::from("Arduino15"))
    } else {
        env("HOME")
            .map(|d| d.join(".arduino15"))
            .unwrap_or_else(|| PathBuf::from(".arduino15"))
    }
}

/// arduino-cli as Baku runs it: the downloaded executable, and Baku's own configuration file
/// (written if needed) when the data folder is private.
pub(crate) fn cli_of(app: &AppHandle, boards: &Boards) -> Result<Cli, Error> {
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(baku_core::arduino::TOOL)?;
    let program = lsp
        .store(app)
        .installed(&spec)
        .ok_or_else(|| Error::new(ErrorCode::ArduinoCliMissing))?;
    let mut cli = Cli::new(program);
    cli.additional_urls = boards
        .additional_urls
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if *boards
        .private_data
        .lock()
        .unwrap_or_else(|e| e.into_inner())
    {
        let dir = private_dir(app);
        std::fs::create_dir_all(&dir)?;
        let config = dir.join("arduino-cli.yaml");
        let yaml = format!(
            "directories:\n  data: {}\n  downloads: {}\n  user: {}\n",
            yaml_path(&dir.join("data")),
            yaml_path(&dir.join("downloads")),
            yaml_path(&dir.join("user")),
        );
        if std::fs::read_to_string(&config).ok().as_deref() != Some(&yaml) {
            std::fs::write(&config, yaml)?;
        }
        cli.config_file = Some(config);
    }
    Ok(cli)
}

fn yaml_path(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "''"))
}

fn status_of(app: &AppHandle, boards: &Boards) -> ArduinoStatus {
    let private = *boards
        .private_data
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let data_dir = if private {
        private_dir(app).join("data")
    } else {
        standard_data_dir()
    };
    let version = cli_of(app, boards).ok().and_then(|cli| cli.version().ok());
    ArduinoStatus {
        installed: version.is_some(),
        version,
        private_data: private,
        data_dir: data_dir.to_string_lossy().into_owned(),
    }
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// The settings "private data folder" (decision E3) and "additional board manager URLs", at
/// start-up and when they change.
#[tauri::command]
pub fn arduino_configure(
    boards: State<'_, Boards>,
    private_data: bool,
    additional_urls: Vec<String>,
) {
    *boards
        .private_data
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = private_data;
    *boards
        .additional_urls
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = additional_urls
        .into_iter()
        .map(|u| u.trim().to_owned())
        .filter(|u| !u.is_empty())
        .collect();
}

/// Whether arduino-cli is installed, its version, the data folder.
#[tauri::command]
pub async fn arduino_status(app: AppHandle) -> Result<ArduinoStatus, Error> {
    blocking(move || Ok(status_of(&app, &app.state::<Boards>()))).await
}

/// Downloads arduino-cli (progress to `tab_id` on `baku://boards`), then the package indexes
/// once; returns the status.
#[tauri::command]
pub async fn arduino_install(app: AppHandle, tab_id: String) -> Result<ArduinoStatus, Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        let cancel = Arc::new(AtomicBool::new(false));
        boards
            .installs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(tab_id.clone(), cancel.clone());
        let result = install(&app, &tab_id, &cancel);
        boards
            .installs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&tab_id);
        result?;
        Ok(status_of(&app, &boards))
    })
    .await
}

fn install(app: &AppHandle, tab_id: &str, cancel: &AtomicBool) -> Result<(), Error> {
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(baku_core::arduino::TOOL)?;
    let store = lsp.store(app);
    let emit = |progress: Option<InstallProgress>| {
        let _ = app.emit(
            EVENT,
            BoardsEvent::Download {
                tab_id: tab_id.to_owned(),
                progress,
            },
        );
    };
    if store.installed(&spec).is_none() {
        emit(None);
        // At most one event every 150 ms, and the phase changes.
        let mut last: Option<(Instant, InstallProgress)> = None;
        let result = store.ensure(
            &spec,
            &mut |progress| {
                let due = last.as_ref().is_none_or(|(t, p)| {
                    t.elapsed().as_millis() >= 150 || p.phase != progress.phase
                });
                if due {
                    emit(Some(progress.clone()));
                    last = Some((Instant::now(), progress));
                }
            },
            cancel,
        );
        emit(Some(InstallProgress {
            phase: baku_core::tools::InstallPhase::Unpack,
            received: 1,
            total: 1,
        }));
        result?;
    }
    // The package indexes, once: `board listall` and `core install` need them.
    let marker = store.dir(&spec).join(INDEX_MARKER);
    if !marker.is_file() {
        let boards = app.state::<Boards>();
        cli_of(app, &boards)?.update_index()?;
        let _ = std::fs::write(&marker, "");
    }
    Ok(())
}

/// Cancels the installation started for a tab.
#[tauri::command]
pub fn arduino_cancel_install(boards: State<'_, Boards>, tab_id: String) {
    if let Some(cancel) = boards
        .installs
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&tab_id)
    {
        cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// Downloads the package indexes again (the Boards manager's refresh).
#[tauri::command]
pub async fn arduino_update_index(app: AppHandle) -> Result<(), Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.update_index()).await
}

/// Sketches of a root (the workspace, an attached folder).
#[tauri::command]
pub async fn arduino_sketches(root: String) -> Result<Vec<Sketch>, Error> {
    blocking(move || sketch::discover(Path::new(&root))).await
}

/// Writes the `default_*` keys of a sketch's `sketch.yaml` (board, port, protocol chosen).
#[tauri::command]
pub async fn arduino_set_defaults(
    sketch_dir: String,
    defaults: SketchDefaults,
) -> Result<(), Error> {
    blocking(move || sketch::write_defaults(Path::new(&sketch_dir), &defaults)).await
}

/// Boards of the installed cores.
#[tauri::command]
pub async fn arduino_boards(app: AppHandle) -> Result<Vec<Board>, Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.boards()).await
}

/// Installed cores.
#[tauri::command]
pub async fn arduino_cores(app: AppHandle) -> Result<Vec<Core>, Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.cores()).await
}

/// Ports of the machine with the boards detected on them (arduino-cli, when installed, and
/// the serial ports of the OS).
#[tauri::command]
pub async fn arduino_ports(app: AppHandle) -> Result<Vec<BoardPort>, Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        // The watch, when it runs, already knows the ports: no second discovery.
        let watched = boards
            .watch
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .map(|w| w.detected.lock().unwrap_or_else(|e| e.into_inner()).clone());
        let detected = match watched {
            Some(list) => list,
            None => cli_of(&app, &boards)
                .and_then(|cli| cli.detected_ports())
                .unwrap_or_default(),
        };
        Ok(ports::merge(&detected, &ports::serial_ports()))
    })
    .await
}

/// Every core of the package indexes (`core search`), installed ones first.
#[tauri::command]
pub async fn arduino_core_search(app: AppHandle) -> Result<Vec<Core>, Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.cores_available()).await
}

/// Installs, upgrades or removes a core (`arduino:avr`) as a task of the tab (output in the
/// Output panel); returns the process id.
#[tauri::command]
pub async fn arduino_core_run(
    app: AppHandle,
    tab_id: String,
    action: CoreAction,
    core: String,
    cwd: String,
) -> Result<String, Error> {
    blocking(move || {
        let cli = cli_of(&app, &app.state::<Boards>())?;
        let spec = cli.core_command_spec(Path::new(&cwd), action, &core);
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
}

/// Installed libraries, with a board also those of its core (`lib list --all --fqbn`).
#[tauri::command]
pub async fn arduino_libraries(
    app: AppHandle,
    fqbn: Option<String>,
) -> Result<Vec<Library>, Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.libraries(fqbn.as_deref())).await
}

/// Libraries of the index matching a query (`lib search`), with their installed copies.
#[tauri::command]
pub async fn arduino_library_search(app: AppHandle, query: String) -> Result<Vec<Library>, Error> {
    blocking(move || cli_of(&app, &app.state::<Boards>())?.library_search(&query)).await
}

/// Installs (a version, else the latest), upgrades or removes a library as a task of the tab;
/// returns the process id.
#[tauri::command]
pub async fn arduino_library_run(
    app: AppHandle,
    tab_id: String,
    action: CoreAction,
    name: String,
    version: Option<String>,
    cwd: String,
) -> Result<String, Error> {
    blocking(move || {
        let cli = cli_of(&app, &app.state::<Boards>())?;
        let spec = cli.library_command_spec(Path::new(&cwd), action, &name, version.as_deref());
        app.state::<Processes>().start(&tab_id, spec)
    })
    .await
}

/// The `arduino-cli debug` command of a sketch for a board (GDB over OpenOCD), typed by the UI in
/// an integrated terminal: the fallback of a board probe-rs cannot debug (E-M4b).
#[tauri::command]
pub async fn arduino_debug_command(
    app: AppHandle,
    sketch_dir: String,
    fqbn: String,
) -> Result<baku_core::process::ProcessSpec, Error> {
    blocking(move || {
        let cli = cli_of(&app, &app.state::<Boards>())?;
        Ok(cli.debug_command_spec(Path::new(&sketch_dir), &fqbn))
    })
    .await
}

/// Copies an example sketch into a folder (the workspace) as a new sketch; returns its folder.
#[tauri::command]
pub async fn arduino_example_copy(source: String, dest_root: String) -> Result<String, Error> {
    blocking(move || {
        sketch::copy_example(Path::new(&source), Path::new(&dest_root))
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
}

/// Follows the ports for a tab: one `board list --watch` process for the whole app, started
/// by the first tab, stopped by the last (`arduino_unwatch`); each change sends the whole
/// list on `baku://boards`.
#[tauri::command]
pub async fn arduino_watch(app: AppHandle, tab_id: String) -> Result<(), Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        let mut watch = boards.watch.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(current) = watch.as_mut() {
            let alive = current
                .process
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .is_running();
            if alive {
                current.tabs.insert(tab_id);
                return Ok(());
            }
        }
        let cli = cli_of(&app, &boards)?;
        let mut command = cli.watch_command();
        baku_core::process::new_process_group(&mut command);
        let mut process = Supervised::spawn(command).map_err(|e| {
            Error::new(ErrorCode::Io)
                .subject("arduino-cli board list --watch")
                .detail(e)
        })?;
        let stdout = process.child().stdout.take();
        let process = Arc::new(Mutex::new(process));
        let detected: Arc<Mutex<Vec<DetectedPort>>> = Arc::default();
        *watch = Some(Watch {
            process: process.clone(),
            tabs: HashSet::from([tab_id]),
            detected: detected.clone(),
        });
        drop(watch);
        let emitter = app.clone();
        std::thread::Builder::new()
            .name("arduino-watch".into())
            .spawn(move || {
                let mut buffer = String::new();
                let mut error: Option<String> = None;
                if let Some(stdout) = stdout {
                    let mut reader = BufReader::new(stdout);
                    let mut line = String::new();
                    loop {
                        line.clear();
                        match reader.read_line(&mut line) {
                            Ok(0) | Err(_) => break,
                            Ok(_) => {}
                        }
                        buffer.push_str(&line);
                        for object in cli::split_json_objects(&mut buffer) {
                            let Ok(event) = serde_json::from_str::<cli::WatchEvent>(&object) else {
                                continue;
                            };
                            if !event.error.is_empty() {
                                error = Some(event.error.clone());
                            }
                            let Some(port) = event.port else { continue };
                            {
                                let mut list = detected.lock().unwrap_or_else(|e| e.into_inner());
                                list.retain(|p| p.port.address != port.address);
                                if event.event_type != "remove" {
                                    list.push(DetectedPort {
                                        matching_boards: event.matching_boards,
                                        port,
                                    });
                                }
                            }
                            let ports = {
                                let list = detected.lock().unwrap_or_else(|e| e.into_inner());
                                ports::merge(&list, &ports::serial_ports())
                            };
                            let _ = emitter.emit(EVENT, BoardsEvent::Ports { ports });
                        }
                    }
                }
                // Ended by itself, or killed by `arduino_unwatch`.
                let killed = !process
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .is_running();
                let boards = emitter.state::<Boards>();
                let mut watch = boards.watch.lock().unwrap_or_else(|e| e.into_inner());
                let stopped_by_us = watch.is_none();
                if watch
                    .as_ref()
                    .is_some_and(|w| Arc::ptr_eq(&w.process, &process))
                {
                    *watch = None;
                }
                drop(watch);
                if !stopped_by_us || !killed {
                    let _ = emitter.emit(EVENT, BoardsEvent::WatchStopped { error });
                }
            })
            .map_err(internal)?;
        Ok(())
    })
    .await
}

/// A tab no longer follows the ports; the watch process ends with the last one.
#[tauri::command]
pub async fn arduino_unwatch(app: AppHandle, tab_id: String) -> Result<(), Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        let mut watch = boards.watch.lock().unwrap_or_else(|e| e.into_inner());
        let Some(current) = watch.as_mut() else {
            return Ok(());
        };
        current.tabs.remove(&tab_id);
        if current.tabs.is_empty() {
            if let Some(ended) = watch.take() {
                ended
                    .process
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .stop(Duration::from_millis(500));
            }
        }
        Ok(())
    })
    .await
}

/// Verify: compiles a sketch for a tab; returns the run id (output on `baku://process`,
/// result on `baku://boards`).
#[tauri::command]
pub async fn arduino_compile(
    app: AppHandle,
    tab_id: String,
    sketch_dir: String,
    options: CompileOptions,
    first_line: String,
) -> Result<String, Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        let cli = cli_of(&app, &boards)?;
        let dir = Path::new(&sketch_dir);
        let command = cli.compile_command(dir, &options);
        boards
            .runs(&app)
            .start(&tab_id, RunKind::Compile, command, dir, first_line)
    })
    .await
}

/// Upload: sends the compiled sketch to the board on `options.port`; returns the run id.
#[tauri::command]
pub async fn arduino_upload(
    app: AppHandle,
    tab_id: String,
    sketch_dir: String,
    options: UploadOptions,
    first_line: String,
) -> Result<String, Error> {
    blocking(move || {
        let boards = app.state::<Boards>();
        let cli = cli_of(&app, &boards)?;
        let dir = Path::new(&sketch_dir);
        let command = cli.upload_command(dir, &options);
        boards
            .runs(&app)
            .start(&tab_id, RunKind::Upload, command, dir, first_line)
    })
    .await
}

/// Stops a Verify / Upload run; its exit event follows.
#[tauri::command]
pub fn arduino_run_stop(app: AppHandle, id: String) {
    app.state::<Boards>().runs(&app).stop(&id);
}

/// Stops the runs of a closed main tab, and its share of the watch.
#[tauri::command]
pub async fn arduino_stop_tab(app: AppHandle, tab_id: String) -> Result<(), Error> {
    app.state::<Boards>().runs(&app).stop_owner(&tab_id);
    arduino_unwatch(app, tab_id).await
}
