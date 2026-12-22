//! Plugins (ADR 0010, issue #53): Tauri commands of the plugin host. Two kinds:
//!
//! - **management**, called by Settings › Plugins only (list, install, enable, approve,
//!   settings, secrets typed by the user);
//! - **requests of a plugin**, made by the UI host on behalf of a plugin's worker (`call.id`
//!   is the plugin the host routes for; a worker cannot name another one). Each starts with
//!   `PluginRegistry::active` (enabled for that workspace, permissions approved), then checks
//!   the permission it needs (`baku_core::plugins::Permissions`): processes, network hosts,
//!   workspace read / write, keychain namespace, services.
//!
//! Network requests go through the kit's `bestiaire-net` (SSRF protection: public internet only,
//! except a host the user typed in a setting), without following redirects (each hop is a new
//! request, checked again). Secrets never reach the UI: they are put into headers and
//! environment variables here, and the device flow keeps its token in the keychain.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use baku_core::plugins::analysis::{self, Dismissal};
use baku_core::plugins::native::NativeSide;
use baku_core::plugins::net::{self, DeviceStart, DeviceState};
use baku_core::plugins::services::{ServiceContext, Services};

use crate::code_scanning::CodeScanningService;
use baku_core::plugins::{
    secret_key, workspace_contains, ActivePlugin, PluginInfo, PluginList, PluginRegistry,
};
use baku_core::process::{ProcessSpec, Processes};
use baku_core::{Error, ErrorCode};
use bestiaire_net::reqwest;
use bestiaire_net::{AppIdentity, ClientConfig};
use bestiaire_secrets::{KeyringStore, SecretStore};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{Emitter, Manager};

/// Event of the native sides' notifications (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://plugin";
/// Keychain service of Baku (shared with the connectors, issue #49).
const SERVICE: &str = "Baku";
const MAX_BODY: usize = 16 * 1024 * 1024;
const MAX_CACHE_READ: u64 = 64 * 1024 * 1024;
const NATIVE_TIMEOUT: Duration = Duration::from_secs(300);

/// Who asks: the plugin the UI host routes for, and the workspace of the request.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginCall {
    pub id: String,
    /// What the main tab opened (enablement per workspace).
    #[serde(default)]
    pub workspace: Option<String>,
    /// Root folder of that workspace (files, processes, cache).
    #[serde(default)]
    pub root: Option<String>,
}

struct DeviceFlow {
    plugin: String,
    token_url: String,
    client_id: String,
    device_code: String,
    secret: String,
    local_network: bool,
}

pub struct Plugins {
    registry: PluginRegistry,
    services: Services,
    secrets: Arc<dyn SecretStore>,
    /// Native sides, by plugin id and root.
    natives: Mutex<HashMap<String, Arc<NativeSide>>>,
    /// Processes started by each plugin (stopped with it).
    processes: Mutex<HashMap<String, Vec<String>>>,
    cancels: Mutex<HashMap<u64, Arc<AtomicBool>>>,
    flows: Mutex<HashMap<String, DeviceFlow>>,
    /// Configuration folder (settings of #49 moved to the built-in plugins once).
    config_dir: PathBuf,
    migration: std::sync::Once,
}

static NEXT_FLOW: AtomicU64 = AtomicU64::new(1);

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(internal)?
}

/// The plugin host's state, created in `setup` (built-in plugins from the app resources).
pub fn state(app: &tauri::AppHandle) -> Plugins {
    let path = app.path();
    let fallback = std::env::temp_dir().join("baku");
    let builtin = path.resource_dir().ok().map(|d| d.join("plugins"));
    let data = path.app_data_dir().unwrap_or_else(|_| fallback.clone());
    let config = path.app_config_dir().unwrap_or_else(|_| fallback.clone());
    let cache = path.app_cache_dir().unwrap_or(fallback);
    let secrets: Arc<dyn SecretStore> = Arc::new(KeyringStore::new(SERVICE));
    let mut services = Services::with_defaults();
    // Jira, Confluence, GitHub and webhooks of the built-in plugins (issue #56); the code
    // scanning alerts of the CodeQL plugin (issue #52) in the same `github` service, with the
    // account of the GitHub plugin (its `accounts` setting and keychain entries), read only
    // when a built-in plugin with the `github` service asks.
    let handle = app.clone();
    crate::connectors::register(
        &mut services,
        crate::connectors::client_config(),
        secrets.clone(),
        |github| {
            let service: Arc<dyn baku_core::plugins::services::PluginService> =
                Arc::new(CodeScanningService::new(Arc::new(move || {
                    let plugins = handle.try_state::<Plugins>()?;
                    let plugin = crate::connectors::github_plugin(&plugins.registry)?;
                    github.connector_for(&plugin).ok()
                })));
            Some(service)
        },
    );
    Plugins {
        registry: PluginRegistry::new(
            builtin,
            data.join("plugins"),
            config.join("plugins.json"),
            cache.join("plugins"),
            baku_core::VERSION,
        ),
        services,
        secrets,
        natives: Mutex::default(),
        processes: Mutex::default(),
        cancels: Mutex::default(),
        flows: Mutex::default(),
        config_dir: config,
        migration: std::sync::Once::new(),
    }
}

