//! `github` service of the built-in CodeQL plugin (issue #52): GitHub code scanning alerts of the
//! workspace's repository through the kit's GitHub connector (`bestiaire-connectors`), shown as
//! findings next to the local CodeQL results; dismiss (false positive, won't fix, used in tests)
//! or reopen one.
//!
//! **Whose token.** The account of the built-in GitHub plugin (its `accounts` setting, issue #56;
//! the GitHub integration of #49 before) whose host is the repository's, when there is one: its
//! token stays in the kit's connector (the JSON actions are called with its `accountId`),
//! neither the plugin nor this service read it. Else the plugin's own keychain entry
//! `github-token` (a personal access token typed in the plugin's settings). The GitHub plugin's
//! account is used only by a built-in plugin whose approved permissions name the `github`
//! service (`services: ["github"]`, shown as "reach GitHub with the accounts of the GitHub
//! plugin"), and only towards a host of its `network` permission (`api.github.com`, or the
//! server typed in its `githubServer` setting for GitHub Enterprise Server). Reading alerts
//! needs the `security_events` scope (classic token) or "Code scanning alerts: read"
//! (fine-grained), dismissing them "write". This is part of the `github` service of
//! `connectors::GitHubService` (methods `repository`, `alerts`, `update`).
//!
//! Methods: `repository {}`, `alerts { state?, ref? }` (`ref`: `current`, the default, for the
//! checked-out branch, falling back to the default branch when it has no analysis), `update {
//! number, state, reason?, comment? }`.

use std::path::Path;
use std::sync::{Arc, OnceLock};

use baku_core::plugins::kit::{self, param, required, text, unknown};
use baku_core::plugins::sarif::relative_path;
use baku_core::plugins::services::{PluginService, ServiceContext};
use baku_core::{Error, ErrorCode};
use bestiaire_connectors::github::{
    AlertQuery, AlertUpdate, CodeScanningAlert, CodeScanningAlertList, GitHubAccount, GitHubApi,
    GitHubConfig, RepoRef,
};
use bestiaire_connectors::Connector;
use serde_json::{json, Value};

use crate::connectors::repo;

/// The kit's GitHub connector with the GitHub plugin's accounts, when the user added one.
pub type Integration = Arc<dyn Fn() -> Option<Arc<dyn Connector>> + Send + Sync>;

/// An error of the connectors, with the kit's code.
pub fn kit_error(e: bestiaire_connectors::Error) -> Error {
    Error {
        code: ErrorCode::Kit(e.code.as_str()),
        subject: e.subject,
        detail: e.detail,
    }
}

/// Web host and `owner/name` of a remote URL: `https://github.com/o/r.git` and
/// `https://ghe.acme.fr:8443/o/r` (port kept), `git@github.com:o/r` and
/// `ssh://git@host:22/o/r.git` (SSH port dropped), `http://host/o/r` (kept as an origin
/// `http://host`, a server without TLS).
pub fn github_remote(url: &str) -> Option<(String, String)> {
    let url = url.trim().trim_end_matches('/').trim_end_matches(".git");
    let (scheme, rest) = match url.split_once("://") {
        Some((scheme, rest)) => (scheme.to_ascii_lowercase(), rest.to_owned()),
        None => {
            // scp-like: git@host:owner/repo
            let (host, path) = url.split_once(':')?;
            ("ssh".to_owned(), format!("{host}/{path}"))
        }
    };
    let (authority, path) = rest.split_once('/')?;
    let authority = authority
        .rsplit_once('@')
        .map_or(authority, |(_, h)| h)
        .to_ascii_lowercase();
    let host = match scheme.as_str() {
        "https" => authority,
        "http" => format!("http://{authority}"),
        _ => authority.split(':').next()?.to_owned(),
    };
    let mut parts = path.split('/').filter(|p| !p.is_empty());
    let (owner, name) = (parts.next()?, parts.next()?);
    if parts.next().is_some() || host.is_empty() {
        return None;
    }
    Some((host, format!("{owner}/{name}")))
}

/// Account to use and how.
enum Via {
    /// An account of the integration (its id).
    Integration(Arc<dyn Connector>, String),
    /// The plugin's own token.
    Token(GitHubAccount),
}

struct Repository {
    host: String,
    repo: RepoRef,
    /// Workspace root relative to the repository root (`src/Api`, `''`).
    prefix: String,
    branch: Option<String>,
}

pub struct CodeScanningService {
    integration: Integration,
    api: OnceLock<GitHubApi>,
}

impl CodeScanningService {
    pub fn new(integration: Integration) -> Self {
        Self {
            integration,
            api: OnceLock::new(),
        }
    }

    fn api(&self) -> &GitHubApi {
        self.api
            .get_or_init(|| GitHubApi::new(kit::client_config()))
    }

