//! Jira, Confluence, GitHub and webhooks through the Bestiaire kit (issue #49, ADR 0004, 0005,
//! 0006): thin wrappers around `bestiaire-connectors`, as Gitsune's `jira.rs` / `kit.rs` and
//! Inkoi's `connectors_*` commands.
//!
//! - **Registry**: the kit's built-in connectors (`webhook`, `jira`, `confluence`, `github`),
//!   all enabled: nothing happens before the user adds a site or an account in Settings ›
//!   Accounts (`noSite` otherwise). Actions go through `connectors_invoke` as the kit defines
//!   them (`get_issues`, `my_issues`, `pull_requests`, `job_log`…); the UI reads the manifest to
//!   know which ones exist (Jira writes appear when the kit has them).
//! - **Settings**: each connector's configuration is kept in `connectors.json` (application
//!   configuration folder) without its secrets; tokens go to the OS keychain (service `Baku`,
//!   keys `connector:<id>:<path>` of the kit's `credentials`). The UI only sees `hasToken`.
//! - **Baku's own actions**, next to the kit's: `confluence/search` (CQL text search through the
//!   kit's typed `search`), `github/job_entries` (an Actions job log decoded by the log engine,
//!   `actions_log.rs`). Webhooks per workspace: `webhooks.rs`; repository of a workspace
//!   (branch, remotes): `repo.rs`.
//! - **Network**: the kit's client (`Baku/x.y.z` user agent, retries on 429 / 503 with
//!   `Retry-After`, public internet only unless a site is declared on the local network). Errors
//!   are the kit's coded errors `{ code, subject?, detail? }`, translated by the UI.

mod actions_log;
pub mod repo;
mod store;
#[cfg(test)]
mod tests;
pub mod webhooks;

use std::sync::{Arc, RwLock};

use bestiaire_connectors::credentials::borrow_tokens;
use bestiaire_connectors::{
    ConfluenceConnector, Connector, ConnectorInfo, ConnectorRegistry, Error, GitHubConnector,
    WebhookConnector,
};
use bestiaire_net::{AppIdentity, ClientConfig};
use bestiaire_secrets::{KeyringStore, SecretStore};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::Manager;

/// Keychain service of Baku's secrets.
pub const SERVICE: &str = "Baku";

/// OAuth application of Baku on github.com for the device-code login (public client id, no
/// secret on the machine; "Enable Device Flow" in the OAuth app settings).
///
/// TODO(author): create Baku's OAuth app and paste its client id (`Ov23li…`) here. Until then
/// the "Sign in with GitHub" button is hidden and only a personal access token is offered.
const GITHUB_CLIENT_ID: Option<&str> = None;

/// HTTP client settings of the kit with Baku's identity (user agent `Baku/x.y.z`).
pub fn client_config() -> ClientConfig {
    ClientConfig::new(AppIdentity::new("Baku", baku_core::VERSION))
}

/// Connectors of Baku, managed by Tauri.
pub struct Connectors {
    registry: RwLock<ConnectorRegistry>,
    /// Confluence, also typed (Baku's text search uses `ConfluenceConnector::search`).
    confluence: Arc<ConfluenceConnector>,
    webhook: Arc<WebhookConnector>,
    store: store::ConfigStore,
    webhooks: webhooks::WebhookStore,
}

impl Connectors {
    /// Registry with the kit's connectors, their saved settings restored (secrets from the
    /// keychain; without one, the settings stay usable without their tokens).
    pub fn new(
        client: ClientConfig,
        dir: std::path::PathBuf,
        secrets: Arc<dyn SecretStore>,
        github_client_id: Option<&str>,
    ) -> Self {
        let mut registry = ConnectorRegistry::with_builtins(&client);
        let confluence = Arc::new(ConfluenceConnector::new(client.clone()));
        registry.register(confluence.clone());
        let webhook = Arc::new(WebhookConnector::new(client.clone()));
        registry.register(webhook.clone());
        if let Some(id) = github_client_id {
            registry.register(Arc::new(
                GitHubConnector::new(client).with_oauth_client_id(id),
            ));
        }
        let store = store::ConfigStore::new(dir.join("connectors.json"), secrets.clone());
        for info in registry.list() {
            let id = info.manifest.id;
            if let (Ok(connector), Some(saved)) = (registry.get(&id), store.load(&id)) {
                if let Err(e) = connector.configure(saved) {
                    log::warn!("connector {id}: saved settings refused ({e})");
                }
            }
            let _ = registry.set_enabled(&id, true);
        }
        Self {
            registry: RwLock::new(registry),
            confluence,
            webhook,
            store,
            webhooks: webhooks::WebhookStore::new(dir.join("webhooks.json"), secrets),
        }
    }

