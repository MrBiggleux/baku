//! npm registry of the package manager (npm, pnpm, Yarn: the UI runs their commands): the
//! registry of a package (`.npmrc` of the project then of the user: `registry=`,
//! `@scope:registry=`, and the `//host/:_authToken=` sent to that host only), search
//! (`-/v1/search`), a package's versions and dist-tags (abbreviated metadata) with the details
//! of a version (description, licence, links, dependencies).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use crate::{Error, ErrorCode};

pub const DEFAULT_REGISTRY: &str = "https://registry.npmjs.org/";

/// Registries and tokens of the `.npmrc` files that apply to a folder.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct NpmConfig {
    pub registry: Option<String>,
    /// `@scope` → registry.
    pub scopes: BTreeMap<String, String>,
    /// `//host/path/` → token.
    pub tokens: BTreeMap<String, String>,
}

/// Reads `.npmrc` lines (later files override earlier ones: user first, then project).
pub fn parse_npmrc(text: &str, config: &mut NpmConfig) {
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let (key, value) = (key.trim(), value.trim().trim_matches('"'));
        // `${NPM_TOKEN}`: an environment variable.
        let value = if let Some(name) = value.strip_prefix("${").and_then(|v| v.strip_suffix('}')) {
            std::env::var(name).unwrap_or_default()
        } else {
            value.to_owned()
        };
        if key == "registry" {
            config.registry = Some(with_slash(&value));
        } else if let Some(scope) = key.strip_suffix(":registry") {
            config.scopes.insert(scope.to_owned(), with_slash(&value));
        } else if let Some(prefix) = key.strip_suffix(":_authToken") {
            config.tokens.insert(prefix.to_owned(), value);
        }
    }
}

fn with_slash(url: &str) -> String {
    if url.ends_with('/') {
        url.to_owned()
    } else {
        format!("{url}/")
    }
}

/// The `.npmrc` files of a folder: the user's, then each folder from the root down to it.
pub fn config_for(folder: &Path) -> NpmConfig {
    let mut config = NpmConfig::default();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if let Some(home) = home {
        if let Ok(text) = std::fs::read_to_string(home.join(".npmrc")) {
            parse_npmrc(&text, &mut config);
        }
    }
    let mut folders: Vec<&Path> = folder.ancestors().collect();
    folders.reverse();
    for dir in folders {
        if let Ok(text) = std::fs::read_to_string(dir.join(".npmrc")) {
            parse_npmrc(&text, &mut config);
        }
    }
    config
}

impl NpmConfig {
    /// The registry of a package (its scope's, else the default).
    pub fn registry_of(&self, name: &str) -> String {
        name.split_once('/')
            .filter(|(scope, _)| scope.starts_with('@'))
            .and_then(|(scope, _)| self.scopes.get(scope).cloned())
            .or_else(|| self.registry.clone())
            .unwrap_or_else(|| DEFAULT_REGISTRY.to_owned())
    }

    /// The token for a URL: the longest `//host/path/` prefix of it.
    pub fn token_for(&self, url: &str) -> Option<&str> {
        let bare = url.split_once("//").map(|(_, rest)| rest).unwrap_or(url);
        self.tokens
            .iter()
            .filter(|(prefix, _)| bare.starts_with(prefix.trim_start_matches("//")))
            .max_by_key(|(prefix, _)| prefix.len())
            .map(|(_, token)| token.as_str())
    }
}

/// A search result.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmSearchHit {
    pub name: String,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    pub keywords: Vec<String>,
}

/// A package: its versions, dist-tags and the details of its latest version.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmPackage {
    pub name: String,
    /// Newest first.
    pub versions: Vec<String>,
    /// `latest`, `next`…
    pub dist_tags: BTreeMap<String, String>,
    /// Deprecated versions with their message.
    pub deprecated: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub homepage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repository: Option<String>,
    pub dependencies: BTreeMap<String, String>,
    pub peer_dependencies: BTreeMap<String, String>,
    /// The registry it comes from.
    pub registry: String,
}

/// `1.2.3-beta.1` sorted by numbers, prereleases before their release.
pub fn version_key(version: &str) -> (Vec<u64>, bool, String) {
    let (core, pre) = version.split_once('-').unwrap_or((version, ""));
    let numbers = core.split('.').map(|p| p.parse().unwrap_or(0)).collect();
    (numbers, pre.is_empty(), pre.to_owned())
}

