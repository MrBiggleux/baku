//! The connector services of the built-in plugins, tested without internet: a local mock HTTP
//! server (sites declared on the local network), a memory keychain, the real manifests of
//! `resources/plugins/`, and a temporary configuration folder for the migration.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use baku_core::plugins::services::{ServiceContext, Services};
use baku_core::plugins::{ActivePlugin, Manifest, PluginRegistry, PluginSource};
use baku_core::ErrorCode;
use bestiaire_secrets::{MemoryStore, SecretStore};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use super::*;

/// Serves `body` (JSON, status 200) to every request; returns the base address and the
/// requests received (request line and headers).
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
            log.lock()
                .unwrap()
                .push(String::from_utf8_lossy(&buffer[..read]).to_string());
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

fn resources() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/plugins")
}

/// A built-in plugin of the resources, enabled with its permissions and these settings.
fn plugin(folder: &str, settings: Value) -> ActivePlugin {
    let dir = resources().join(folder);
    let text = std::fs::read_to_string(dir.join("baku-plugin.json")).unwrap();
    let manifest = Manifest::parse(&text, baku_core::VERSION).unwrap();
    ActivePlugin {
        permissions: manifest.permissions.clone(),
        manifest,
        dir,
        source: PluginSource::Builtin,
        settings: serde_json::from_value::<BTreeMap<String, Value>>(settings).unwrap(),
    }
}

fn services(secrets: Arc<dyn SecretStore>) -> Services {
    let mut services = Services::with_defaults();
    register(&mut services, client_config().no_proxy(), secrets, |_| None);
    services
}

fn call(
    services: &Services,
    plugin: &ActivePlugin,
    service: &str,
    method: &str,
    params: Value,
) -> Result<Value, baku_core::Error> {
    services.call(
        &ServiceContext::new(plugin, None, None),
        service,
        method,
        params,
    )
}