fn keychain(e: bestiaire_secrets::SecretError) -> Error {
    Error::new(ErrorCode::PermissionDenied)
        .subject("keychain")
        .detail(e)
}

fn net_error(e: bestiaire_net::Error) -> Error {
    use bestiaire_net::ErrorCode as Net;
    let subject = e.subject.clone().unwrap_or_default();
    let error = match e.code {
        Net::Timeout => Error::new(ErrorCode::Timeout),
        Net::Blocked | Net::InvalidUrl => {
            return Error::new(ErrorCode::PluginDenied)
                .subject(subject)
                .detail("network: local or invalid address")
        }
        _ => Error::new(ErrorCode::Network),
    };
    let error = error.subject(subject);
    match e.detail {
        Some(detail) => error.detail(detail),
        None => error,
    }
}

/// `a=b&c=d`, percent-encoded (`application/x-www-form-urlencoded`).
fn form(fields: &[(&str, &str)]) -> String {
    let encode = |text: &str| {
        let mut out = String::new();
        for byte in text.bytes() {
            if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
                out.push(byte as char);
            } else {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
        out
    };
    fields
        .iter()
        .map(|(k, v)| format!("{}={}", encode(k), encode(v)))
        .collect::<Vec<_>>()
        .join("&")
}

fn client(local_network: bool, timeout: Duration) -> Result<bestiaire_net::HttpClient, Error> {
    let mut config = ClientConfig::new(AppIdentity::new("Baku", baku_core::VERSION))
        .timeout(timeout)
        .max_redirects(0);
    if local_network {
        config = config.allow_local_network();
    }
    // No redirect is followed: the plugin gets the 3xx answer and asks again, checked again.
    config
        .build_with(|builder| builder.redirect(reqwest::redirect::Policy::none()))
        .map_err(net_error)
}

impl Plugins {
    fn active(&self, call: &PluginCall) -> Result<ActivePlugin, Error> {
        self.registry.active(&call.id, call.workspace.as_deref())
    }

    fn root(call: &PluginCall) -> Result<PathBuf, Error> {
        call.root
            .as_deref()
            .map(PathBuf::from)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("workspace"))
    }

    fn secret(&self, key: &str) -> Result<Option<String>, Error> {
        self.secrets.get(key).map_err(keychain)
    }

    /// Stops the native sides and processes of a plugin (disabled, crashed, uninstalled).
    pub fn stop(&self, id: &str, processes: Option<&Processes>) {
        let natives: Vec<Arc<NativeSide>> = {
            let mut natives = lock(&self.natives);
            let keys: Vec<String> = natives
                .keys()
                .filter(|k| k.split('\n').next() == Some(id))
                .cloned()
                .collect();
            keys.iter().filter_map(|k| natives.remove(k)).collect()
        };
        for native in natives {
            native.stop();
        }
        let ids = lock(&self.processes).remove(id).unwrap_or_default();
        if let Some(processes) = processes {
            for process in ids {
                processes.stop(&process);
            }
        }
    }

    /// Moves the settings of the integrations of #49 to the built-in plugins, once per run
    /// (done when their files are renamed; never on the start-up path: the list is read once
    /// the window is idle, and it asks the keychain).
    fn migrate(&self) {
        self.migration.call_once(|| {
            match crate::connectors::migrate::run(
                &self.config_dir,
                &self.registry,
                self.secrets.as_ref(),
            ) {
                Ok(done) if done != Default::default() => {
                    log::info!("integrations of #49 moved to the built-in plugins: {done:?}")
                }
                Ok(_) => {}
                Err(e) => log::warn!("moving the integrations to the plugins failed: {e}"),
            }
        });
    }

    /// Everything stops when Baku exits.
    pub fn stop_all(&self, processes: Option<&Processes>) {
        let ids: Vec<String> = {
            let natives = lock(&self.natives);
            let processes = lock(&self.processes);
            natives
                .keys()
                .filter_map(|k| k.split('\n').next().map(str::to_owned))
                .chain(processes.keys().cloned())
                .collect()
        };
        for id in ids {
            self.stop(&id, processes);
        }
    }
}

