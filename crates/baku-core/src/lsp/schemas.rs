//! JSON schemas of the JSON server (issue #72): the SchemaStore catalogue
//! (`https://www.schemastore.org/api/json/catalog.json`) gives the schema of hundreds of
//! well-known files (`package.json`, `tsconfig*.json`, `appsettings*.json`,
//! `launchSettings.json`, `global.json`…). Nothing of it is needed at start-up:
//!
//! - the catalogue is read when a JSON server starts (first JSON document of a tab): from the
//!   cache (`<app cache>/schemas/catalog.json`), downloaded first when there is none, refreshed
//!   in the background once it is a week old. Its `fileMatch` patterns become the server's
//!   `json.schemas` associations;
//! - the schemas themselves are asked by the server (`vscode/content`) when a document needs
//!   one: answered from the cache, else downloaded in the background, the server being told
//!   when it has arrived (`json/schemaContent`), which validates the documents again;
//! - "Download JSON schemas" off (setting): no catalogue, nothing downloaded; a schema already
//!   in the cache is still used.

use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::server::Notifier;

/// The SchemaStore catalogue.
pub const CATALOG_URL: &str = "https://www.schemastore.org/api/json/catalog.json";
/// Age after which a cached catalogue or schema is downloaded again (in the background).
const MAX_AGE: Duration = Duration::from_secs(7 * 24 * 3600);
/// Largest catalogue or schema accepted.
const MAX_BYTES: u64 = 16 * 1024 * 1024;
/// A first catalogue download never holds the server's start longer than this.
const CATALOG_TIMEOUT: Duration = Duration::from_secs(10);
/// LSP: internal error (the answer of a schema that cannot be had).
const UNAVAILABLE: i64 = -32603;

/// Catalogue and schemas cached on disk, shared by every JSON server.
pub struct SchemaStore {
    dir: PathBuf,
    download: AtomicBool,
    /// URLs being downloaded.
    pending: Mutex<HashSet<String>>,
}

/// `[{ fileMatch, url }]` of a SchemaStore catalogue, without the entries for YAML or TOML
/// files (the JSON server never sees them).
pub fn associations(catalog: &Value) -> Vec<Value> {
    let Some(schemas) = catalog.get("schemas").and_then(Value::as_array) else {
        return Vec::new();
    };
    schemas
        .iter()
        .filter_map(|entry| {
            let url = entry.get("url")?.as_str()?;
            let patterns: Vec<&str> = entry
                .get("fileMatch")?
                .as_array()?
                .iter()
                .filter_map(Value::as_str)
                .filter(|p| {
                    let p = p.to_ascii_lowercase();
                    !(p.ends_with(".yml") || p.ends_with(".yaml") || p.ends_with(".toml"))
                })
                .collect();
            (!patterns.is_empty() && url.starts_with("https://"))
                .then(|| json!({ "fileMatch": patterns, "url": url }))
        })
        .collect()
}

/// Cache file of a URL (`<sha256>.json`).
fn cache_name(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    format!("{hex}.json")
}

fn is_stale(path: &Path) -> bool {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_none_or(|age| age > MAX_AGE)
}

/// Downloads a JSON document (at most `MAX_BYTES`, valid JSON) to `path`, atomically.
fn fetch(url: &str, path: &Path, timeout: Duration) -> Result<String, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(concat!("Baku/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .timeout(timeout)
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(url).send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let mut text = String::new();
    response
        .take(MAX_BYTES + 1)
        .read_to_string(&mut text)
        .map_err(|e| e.to_string())?;
    if text.len() as u64 > MAX_BYTES {
        return Err(format!("more than {MAX_BYTES} bytes"));
    }
    serde_json::from_str::<Value>(&text).map_err(|e| e.to_string())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    std::fs::write(&temp, &text).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        e.to_string()
    })?;
    Ok(text)
}

