//! The `github` service against a fake GitHub server (local `TcpListener`): the integration's
//! account, the plugin's own token, the network permission, the fallback to the default branch.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use baku_core::plugins::manifest::Manifest;
use baku_core::plugins::{ActivePlugin, Permissions, PluginSource};
use bestiaire_connectors::GitHubConnector;
use serde_json::json;

use super::*;

type Seen = Arc<Mutex<Vec<String>>>;

fn serve(route: impl Fn(&str) -> (u16, String) + Send + 'static) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen: Seen = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut data = Vec::new();
            let mut buffer = [0; 8192];
            loop {
                let n = stream.read(&mut buffer).unwrap_or(0);
                if n == 0 {
                    break;
                }
                data.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&data);
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text[..end]
                        .lines()
                        .find_map(|l| {
                            l.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                        })
                        .unwrap_or(0);
                    if data.len() >= end + 4 + length {
                        break;
                    }
                }
            }
            let text = String::from_utf8_lossy(&data).into_owned();
            let line = text.lines().next().unwrap_or_default();
            let request = line.rsplit_once(' ').map(|(r, _)| r).unwrap_or(line);
            let auth = text
                .lines()
                .find_map(|l| {
                    l.strip_prefix("authorization: ")
                        .or(l.strip_prefix("Authorization: "))
                })
                .unwrap_or("-");
            let body = text.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("");
            log.lock()
                .unwrap()
                .push(format!("{request} | {auth} | {body}"));
            let (status, reply) = route(request);
            let _ = write!(
                stream,
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                reply.len()
            );
        }
    });
    (base, seen)
}

fn alert(number: u64, state: &str) -> Value {
    json!({
        "number": number, "state": state,
        "html_url": format!("https://github.com/acme/shop/security/code-scanning/{number}"),
        "created_at": "2026-10-01T10:00:00Z",
        "rule": { "id": "cs/sql-injection", "name": "cs/sql-injection", "severity": "error",
                  "security_severity_level": "high", "description": "SQL query built from user-controlled sources",
                  "tags": ["security"] },
        "tool": { "name": "CodeQL", "version": "2.19.3" },
        "most_recent_instance": {
            "ref": "refs/heads/main", "state": state, "category": "/language:csharp",
            "message": { "text": "This query depends on a user-provided value." },
            "location": { "path": "src/Api/Controllers/OrdersController.cs", "start_line": 27, "end_line": 27,
                          "start_column": 28, "end_column": 77 }
        }
    })
}

fn route(request: &str) -> (u16, String) {
    if request.contains("ref=refs%2Fheads%2Ffeature") {
        return (404, json!({ "message": "no analysis found" }).to_string());
    }
    if request.starts_with("PATCH /api/v3/repos/acme/shop/code-scanning/alerts/3") {
        return (200, alert(3, "dismissed").to_string());
    }
    if request.starts_with("GET /api/v3/repos/acme/shop/code-scanning/alerts") {
        return (
            200,
            json!([alert(3, "open"), alert(4, "dismissed")]).to_string(),
        );
    }
    (404, json!({ "message": "Not Found" }).to_string())
}

/// A clone of `acme/shop` on the fake server, the workspace in `src/Api`.
fn checkout(base: &str, branch: &str) -> (tempfile::TempDir, PathBuf) {
    let temp = tempfile::tempdir().unwrap();
    let git = temp.path().join(".git");
    std::fs::create_dir_all(&git).unwrap();
    std::fs::write(git.join("HEAD"), format!("ref: refs/heads/{branch}\n")).unwrap();
    std::fs::write(
        git.join("config"),
        format!("[remote \"origin\"]\n\turl = {base}/acme/shop.git\n"),
    )
    .unwrap();
    let root = temp.path().join("src/Api");
    std::fs::create_dir_all(&root).unwrap();
    (temp, root)
}

fn plugin(base: &str, network: &[&str]) -> ActivePlugin {
    let manifest = Manifest::parse(
        &json!({
            "id": "baku.codeql", "name": "CodeQL", "version": "1.0.0", "license": "MIT",
            "engines": { "baku": ">=0.1.0", "api": "^1.0.0" }, "main": "main.js",
            "activationEvents": ["onCommand:alerts"],
            "contributes": {
                "commands": [{ "id": "alerts", "title": "Alerts" }],
                "settings": [{ "key": "githubServer", "type": "url", "title": "GitHub" }]
            }
        })
        .to_string(),
        "0.1.0",
    )
    .unwrap();
    let mut settings = std::collections::BTreeMap::new();
    settings.insert("githubServer".to_owned(), json!(base));
    ActivePlugin {
        manifest,
        dir: PathBuf::from("/plugins/codeql"),
        source: PluginSource::Builtin,
        permissions: Permissions {
            network: network.iter().map(|n| (*n).to_owned()).collect(),
            secrets: vec!["github-token".into()],
            services: vec!["github".into()],
            ..Permissions::default()
        },
        settings,
    }
}