#[test]
fn the_manifests_of_the_built_in_plugins_are_valid() {
    for folder in ["jira", "confluence", "github", "webhooks"] {
        let p = plugin(folder, json!({}));
        assert_eq!(p.manifest.id, format!("baku.{folder}"));
        let locales = resources().join(folder).join("locales");
        for language in ["en", "fr", "sr"] {
            let text = std::fs::read_to_string(locales.join(format!("{language}.json"))).unwrap();
            let texts: BTreeMap<String, String> = serde_json::from_str(&text).unwrap();
            assert!(texts.contains_key("name"), "{folder} {language}");
        }
        assert!(
            resources().join(folder).join("main.js").is_file(),
            "{folder}: npm run plugins:build"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn jira_uses_the_sites_and_tokens_of_its_plugin_only() {
    let (base, seen) = serve(json!({ "issues": [], "total": 0 })).await;
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    secrets
        .set("plugin:baku.jira:sites.dc.token", "pat")
        .unwrap();
    // Another plugin's entry and the old one of #49 are never read.
    secrets
        .set("connector:jira:sites/dc/auth/token", "old")
        .unwrap();
    let services = services(secrets.clone());
    let jira = plugin(
        "jira",
        json!({ "sites": [{ "id": "dc", "name": "DC", "baseUrl": base, "deployment": "server",
            "auth": "bearer", "localNetwork": true }] }),
    );
    let found =
        tokio::task::spawn_blocking(move || call(&services, &jira, "jira", "my_issues", json!({})))
            .await
            .unwrap()
            .unwrap();
    assert!(found.is_array() || found.is_object(), "{found}");
    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert!(seen[0].starts_with("GET /rest/api/2/search"), "{seen:?}");
    assert!(
        seen[0]
            .to_ascii_lowercase()
            .contains("authorization: bearer pat"),
        "{seen:?}"
    );
}

#[test]
fn a_site_outside_the_permissions_is_left_out_and_errors_are_the_kits() {
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    let services = services(secrets);
    let mut jira = plugin(
        "jira",
        json!({ "sites": [{ "id": "acme", "baseUrl": "https://acme.atlassian.net" }] }),
    );
    // Approved without its network entry: the site is never configured.
    jira.permissions.network.clear();
    let error = call(&services, &jira, "jira", "my_issues", json!({})).unwrap_err();
    assert_eq!(error.code, ErrorCode::Kit("noSite"));
    assert_eq!(
        serde_json::to_value(&error).unwrap(),
        json!({ "code": "noSite", "subject": "jira" })
    );
    // Only the kit's actions of the list.
    let error = call(&services, &jira, "jira", "mentions", json!({})).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    // A service the plugin was not granted.
    let error = call(&services, &jira, "github", "test", json!({})).unwrap_err();
    assert_eq!(error.code, ErrorCode::PluginDenied);
    // A user plugin never reaches a private service, even when granted.
    let mut user = plugin("jira", json!({}));
    user.source = PluginSource::User;
    let error = call(&services, &user, "jira", "my_issues", json!({})).unwrap_err();
    assert_eq!(error.code, ErrorCode::PluginDenied);
}

#[tokio::test(flavor = "multi_thread")]
async fn confluence_search_is_the_kits_one_cql_request() {
    let (base, seen) = serve(json!({ "results": [
        { "id": "42", "type": "page", "title": "Release checklist", "space": { "key": "ENG", "name": "Engineering" },
          "version": { "number": 3, "when": "2026-10-30T10:00:00.000Z", "by": { "displayName": "Ana" } },
          "_links": { "webui": "/display/ENG/Release+checklist" } }
    ], "_links": {} }))
    .await;
    let services = services(Arc::new(MemoryStore::default()));
    let confluence = plugin(
        "confluence",
        json!({ "sites": [{ "id": "dc", "baseUrl": base, "deployment": "server", "auth": "none",
            "localNetwork": true }] }),
    );
    let found = tokio::task::spawn_blocking(move || {
        call(
            &services,
            &confluence,
            "confluence",
            "search",
            json!({ "query": "release" }),
        )
    })
    .await
    .unwrap()
    .unwrap();
    assert!(found.to_string().contains("Release checklist"), "{found}");
    let seen = seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert!(
        seen[0].starts_with("GET /rest/api/content/search?"),
        "{seen:?}"
    );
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

#[tokio::test(flavor = "multi_thread")]
async fn webhooks_send_to_the_address_of_the_keychain_on_the_public_internet_only() {
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    let hooks = json!({ "hooks": [
        { "id": "n8n", "name": "n8n", "service": "generic", "build": true },
        { "id": "empty", "name": "Empty", "service": "slack" },
    ] });
    secrets
        .set(
            "plugin:baku.webhooks:hooks.n8n.url",
            "http://127.0.0.1:5678/webhook",
        )
        .unwrap();
    let services = Arc::new(services(secrets));
    let webhooks = Arc::new(plugin("webhooks", hooks));
    let message = json!({ "level": "error", "title": "Build failed", "text": "", "facts": [],
        "link": "", "linkText": "", "source": "x", "context": { "event": "build" } });
    let send = |hook: &str| {
        let (services, webhooks, message, hook) = (
            services.clone(),
            webhooks.clone(),
            message.clone(),
            hook.to_owned(),
        );
        tokio::task::spawn_blocking(move || {
            call(
                &services,
                &webhooks,
                "webhooks",
                "send",
                json!({ "hook": hook, "message": message }),
            )
        })
    };
    // A local address is refused by the kit (public internet only).
    assert_eq!(
        send("n8n").await.unwrap().unwrap_err().code,
        ErrorCode::Kit("blocked")
    );
    // No address in the keychain.
    let error = send("empty").await.unwrap().unwrap_err();
    assert_eq!(error.code, ErrorCode::Kit("invalidInput"));
    assert_eq!(error.subject.as_deref(), Some("url"));
    assert_eq!(
        send("other").await.unwrap().unwrap_err().code,
        ErrorCode::NotFound
    );
    // Without `setting:hooks.url`, nothing is sent.
    let mut denied = plugin("webhooks", json!({}));
    denied.permissions.network.clear();
    let services2 = services.clone();
    let error = tokio::task::spawn_blocking(move || {
        call(
            &services2,
            &denied,
            "webhooks",
            "send",
            json!({ "hook": "n8n", "message": {} }),
        )
    })
    .await
    .unwrap()
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::PluginDenied);
}

#[test]
fn the_settings_of_issue_49_move_to_the_plugins_once() {
    let temp = tempfile::tempdir().unwrap();
    let config = temp.path().join("config");
    std::fs::create_dir_all(&config).unwrap();
    std::fs::write(
        config.join("connectors.json"),
        json!({
            "jira": { "sites": [{ "id": "contoso.atlassian.net-0", "name": "Contoso",
                "baseUrl": "https://contoso.atlassian.net", "deployment": "cloud",
                "auth": { "type": "basic", "username": "ana@contoso.test", "token": "" },
                "defaultProject": "SHOP", "localNetwork": false }] },
            "confluence": { "sites": [{ "id": "wiki", "baseUrl": "https://contoso.atlassian.net/wiki",
                "auth": { "type": "bearer", "token": "" } }] },
            "github": { "accounts": [
                { "id": "github.com-0", "name": "ana", "host": "github.com", "auth": { "type": "pat", "token": "" } },
                { "id": "ghe", "name": "GHE", "host": "ghe.contoso.test:8443", "auth": { "type": "oauth", "token": "" },
                  "localNetwork": true },
            ] },
        })
        .to_string(),
    )
    .unwrap();
    std::fs::write(
        config.join("webhooks.json"),
        json!({ "/work/Contoso.Shop.sln": [{ "id": "h1", "name": "Team", "kind": "teams",
            "events": ["build", "test"], "failuresOnly": true, "enabled": true, "host": "x.logic.azure.com" }] })
        .to_string(),
    )
    .unwrap();
    let secrets = MemoryStore::default();
    for (key, value) in [
        (
            "connector:jira:sites/contoso.atlassian.net-0/auth/token",
            "jira-token",
        ),
        ("connector:confluence:sites/wiki/auth/token", "wiki-token"),
        ("connector:github:accounts/github.com-0/auth/token", "ghp"),
        ("connector:github:accounts/ghe/auth/token", "gho"),
        (
            "webhook:/work/Contoso.Shop.sln:h1",
            "https://x.logic.azure.com/workflows/abc",
        ),
    ] {
        secrets.set(key, value).unwrap();
    }
    let registry = PluginRegistry::new(
        Some(resources()),
        temp.path().join("data/plugins"),
        config.join("plugins.json"),
        temp.path().join("cache"),
        baku_core::VERSION,
    );
    let done = migrate::run(&config, &registry, &secrets).unwrap();
    assert_eq!(
        done,
        migrate::Migrated {
            sites: 2,
            accounts: 2,
            hooks: 1,
            secrets: 5
        }
    );
    let settings = |id: &str| registry.get(id, None).unwrap().settings;
    let jira = &settings(JIRA)["sites"][0];
    assert_eq!(jira["id"], "contoso-atlassian-net-0");
    assert_eq!(jira["auth"], "basic");
    assert_eq!(jira["username"], "ana@contoso.test");
    assert_eq!(jira["defaultProject"], "SHOP");
    assert_eq!(settings(CONFLUENCE)["sites"][0]["auth"], "bearer");
    let github = &settings(GITHUB)["accounts"];
    assert_eq!(github[0]["server"], "");
    assert_eq!(github[1]["server"], "https://ghe.contoso.test:8443");
    let hook = &settings(WEBHOOKS)["hooks"][0];
    assert_eq!(hook["workspace"], "/work/Contoso.Shop.sln");
    assert_eq!(
        (
            hook["build"].as_bool(),
            hook["tests"].as_bool(),
            hook["debug"].as_bool()
        ),
        (Some(true), Some(true), Some(false))
    );
    assert_eq!(hook["failuresOnly"], true);
    // The tokens moved to the plugins' namespaces, the old entries are gone.
    let get = |key: &str| secrets.get(key).unwrap();
    assert_eq!(
        get("plugin:baku.jira:sites.contoso-atlassian-net-0.token").as_deref(),
        Some("jira-token")
    );
    assert_eq!(
        get("plugin:baku.confluence:sites.wiki.token").as_deref(),
        Some("wiki-token")
    );
    assert_eq!(
        get("plugin:baku.github:accounts.github-com-0.token").as_deref(),
        Some("ghp")
    );
    assert_eq!(
        get("plugin:baku.github:accounts.ghe.token").as_deref(),
        Some("gho")
    );
    assert_eq!(
        get("plugin:baku.webhooks:hooks.h1.url").as_deref(),
        Some("https://x.logic.azure.com/workflows/abc")
    );
    assert_eq!(
        get("connector:jira:sites/contoso.atlassian.net-0/auth/token"),
        None
    );
    assert_eq!(get("webhook:/work/Contoso.Shop.sln:h1"), None);
    // The old files are kept aside; a second run has nothing to do.
    assert!(config.join("connectors.json.migrated").is_file());
    assert!(config.join("webhooks.json.migrated").is_file());
    assert_eq!(
        migrate::run(&config, &registry, &secrets).unwrap(),
        migrate::Migrated::default()
    );
    // Plugins stay disabled: the UI moves whether each integration was turned on.
    assert!(!registry.get(JIRA, None).unwrap().enabled);
}

#[test]
fn the_migration_never_overwrites_what_the_user_set_since() {
    let temp = tempfile::tempdir().unwrap();
    let config = temp.path().to_path_buf();
    std::fs::write(
        config.join("connectors.json"),
        json!({ "jira": { "sites": [{ "id": "old", "baseUrl": "https://old.atlassian.net",
            "auth": { "type": "none" } }] } })
        .to_string(),
    )
    .unwrap();
    let secrets = MemoryStore::default();
    secrets
        .set("connector:jira:sites/old/auth/token", "kept")
        .unwrap();
    let registry = PluginRegistry::new(
        Some(resources()),
        temp.path().join("data"),
        config.join("plugins.json"),
        temp.path().join("cache"),
        baku_core::VERSION,
    );
    let mut values = BTreeMap::new();
    values.insert(
        "sites".to_owned(),
        json!([{ "id": "new", "baseUrl": "https://new.atlassian.net" }]),
    );
    registry.set_settings(JIRA, values).unwrap();
    migrate::run(&config, &registry, &secrets).unwrap();
    assert_eq!(
        registry.get(JIRA, None).unwrap().settings["sites"][0]["id"],
        "new"
    );
    // Not moved, so not deleted.
    assert_eq!(
        secrets
            .get("connector:jira:sites/old/auth/token")
            .unwrap()
            .as_deref(),
        Some("kept")
    );
}

/// The code scanning part of `github` (issue #52), answered by a stand-in here.
struct Alerts;

impl baku_core::plugins::services::PluginService for Alerts {
    fn name(&self) -> &'static str {
        "github"
    }
    fn public(&self) -> bool {
        false
    }
    fn call(&self, _: &ServiceContext, method: &str, _: Value) -> Result<Value, baku_core::Error> {
        Ok(json!({ "codeScanning": method }))
    }
}

#[test]
fn github_serves_the_kit_and_the_code_scanning_of_the_codeql_plugin() {
    let mut services = Services::with_defaults();
    register(
        &mut services,
        client_config().no_proxy(),
        Arc::new(MemoryStore::default()),
        |_| Some(Arc::new(Alerts)),
    );
    let github = plugin("github", json!({}));
    assert_eq!(
        call(&services, &github, "github", "alerts", json!({})).unwrap(),
        json!({ "codeScanning": "alerts" })
    );
    // The kit's actions, with the plugin's own accounts (none here).
    let error = call(
        &services,
        &github,
        "github",
        "pull_requests",
        json!({ "repo": "a/b" }),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Kit("noSite"));
}

#[test]
fn the_code_scanning_borrows_the_accounts_of_the_github_plugin() {
    let temp = tempfile::tempdir().unwrap();
    let registry = PluginRegistry::new(
        Some(resources()),
        temp.path().join("data"),
        temp.path().join("plugins.json"),
        temp.path().join("cache"),
        baku_core::VERSION,
    );
    assert!(github_plugin(&registry).is_none());
    let mut values = BTreeMap::new();
    values.insert(
        "accounts".to_owned(),
        json!([{ "id": "ana", "name": "ana", "server": "" }]),
    );
    registry.set_settings(GITHUB, values).unwrap();
    let plugin = github_plugin(&registry).unwrap();
    let secrets: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
    secrets
        .set("plugin:baku.github:accounts.ana.token", "ghp")
        .unwrap();
    let service = ConnectorService::new(services::Kind::GitHub, client_config(), secrets);
    let connector = service.connector_for(&plugin).unwrap();
    let config = connector.config().unwrap();
    assert_eq!(config["accounts"][0]["host"], "github.com");
    assert_eq!(config["accounts"][0]["auth"]["hasToken"], true);
}
