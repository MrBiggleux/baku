//! Once: the integrations of #49 become the built-in plugins of #56, with nothing lost.
//!
//! - `connectors.json` (configuration folder): the Jira and Confluence sites and the GitHub
//!   accounts become the `sites` / `accounts` settings of `baku.jira`, `baku.confluence` and
//!   `baku.github`; their tokens move from `connector:<id>:<path>` to the plugin's keychain
//!   namespace (`plugin:<plugin>:sites.<item>.token`).
//! - `webhooks.json` (webhooks per workspace path): the `hooks` setting of `baku.webhooks`, each
//!   webhook keeping its workspace (`workspace` field); its address moves from
//!   `webhook:<workspace>:<id>` to `plugin:baku.webhooks:hooks.<item>.url`.
//!
//! A plugin that already has the setting keeps it (the migration never overwrites). The old
//! keychain entries are deleted only once the new ones are written, and the old files are kept
//! as `*.json.migrated` (which also marks the migration as done). Whether each integration was
//! turned on lived in the UI (`baku.integrations`): the UI moves it (`src/plugins/migrate.ts`).

use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use baku_core::plugins::manifest::is_item_id;
use baku_core::plugins::{secret_key, PluginRegistry};
use bestiaire_secrets::SecretStore;
use serde::Serialize;
use serde_json::{json, Map, Value};

use super::{CONFLUENCE, GITHUB, JIRA, WEBHOOKS};

/// What was moved, for the log and the tests.
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Migrated {
    pub sites: usize,
    pub accounts: usize,
    pub hooks: usize,
    pub secrets: usize,
}

fn read(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// An item id of a `list` setting from an old id (`acme.atlassian.net-0` → `acme-atlassian-net-0`),
/// unique among `taken`.
fn item_id(old: &str, index: usize, taken: &mut HashSet<String>) -> String {
    let mut id: String = old
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    id = id.trim_start_matches(['-', '_']).chars().take(28).collect();
    if !is_item_id(&id) {
        id = format!("item{index}");
    }
    let mut unique = id.clone();
    let mut n = 1;
    while !taken.insert(unique.clone()) {
        unique = format!("{id}-{n}");
        n += 1;
    }
    unique
}

fn text(value: &Value, key: &str) -> String {
    value[key].as_str().unwrap_or_default().to_owned()
}

/// A secret moved: written under its new key, then the old one deleted.
struct Moves<'a> {
    secrets: &'a dyn SecretStore,
    done: Vec<(String, String)>,
}

impl Moves<'_> {
    fn copy(&mut self, old: &str, new: &str) -> Result<(), String> {
        let value = self.secrets.get(old).map_err(|e| e.to_string())?;
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            self.secrets.set(new, &value).map_err(|e| e.to_string())?;
            self.done.push((old.to_owned(), new.to_owned()));
        }
        Ok(())
    }

    /// The old entries, deleted once everything was written.
    fn finish(self) -> usize {
        for (old, _) in &self.done {
            let _ = self.secrets.delete(old);
        }
        self.done.len()
    }
}

/// Jira or Confluence sites of `connectors.json` as items of `sites`.
fn sites(
    connector: &str,
    plugin: &str,
    config: &Value,
    moves: &mut Moves,
) -> Result<Vec<Value>, String> {
    let mut taken = HashSet::new();
    let mut items = Vec::new();
    for (index, site) in config["sites"].as_array().into_iter().flatten().enumerate() {
        let old = text(site, "id");
        let id = item_id(&old, index, &mut taken);
        let auth = &site["auth"];
        let mut item = Map::new();
        item.insert("id".into(), json!(id));
        item.insert("name".into(), json!(text(site, "name")));
        item.insert("baseUrl".into(), json!(text(site, "baseUrl")));
        item.insert(
            "deployment".into(),
            json!(if text(site, "deployment") == "server" {
                "server"
            } else {
                "cloud"
            }),
        );
        let kind = match auth["type"].as_str() {
            Some("none") => "none",
            Some("bearer") => "bearer",
            _ => "basic",
        };
        item.insert("auth".into(), json!(kind));
        item.insert("username".into(), json!(text(auth, "username")));
        item.insert(
            "localNetwork".into(),
            json!(site["localNetwork"].as_bool().unwrap_or(false)),
        );
        if let Some(project) = site["defaultProject"].as_str().filter(|p| !p.is_empty()) {
            item.insert("defaultProject".into(), json!(project));
        }
        let segment = if old.is_empty() {
            index.to_string()
        } else {
            old
        };
        moves.copy(
            &format!("connector:{connector}:sites/{segment}/auth/token"),
            &secret_key(plugin, &format!("sites.{id}.token")),
        )?;
        items.push(Value::Object(item));
    }
    Ok(items)
}