    fn repository(context: &ServiceContext) -> Result<Repository, Error> {
        let root = context.root()?;
        let info = repo::read(root);
        let (host, repo) = info
            .remotes
            .iter()
            .find_map(|r| github_remote(&r.url))
            .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("git remote"))?;
        let repo = RepoRef::parse(&repo).map_err(kit_error)?;
        Ok(Repository {
            host,
            repo,
            prefix: info.prefix,
            branch: info.branch,
        })
    }

    /// The integration's account of `host`, else the plugin's token; checked against `network`.
    fn via(&self, context: &ServiceContext, host: &str) -> Result<Via, Error> {
        let check = |account: &GitHubAccount| {
            context
                .plugin
                .permissions
                .check_url(&format!("{}/", account.api_url()), &context.plugin.settings)
        };
        if let Some(connector) = (self.integration)() {
            let config: GitHubConfig = connector
                .config()
                .and_then(|c| serde_json::from_value(c).ok())
                .unwrap_or_default();
            let name = host.strip_prefix("http://").unwrap_or(host);
            if let Some(account) = config
                .accounts
                .into_iter()
                .find(|a| a.host_name().eq_ignore_ascii_case(name))
            {
                check(&account)?;
                return Ok(Via::Integration(connector, account.id));
            }
        }
        let token = context.secret("github-token")?.ok_or_else(|| {
            Error::new(ErrorCode::Kit("noSite"))
                .subject("github")
                .detail(host.to_owned())
        })?;
        let account = GitHubAccount::with_token(host, token).map_err(kit_error)?;
        let grant = check(&account)?;
        Ok(Via::Token(account.local_network(grant.local_network)))
    }

    fn list(
        &self,
        context: &ServiceContext,
        via: &Via,
        repo: &RepoRef,
        query: &AlertQuery,
    ) -> Result<CodeScanningAlertList, Error> {
        kit::block_on(context.cancel, async {
            match via {
                Via::Integration(connector, id) => {
                    let mut input = serde_json::to_value(query).unwrap_or_default();
                    input["accountId"] = json!(id);
                    input["repo"] = json!(repo.to_string());
                    let value = connector
                        .invoke("code_scanning_alerts", input)
                        .await
                        .map_err(kit_error)?;
                    serde_json::from_value(value).map_err(|e| {
                        Error::new(ErrorCode::InvalidData)
                            .subject("code scanning")
                            .detail(e)
                    })
                }
                Via::Token(account) => self
                    .api()
                    .code_scanning_alerts(account, repo, query)
                    .await
                    .map_err(kit_error),
            }
        })
    }

    fn alerts(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let repository = Self::repository(context)?;
        let via = self.via(context, &repository.host)?;
        let reference = match text(params, "ref").unwrap_or("current") {
            "current" => repository
                .branch
                .as_ref()
                .map(|b| format!("refs/heads/{b}")),
            "default" => None,
            other => Some(other.to_owned()),
        };
        let mut query = AlertQuery {
            state: Some(text(params, "state").unwrap_or("open").to_owned()),
            reference: reference.clone(),
            tool_name: text(params, "toolName").map(str::to_owned),
            ..AlertQuery::default()
        };
        let list = match self.list(context, &via, &repository.repo, &query) {
            // No analysis of that branch: the alerts of the default branch.
            Err(e) if reference.is_some() && e.code == ErrorCode::Kit("notFound") => {
                query.reference = None;
                self.list(context, &via, &repository.repo, &query)?
            }
            other => other?,
        };
        let root = context.root()?;
        let mut batch = to_findings(&list.items, &repository.prefix, root);
        batch["repo"] = json!(repository.repo.to_string());
        batch["host"] = json!(repository.host);
        batch["ref"] = json!(query.reference);
        batch["truncated"] = json!(list.truncated);
        batch["via"] = json!(match via {
            Via::Integration(..) => "integration",
            Via::Token(_) => "token",
        });
        Ok(batch)
    }

    fn update(&self, context: &ServiceContext, params: &Value) -> Result<Value, Error> {
        let repository = Self::repository(context)?;
        let via = self.via(context, &repository.host)?;
        let number: u64 = param(params, "number")?;
        let update = AlertUpdate {
            state: required(params, "state")?.to_owned(),
            dismissed_reason: params
                .get("reason")
                .filter(|r| !r.is_null())
                .map(|r| serde_json::from_value(r.clone()))
                .transpose()
                .map_err(|e| {
                    Error::new(ErrorCode::InvalidData)
                        .subject("reason")
                        .detail(e)
                })?,
            dismissed_comment: text(params, "comment").map(str::to_owned),
        };
        let alert: CodeScanningAlert = kit::block_on(context.cancel, async {
            match &via {
                Via::Integration(connector, id) => {
                    let mut input = serde_json::to_value(&update).unwrap_or_default();
                    input["accountId"] = json!(id);
                    input["repo"] = json!(repository.repo.to_string());
                    input["number"] = json!(number);
                    let value = connector
                        .invoke("update_code_scanning_alert", input)
                        .await
                        .map_err(kit_error)?;
                    serde_json::from_value(value).map_err(|e| {
                        Error::new(ErrorCode::InvalidData)
                            .subject("code scanning")
                            .detail(e)
                    })
                }
                Via::Token(account) => self
                    .api()
                    .update_code_scanning_alert(account, &repository.repo, number, &update)
                    .await
                    .map_err(kit_error),
            }
        })?;
        Ok(json!({ "number": alert.number, "state": alert.state }))
    }
}