impl SchemaStore {
    /// A store caching under `dir`, downloads allowed.
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self {
            dir: dir.into(),
            download: AtomicBool::new(true),
            pending: Mutex::default(),
        }
    }

    /// "Download JSON schemas" (Settings › Languages).
    pub fn set_download(&self, on: bool) {
        self.download.store(on, Ordering::Relaxed);
    }

    pub fn downloads(&self) -> bool {
        self.download.load(Ordering::Relaxed)
    }

    fn catalog_path(&self) -> PathBuf {
        self.dir.join("catalog.json")
    }

    fn schema_path(&self, url: &str) -> PathBuf {
        self.dir.join(cache_name(url))
    }

    /// Runs `work` once per key in the background (a download of `url`).
    fn background(self: &Arc<Self>, key: &str, work: impl FnOnce(&Self) + Send + 'static) {
        let mut pending = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        if !pending.insert(key.to_owned()) {
            return;
        }
        drop(pending);
        let (store, key) = (self.clone(), key.to_owned());
        let _ = std::thread::Builder::new()
            .name("json-schemas".into())
            .spawn(move || {
                work(&store);
                store
                    .pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&key);
            });
    }

    /// Schema associations for a new JSON server: the cached catalogue (refreshed in the
    /// background when old), or a first download (`CATALOG_TIMEOUT` at most); none when
    /// downloads are off or the catalogue cannot be had.
    pub fn associations(self: &Arc<Self>) -> Vec<Value> {
        if !self.downloads() {
            return Vec::new();
        }
        let path = self.catalog_path();
        let text = match std::fs::read_to_string(&path) {
            Ok(text) => {
                if is_stale(&path) {
                    self.background(CATALOG_URL, |store| {
                        if let Err(e) = fetch(CATALOG_URL, &store.catalog_path(), CATALOG_TIMEOUT) {
                            log::info!("SchemaStore catalogue not refreshed: {e}");
                        }
                    });
                }
                text
            }
            Err(_) => match fetch(CATALOG_URL, &path, CATALOG_TIMEOUT) {
                Ok(text) => text,
                Err(e) => {
                    log::info!("SchemaStore catalogue unavailable: {e}");
                    return Vec::new();
                }
            },
        };
        serde_json::from_str(&text)
            .map(|catalog| associations(&catalog))
            .unwrap_or_default()
    }

    /// Answer of `vscode/content` (a schema the JSON server needs): the cached text, else an
    /// error while it is downloaded in the background (the server is then told to load it
    /// again through `notifier`).
    pub fn content(
        self: &Arc<Self>,
        uri: &str,
        notifier: &Notifier,
    ) -> Result<Value, (i64, String)> {
        if !(uri.starts_with("https://") || uri.starts_with("http://")) {
            return Err((UNAVAILABLE, format!("unsupported schema location {uri}")));
        }
        let path = self.schema_path(uri);
        let cached = std::fs::read_to_string(&path).ok();
        let refresh = cached.is_none() || is_stale(&path);
        if refresh && self.downloads() {
            let (url, notifier) = (uri.to_owned(), notifier.clone());
            let first = cached.is_none();
            self.background(uri, move |store| {
                match fetch(&url, &store.schema_path(&url), Duration::from_secs(30)) {
                    Ok(_) if first => {
                        notifier.notify("json/schemaContent", json!([url]));
                    }
                    Ok(_) => {}
                    Err(e) => log::info!("JSON schema {url} not downloaded: {e}"),
                }
            });
        }
        match cached {
            Some(text) => Ok(Value::String(text)),
            None if self.downloads() => Err((UNAVAILABLE, "downloading the schema…".into())),
            None => Err((
                UNAVAILABLE,
                "JSON schema downloads are turned off in Baku's settings".into(),
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn associations_of_the_catalogue() {
        let catalog = json!({
            "schemas": [
                { "name": "package.json", "fileMatch": ["package.json"], "url": "https://json.schemastore.org/package.json" },
                { "name": "GitHub Workflow", "fileMatch": ["**/.github/workflows/*.yml"], "url": "https://json.schemastore.org/github-workflow.json" },
                { "name": "mixed", "fileMatch": ["a.json", "a.yaml"], "url": "https://x/a.json" },
                { "name": "no files", "url": "https://x/b.json" },
                { "name": "plain http", "fileMatch": ["c.json"], "url": "http://x/c.json" },
            ],
        });
        assert_eq!(
            associations(&catalog),
            [
                json!({ "fileMatch": ["package.json"], "url": "https://json.schemastore.org/package.json" }),
                json!({ "fileMatch": ["a.json"], "url": "https://x/a.json" }),
            ]
        );
        assert!(associations(&json!({})).is_empty());
    }

    /// The real catalogue and a schema of it, downloaded and cached:
    /// `cargo test -p baku-core -- --ignored downloads_the_catalogue`.
    #[test]
    #[ignore = "needs network access to schemastore.org"]
    fn downloads_the_catalogue_and_a_schema() {
        let temp = tempfile::tempdir().unwrap();
        let store = Arc::new(SchemaStore::new(temp.path()));
        let associations = store.associations();
        let package = associations
            .iter()
            .find(|a| {
                a["fileMatch"]
                    .as_array()
                    .unwrap()
                    .contains(&json!("package.json"))
            })
            .expect("package.json");
        assert!(associations.len() > 200, "{}", associations.len());
        assert!(temp.path().join("catalog.json").is_file());
        let url = package["url"].as_str().unwrap();
        let notifier = Notifier::default();
        // Not cached yet: downloaded in the background.
        assert!(store.content(url, &notifier).is_err());
        let deadline = std::time::Instant::now() + Duration::from_secs(30);
        while store.content(url, &notifier).is_err() && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(100));
        }
        let text = store.content(url, &notifier).unwrap();
        assert!(text.as_str().unwrap().contains("dependencies"));
    }

    #[test]
    fn answers_from_the_cache_and_never_downloads_when_off() {
        let temp = tempfile::tempdir().unwrap();
        let store = Arc::new(SchemaStore::new(temp.path()));
        store.set_download(false);
        assert!(store.associations().is_empty());
        let url = "https://example.invalid/schema.json";
        let notifier = Notifier::default();
        let (_, message) = store.content(url, &notifier).unwrap_err();
        assert!(message.contains("turned off"));
        std::fs::write(temp.path().join(cache_name(url)), r#"{"type":"object"}"#).unwrap();
        assert_eq!(
            store.content(url, &notifier).unwrap(),
            Value::String(r#"{"type":"object"}"#.into())
        );
        assert!(store.content("file:///w/s.json", &notifier).is_err());
        // A cached catalogue is not read while downloads are off.
        std::fs::write(
            temp.path().join("catalog.json"),
            r#"{"schemas":[{"fileMatch":["x.json"],"url":"https://x/x.json"}]}"#,
        )
        .unwrap();
        assert!(store.associations().is_empty());
        store.set_download(true);
        assert_eq!(store.associations().len(), 1);
    }
}