/// GitHub accounts of `connectors.json` as items of `accounts`.
fn accounts(config: &Value, moves: &mut Moves) -> Result<Vec<Value>, String> {
    let mut taken = HashSet::new();
    let mut items = Vec::new();
    for (index, account) in config["accounts"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        let old = text(account, "id");
        let id = item_id(&old, index, &mut taken);
        let host = text(account, "host");
        let server = if host.is_empty() || host == "github.com" {
            String::new()
        } else if host.contains("://") {
            host
        } else {
            format!("https://{host}")
        };
        items.push(json!({
            "id": id,
            "name": text(account, "name"),
            "server": server,
            "localNetwork": account["localNetwork"].as_bool().unwrap_or(false),
        }));
        let segment = if old.is_empty() {
            index.to_string()
        } else {
            old
        };
        moves.copy(
            &format!("connector:github:accounts/{segment}/auth/token"),
            &secret_key(GITHUB, &format!("accounts.{id}.token")),
        )?;
    }
    Ok(items)
}

/// Webhooks of every workspace (`webhooks.json`) as items of `hooks`.
fn hooks(all: &Value, moves: &mut Moves) -> Result<Vec<Value>, String> {
    let mut taken = HashSet::new();
    let mut items = Vec::new();
    for (workspace, list) in all.as_object().into_iter().flatten() {
        for hook in list.as_array().into_iter().flatten() {
            let old = text(hook, "id");
            let id = item_id(&old, items.len(), &mut taken);
            let events: Vec<&str> = hook["events"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            let service = hook["kind"]
                .as_str()
                .filter(|kind| matches!(*kind, "slack" | "discord" | "generic"))
                .unwrap_or("teams");
            items.push(json!({
                "id": id,
                "name": text(hook, "name"),
                "service": service,
                "build": events.contains(&"build"),
                "tests": events.contains(&"test"),
                "debug": events.contains(&"debug"),
                "failuresOnly": hook["failuresOnly"].as_bool().unwrap_or(false),
                "enabled": hook["enabled"].as_bool().unwrap_or(true),
                "workspace": workspace,
            }));
            moves.copy(
                &format!("webhook:{workspace}:{old}"),
                &secret_key(WEBHOOKS, &format!("hooks.{id}.url")),
            )?;
        }
    }
    Ok(items)
}

/// The plugin already has a value for `key` (set by the user since): left as it is.
fn has(registry: &PluginRegistry, plugin: &str, key: &str) -> Result<bool, String> {
    let info = registry.get(plugin, None).map_err(|e| e.to_string())?;
    Ok(info.settings.contains_key(key))
}

fn save(
    registry: &PluginRegistry,
    plugin: &str,
    key: &str,
    items: Vec<Value>,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let mut values = BTreeMap::new();
    values.insert(key.to_owned(), Value::Array(items));
    registry
        .set_settings(plugin, values)
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Moves the settings of #49 found in `config_dir` (nothing when already done). On a failure
/// (keychain unavailable…) nothing old is deleted and it is tried again at the next start.
pub fn run(
    config_dir: &Path,
    registry: &PluginRegistry,
    secrets: &dyn SecretStore,
) -> Result<Migrated, String> {
    let mut migrated = Migrated::default();
    let connectors = config_dir.join("connectors.json");
    if let Some(all) = read(&connectors) {
        let mut moves = Moves {
            secrets,
            done: Vec::new(),
        };
        let mut plan = Vec::new();
        for (connector, plugin) in [("jira", JIRA), ("confluence", CONFLUENCE)] {
            if !has(registry, plugin, "sites")? {
                let items = sites(connector, plugin, &all[connector], &mut moves)?;
                migrated.sites += items.len();
                plan.push((plugin, "sites", items));
            }
        }
        if !has(registry, GITHUB, "accounts")? {
            let items = accounts(&all["github"], &mut moves)?;
            migrated.accounts = items.len();
            plan.push((GITHUB, "accounts", items));
        }
        for (plugin, key, items) in plan {
            save(registry, plugin, key, items)?;
        }
        migrated.secrets += moves.finish();
        std::fs::rename(&connectors, connectors.with_extension("json.migrated"))
            .map_err(|e| e.to_string())?;
    }
    let webhooks = config_dir.join("webhooks.json");
    if let Some(all) = read(&webhooks) {
        let mut moves = Moves {
            secrets,
            done: Vec::new(),
        };
        if !has(registry, WEBHOOKS, "hooks")? {
            let items = hooks(&all, &mut moves)?;
            migrated.hooks = items.len();
            save(registry, WEBHOOKS, "hooks", items)?;
        }
        migrated.secrets += moves.finish();
        std::fs::rename(&webhooks, webhooks.with_extension("json.migrated"))
            .map_err(|e| e.to_string())?;
    }
    Ok(migrated)
}
