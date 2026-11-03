//! Webhook notifications of a workspace (issue #49): at the end of a build, a test run or a
//! debug session, a message to Microsoft Teams (Workflows, adaptive card), Slack, Discord or
//! any service taking JSON (`generic`). Sent by the kit's `webhook` connector (public internet
//! only, never sent twice).
//!
//! The settings of each workspace are in `webhooks.json` (application configuration folder,
//! never in the solution); the address of a webhook carries its secret (Slack, Teams and
//! Discord addresses are credentials), so it goes to the OS keychain (`webhook:<workspace>:<id>`)
//! and the UI only sees `hasUrl` and the host. The texts come translated from the UI.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use bestiaire_connectors::{Connector, Error, ErrorCode};
use bestiaire_net::reqwest::Url;
use bestiaire_secrets::SecretStore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::store::write_json;
use super::{Connectors, LazyConnectors};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HookKind {
    Teams,
    Slack,
    Discord,
    Generic,
}

/// What ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HookEvent {
    Build,
    Test,
    Debug,
}

/// A webhook as kept in `webhooks.json` (its address is in the keychain).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hook {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub kind: HookKind,
    #[serde(default)]
    pub events: Vec<HookEvent>,
    /// Failures only (a build that succeeds says nothing).
    #[serde(default)]
    pub failures_only: bool,
    #[serde(default = "enabled")]
    pub enabled: bool,
    /// Host of the address, shown by the UI (`hooks.slack.com`).
    #[serde(default)]
    pub host: String,
}

fn enabled() -> bool {
    true
}

/// A webhook sent by the UI: `url` empty keeps the saved address of the same id.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookInput {
    #[serde(flatten)]
    pub hook: Hook,
    #[serde(default)]
    pub url: String,
}

/// A webhook for the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HookView {
    #[serde(flatten)]
    pub hook: Hook,
    pub has_url: bool,
}

/// End of a build, a test run or a debug session, with texts translated by the UI.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub event: HookEvent,
    /// `succeeded`, `failed` or `stopped`.
    pub status: String,
    /// One line: "Build of Contoso.Shop.sln failed".
    pub title: String,
    /// More lines (errors, duration…), may be empty.
    #[serde(default)]
    pub text: String,
    /// Name of the workspace.
    #[serde(default)]
    pub workspace: String,
    #[serde(default)]
    pub duration_ms: Option<u64>,
}

/// Result of one webhook: the status answered by the service, or the error.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Delivery {
    pub hook_id: String,
    pub status: Option<u16>,
    pub error: Option<Error>,
}

pub struct WebhookStore {
    path: PathBuf,
    secrets: Arc<dyn SecretStore>,
    lock: Mutex<()>,
}

fn secret_key(workspace: &str, id: &str) -> String {
    format!("webhook:{workspace}:{id}")
}

