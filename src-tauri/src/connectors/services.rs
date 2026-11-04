//! The core services of the built-in connector plugins: `jira`, `confluence`, `github` (the
//! kit's actions, as listed below) and `webhooks` (`send`). Private: reached only by a built-in
//! plugin that names them in its approved `services` permission. Each call builds the kit's
//! settings from the calling plugin's own settings and keychain entries (`settings.rs`), so a
//! service never reaches a site the user did not type nor uses another plugin's token.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, Mutex, OnceLock};

use baku_core::plugins::kit;
use baku_core::plugins::services::{PluginService, ServiceContext};
use baku_core::plugins::ActivePlugin;
use baku_core::{Error, ErrorCode};
use bestiaire_connectors::{
    ConfluenceConnector, Connector, GitHubConnector, JiraConnector, WebhookConnector,
};
use bestiaire_net::ClientConfig;
use bestiaire_secrets::SecretStore;
use serde_json::{json, Value};

use super::{actions_log, kit_error, settings};

/// Methods of each service: the kit's actions (docs/plugins.md, "Core services").
const JIRA: &[&str] = &[
    "test",
    "my_issues",
    "query",
    "search",
    "get_issue",
    "get_issues",
    "resolve",
    "filters",
    "issue_detail",
    "comments",
    "transitions",
    "transition",
    "comment",
    "assignable_users",
    "assign",
    // Issue #74: create an issue or a sub-task, log work, the active sprint of a board.
    "projects",
    "issue_types",
    "create_issue",
    "log_work",
    "boards",
    "board",
];
const CONFLUENCE: &[&str] = &[
    "test",
    "search",
    "favourites",
    "watched",
    "get_pages",
    "resolve",
    "page_body",
    // Issue #64: a spec coverage review posted as a comment.
    "comment",
    // Issue #74: the page tree of a space, recently viewed pages.
    "spaces",
    "page_tree",
    "recent",
];
const GITHUB: &[&str] = &[
    "test",
    "repositories",
    "issues",
    "issue",
    // Issue #74: titles of the `#12` references of the editor, in one request.
    "issue_titles",
    "create_issue",
    "comment_issue",
    "pull_requests",
    "pull_request",
    "reply_thread",
    "resolve_thread",
    "comment_pull_request",
    "workflow_runs",
    "run_jobs",
    "job_log",
    // Baku's own: `job_log` decoded by the log engine.
    "job_entries",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Jira,
    Confluence,
    GitHub,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Jira => "jira",
            Kind::Confluence => "confluence",
            Kind::GitHub => "github",
        }
    }

    fn methods(self) -> &'static [&'static str] {
        match self {
            Kind::Jira => JIRA,
            Kind::Confluence => CONFLUENCE,
            Kind::GitHub => GITHUB,
        }
    }
}

fn not_found(service: &str, method: &str) -> Error {
    Error::new(ErrorCode::NotFound).subject(format!("{service}.{method}"))
}

/// The settings a connector was configured with (a hash: the tokens stay in the connector).
fn fingerprint(plugin: &str, config: &Value) -> u64 {
    let mut hasher = DefaultHasher::new();
    plugin.hash(&mut hasher);
    config.to_string().hash(&mut hasher);
    hasher.finish()
}

/// `jira`, `confluence` or `github`: the kit's connector, configured from the calling plugin's
/// settings (rebuilt when they change), its actions run on the calling blocking thread.
pub struct ConnectorService {
    kind: Kind,
    client: ClientConfig,
    secrets: Arc<dyn SecretStore>,
    current: Mutex<Option<(u64, Arc<dyn Connector>)>>,
}