    /// The kit's GitHub connector, for the `github` service of the plugins (code_scanning.rs).
    pub(crate) fn github(&self) -> Option<Arc<dyn Connector>> {
        self.connector("github").ok()
    }

    fn connector(&self, id: &str) -> Result<Arc<dyn Connector>, Error> {
        self.registry
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .get_enabled(id)
    }

    fn state(&self) -> ConnectorsState {
        ConnectorsState {
            connectors: self
                .registry
                .read()
                .unwrap_or_else(|p| p.into_inner())
                .list(),
            device_login: GITHUB_CLIENT_ID.is_some(),
            // Not in the kit yet (issue #49 report): Jira transitions, comments and assignment,
            // and the body of Confluence pages. The UI hides what is missing.
            jira_writes: false,
            confluence_bodies: false,
        }
    }

    /// Settings of a connector for the UI: never a secret (`hasToken`).
    fn config(&self, id: &str) -> Result<Option<Value>, Error> {
        Ok(self.connector(id)?.config())
    }

    /// Validates and applies settings, saves them (secrets to the keychain), returns them
    /// without secrets. A Confluence site may borrow the token of the Jira site of the same
    /// host (`tokenFrom`, the kit's `borrow_tokens`): the UI never sees it.
    fn set_config(&self, id: &str, mut config: Value) -> Result<Option<Value>, Error> {
        let connector = self.connector(id)?;
        if let Some(source) = connector.manifest().credentials_from.clone() {
            let lender = self.connector(&source)?.config();
            borrow_tokens(&mut config, &source, lender.as_ref(), self.store.secrets())?;
        }
        let stored = connector.configure(config)?;
        self.store.save(id, &stored)?;
        Ok(connector.config())
    }

    /// An action of a connector: Baku's own ones first, then the kit's. What the action changed
    /// by itself (an account signed in with a code) is saved, even when it failed afterwards.
    async fn invoke(&self, id: &str, action: &str, input: Value) -> Result<Value, Error> {
        match (id, action) {
            ("confluence", "search") => return self.confluence_search(&input).await,
            ("github", "job_entries") => {
                let connector = self.connector("github")?;
                return actions_log::job_entries(connector.as_ref(), input).await;
            }
            _ => {}
        }
        let connector = self.connector(id)?;
        let result = connector.invoke(action, input).await;
        if let Some(config) = connector.take_updates().config {
            self.store.save(id, &config)?;
        }
        result
    }

    /// Pages and blog posts whose text matches `query` (recently modified ones when empty),
    /// in one CQL search on the chosen site (the first one by default).
    async fn confluence_search(&self, input: &Value) -> Result<Value, Error> {
        let site_id = input["siteId"].as_str().filter(|s| !s.is_empty());
        let sites = self.confluence.sites();
        let site = match site_id {
            Some(id) => sites.iter().find(|s| s.id == id),
            None => sites.first(),
        }
        .ok_or_else(|| match site_id {
            Some(id) if !sites.is_empty() => {
                Error::new(bestiaire_connectors::ErrorCode::UnknownSite).subject(id)
            }
            _ => Error::new(bestiaire_connectors::ErrorCode::NoSite).subject("confluence"),
        })?;
        let limit = input["limit"].as_u64().unwrap_or(25).clamp(1, 100) as usize;
        let cql = search_cql(input["query"].as_str().unwrap_or_default());
        let (pages, truncated) = self.confluence.search(site, &cql, limit).await?;
        Ok(json!({ "pages": pages, "truncated": truncated }))
    }
}