/// Reads a search answer (`-/v1/search`).
pub fn parse_search(json: &Value) -> Vec<NpmSearchHit> {
    json.get("objects")
        .and_then(Value::as_array)
        .map(|objects| {
            objects
                .iter()
                .filter_map(|o| o.get("package"))
                .filter_map(|p| {
                    Some(NpmSearchHit {
                        name: p.get("name")?.as_str()?.to_owned(),
                        version: p
                            .get("version")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_owned(),
                        description: p
                            .get("description")
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                        publisher: p
                            .pointer("/publisher/username")
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                        date: p.get("date").and_then(Value::as_str).map(str::to_owned),
                        keywords: p
                            .get("keywords")
                            .and_then(Value::as_array)
                            .map(|k| {
                                k.iter()
                                    .filter_map(Value::as_str)
                                    .map(str::to_owned)
                                    .take(8)
                                    .collect()
                            })
                            .unwrap_or_default(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn strings(value: Option<&Value>) -> BTreeMap<String, String> {
    value
        .and_then(Value::as_object)
        .map(|o| {
            o.iter()
                .filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_owned())))
                .collect()
        })
        .unwrap_or_default()
}

/// Reads a package document (full or abbreviated) into versions and the latest's details.
pub fn parse_package(json: &Value, registry: &str) -> Option<NpmPackage> {
    let name = json.get("name")?.as_str()?.to_owned();
    let dist_tags = strings(json.get("dist-tags"));
    let versions_doc = json.get("versions").and_then(Value::as_object);
    let mut versions: Vec<String> = versions_doc
        .map(|v| v.keys().cloned().collect())
        .unwrap_or_default();
    versions.sort_by_key(|v| std::cmp::Reverse(version_key(v)));
    let deprecated = versions_doc
        .map(|v| {
            v.iter()
                .filter_map(|(version, doc)| {
                    doc.get("deprecated")
                        .and_then(Value::as_str)
                        .filter(|m| !m.is_empty())
                        .map(|m| (version.clone(), m.to_owned()))
                })
                .collect()
        })
        .unwrap_or_default();
    let latest = dist_tags
        .get("latest")
        .and_then(|v| versions_doc.and_then(|d| d.get(v)));
    let text = |key: &str| {
        latest
            .and_then(|l| l.get(key))
            .or_else(|| json.get(key))
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    let repository = latest
        .and_then(|l| l.get("repository"))
        .or_else(|| json.get("repository"))
        .and_then(|r| {
            r.as_str()
                .map(str::to_owned)
                .or_else(|| r.get("url")?.as_str().map(str::to_owned))
        })
        .map(|url| {
            url.trim_start_matches("git+")
                .trim_end_matches(".git")
                .to_owned()
        });
    Some(NpmPackage {
        name,
        versions,
        dist_tags,
        deprecated,
        description: text("description"),
        license: text("license"),
        homepage: text("homepage"),
        repository,
        dependencies: strings(latest.and_then(|l| l.get("dependencies"))),
        peer_dependencies: strings(latest.and_then(|l| l.get("peerDependencies"))),
        registry: registry.to_owned(),
    })
}

fn client() -> Result<reqwest::blocking::Client, Error> {
    reqwest::blocking::Client::builder()
        .user_agent(concat!("Baku/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| Error::new(ErrorCode::Network).detail(e))
}

fn get_json(config: &NpmConfig, url: &str, accept: &str) -> Result<Value, Error> {
    let host = url.split('/').nth(2).unwrap_or(url).to_owned();
    let mut request = client()?.get(url).header("Accept", accept);
    if let Some(token) = config.token_for(url) {
        request = request.bearer_auth(token);
    }
    let response = request.send().map_err(|e| {
        if e.is_timeout() {
            Error::new(ErrorCode::Timeout).subject(host.clone())
        } else {
            Error::new(ErrorCode::Network)
                .subject(host.clone())
                .detail(e)
        }
    })?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(Error::new(ErrorCode::NotFound).subject(url.to_owned()));
    }
    if !status.is_success() {
        return Err(Error::new(ErrorCode::Network).subject(host).detail(status));
    }
    let bytes = response.bytes().map_err(|e| {
        Error::new(ErrorCode::Network)
            .subject(host.clone())
            .detail(e)
    })?;
    serde_json::from_slice(&bytes).map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))
}

/// A package name in a registry URL (`@scope/name` → `@scope%2fname`).
fn encode(name: &str) -> String {
    name.replace('/', "%2f")
}

/// Search of the default registry of a folder.
pub fn search(folder: &Path, query: &str, size: usize) -> Result<Vec<NpmSearchHit>, Error> {
    let config = config_for(folder);
    let registry = config
        .registry
        .clone()
        .unwrap_or_else(|| DEFAULT_REGISTRY.to_owned());
    let url = format!(
        "{registry}-/v1/search?text={}&size={}",
        url_encode(query),
        size.clamp(1, 250)
    );
    Ok(parse_search(&get_json(&config, &url, "application/json")?))
}

/// A package's versions and the details of its latest version.
pub fn package(folder: &Path, name: &str) -> Result<NpmPackage, Error> {
    let config = config_for(folder);
    let registry = config.registry_of(name);
    let url = format!("{registry}{}", encode(name));
    let json = get_json(&config, &url, "application/json")?;
    parse_package(&json, &registry)
        .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject(name.to_owned()))
}

/// The `latest` dist-tag of each package (abbreviated metadata, in parallel); missing ones left out.
pub fn latest(folder: &Path, names: &[String]) -> BTreeMap<String, String> {
    let config = config_for(folder);
    let mut out = BTreeMap::new();
    for chunk in names.chunks(8) {
        let found: Vec<Option<(String, String)>> = std::thread::scope(|scope| {
            chunk
                .iter()
                .map(|name| {
                    let config = &config;
                    scope.spawn(move || {
                        let url = format!("{}{}", config.registry_of(name), encode(name));
                        let json =
                            get_json(config, &url, "application/vnd.npm.install-v1+json").ok()?;
                        let version = json.pointer("/dist-tags/latest")?.as_str()?.to_owned();
                        Some((name.clone(), version))
                    })
                })
                .collect::<Vec<_>>()
                .into_iter()
                .map(|h| h.join().ok().flatten())
                .collect()
        });
        out.extend(found.into_iter().flatten());
    }
    out
}

fn url_encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            b' ' => "+".to_owned(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_npmrc_registries_and_tokens() {
        let mut config = NpmConfig::default();
        parse_npmrc(
            "registry=https://npm.contoso.dev/repo\n@fabrikam:registry=https://pkgs.fabrikam.dev/npm/\n//pkgs.fabrikam.dev/npm/:_authToken=secret\n# comment\n",
            &mut config,
        );
        assert_eq!(config.registry_of("react"), "https://npm.contoso.dev/repo/");
        assert_eq!(
            config.registry_of("@fabrikam/ui"),
            "https://pkgs.fabrikam.dev/npm/"
        );
        assert_eq!(
            config.token_for("https://pkgs.fabrikam.dev/npm/@fabrikam%2fui"),
            Some("secret")
        );
        assert_eq!(config.token_for("https://npm.contoso.dev/repo/react"), None);
        assert_eq!(NpmConfig::default().registry_of("react"), DEFAULT_REGISTRY);
    }

    #[test]
    fn reads_search_and_package_documents() {
        let hits = parse_search(&json!({ "objects": [ { "package": {
            "name": "zustand", "version": "5.0.2", "description": "Bear necessities",
            "publisher": { "username": "dai-shi" }, "keywords": ["state", "react"] } } ] }));
        assert_eq!(hits[0].name, "zustand");
        assert_eq!(hits[0].publisher.as_deref(), Some("dai-shi"));

        let package = parse_package(
            &json!({
                "name": "left-pad",
                "dist-tags": { "latest": "1.3.0", "next": "2.0.0-beta.1" },
                "versions": {
                    "1.0.0": { "deprecated": "use String.prototype.padStart()" },
                    "1.3.0": { "description": "pad", "license": "WTFPL",
                               "repository": { "url": "git+https://github.com/x/left-pad.git" },
                               "dependencies": { "a": "^1.0.0" } },
                    "1.10.0": {},
                    "2.0.0-beta.1": {}
                }
            }),
            DEFAULT_REGISTRY,
        )
        .unwrap();
        assert_eq!(
            package.versions,
            ["2.0.0-beta.1", "1.10.0", "1.3.0", "1.0.0"]
        );
        assert_eq!(package.license.as_deref(), Some("WTFPL"));
        assert_eq!(
            package.repository.as_deref(),
            Some("https://github.com/x/left-pad")
        );
        assert_eq!(
            package.dependencies.get("a").map(String::as_str),
            Some("^1.0.0")
        );
        assert!(package.deprecated.contains_key("1.0.0"));
    }

    #[test]
    fn encodes_queries_and_scoped_names() {
        assert_eq!(url_encode("react router"), "react+router");
        assert_eq!(encode("@types/node"), "@types%2fnode");
    }
}