/* ── Management (Settings › Plugins) ─────────────────────────────────────── */

#[tauri::command]
pub async fn plugins_list(
    app: tauri::AppHandle,
    workspace: Option<String>,
) -> Result<PluginList, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        plugins.migrate();
        Ok(plugins.registry.list(workspace.as_deref()))
    })
    .await
}

/// Installs from a folder or a `.bakuplugin` file (replaces an installed version).
#[tauri::command]
pub async fn plugins_install(app: tauri::AppHandle, path: String) -> Result<PluginInfo, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let info = plugins.registry.install(Path::new(&path))?;
        // A running version stops: the UI starts the new one when it is next activated.
        plugins.stop(&info.manifest.id, app.try_state::<Processes>().as_deref());
        Ok(info)
    })
    .await
}

/// Removes a user plugin, its state, its cache and its keychain entries.
#[tauri::command]
pub async fn plugins_uninstall(app: tauri::AppHandle, id: String) -> Result<(), Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        plugins.stop(&id, app.try_state::<Processes>().as_deref());
        let manifest = plugins.registry.uninstall(&id)?;
        for name in &manifest.permissions.secrets {
            let _ = plugins.secrets.delete(&secret_key(&id, name));
        }
        Ok(())
    })
    .await
}

/// Enables or disables for the user or a workspace; `approve`: the user approved the
/// permissions shown in the dialog.
#[tauri::command]
pub async fn plugins_set_enabled(
    app: tauri::AppHandle,
    id: String,
    workspace: Option<String>,
    enabled: Option<bool>,
    approve: bool,
) -> Result<PluginInfo, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let info = plugins
            .registry
            .set_enabled(&id, workspace.as_deref(), enabled, approve)?;
        if enabled != Some(true) && plugins.registry.active(&id, None).is_err() {
            plugins.stop(&id, app.try_state::<Processes>().as_deref());
        }
        Ok(info)
    })
    .await
}

/// Settings typed by the user (never by a plugin: they also grant hosts and programs).
#[tauri::command]
pub async fn plugins_set_settings(
    app: tauri::AppHandle,
    id: String,
    values: BTreeMap<String, Value>,
) -> Result<(), Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        // The secret fields of the `list` items removed (a site, a webhook) leave the keychain.
        for name in plugins.registry.set_settings(&id, values)? {
            let _ = plugins.secrets.delete(&secret_key(&id, &name));
        }
        Ok(())
    })
    .await
}

/// Writes one of the plugin's keychain entries (a secret setting, or `secrets.set`).
#[tauri::command]
pub async fn plugins_secret_set(
    app: tauri::AppHandle,
    id: String,
    name: String,
    value: String,
) -> Result<(), Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let manifest = plugins.registry.get(&id, None)?.manifest;
        let key = manifest.permissions.check_secret(&id, &name)?;
        plugins.secrets.set(&key, &value).map_err(keychain)
    })
    .await
}

#[tauri::command]
pub async fn plugins_secret_has(
    app: tauri::AppHandle,
    id: String,
    name: String,
) -> Result<bool, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let manifest = plugins.registry.get(&id, None)?.manifest;
        let key = manifest.permissions.check_secret(&id, &name)?;
        Ok(plugins.secret(&key)?.is_some())
    })
    .await
}

#[tauri::command]
pub async fn plugins_secret_delete(
    app: tauri::AppHandle,
    id: String,
    name: String,
) -> Result<(), Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let manifest = plugins.registry.get(&id, None)?.manifest;
        let key = manifest.permissions.check_secret(&id, &name)?;
        plugins.secrets.delete(&key).map_err(keychain)
    })
    .await
}

/// Patterns of `workspaceContains:` activation events found in a workspace.
#[tauri::command]
pub async fn plugins_workspace_contains(
    root: String,
    patterns: Vec<String>,
) -> Result<Vec<String>, Error> {
    blocking(move || Ok(workspace_contains(Path::new(&root), &patterns))).await
}

