//! The language servers of all main tabs (ADR 0009): one per tab and server key, started on
//! the first document of that language, restarted after a crash (with a growing delay, at
//! most five times in three minutes), stopped when the tab closes. The key is the language
//! (`csharp`), or `<language>@<folder id>` for a server rooted in an attached folder
//! (`typescript@ui`, issue #27): the starter of the language prepares both.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use serde_json::Value;

use super::server::{LanguageServer, ServerConfig};
use super::{EventSink, LspEvent, ServerState, TextChange};
use crate::{Error, ErrorCode};

/// Crashes tolerated in `CRASH_WINDOW` before giving up.
const MAX_CRASHES: usize = 5;
const CRASH_WINDOW: Duration = Duration::from_secs(180);
/// How often a server is checked for an unexpected exit.
const WATCH_INTERVAL: Duration = Duration::from_millis(500);
/// Default timeout of a request.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// What a starter needs to prepare a server.
pub struct StartRequest {
    pub tab_id: String,
    /// Key of the server (`typescript`, `typescript@ui`): see [`ServerConfig::key`].
    pub language: String,
    /// Workspace root (folder).
    pub root: PathBuf,
    /// What the tab opened: a folder, a `.sln` / `.slnx` or a project file.
    pub workspace: PathBuf,
    /// Set to cancel a download in progress.
    pub cancel: Arc<AtomicBool>,
}

/// Prepares the configuration of a language's server (finds the runtime, downloads the
/// server on first use, emitting `downloading` states through the sink).
pub type Starter =
    Arc<dyn Fn(&StartRequest, &EventSink) -> Result<ServerConfig, Error> + Send + Sync>;

type Key = (String, String);

/// Language of a server key: `typescript@ui` → `typescript` (the server of an attached
/// folder), `csharp` → `csharp`.
pub fn base_language(key: &str) -> &str {
    key.split_once('@').map_or(key, |(language, _)| language)
}

#[derive(Default)]
struct Slot {
    server: Option<Arc<LanguageServer>>,
    root: PathBuf,
    workspace: PathBuf,
    crashes: Vec<Instant>,
    /// Last start failure: not retried for every document (`restart` clears it).
    failure: Option<Error>,
    /// The tab was closed: nothing starts any more.
    closed: bool,
}

struct Inner {
    starters: HashMap<String, Starter>,
    sink: EventSink,
    slots: Mutex<HashMap<Key, Arc<Mutex<Slot>>>>,
    /// Cancellation of the start in progress of each slot (download).
    cancels: Mutex<HashMap<Key, Arc<AtomicBool>>>,
}

/// Servers of all tabs. Every method blocks (start, requests): call them off the UI thread.
#[derive(Clone)]
pub struct LspManager {
    inner: Arc<Inner>,
}

impl LspManager {
    pub fn new(starters: HashMap<String, Starter>, sink: EventSink) -> Self {
        Self {
            inner: Arc::new(Inner {
                starters,
                sink,
                slots: Mutex::default(),
                cancels: Mutex::default(),
            }),
        }
    }

    /// Languages with a server (or server keys of such a language).
    pub fn supports(&self, language: &str) -> bool {
        self.inner.starters.contains_key(base_language(language))
    }

    fn slot(&self, tab_id: &str, language: &str) -> Arc<Mutex<Slot>> {
        self.inner
            .slots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry((tab_id.to_owned(), language.to_owned()))
            .or_default()
            .clone()
    }