fn integration(base: &str) -> Integration {
    let github = Arc::new(GitHubConnector::new(kit::client_config()));
    github
        .configure(json!({ "accounts": [{
            "id": "work", "host": base, "localNetwork": true,
            "auth": { "type": "pat", "token": "ghp_integration" }
        }] }))
        .unwrap();
    Arc::new(move || Some(github.clone() as Arc<dyn Connector>))
}

#[test]
fn remotes_of_github() {
    assert_eq!(
        github_remote("git@github.com:acme/shop.git"),
        Some(("github.com".into(), "acme/shop".into()))
    );
    assert_eq!(
        github_remote("https://user@ghe.acme.fr:8443/acme/shop"),
        Some(("ghe.acme.fr:8443".into(), "acme/shop".into()))
    );
    assert_eq!(
        github_remote("ssh://git@github.com:22/acme/shop.git"),
        Some(("github.com".into(), "acme/shop".into()))
    );
    assert_eq!(
        github_remote("https://dev.azure.com/acme/shop/_git/shop"),
        None
    );
}

#[test]
fn alerts_with_the_integration_account_as_findings() {
    let (base, seen) = serve(route);
    let (_temp, root) = checkout(&base, "main");
    let p = plugin(&base, &["api.github.com", "setting:githubServer"]);
    let context = ServiceContext::new(&p, Some(&root), None);
    let service = CodeScanningService::new(integration(&base));
    let batch = service.call(&context, "alerts", json!({})).unwrap();
    assert_eq!(batch["via"], "integration");
    assert_eq!(batch["repo"], "acme/shop");
    assert_eq!(batch["ref"], "refs/heads/main");
    let findings = batch["findings"].as_array().unwrap();
    assert_eq!(findings.len(), 2);
    assert_eq!(findings[0]["id"], "gh-3");
    assert_eq!(findings[0]["level"], "error");
    assert_eq!(findings[0]["securitySeverity"], 7.5);
    // Repository path → workspace path (the workspace is `src/Api`).
    assert_eq!(
        findings[0]["locations"][0]["path"],
        "Controllers/OrdersController.cs"
    );
    assert_eq!(
        findings[0]["actions"],
        json!([
            "dismissFalsePositive",
            "dismissWontFix",
            "dismissUsedInTests"
        ])
    );
    assert_eq!(findings[1]["actions"], json!(["reopen"]));
    assert_eq!(batch["rules"][0]["id"], "cs/sql-injection");
    let updated = service
        .call(
            &context,
            "update",
            json!({ "number": 3, "state": "dismissed", "reason": "false-positive", "comment": "checked" }),
        )
        .unwrap();
    assert_eq!(updated["state"], "dismissed");
    let seen = seen.lock().unwrap().join("\n");
    assert!(seen.contains("Bearer ghp_integration") || seen.contains("token ghp_integration"));
    assert!(seen.contains("\"dismissed_reason\":\"false positive\""));
}

#[test]
fn a_branch_without_analysis_shows_the_default_branch() {
    let (base, _) = serve(route);
    let (_temp, root) = checkout(&base, "feature/x");
    let p = plugin(&base, &["setting:githubServer"]);
    let context = ServiceContext::new(&p, Some(&root), None);
    let batch = CodeScanningService::new(integration(&base))
        .call(&context, "alerts", json!({}))
        .unwrap();
    assert_eq!(batch["ref"], Value::Null);
    assert_eq!(batch["findings"].as_array().unwrap().len(), 2);
}

#[test]
fn the_plugin_token_and_the_network_permission() {
    let (base, seen) = serve(route);
    let (_temp, root) = checkout(&base, "main");
    let none: Integration = Arc::new(|| None);
    // No integration account, no token of the plugin: set one up.
    let p = plugin(&base, &["setting:githubServer"]);
    let context = ServiceContext::new(&p, Some(&root), None);
    let service = CodeScanningService::new(none.clone());
    assert_eq!(
        service
            .call(&context, "alerts", json!({}))
            .unwrap_err()
            .code,
        ErrorCode::Kit("noSite")
    );
    let token = |key: &str| -> Result<Option<String>, Error> {
        Ok((key == "plugin:baku.codeql:github-token").then(|| "ghp_plugin".to_owned()))
    };
    let mut context = ServiceContext::new(&p, Some(&root), None);
    context.secrets = &token;
    let batch = service.call(&context, "alerts", json!({})).unwrap();
    assert_eq!(batch["via"], "token");
    assert!(seen
        .lock()
        .unwrap()
        .iter()
        .any(|r| r.contains("ghp_plugin")));
    // A host the permission does not name is refused before any request.
    let denied = plugin(&base, &["api.github.com"]);
    let mut context = ServiceContext::new(&denied, Some(&root), None);
    context.secrets = &token;
    assert_eq!(
        CodeScanningService::new(integration(&base))
            .call(&context, "alerts", json!({}))
            .unwrap_err()
            .code,
        ErrorCode::PluginDenied
    );
}
