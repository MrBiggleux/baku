//! Wrappers of the kit, tested without internet: a local mock HTTP server (sites declared on the
//! local network), a memory keychain and a temporary configuration folder.

use std::sync::{Arc, Mutex};

use bestiaire_secrets::{MemoryStore, SecretStore};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::webhooks::{payload, targets, Hook, HookEvent, HookInput, HookKind, Notification};
use super::*;

/// Serves `body` (JSON, status 200) to every request; returns the base address and the request
/// lines received (`GET /path?query`).
async fn serve(body: Value) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            let mut buffer = vec![0u8; 16 * 1024];
            let read = socket.read(&mut buffer).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]).to_string();
            let line = request.lines().next().unwrap_or_default();
            let target = line.split(' ').take(2).collect::<Vec<_>>().join(" ");
            log.lock().unwrap().push(target);
            let text = body.to_string();
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}",
                text.len()
            );
            let _ = socket.write_all(reply.as_bytes()).await;
        }
    });
    (base, seen)
}

fn connectors(dir: &std::path::Path, secrets: Arc<dyn SecretStore>) -> Connectors {
    Connectors::new(client_config().no_proxy(), dir.to_path_buf(), secrets, None)
}

#[test]
fn tokens_go_to_the_keychain_never_to_the_file_or_the_ui() {
    let dir = tempfile::tempdir().unwrap();
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    let all = connectors(dir.path(), secrets.clone());
    let shown = all
        .set_config(
            "jira",
            json!({ "sites": [{ "id": "acme", "baseUrl": "acme.atlassian.net", "deployment": "cloud",
                "auth": { "type": "basic", "username": "me@acme.test", "token": "s3cret" } }] }),
        )
        .unwrap()
        .unwrap();
    assert_eq!(shown["sites"][0]["auth"]["hasToken"], true);
    assert!(!shown.to_string().contains("s3cret"));
    let file = std::fs::read_to_string(dir.path().join("connectors.json")).unwrap();
    assert!(!file.contains("s3cret"), "{file}");
    assert_eq!(
        secrets
            .get("connector:jira:sites/acme/auth/token")
            .unwrap()
            .as_deref(),
        Some("s3cret")
    );

    // Restored at the next start, token from the keychain.
    let again = connectors(dir.path(), secrets.clone());
    assert_eq!(
        again.config("jira").unwrap().unwrap()["sites"][0]["auth"]["hasToken"],
        true
    );

    // The site removed: its token is deleted.
    again.set_config("jira", json!({ "sites": [] })).unwrap();
    assert_eq!(
        secrets.get("connector:jira:sites/acme/auth/token").unwrap(),
        None
    );
}

#[test]
fn confluence_borrows_the_jira_token_of_the_same_host_only() {
    let dir = tempfile::tempdir().unwrap();
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    let all = connectors(dir.path(), secrets.clone());
    all.set_config(
        "jira",
        json!({ "sites": [{ "id": "acme", "baseUrl": "https://acme.atlassian.net",
            "auth": { "type": "basic", "username": "me@acme.test", "token": "jira-token" } }] }),
    )
    .unwrap();
    all.set_config(
        "confluence",
        json!({ "sites": [{ "id": "wiki", "baseUrl": "https://acme.atlassian.net/wiki", "tokenFrom": "acme",
            "auth": { "type": "basic", "username": "me@acme.test", "token": "" } }] }),
    )
    .unwrap();
    assert_eq!(
        secrets
            .get("connector:confluence:sites/wiki/auth/token")
            .unwrap()
            .as_deref(),
        Some("jira-token")
    );
    let error = all
        .set_config(
            "confluence",
            json!({ "sites": [{ "id": "x", "baseUrl": "https://elsewhere.test", "tokenFrom": "acme",
                "auth": { "type": "basic", "username": "a", "token": "" } }] }),
        )
        .unwrap_err();
    assert_eq!(error.code, bestiaire_connectors::ErrorCode::InvalidInput);
}