    fn existing(&self, tab_id: &str, language: &str) -> Option<Arc<LanguageServer>> {
        let slot = self
            .inner
            .slots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&(tab_id.to_owned(), language.to_owned()))?
            .clone();
        let slot = slot.lock().unwrap_or_else(|e| e.into_inner());
        slot.server.clone().filter(|s| s.is_running())
    }

    fn emit_state(&self, tab_id: &str, language: &str, state: ServerState, error: Option<Error>) {
        (self.inner.sink)(LspEvent::State {
            tab_id: tab_id.to_owned(),
            language: language.to_owned(),
            state,
            server: String::new(),
            error,
            restarted: false,
            download: None,
        });
    }

    /// Server of a tab and language, started if needed (with `root` and `workspace`: a tab
    /// that shows another workspace gets a new server).
    pub fn server(
        &self,
        tab_id: &str,
        language: &str,
        root: &Path,
        workspace: &Path,
    ) -> Result<Arc<LanguageServer>, Error> {
        let starter = self
            .inner
            .starters
            .get(base_language(language))
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(language))?
            .clone();
        let slot = self.slot(tab_id, language);
        let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
        if slot.closed {
            return Err(Error::new(ErrorCode::Cancelled).subject(language));
        }
        let same = slot.root == root && slot.workspace == workspace;
        if let Some(server) = slot.server.as_ref() {
            if same && server.is_running() {
                return Ok(server.clone());
            }
            if same && !server.is_stopping() {
                // Crashed: the watcher restarts it; until then, nothing to do.
                return Err(Error::new(ErrorCode::LspFailed)
                    .subject(&server.config.name)
                    .detail(server.stderr_tail()));
            }
            server.stop();
            slot.server = None;
        }
        if same {
            if let Some(failure) = &slot.failure {
                return Err(failure.clone());
            }
        } else {
            slot.crashes.clear();
            slot.failure = None;
        }
        slot.root = root.to_owned();
        slot.workspace = workspace.to_owned();
        self.retire_other_workspaces(tab_id, language, workspace);
        self.start(&mut slot, tab_id, language, &starter, false)
    }

    /// Stops the servers of a tab that belong to another workspace than `workspace` (the tab
    /// opened another one: the servers of its attached folders are not needed any more).
    fn retire_other_workspaces(&self, tab_id: &str, language: &str, workspace: &Path) {
        let slots: Vec<_> = {
            let mut slots = self.inner.slots.lock().unwrap_or_else(|e| e.into_inner());
            let keys: Vec<Key> = slots
                .iter()
                .filter(|((tab, key), slot)| {
                    tab == tab_id
                        && key != language
                        // Locked: being started or stopped, by this tab's previous workspace
                        // or this one; left alone.
                        && slot
                            .try_lock()
                            .is_ok_and(|s| !s.workspace.as_os_str().is_empty() && s.workspace != workspace)
                })
                .map(|(key, _)| key.clone())
                .collect();
            keys.into_iter().filter_map(|k| slots.remove(&k)).collect()
        };
        if !slots.is_empty() {
            std::thread::spawn(move || Self::stop_slots(slots));
        }
    }

    /// Starts the server of a slot (locked by the caller).
    fn start(
        &self,
        slot: &mut Slot,
        tab_id: &str,
        language: &str,
        starter: &Starter,
        restarted: bool,
    ) -> Result<Arc<LanguageServer>, Error> {
        let cancel = Arc::new(AtomicBool::new(false));
        self.inner
            .cancels
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert((tab_id.to_owned(), language.to_owned()), cancel.clone());
        let request = StartRequest {
            tab_id: tab_id.to_owned(),
            language: language.to_owned(),
            root: slot.root.clone(),
            workspace: slot.workspace.clone(),
            cancel,
        };
        let started = starter(&request, &self.inner.sink).and_then(|mut config| {
            config.key = language.to_owned();
            LanguageServer::start(config, tab_id, self.inner.sink.clone(), restarted)
        });
        match started {
            Ok(server) => {
                log::info!(
                    "{} started for {tab_id} in {}",
                    server.config.name,
                    slot.root.display()
                );
                slot.failure = None;
                slot.server = Some(server.clone());
                self.watch(tab_id, language, &server);
                Ok(server)
            }
            Err(error) => {
                log::warn!("{language} server of {tab_id} failed to start: {error}");
                // A cancelled download is retried on the next document.
                if error.code != ErrorCode::Cancelled {
                    slot.failure = Some(error.clone());
                }
                self.emit_state(tab_id, language, ServerState::Failed, Some(error.clone()));
                Err(error)
            }
        }
    }

    /// Watches a server for an unexpected exit, and restarts it after a delay.
    fn watch(&self, tab_id: &str, language: &str, server: &Arc<LanguageServer>) {
        let weak_manager: Weak<Inner> = Arc::downgrade(&self.inner);
        let weak_server = Arc::downgrade(server);
        let (tab_id, language) = (tab_id.to_owned(), language.to_owned());
        let _ = std::thread::Builder::new()
            .name(format!("lsp-{language}-watch"))
            .spawn(move || loop {
                std::thread::sleep(WATCH_INTERVAL);
                let Some(server) = weak_server.upgrade() else {
                    return;
                };
                if server.is_stopping() {
                    return;
                }
                if server.is_running() {
                    continue;
                }
                let Some(inner) = weak_manager.upgrade() else {
                    return;
                };
                LspManager { inner }.crashed(&tab_id, &language, &server);
                return;
            });
    }

    fn crashed(&self, tab_id: &str, language: &str, server: &Arc<LanguageServer>) {
        let slot = self.slot(tab_id, language);
        let delay = {
            let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
            if !slot.server.as_ref().is_some_and(|s| Arc::ptr_eq(s, server)) || slot.closed {
                return;
            }
            let now = Instant::now();
            slot.crashes
                .retain(|t| now.duration_since(*t) < CRASH_WINDOW);
            slot.crashes.push(now);
            let tail = server.stderr_tail();
            log::warn!(
                "{} of {tab_id} exited unexpectedly: {tail}",
                server.config.name
            );
            if slot.crashes.len() >= MAX_CRASHES {
                let error = Error::new(ErrorCode::LspFailed)
                    .subject(&server.config.name)
                    .detail(if tail.is_empty() {
                        "crashed".into()
                    } else {
                        tail
                    });
                slot.failure = Some(error.clone());
                slot.server = None;
                self.emit_state(tab_id, language, ServerState::Failed, Some(error));
                return;
            }
            self.emit_state(tab_id, language, ServerState::Restarting, None);
            // 1 s, 2 s, 4 s, 8 s.
            Duration::from_secs(1 << (slot.crashes.len() - 1).min(4))
        };
        std::thread::sleep(delay);
        let Some(starter) = self.inner.starters.get(base_language(language)).cloned() else {
            return;
        };
        let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
        // Stopped or replaced meanwhile.
        if slot.closed || !slot.server.as_ref().is_some_and(|s| Arc::ptr_eq(s, server)) {
            return;
        }
        slot.server = None;
        let _ = self.start(&mut slot, tab_id, language, &starter, true);
    }

    /// Opens a document, starting the server if needed.
    #[allow(clippy::too_many_arguments)]
    pub fn open(
        &self,
        tab_id: &str,
        language: &str,
        root: &Path,
        workspace: &Path,
        path: &str,
        version: i32,
        text: &str,
    ) -> Result<(), Error> {
        self.server(tab_id, language, root, workspace)?
            .open(path, version, text)
    }

    /// Changes of an open document; nothing when its server is not running.
    pub fn change(
        &self,
        tab_id: &str,
        language: &str,
        path: &str,
        version: i32,
        changes: &[TextChange],
    ) -> Result<(), Error> {
        match self.existing(tab_id, language) {
            Some(server) => server.change(path, version, changes),
            None => Ok(()),
        }
    }

    pub fn saved(&self, tab_id: &str, language: &str, path: &str) -> Result<(), Error> {
        match self.existing(tab_id, language) {
            Some(server) => server.saved(path),
            None => Ok(()),
        }
    }

    pub fn close(&self, tab_id: &str, language: &str, path: &str) -> Result<(), Error> {
        match self.existing(tab_id, language) {
            Some(server) => server.close(path),
            None => Ok(()),
        }
    }

    /// A request to the running server of a tab and language; `null` when there is none
    /// (still starting, failed).
    #[allow(clippy::too_many_arguments)]
    pub fn request(
        &self,
        tab_id: &str,
        language: &str,
        path: Option<&str>,
        version: Option<i32>,
        method: &str,
        params: Value,
        cancel: &AtomicBool,
    ) -> Result<Value, Error> {
        match self.existing(tab_id, language) {
            Some(server) => server.request(path, version, method, params, cancel, REQUEST_TIMEOUT),
            None => Ok(Value::Null),
        }
    }

    /// Capabilities of the running server, `null` when there is none.
    pub fn capabilities(&self, tab_id: &str, language: &str) -> Value {
        self.existing(tab_id, language)
            .map(|s| s.capabilities.clone())
            .unwrap_or(Value::Null)
    }

    /// Sends a notification to the running servers of a language, in every tab (server keys
    /// `<language>@<folder>` included): `workspace/didChangeConfiguration` after a setting
    /// changed, the servers then ask for their configuration again.
    pub fn notify_all(&self, language: &str, method: &str, params: Value) {
        let keys: Vec<Key> = self
            .inner
            .slots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .keys()
            .filter(|(_, key)| base_language(key) == language)
            .cloned()
            .collect();
        for (tab_id, key) in keys {
            if let Some(server) = self.existing(&tab_id, &key) {
                if let Err(e) = server.notify(method, params.clone()) {
                    log::warn!("{method} to {key} of {tab_id}: {e}");
                }
            }
        }
    }

    /// Cancels the download that starts a server (the start holds the slot: the flag is
    /// kept apart).
    pub fn cancel_start(&self, tab_id: &str, language: &str) {
        let key = (tab_id.to_owned(), language.to_owned());
        if let Some(flag) = self
            .inner
            .cancels
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&key)
        {
            flag.store(true, Ordering::SeqCst);
        }
    }

    /// Stops the server of a tab and language and forgets its failure; the UI then opens its
    /// documents again (`restarted`).
    pub fn restart(&self, tab_id: &str, language: &str) {
        let slot = self.slot(tab_id, language);
        let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(server) = slot.server.take() {
            server.stop();
        }
        slot.failure = None;
        slot.crashes.clear();
        self.emit_state(tab_id, language, ServerState::Stopped, None);
    }

    /// Stops the servers of a tab (closed), in parallel.
    pub fn stop_tab(&self, tab_id: &str) {
        let slots: Vec<_> = {
            let mut slots = self.inner.slots.lock().unwrap_or_else(|e| e.into_inner());
            let keys: Vec<Key> = slots.keys().filter(|(t, _)| t == tab_id).cloned().collect();
            keys.into_iter().filter_map(|k| slots.remove(&k)).collect()
        };
        self.cancel_starts(|t| t == tab_id);
        Self::stop_slots(slots);
    }

    /// Stops every server (Baku exits).
    pub fn stop_all(&self) {
        let slots: Vec<_> = self
            .inner
            .slots
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .drain()
            .map(|(_, slot)| slot)
            .collect();
        self.cancel_starts(|_| true);
        Self::stop_slots(slots);
    }

    /// Cancels the downloads of the slots whose tab matches.
    fn cancel_starts(&self, tab: impl Fn(&str) -> bool) {
        let mut cancels = self.inner.cancels.lock().unwrap_or_else(|e| e.into_inner());
        cancels.retain(|(tab_id, _), flag| {
            if tab(tab_id) {
                flag.store(true, Ordering::SeqCst);
                false
            } else {
                true
            }
        });
    }

    fn stop_slots(slots: Vec<Arc<Mutex<Slot>>>) {
        let threads: Vec<_> = slots
            .into_iter()
            .map(|slot| {
                std::thread::spawn(move || {
                    // A start in progress (download cancelled) finishes first.
                    let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
                    slot.closed = true;
                    if let Some(server) = slot.server.take() {
                        server.stop();
                    }
                })
            })
            .collect();
        for thread in threads {
            let _ = thread.join();
        }
    }
}