/// Findings dismissed in a workspace (`.baku/analysis.json`).
#[tauri::command]
pub async fn findings_dismissals_read(root: String) -> Result<Vec<Dismissal>, Error> {
    blocking(move || analysis::read_dismissals(Path::new(&root))).await
}

#[tauri::command]
pub async fn findings_dismissals_write(
    root: String,
    dismissed: Vec<Dismissal>,
) -> Result<(), Error> {
    blocking(move || analysis::write_dismissals(Path::new(&root), &dismissed)).await
}

/* ── Requests of a plugin (made by the UI host for its worker) ───────────── */

/// Source of the worker module of an active plugin.
#[tauri::command]
pub async fn plugins_entry(app: tauri::AppHandle, call: PluginCall) -> Result<String, Error> {
    blocking(move || {
        app.state::<Plugins>()
            .registry
            .entry_source(&call.id, call.workspace.as_deref())
    })
    .await
}

/// Stops what a plugin runs in the core (its worker stopped or crashed).
#[tauri::command]
pub async fn plugins_stop(app: tauri::AppHandle, id: String) -> Result<(), Error> {
    blocking(move || {
        app.state::<Plugins>()
            .stop(&id, app.try_state::<Processes>().as_deref());
        Ok(())
    })
    .await
}

/// Cache folder of the plugin for the workspace (created).
#[tauri::command]
pub async fn plugins_cache_dir(app: tauri::AppHandle, call: PluginCall) -> Result<String, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        plugins.active(&call)?;
        let root = Plugins::root(&call)?;
        Ok(plugins
            .registry
            .cache_dir(&call.id, &root.display().to_string())?
            .display()
            .to_string())
    })
    .await
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    #[serde(default)]
    pub method: Option<String>,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub headers: BTreeMap<String, String>,
    pub body: String,
}