#[test]
fn errors_are_coded() {
    let dir = tempfile::tempdir().unwrap();
    let all = connectors(dir.path(), Arc::new(MemoryStore::default()));
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let error = runtime
        .block_on(all.invoke("jira", "my_issues", json!({})))
        .unwrap_err();
    assert_eq!(
        serde_json::to_value(&error).unwrap(),
        json!({ "code": "noSite", "subject": "jira" })
    );
    let error = runtime
        .block_on(all.invoke("confluence", "search", json!({ "query": "x" })))
        .unwrap_err();
    assert_eq!(error.code, bestiaire_connectors::ErrorCode::NoSite);
    let state = all.state();
    let ids: Vec<_> = state
        .connectors
        .iter()
        .map(|c| c.manifest.id.as_str())
        .collect();
    assert_eq!(ids, ["confluence", "github", "jira", "webhook"]);
    assert!(state.connectors.iter().all(|c| c.enabled));
    assert!(!state.device_login);
}

#[tokio::test]
async fn confluence_text_search_is_one_cql_request() {
    let (base, seen) = serve(json!({ "results": [
        { "id": "42", "type": "page", "title": "Release checklist", "space": { "key": "ENG", "name": "Engineering" },
          "version": { "number": 3, "when": "2026-10-30T10:00:00.000Z", "by": { "displayName": "Ana" } },
          "_links": { "webui": "/display/ENG/Release+checklist" } }
    ], "_links": {} }))
    .await;
    let dir = tempfile::tempdir().unwrap();
    let all = connectors(dir.path(), Arc::new(MemoryStore::default()));
    all.set_config(
        "confluence",
        json!({ "sites": [{ "id": "dc", "baseUrl": base, "deployment": "server", "localNetwork": true,
            "auth": { "type": "bearer", "token": "pat" } }] }),
    )
    .unwrap();
    let found = all
        .invoke("confluence", "search", json!({ "query": "release \"v2\"" }))
        .await
        .unwrap();
    assert_eq!(found["pages"][0]["title"], "Release checklist");
    assert_eq!(
        found["pages"][0]["url"],
        format!("{base}/display/ENG/Release+checklist")
    );
    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert!(
        seen[0].starts_with("GET /rest/api/content/search?cql="),
        "{seen:?}"
    );
    assert!(seen[0].contains("text+%7E"), "{seen:?}");
    assert_eq!(
        search_cql(""),
        "type in (page, blogpost) order by lastmodified desc"
    );
    assert!(search_cql(r#"a "b""#).contains(r#"text ~ "a \"b\"""#));
}

#[test]
fn github_job_log_through_the_log_engine() {
    let text = "2026-11-03T10:00:00.0000000Z ##[group]Run dotnet build\n\
                2026-11-03T10:00:01.0000000Z \u{1b}[32mRestored\u{1b}[0m Contoso.Shop.Api\n\
                2026-11-03T10:00:02.0000000Z src/Api/Orders.cs(12,5): error CS1002: ; expected [src/Api/Api.csproj]\n\
                2026-11-03T10:00:03.0000000Z ##[endgroup]\n\
                2026-11-03T10:00:04.0000000Z ##[error]Process completed with exit code 1.\n";
    let (entries, dropped) = actions_log::decode(text).unwrap();
    assert!(!dropped);
    let texts: Vec<_> = entries.iter().map(|e| e.text.as_str()).collect();
    assert_eq!(
        texts,
        [
            "Run dotnet build",
            "Restored Contoso.Shop.Api",
            "src/Api/Orders.cs(12,5): error CS1002: ; expected [src/Api/Api.csproj]",
            "Process completed with exit code 1."
        ]
    );
    assert!(!entries[1].ansi.is_empty());
    assert_eq!(entries[2].file.as_deref(), Some("src/Api/Orders.cs"));
    assert_eq!(entries[2].line, Some(12));
    assert_eq!(entries[2].code.as_deref(), Some("CS1002"));
    assert_eq!(entries[3].level.as_deref(), Some("ERROR"));
}

fn notification(status: &str) -> Notification {
    serde_json::from_value(json!({
        "event": "build", "status": status, "title": "Build of Contoso.Shop.sln failed",
        "text": "3 errors", "workspace": "Contoso.Shop", "durationMs": 1200
    }))
    .unwrap()
}

#[test]
fn webhook_payloads_per_service() {
    let n = notification("failed");
    assert_eq!(
        payload(HookKind::Slack, &n),
        json!({ "text": "*Build of Contoso.Shop.sln failed*\n3 errors" })
    );
    assert_eq!(
        payload(HookKind::Discord, &n)["content"],
        "**Build of Contoso.Shop.sln failed**\n3 errors"
    );
    let teams = payload(HookKind::Teams, &n);
    let card = &teams["attachments"][0]["content"];
    assert_eq!(card["type"], "AdaptiveCard");
    assert_eq!(card["body"][0]["color"], "Attention");
    assert_eq!(card["body"][2]["text"], "Contoso.Shop");
    let generic = payload(HookKind::Generic, &n);
    assert_eq!(generic["event"], "build");
    assert_eq!(generic["durationMs"], 1200);
}

#[test]
fn webhooks_per_workspace_with_urls_in_the_keychain() {
    let dir = tempfile::tempdir().unwrap();
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    let all = connectors(dir.path(), secrets.clone());
    let hook = |id: &str, url: &str, failures_only: bool| HookInput {
        hook: Hook {
            id: id.into(),
            name: id.into(),
            kind: HookKind::Slack,
            events: vec![HookEvent::Build, HookEvent::Test],
            failures_only,
            enabled: true,
            host: String::new(),
        },
        url: url.into(),
    };
    let shown = all
        .webhooks
        .save(
            "/w/shop",
            vec![
                hook(
                    "team",
                    "https://hooks.slack.test/services/T/B/secret",
                    false,
                ),
                hook(
                    "alerts",
                    "https://hooks.slack.test/services/T/C/other",
                    true,
                ),
            ],
        )
        .unwrap();
    assert!(shown.iter().all(|h| h.has_url));
    assert_eq!(shown[0].hook.host, "hooks.slack.test");
    let file = std::fs::read_to_string(dir.path().join("webhooks.json")).unwrap();
    assert!(!file.contains("secret"), "{file}");
    // An empty address keeps the saved one.
    let kept = all
        .webhooks
        .save("/w/shop", vec![hook("team", "", false)])
        .unwrap();
    assert!(kept[0].has_url);
    assert_eq!(kept[0].hook.host, "hooks.slack.test");
    assert_eq!(secrets.get("webhook:/w/shop:alerts").unwrap(), None);
    assert!(all.webhooks.view("/w/other").is_empty());
    assert_eq!(
        all.webhooks
            .save("/w/shop", vec![hook("bad", "file:///etc/passwd", false)])
            .unwrap_err()
            .code,
        bestiaire_connectors::ErrorCode::InvalidUrl
    );

    // Who receives what.
    let hooks: Vec<Hook> = [hook("team", "", false), hook("alerts", "", true)]
        .into_iter()
        .map(|h| h.hook)
        .collect();
    let ids = |n: &Notification, only: Option<&str>| -> Vec<String> {
        targets(&hooks, n, only)
            .into_iter()
            .map(|h| h.id.clone())
            .collect()
    };
    assert_eq!(ids(&notification("failed"), None), ["team", "alerts"]);
    assert_eq!(ids(&notification("succeeded"), None), ["team"]);
    assert_eq!(ids(&notification("succeeded"), Some("alerts")), ["alerts"]);
    let mut debug = notification("failed");
    debug.event = HookEvent::Debug;
    assert!(ids(&debug, None).is_empty());
}

#[tokio::test]
async fn webhooks_refuse_local_addresses() {
    let dir = tempfile::tempdir().unwrap();
    let all = connectors(dir.path(), Arc::new(MemoryStore::default()));
    all.webhooks
        .save(
            "/w",
            vec![HookInput {
                hook: Hook {
                    id: "local".into(),
                    name: "n8n".into(),
                    kind: HookKind::Generic,
                    events: vec![HookEvent::Build],
                    failures_only: false,
                    enabled: true,
                    host: String::new(),
                },
                url: "http://127.0.0.1:5678/webhook".into(),
            }],
        )
        .unwrap();
    let deliveries = all.notify("/w", &notification("failed"), None).await;
    assert_eq!(deliveries.len(), 1);
    assert_eq!(
        deliveries[0].error.as_ref().unwrap().code,
        bestiaire_connectors::ErrorCode::Blocked
    );
}