/// CQL of a text search on pages and blog posts, most recently modified first.
fn search_cql(query: &str) -> String {
    let query = query.trim();
    let kinds = "type in (page, blogpost)";
    if query.is_empty() {
        return format!("{kinds} order by lastmodified desc");
    }
    let quoted = query.replace('\\', "\\\\").replace('"', "\\\"");
    format!("{kinds} and (title ~ \"{quoted}\" or text ~ \"{quoted}\") order by lastmodified desc")
}

/// Connectors and what the UI may offer.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorsState {
    pub connectors: Vec<ConnectorInfo>,
    /// GitHub's device-code login is available (Baku's OAuth app is configured).
    pub device_login: bool,
    /// Jira issue details with comments, transition, comment and assign.
    pub jira_writes: bool,
    /// Body of Confluence pages (read-only Markdown view).
    pub confluence_bodies: bool,
}

/// Connectors of the application, built on first use (never on the start-up path: reading the
/// saved settings asks the keychain for the tokens). Settings in the configuration folder.
pub struct LazyConnectors {
    dir: std::path::PathBuf,
    inner: std::sync::OnceLock<Connectors>,
}

impl LazyConnectors {
    pub fn get(&self) -> &Connectors {
        self.inner.get_or_init(|| {
            let secrets: Arc<dyn SecretStore> = Arc::new(KeyringStore::new(SERVICE));
            Connectors::new(client_config(), self.dir.clone(), secrets, GITHUB_CLIENT_ID)
        })
    }
}

pub fn state(app: &tauri::AppHandle) -> LazyConnectors {
    let dir = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("baku"));
    LazyConnectors {
        dir,
        inner: std::sync::OnceLock::new(),
    }
}

type State<'a> = tauri::State<'a, LazyConnectors>;

#[tauri::command]
pub fn connectors_state(state: State<'_>) -> ConnectorsState {
    state.get().state()
}

/// Settings of a connector (`jira`, `confluence`, `github`) for the UI, without secrets.
#[tauri::command]
pub fn connectors_get_config(state: State<'_>, id: String) -> Result<Option<Value>, Error> {
    state.get().config(&id)
}

#[tauri::command]
pub fn connectors_set_config(
    state: State<'_>,
    id: String,
    config: Value,
) -> Result<Option<Value>, Error> {
    state.get().set_config(&id, config)
}

/// One command per operation of a connector (the services a plugin will reach, ADR 0010): the
/// input is the kit action's (`siteId`, `accountId`, `repo`, `key`…), checked by the kit.
macro_rules! operations {
    ($($name:ident => $connector:literal / $action:literal),* $(,)?) => {
        $(
            #[tauri::command]
            pub async fn $name(state: State<'_>, input: Value) -> Result<Value, Error> {
                state.get().invoke($connector, $action, input).await
            }
        )*
    };
}

operations! {
    jira_test => "jira" / "test",
    jira_my_issues => "jira" / "my_issues",
    jira_query => "jira" / "query",
    jira_search => "jira" / "search",
    jira_issue => "jira" / "get_issue",
    jira_issues => "jira" / "get_issues",
    jira_filters => "jira" / "filters",
    confluence_test => "confluence" / "test",
    confluence_search => "confluence" / "search",
    confluence_favourites => "confluence" / "favourites",
    confluence_resolve => "confluence" / "resolve",
    github_test => "github" / "test",
    github_login_start => "github" / "login_start",
    github_login_wait => "github" / "login_wait",
    github_login_cancel => "github" / "login_cancel",
    github_repositories => "github" / "repositories",
    github_issues => "github" / "issues",
    github_issue => "github" / "issue",
    github_create_issue => "github" / "create_issue",
    github_comment_issue => "github" / "comment_issue",
    github_pull_requests => "github" / "pull_requests",
    github_pull_request => "github" / "pull_request",
    github_reply_thread => "github" / "reply_thread",
    github_resolve_thread => "github" / "resolve_thread",
    github_workflow_runs => "github" / "workflow_runs",
    github_run_jobs => "github" / "run_jobs",
    github_job_log => "github" / "job_entries",
}