/// An HTTP request of a plugin, to a host of its `network` permission.
#[tauri::command]
pub async fn plugins_fetch(
    app: tauri::AppHandle,
    call: PluginCall,
    request: HttpRequest,
) -> Result<HttpResponse, Error> {
    let checked = app.clone();
    let url = request.url.clone();
    let headers = request.headers.clone();
    let (grant, headers) = blocking(move || {
        let plugins = checked.state::<Plugins>();
        let active = plugins.active(&call)?;
        let grant = active.permissions.check_url(&url, &active.settings)?;
        let get = |key: &str| plugins.secret(key);
        let mut filled = BTreeMap::new();
        for (name, value) in headers {
            let value = net::fill_secrets(&value, &call.id, &active.permissions, &get)?;
            filled.insert(name, value);
        }
        Ok((grant, filled))
    })
    .await?;
    let timeout = Duration::from_millis(request.timeout_ms.unwrap_or(30_000).clamp(1_000, 120_000));
    let client = client(grant.local_network, timeout)?;
    let method = reqwest::Method::from_bytes(
        request
            .method
            .as_deref()
            .unwrap_or("GET")
            .to_ascii_uppercase()
            .as_bytes(),
    )
    .map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject("method")
            .detail(e)
    })?;
    let mut builder = client.request(method, &request.url);
    for (name, value) in &headers {
        builder = builder.header(name.as_str(), value.as_str());
    }
    if let Some(body) = request.body {
        builder = builder.body(body);
    }
    let response = client.send_unchecked(builder).await.map_err(net_error)?;
    let status = response.status().as_u16();
    let mut out_headers = BTreeMap::new();
    for (name, value) in response.headers() {
        if let Ok(value) = value.to_str() {
            out_headers.insert(name.as_str().to_owned(), value.to_owned());
        }
    }
    if response
        .content_length()
        .is_some_and(|l| l as usize > MAX_BODY)
    {
        return Err(Error::new(ErrorCode::TooLarge).subject(request.url));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| Error::new(ErrorCode::Network).detail(e))?;
    if bytes.len() > MAX_BODY {
        return Err(Error::new(ErrorCode::TooLarge).subject(request.url));
    }
    Ok(HttpResponse {
        status,
        headers: out_headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRequest {
    pub device_url: String,
    pub token_url: String,
    pub client_id: String,
    #[serde(default)]
    pub scope: Option<String>,
    pub secret: String,
}

/// Starts an OAuth device flow (RFC 8628): the UI shows the code and opens the page.
#[tauri::command]
pub async fn plugins_device_start(
    app: tauri::AppHandle,
    call: PluginCall,
    request: DeviceRequest,
) -> Result<DeviceStart, Error> {
    let checked = app.clone();
    let req = request.clone();
    let (local, key) = blocking(move || {
        let plugins = checked.state::<Plugins>();
        let active = plugins.active(&call)?;
        let a = active
            .permissions
            .check_url(&req.device_url, &active.settings)?;
        let b = active
            .permissions
            .check_url(&req.token_url, &active.settings)?;
        let key = active.permissions.check_secret(&call.id, &req.secret)?;
        Ok((a.local_network || b.local_network, (call.id, key)))
    })
    .await?;
    let client = client(local, Duration::from_secs(30))?;
    let body = form(&[
        ("client_id", &request.client_id),
        ("scope", request.scope.as_deref().unwrap_or("")),
    ]);
    let response = client
        .send_unchecked(
            client
                .post(&request.device_url)
                .header("Accept", "application/json")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .body(body),
        )
        .await
        .map_err(net_error)?;
    let text = response
        .text()
        .await
        .map_err(|e| Error::new(ErrorCode::Network).detail(e))?;
    let flow_id = format!("flow-{}", NEXT_FLOW.fetch_add(1, Ordering::Relaxed));
    let (device_code, start) = net::parse_device_start(&flow_id, &text)?;
    lock(&app.state::<Plugins>().flows).insert(
        flow_id,
        DeviceFlow {
            plugin: key.0,
            token_url: request.token_url,
            client_id: request.client_id,
            device_code,
            secret: key.1,
            local_network: local,
        },
    );
    Ok(start)
}

/// One poll of the token endpoint; `done`: the token is in the keychain.
#[tauri::command]
pub async fn plugins_device_poll(
    app: tauri::AppHandle,
    id: String,
    flow_id: String,
) -> Result<DeviceState, Error> {
    let (token_url, client_id, device_code, secret, local) = {
        let plugins = app.state::<Plugins>();
        let flows = lock(&plugins.flows);
        let flow = flows
            .get(&flow_id)
            .filter(|f| f.plugin == id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(&flow_id))?;
        (
            flow.token_url.clone(),
            flow.client_id.clone(),
            flow.device_code.clone(),
            flow.secret.clone(),
            flow.local_network,
        )
    };
    let client = client(local, Duration::from_secs(30))?;
    let body = form(&[
        ("client_id", &client_id),
        ("device_code", &device_code),
        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
    ]);
    let response = client
        .send_unchecked(
            client
                .post(&token_url)
                .header("Accept", "application/json")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .body(body),
        )
        .await
        .map_err(net_error)?;
    let text = response
        .text()
        .await
        .map_err(|e| Error::new(ErrorCode::Network).detail(e))?;
    let (state, token) = net::parse_device_poll(&text)?;
    if let Some(token) = token {
        let plugins = app.state::<Plugins>();
        let store = plugins.secrets.clone();
        blocking(move || store.set(&secret, &token).map_err(keychain)).await?;
    }
    if matches!(
        state,
        DeviceState::Done | DeviceState::Denied | DeviceState::Expired
    ) {
        lock(&app.state::<Plugins>().flows).remove(&flow_id);
    }
    Ok(state)
}

#[tauri::command]
pub fn plugins_device_cancel(app: tauri::AppHandle, flow_id: String) {
    lock(&app.state::<Plugins>().flows).remove(&flow_id);
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginProcess {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Relative to the workspace root; `${cache}` (or a path under it) for the plugin's cache.
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Variable → name of one of the plugin's secrets.
    #[serde(default)]
    pub secret_env: BTreeMap<String, String>,
    #[serde(default)]
    pub profile: Option<String>,
}

/// Starts a program of the plugin's `processes` permission for a main tab; its output comes
/// as any process's (`baku://process`), into the plugin's output channel.
#[tauri::command]
pub async fn plugins_process_start(
    app: tauri::AppHandle,
    call: PluginCall,
    tab_id: String,
    spec: PluginProcess,
) -> Result<String, Error> {
    blocking(move || {
        let plugins = app.state::<Plugins>();
        let active = plugins.active(&call)?;
        active
            .permissions
            .check_program(&spec.program, &active.settings)?;
        let root = Plugins::root(&call)?;
        // Even from its cache: its arguments name the workspace (`codeql database create`).
        baku_core::trust::require(&root)?;
        let cwd = match spec.cwd.as_deref() {
            Some(cwd) if cwd.starts_with("${cache}") => {
                let cache = plugins
                    .registry
                    .cache_dir(&call.id, &root.display().to_string())?;
                let rest = cwd.trim_start_matches("${cache}").trim_start_matches('/');
                if rest.is_empty() {
                    cache
                } else {
                    baku_core::files::resolve_inside(&cache, rest)?
                }
            }
            Some(cwd) if !cwd.is_empty() => baku_core::files::resolve_inside(&root, cwd)?,
            _ => root.clone(),
        };
        // No variable that would turn the approved program into another one.
        baku_core::plugins::Permissions::check_process_env(
            spec.env.keys().chain(spec.secret_env.keys()),
        )?;
        // Nor argument; Baku's own plugins pass the build command the user typed (CodeQL).
        if active.source != baku_core::plugins::PluginSource::Builtin {
            baku_core::plugins::Permissions::check_process_args(&spec.program, &spec.args)?;
        }
        let mut env = spec.env;
        for (variable, name) in &spec.secret_env {
            let key = active.permissions.check_secret(&call.id, name)?;
            let value = plugins
                .secret(&key)?
                .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(name))?;
            env.insert(variable.clone(), value);
        }
        let processes = app
            .try_state::<Processes>()
            .ok_or_else(|| internal("processes not ready"))?;
        let id = processes.start(
            &tab_id,
            ProcessSpec {
                program: spec.program,
                args: spec.args,
                cwd: cwd.display().to_string(),
                env,
                profile: spec.profile,
            },
        )?;
        let mut started = lock(&plugins.processes);
        let list = started.entry(call.id).or_default();
        list.retain(|p| processes.is_running(p));
        list.push(id.clone());
        Ok(id)
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeNotification {
    plugin_id: String,
    method: String,
    params: Value,
}

fn native_side(app: &tauri::AppHandle, call: &PluginCall) -> Result<Arc<NativeSide>, Error> {
    let plugins = app.state::<Plugins>();
    let active = plugins.active(call)?;
    let cwd = call
        .root
        .as_deref()
        .map(PathBuf::from)
        .unwrap_or_else(|| active.dir.clone());
    let key = format!("{}\n{}", call.id, cwd.display());
    let mut natives = lock(&plugins.natives);
    if let Some(native) = natives.get(&key).filter(|n| n.is_running()) {
        return Ok(native.clone());
    }
    let emitter = app.clone();
    let id = call.id.clone();
    let native = Arc::new(NativeSide::start(&active, &cwd, move |method, params| {
        let _ = emitter.emit(
            EVENT,
            NativeNotification {
                plugin_id: id.clone(),
                method,
                params,
            },
        );
    })?);
    natives.insert(key, native.clone());
    Ok(native)
}

/// A JSON-RPC request to the plugin's native side (started on first use).
#[tauri::command]
pub async fn plugins_native_request(
    app: tauri::AppHandle,
    call: PluginCall,
    method: String,
    params: Value,
    request_id: u64,
) -> Result<Value, Error> {
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&app.state::<Plugins>().cancels).insert(request_id, cancel.clone());
    let worker = app.clone();
    let result = blocking(move || {
        native_side(&worker, &call)?.request(&method, params, NATIVE_TIMEOUT, Some(&cancel))
    })
    .await;
    lock(&app.state::<Plugins>().cancels).remove(&request_id);
    result
}

#[tauri::command]
pub async fn plugins_native_notify(
    app: tauri::AppHandle,
    call: PluginCall,
    method: String,
    params: Value,
) -> Result<(), Error> {
    blocking(move || native_side(&app, &call)?.notify(&method, params)).await
}

#[tauri::command]
pub fn plugins_cancel(app: tauri::AppHandle, request_id: u64) {
    if let Some(cancel) = lock(&app.state::<Plugins>().cancels).get(&request_id) {
        cancel.store(true, Ordering::SeqCst);
    }
}

/// A core service (`sarif`, `codeql`, `sonar`, `github`), within the plugin's permissions;
/// `request_id`: cancelled by `plugins_cancel` (the plugin's `CancellationToken`).
#[tauri::command]
pub async fn plugins_service_call(
    app: tauri::AppHandle,
    call: PluginCall,
    service: String,
    method: String,
    params: Value,
    request_id: Option<u64>,
) -> Result<Value, Error> {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(id) = request_id {
        lock(&app.state::<Plugins>().cancels).insert(id, cancel.clone());
    }
    let worker = app.clone();
    let result = blocking(move || {
        let plugins = worker.state::<Plugins>();
        let active = plugins.active(&call)?;
        let root = call.root.as_deref().map(PathBuf::from);
        let cache = match &root {
            Some(root) => Some(
                plugins
                    .registry
                    .cache_dir(&call.id, &root.display().to_string())?,
            ),
            None => None,
        };
        // The service reads the plugin's own entries only (`ServiceContext::secret` checks
        // the name against its `secrets` permission first).
        let lookup = |key: &str| plugins.secret(key);
        let context = ServiceContext {
            plugin: &active,
            workspace: call.workspace.as_deref(),
            root: root.as_deref(),
            cache,
            secrets: &lookup,
            cancel: Some(&cancel),
        };
        plugins.services.call(&context, &service, &method, params)
    })
    .await;
    if let Some(id) = request_id {
        lock(&app.state::<Plugins>().cancels).remove(&id);
    }
    result
}

/// Where a plugin's file is: the workspace (with its permission) or its own cache folder.
fn place(
    plugins: &Plugins,
    call: &PluginCall,
    area: Option<&str>,
    path: &str,
    write: bool,
) -> Result<(PathBuf, String, bool), Error> {
    let active = plugins.active(call)?;
    let root = Plugins::root(call)?;
    if area == Some("cache") {
        let cache = plugins
            .registry
            .cache_dir(&call.id, &root.display().to_string())?;
        return Ok((cache, path.to_owned(), true));
    }
    active.permissions.check_workspace(write)?;
    Ok((root, path.to_owned(), false))
}

#[tauri::command]
pub async fn plugins_read_file(
    app: tauri::AppHandle,
    call: PluginCall,
    area: Option<String>,
    path: String,
) -> Result<String, Error> {
    blocking(move || {
        let (root, path, cache) = place(
            &app.state::<Plugins>(),
            &call,
            area.as_deref(),
            &path,
            false,
        )?;
        if cache {
            let file = baku_core::files::resolve_inside(&root, &path)?;
            let size = std::fs::metadata(&file)
                .map_err(|e| Error::from(e).subject(&path))?
                .len();
            if size > MAX_CACHE_READ {
                return Err(Error::new(ErrorCode::TooLarge).subject(path));
            }
            return std::fs::read_to_string(&file).map_err(|e| Error::from(e).subject(path));
        }
        Ok(baku_core::files::read_text(&root, &path)?.text)
    })
    .await
}

#[tauri::command]
pub async fn plugins_write_file(
    app: tauri::AppHandle,
    call: PluginCall,
    area: Option<String>,
    path: String,
    text: String,
) -> Result<(), Error> {
    blocking(move || {
        let (root, path, cache) =
            place(&app.state::<Plugins>(), &call, area.as_deref(), &path, true)?;
        if cache {
            let file = baku_core::files::resolve_new(&root, &path)
                .or_else(|_| baku_core::files::resolve_inside(&root, &path))?;
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(&path))?;
            }
            return std::fs::write(&file, text).map_err(|e| Error::from(e).subject(path));
        }
        if baku_core::files::resolve_inside(&root, &path).is_ok_and(|p| p.is_file()) {
            baku_core::files::write_text(&root, &path, &text)
        } else {
            baku_core::files::create_file(&root, &path, &text)
        }
    })
    .await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginFileEntry {
    name: String,
    path: String,
    is_dir: bool,
}

#[tauri::command]
pub async fn plugins_list_files(
    app: tauri::AppHandle,
    call: PluginCall,
    dir: String,
) -> Result<Vec<PluginFileEntry>, Error> {
    blocking(move || {
        let (root, dir, _) = place(&app.state::<Plugins>(), &call, None, &dir, false)?;
        Ok(baku_core::files::list_dir(&root, &dir, &[], false)?
            .into_iter()
            .map(|e| PluginFileEntry {
                name: e.name,
                path: e.path,
                is_dir: e.is_dir,
            })
            .collect())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn form_bodies_are_percent_encoded() {
        assert_eq!(
            form(&[("client_id", "Iv1.a b"), ("scope", "repo read:org")]),
            "client_id=Iv1.a%20b&scope=repo%20read%3Aorg"
        );
    }
}