impl WebhookStore {
    pub fn new(path: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            path,
            secrets,
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> BTreeMap<String, Vec<Hook>> {
        std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn hooks(&self, workspace: &str) -> Vec<Hook> {
        self.read().remove(workspace).unwrap_or_default()
    }

    pub fn view(&self, workspace: &str) -> Vec<HookView> {
        self.hooks(workspace)
            .into_iter()
            .map(|hook| HookView {
                has_url: self
                    .secrets
                    .get(&secret_key(workspace, &hook.id))
                    .ok()
                    .flatten()
                    .is_some_and(|u| !u.is_empty()),
                hook,
            })
            .collect()
    }

    pub fn url(&self, workspace: &str, id: &str) -> Result<Option<String>, Error> {
        Ok(self.secrets.get(&secret_key(workspace, id))?)
    }

    /// Replaces the webhooks of a workspace: new addresses to the keychain (checked: http(s)
    /// only), those of removed webhooks deleted.
    pub fn save(&self, workspace: &str, input: Vec<HookInput>) -> Result<Vec<HookView>, Error> {
        let _guard = self.lock.lock().unwrap_or_else(|p| p.into_inner());
        let mut all = self.read();
        let previous = all.remove(workspace).unwrap_or_default();
        let mut hooks = Vec::with_capacity(input.len());
        for HookInput { mut hook, url } in input {
            if hook.id.trim().is_empty() {
                return Err(Error::invalid_input("id"));
            }
            let url = url.trim();
            if !url.is_empty() {
                let parsed = Url::parse(url)
                    .ok()
                    .filter(|u| matches!(u.scheme(), "http" | "https"))
                    .ok_or_else(|| Error::new(ErrorCode::InvalidUrl).subject(&hook.name))?;
                hook.host = parsed.host_str().unwrap_or_default().to_owned();
                self.secrets.set(&secret_key(workspace, &hook.id), url)?;
            } else if let Some(old) = previous.iter().find(|h| h.id == hook.id) {
                hook.host = old.host.clone();
            }
            hooks.push(hook);
        }
        for old in &previous {
            if !hooks.iter().any(|h| h.id == old.id) {
                self.secrets.delete(&secret_key(workspace, &old.id))?;
            }
        }
        if hooks.is_empty() {
            all.remove(workspace);
        } else {
            all.insert(workspace.to_owned(), hooks);
        }
        write_json(&self.path, &all)?;
        drop(_guard);
        Ok(self.view(workspace))
    }
}

/// Body sent to a service for a notification.
pub fn payload(kind: HookKind, n: &Notification) -> Value {
    let lines = |bold: &dyn Fn(&str) -> String| {
        let mut text = bold(&n.title);
        if !n.text.trim().is_empty() {
            text.push('\n');
            text.push_str(n.text.trim());
        }
        text
    };
    match kind {
        HookKind::Slack => json!({ "text": lines(&|t| format!("*{t}*")) }),
        HookKind::Discord => json!({ "content": lines(&|t| format!("**{t}**")) }),
        // Teams "Workflows" (Power Automate) webhooks take an adaptive card in a message.
        HookKind::Teams => {
            let mut body = vec![json!({
                "type": "TextBlock", "text": n.title, "weight": "Bolder", "size": "Medium", "wrap": true,
                "color": if n.status == "failed" { "Attention" } else { "Good" },
            })];
            if !n.text.trim().is_empty() {
                body.push(json!({ "type": "TextBlock", "text": n.text.trim(), "wrap": true }));
            }
            if !n.workspace.is_empty() {
                body.push(json!({ "type": "TextBlock", "text": n.workspace, "isSubtle": true, "spacing": "None" }));
            }
            json!({
                "type": "message",
                "attachments": [{
                    "contentType": "application/vnd.microsoft.card.adaptive",
                    "content": {
                        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
                        "type": "AdaptiveCard",
                        "version": "1.4",
                        "body": body,
                    },
                }],
            })
        }
        HookKind::Generic => json!({
            "app": "Baku",
            "event": n.event,
            "status": n.status,
            "title": n.title,
            "text": n.text,
            "workspace": n.workspace,
            "durationMs": n.duration_ms,
        }),
    }
}

/// Webhooks of a workspace concerned by a notification (`only`: that one, enabled or not, to
/// test it).
pub fn targets<'a>(hooks: &'a [Hook], n: &Notification, only: Option<&str>) -> Vec<&'a Hook> {
    hooks
        .iter()
        .filter(|h| match only {
            Some(id) => h.id == id,
            None => {
                h.enabled
                    && h.events.contains(&n.event)
                    && (!h.failures_only || n.status == "failed")
            }
        })
        .collect()
}

impl Connectors {
    pub(super) async fn notify(
        &self,
        workspace: &str,
        notification: &Notification,
        only: Option<&str>,
    ) -> Vec<Delivery> {
        let hooks = self.webhooks.hooks(workspace);
        let mut out = Vec::new();
        for hook in targets(&hooks, notification, only) {
            let result = async {
                let url = self
                    .webhooks
                    .url(workspace, &hook.id)?
                    .filter(|u| !u.is_empty())
                    .ok_or_else(|| Error::invalid_input("url").subject(&hook.name))?;
                let input = json!({ "url": url, "payload": payload(hook.kind, notification) });
                self.webhook.invoke("post", input).await
            }
            .await;
            out.push(match result {
                Ok(reply) => Delivery {
                    hook_id: hook.id.clone(),
                    status: reply["status"].as_u64().map(|s| s as u16),
                    error: None,
                },
                Err(error) => Delivery {
                    hook_id: hook.id.clone(),
                    status: None,
                    error: Some(error),
                },
            });
        }
        out
    }
}

type State<'a> = tauri::State<'a, LazyConnectors>;

/// Webhooks of a workspace (`workspace`: path of what was opened), without their addresses.
#[tauri::command]
pub fn webhooks_get(state: State<'_>, workspace: String) -> Vec<HookView> {
    state.get().webhooks.view(&workspace)
}

#[tauri::command]
pub fn webhooks_set(
    state: State<'_>,
    workspace: String,
    hooks: Vec<HookInput>,
) -> Result<Vec<HookView>, Error> {
    state.get().webhooks.save(&workspace, hooks)
}

/// Sends a notification to the webhooks of a workspace concerned (`only`: one of them, a test).
#[tauri::command]
pub async fn webhooks_send(
    state: State<'_>,
    workspace: String,
    notification: Notification,
    only: Option<String>,
) -> Result<Vec<Delivery>, Error> {
    Ok(state
        .get()
        .notify(&workspace, &notification, only.as_deref())
        .await)
}
