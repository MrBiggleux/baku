//! Jira, Confluence, GitHub and webhooks through the Bestiaire kit, as **private core services**
//! of the built-in plugins `baku.jira`, `baku.confluence`, `baku.github` and `baku.webhooks`
//! (issue #56, ADR 0010; first built as integrations in #49). The plugins draw everything (views,
//! hovers, comment threads, events); the network and the keychain stay here, in Rust, inside
//! the plugin permission model:
//!
//! - a service is reached only by a built-in plugin whose approved permissions name it
//!   (`baku_core::plugins::services`);
//! - it reads its sites and accounts from the plugin's settings (`list` settings typed by the
//!   user in Settings › Plugins) and their tokens from the plugin's own keychain entries
//!   (`plugin:<id>:sites.<item>.token`, `Permissions::check_secret`);
//! - every site or account is checked against the plugin's `network` permission
//!   (`Permissions::check_url`) before the kit's connector is configured with it: one that is
//!   not granted is left out, so the kit never reaches it;
//! - the kit's client keeps its own protections (public internet only unless the user declared
//!   the site on the local network, retries on 429 / 503, coded errors).
//!
//! Operations are the kit's actions (`services.rs`, mapping in docs/plugins.md); Baku adds
//! `github.job_entries` (an Actions job log decoded by the log engine, `actions_log.rs`) and
//! `webhooks.send` (a notification to a webhook of the plugin's settings). The settings of #49
//! (`connectors.json`, `webhooks.json` and their keychain entries) are moved to the plugins
//! once (`migrate.rs`). The repository of a workspace (branch, remotes) is `repo.rs`.

mod actions_log;
pub mod migrate;
pub mod repo;
mod services;
mod settings;
#[cfg(test)]
mod tests;

use std::sync::Arc;

use baku_core::plugins::services::{PluginService, Services};
use baku_core::plugins::{ActivePlugin, PluginRegistry, PluginSource};
use bestiaire_net::{AppIdentity, ClientConfig};
use bestiaire_secrets::SecretStore;

pub use services::{ConnectorService, GitHubService, WebhookService};

/// Ids of the built-in plugins of the connectors.
pub const JIRA: &str = "baku.jira";
pub const CONFLUENCE: &str = "baku.confluence";
pub const GITHUB: &str = "baku.github";
pub const WEBHOOKS: &str = "baku.webhooks";

/// HTTP client settings of the kit with Baku's identity (user agent `Baku/x.y.z`).
pub fn client_config() -> ClientConfig {
    ClientConfig::new(AppIdentity::new("Baku", baku_core::VERSION))
}

/// Registers the services `jira`, `confluence`, `github` and `webhooks` (private: built-in
/// plugins only). Nothing is built before the first call (never on the start-up path).
/// `code_scanning`: the code scanning part of `github` (issue #52), given the GitHub connector
/// service, whose account it borrows (`github_plugin`).
pub fn register(
    services: &mut Services,
    client: ClientConfig,
    secrets: Arc<dyn SecretStore>,
    code_scanning: impl FnOnce(Arc<ConnectorService>) -> Option<Arc<dyn PluginService>>,
) {
    for kind in [services::Kind::Jira, services::Kind::Confluence] {
        services.register(Arc::new(ConnectorService::new(
            kind,
            client.clone(),
            secrets.clone(),
        )));
    }
    let github = Arc::new(ConnectorService::new(
        services::Kind::GitHub,
        client.clone(),
        secrets.clone(),
    ));
    services.register(Arc::new(GitHubService {
        code_scanning: code_scanning(github.clone()),
        connector: github,
    }));
    services.register(Arc::new(WebhookService::new(client, secrets)));
}

/// The GitHub plugin with its settings (its `accounts`), as the code scanning of the CodeQL
/// plugin borrows its account (issue #52): only its hosts of its own permissions are kept
/// (`settings::github`), then the calling plugin's `network` permission is checked too
/// (`code_scanning.rs`). `None` when it is not installed or has no account.
pub fn github_plugin(registry: &PluginRegistry) -> Option<ActivePlugin> {
    let info = registry.get(GITHUB, None).ok()?;
    let accounts = info.settings.get("accounts")?.as_array()?;
    if accounts.is_empty() {
        return None;
    }
    Some(ActivePlugin {
        permissions: info.manifest.permissions.clone(),
        manifest: info.manifest,
        dir: info.dir.into(),
        source: PluginSource::Builtin,
        settings: info.settings,
    })
}

/// A kit error, as the core's (its camelCase code passed as is, translated by the UI).
pub fn kit_error(error: bestiaire_connectors::Error) -> baku_core::Error {
    let mut out = baku_core::Error::new(baku_core::ErrorCode::Kit(error.code.as_str()));
    out.subject = error.subject;
    out.detail = error.detail;
    out
}