impl ConnectorService {
    pub fn new(kind: Kind, client: ClientConfig, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            kind,
            client,
            secrets,
            current: Mutex::new(None),
        }
    }

    /// The kit's connector configured with a plugin's settings (rebuilt when they change).
    pub fn connector_for(&self, plugin: &ActivePlugin) -> Result<Arc<dyn Connector>, Error> {
        let config = match self.kind {
            Kind::Jira => settings::atlassian(plugin, self.secrets.as_ref(), true),
            Kind::Confluence => settings::atlassian(plugin, self.secrets.as_ref(), false),
            Kind::GitHub => settings::github(plugin, self.secrets.as_ref()),
        };
        let print = fingerprint(&plugin.manifest.id, &config);
        let mut current = self.current.lock().unwrap_or_else(|p| p.into_inner());
        if let Some((known, connector)) = current.as_ref() {
            if *known == print {
                return Ok(connector.clone());
            }
        }
        let client = self.client.clone();
        let connector: Arc<dyn Connector> = match self.kind {
            Kind::Jira => Arc::new(JiraConnector::new(client)),
            Kind::Confluence => Arc::new(ConfluenceConnector::new(client)),
            Kind::GitHub => Arc::new(GitHubConnector::new(client)),
        };
        connector.configure(config).map_err(kit_error)?;
        *current = Some((print, connector.clone()));
        Ok(connector)
    }
}

impl PluginService for ConnectorService {
    fn name(&self) -> &'static str {
        self.kind.name()
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        if !self.kind.methods().contains(&method) {
            return Err(not_found(self.kind.name(), method));
        }
        let connector = self.connector_for(context.plugin)?;
        let params = if params.is_null() { json!({}) } else { params };
        kit::block_on(context.cancel, async {
            if method == "job_entries" {
                actions_log::job_entries(connector.as_ref(), params).await
            } else {
                connector.invoke(method, params).await
            }
            .map_err(kit_error)
        })
    }
}

/// Methods of the code scanning part of the `github` service (`code_scanning.rs`, issue #52).
const CODE_SCANNING: &[&str] = &["repository", "alerts", "update"];

/// The `github` service: the kit's actions for the GitHub plugin (its own accounts), and the
/// code scanning alerts of the CodeQL plugin (`code_scanning.rs`), which use the account of
/// the GitHub plugin.
pub struct GitHubService {
    pub connector: Arc<ConnectorService>,
    pub code_scanning: Option<Arc<dyn PluginService>>,
}

impl PluginService for GitHubService {
    fn name(&self) -> &'static str {
        "github"
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        match &self.code_scanning {
            Some(code_scanning) if CODE_SCANNING.contains(&method) => {
                code_scanning.call(context, method, params)
            }
            _ => self.connector.call(context, method, params),
        }
    }
}

/// `webhooks.send { hook, message }`: a notification (the kit's `WebhookMessage`, `source`
/// set to Baku) to a webhook of the plugin's `hooks` setting, whose address is the plugin's
/// keychain entry `hooks.<id>.url`. The address was typed by the user: the plugin needs the
/// `setting:hooks.url` network permission; the kit sends to the public internet only.
pub struct WebhookService {
    client: ClientConfig,
    secrets: Arc<dyn SecretStore>,
    connector: OnceLock<WebhookConnector>,
}

impl WebhookService {
    pub fn new(client: ClientConfig, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            client,
            secrets,
            connector: OnceLock::new(),
        }
    }
}

impl PluginService for WebhookService {
    fn name(&self) -> &'static str {
        "webhooks"
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        if method != "send" {
            return Err(not_found("webhooks", method));
        }
        let plugin = context.plugin;
        if !plugin
            .permissions
            .network
            .iter()
            .any(|n| n == "setting:hooks.url")
        {
            return Err(Error::new(ErrorCode::PluginDenied)
                .subject("hooks.url")
                .detail("network"));
        }
        let id = params["hook"]
            .as_str()
            .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject("hook"))?;
        let hook = settings::items(plugin, "hooks")
            .find(|item| settings::text(item, "id") == id)
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(id))?;
        let url = settings::secret(plugin, self.secrets.as_ref(), "hooks", id, "url");
        if url.is_empty() {
            return Err(kit_error(
                bestiaire_connectors::Error::invalid_input("url")
                    .detail(settings::text(hook, "name")),
            ));
        }
        let service = match settings::text(hook, "service") {
            "" => "teams",
            other => other,
        };
        let mut message = params["message"].clone();
        if !message.is_object() {
            return Err(Error::new(ErrorCode::InvalidData).subject("message"));
        }
        message["source"] = json!("Baku");
        let connector = self
            .connector
            .get_or_init(|| WebhookConnector::new(self.client.clone()));
        let input = json!({ "url": url, "service": service, "message": message });
        kit::block_on(context.cancel, async {
            connector.invoke("send", input).await.map_err(kit_error)
        })
    }
}