fn score(level: Option<&str>) -> Option<f64> {
    match level? {
        "critical" => Some(9.5),
        "high" => Some(7.5),
        "medium" => Some(5.0),
        "low" => Some(2.5),
        _ => None,
    }
}

/// Alerts as a findings batch of the plugin API (paths relative to the workspace root).
fn to_findings(alerts: &[CodeScanningAlert], prefix: &str, root: &Path) -> Value {
    let mut rules: Vec<Value> = Vec::new();
    let mut findings = Vec::new();
    for alert in alerts {
        let rule = &alert.rule;
        if !rules.iter().any(|r| r["id"] == rule.id) {
            let mut value = json!({ "id": rule.id, "tags": rule.tags });
            if let Some(name) = &rule.name {
                value["name"] = json!(name);
            }
            if let Some(description) = &rule.description {
                value["shortDescription"] = json!(description);
            }
            if let Some(help) = rule.help.as_ref().or(rule.full_description.as_ref()) {
                value["helpMarkdown"] = json!(help);
            }
            if let Some(uri) = &rule.help_uri {
                value["helpUri"] = json!(uri);
            }
            if let Some(score) = score(rule.security_severity_level.as_deref()) {
                value["securitySeverity"] = json!(score);
            }
            if let Some(level) = rule.severity.as_deref() {
                value["level"] = json!(if level == "none" { "note" } else { level });
            }
            rules.push(value);
        }
        let instance = alert.most_recent_instance.as_ref();
        let location = instance.and_then(|i| i.location.as_ref()).map(|l| {
            // Repository path → workspace path.
            let path = match prefix.trim_matches('/') {
                "" => l.path.clone(),
                prefix => l
                    .path
                    .strip_prefix(&format!("{prefix}/"))
                    .map(str::to_owned)
                    .unwrap_or_else(|| relative_path(&l.path, root)),
            };
            let mut place = json!({ "path": path, "startLine": l.start_line.unwrap_or(1) });
            if let Some(c) = l.start_column {
                place["startColumn"] = json!(c);
            }
            if let Some(e) = l.end_line {
                place["endLine"] = json!(e);
            }
            if let Some(c) = l.end_column {
                place["endColumn"] = json!(c);
            }
            place
        });
        let actions: &[&str] = if alert.state == "open" {
            &[
                "dismissFalsePositive",
                "dismissWontFix",
                "dismissUsedInTests",
            ]
        } else if alert.state == "dismissed" {
            &["reopen"]
        } else {
            &[]
        };
        let level = match alert.severity.as_str() {
            "critical" | "high" => "error",
            "medium" => "warning",
            _ => "note",
        };
        let mut finding = json!({
            "id": format!("gh-{}", alert.number),
            "ruleId": rule.id,
            "level": level,
            "message": instance
                .and_then(|i| i.message.clone())
                .or_else(|| rule.description.clone())
                .unwrap_or_default(),
            "locations": location.into_iter().collect::<Vec<_>>(),
            "fingerprints": { "githubAlert": alert.number.to_string() },
            "url": alert.url,
            "status": alert.state,
            "actions": actions,
        });
        if let Some(score) = score(rule.security_severity_level.as_deref()) {
            finding["securitySeverity"] = json!(score);
        }
        findings.push(finding);
    }
    json!({ "rules": rules, "findings": findings })
}

impl PluginService for CodeScanningService {
    fn name(&self) -> &'static str {
        "github"
    }

    fn public(&self) -> bool {
        false
    }

    fn call(&self, context: &ServiceContext, method: &str, params: Value) -> Result<Value, Error> {
        match method {
            "repository" => {
                let repository = Self::repository(context)?;
                let via = self.via(context, &repository.host).ok().map(|v| match v {
                    Via::Integration(..) => "integration",
                    Via::Token(_) => "token",
                });
                Ok(json!({
                    "host": repository.host,
                    "repo": repository.repo.to_string(),
                    "branch": repository.branch,
                    "via": via,
                }))
            }
            "alerts" => self.alerts(context, &params),
            "update" => self.update(context, &params),
            _ => Err(unknown("github", method)),
        }
    }
}

#[cfg(test)]
mod tests;
