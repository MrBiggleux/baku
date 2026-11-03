//! The kit's connector settings, built from a built-in plugin's settings (its `list` settings
//! `sites`, `accounts`, `hooks`, typed by the user in Settings › Plugins) and its own keychain
//! entries. Every site and account is checked against the plugin's `network` permission first:
//! one that is not granted is left out, and the local network is allowed only where both the
//! user declared it (`localNetwork`) and the permission grants a host typed by the user.

use baku_core::plugins::ActivePlugin;
use bestiaire_secrets::SecretStore;
use serde_json::{json, Map, Value};

/// Items of a `list` setting.
pub fn items<'a>(
    plugin: &'a ActivePlugin,
    key: &str,
) -> impl Iterator<Item = &'a Map<String, Value>> {
    plugin
        .settings
        .get(key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
}

pub fn text<'a>(item: &'a Map<String, Value>, key: &str) -> &'a str {
    item.get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
}

fn flag(item: &Map<String, Value>, key: &str) -> bool {
    item.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// A secret field of an item (`<list>.<item>.<field>`), empty when it is not set, not granted
/// or when the keychain cannot be read (the site then works without its token).
pub fn secret(
    plugin: &ActivePlugin,
    secrets: &dyn SecretStore,
    list: &str,
    item: &str,
    field: &str,
) -> String {
    plugin
        .permissions
        .check_secret(&plugin.manifest.id, &format!("{list}.{item}.{field}"))
        .ok()
        .and_then(|key| secrets.get(&key).ok().flatten())
        .unwrap_or_default()
}

/// Local network allowed for an address: the permission grants it as a host the user typed.
fn granted(plugin: &ActivePlugin, url: &str) -> Option<bool> {
    plugin
        .permissions
        .check_url(url, &plugin.settings)
        .ok()
        .map(|grant| grant.local_network)
}

/// Jira or Confluence sites (`sites`: `name`, `baseUrl`, `deployment`, `auth`, `username`,
/// `token`, `defaultProject`, `localNetwork`) → `{ sites: [JiraSite | ConfluenceSite] }`.
pub fn atlassian(plugin: &ActivePlugin, secrets: &dyn SecretStore, project: bool) -> Value {
    let mut sites = Vec::new();
    for item in items(plugin, "sites") {
        let id = text(item, "id");
        let base = text(item, "baseUrl");
        if id.is_empty() || base.is_empty() {
            continue;
        }
        let Some(local) = granted(plugin, base) else {
            log::warn!(
                "{}: site {base} not granted by the plugin's permissions",
                plugin.manifest.id
            );
            continue;
        };
        let token = secret(plugin, secrets, "sites", id, "token");
        let auth = match text(item, "auth") {
            "none" => json!({ "type": "none" }),
            "bearer" => json!({ "type": "bearer", "token": token }),
            _ => json!({ "type": "basic", "username": text(item, "username"), "token": token }),
        };
        let mut site = json!({
            "id": id,
            "name": text(item, "name"),
            "baseUrl": base,
            "deployment": if text(item, "deployment") == "server" { "server" } else { "cloud" },
            "auth": auth,
            "localNetwork": local && flag(item, "localNetwork"),
        });
        let default_project = text(item, "defaultProject");
        if project && !default_project.is_empty() {
            site["defaultProject"] = json!(default_project);
        }
        sites.push(site);
    }
    json!({ "sites": sites })
}

/// GitHub accounts (`accounts`: `name`, `server` (empty: github.com), `token`,
/// `localNetwork`) → `{ accounts: [GitHubAccount] }`. github.com is reached through
/// `api.github.com`, an Enterprise Server through the address the user typed.
pub fn github(plugin: &ActivePlugin, secrets: &dyn SecretStore) -> Value {
    let mut accounts = Vec::new();
    for item in items(plugin, "accounts") {
        let id = text(item, "id");
        if id.is_empty() {
            continue;
        }
        let server = text(item, "server");
        let checked = if server.is_empty() {
            "https://api.github.com/"
        } else {
            server
        };
        let Some(local) = granted(plugin, checked) else {
            log::warn!(
                "{}: account {checked} not granted by the plugin's permissions",
                plugin.manifest.id
            );
            continue;
        };
        let token = secret(plugin, secrets, "accounts", id, "token");
        let auth = if token.is_empty() {
            json!({ "type": "none" })
        } else {
            json!({ "type": "pat", "token": token })
        };
        accounts.push(json!({
            "id": id,
            "name": text(item, "name"),
            "host": server,
            "auth": auth,
            "localNetwork": local && flag(item, "localNetwork"),
        }));
    }
    json!({ "accounts": accounts })
}
