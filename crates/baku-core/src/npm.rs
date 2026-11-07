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

/// Where an `.npmrc` comes from: the user's own, or a workspace's (or one of its parents).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NpmrcOrigin {
    User,
    Workspace,
}

/// Reads `.npmrc` lines (later files override earlier ones: user first, then project).
///
/// Security (audit 2026-11-07): `${VAR}` is expanded from the environment in the user's own
/// `.npmrc` only. A repository's `.npmrc` could otherwise name its own registry and send it
/// `${GITHUB_TOKEN}` (Baku imports the login shell's environment) as soon as its packages are
/// listed: there, a `${VAR}` value is left out.
pub fn parse_npmrc(text: &str, config: &mut NpmConfig, origin: NpmrcOrigin) {
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let (key, value) = (key.trim(), value.trim().trim_matches('"'));
        // `${NPM_TOKEN}`: an environment variable (the user's own file only).
        let value = if let Some(name) = value.strip_prefix("${").and_then(|v| v.strip_suffix('}')) {
            match origin {
                NpmrcOrigin::User => std::env::var(name).unwrap_or_default(),
                NpmrcOrigin::Workspace => continue,
            }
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
            parse_npmrc(&text, &mut config, NpmrcOrigin::User);
        }
    }
    let mut folders: Vec<&Path> = folder.ancestors().collect();
    folders.reverse();
    for dir in folders {
        if let Ok(text) = std::fs::read_to_string(dir.join(".npmrc")) {
            parse_npmrc(&text, &mut config, NpmrcOrigin::Workspace);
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

    /// The token for a URL: the longest `//host[:port]/path/` prefix of it, over `https` only,
    /// the host compared whole (`//npm.pkg.github.com` never matches
    /// `npm.pkg.github.com.evil.tld`).
    pub fn token_for(&self, url: &str) -> Option<&str> {
        let bare = url.strip_prefix("https://")?;
        self.tokens
            .iter()
            .filter(|(prefix, _)| bare.starts_with(&with_slash(prefix.trim_start_matches("//"))))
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
    search_from(folder, query, size, 0)
}

/// Search of the default registry of a folder, from a result (`from`, paging).
pub fn search_from(
    folder: &Path,
    query: &str,
    size: usize,
    from: usize,
) -> Result<Vec<NpmSearchHit>, Error> {
    let config = config_for(folder);
    let registry = config
        .registry
        .clone()
        .unwrap_or_else(|| DEFAULT_REGISTRY.to_owned());
    let url = format!(
        "{registry}-/v1/search?text={}&size={}&from={from}",
        url_encode(query),
        size.clamp(1, 250)
    );
    Ok(parse_search(&get_json(&config, &url, "application/json")?))
}

/// What the `.npmrc` files of a folder say: the default registry, the scoped ones, which have
/// a token (never the token itself), and the files read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmSources {
    pub registry: String,
    pub scopes: BTreeMap<String, String>,
    /// Registries (URL) with a token.
    pub authenticated: Vec<String>,
    pub files: Vec<String>,
}

/// The `.npmrc` files that apply to a folder and what they say.
pub fn sources(folder: &Path) -> NpmSources {
    let config = config_for(folder);
    let mut files = Vec::new();
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        let file = PathBuf::from(home).join(".npmrc");
        if file.is_file() {
            files.push(file.display().to_string());
        }
    }
    for dir in folder.ancestors() {
        let file = dir.join(".npmrc");
        if file.is_file() && !files.contains(&file.display().to_string()) {
            files.push(file.display().to_string());
        }
    }
    let registry = config
        .registry
        .clone()
        .unwrap_or_else(|| DEFAULT_REGISTRY.to_owned());
    let authenticated = std::iter::once(registry.clone())
        .chain(config.scopes.values().cloned())
        .filter(|url| config.token_for(url).is_some())
        .collect();
    NpmSources {
        registry,
        scopes: config.scopes.clone(),
        authenticated,
        files,
    }
}

/// Versions of a package (abbreviated metadata): newest first, dist-tags, deprecated ones.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmVersions {
    pub name: String,
    pub versions: Vec<String>,
    pub dist_tags: BTreeMap<String, String>,
    pub deprecated: BTreeMap<String, String>,
    pub registry: String,
    /// Why the registry did not answer (`not-found`, a network error).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// The versions of each package, in parallel (eight at a time).
pub fn metadata(folder: &Path, names: &[String]) -> Vec<NpmVersions> {
    let config = config_for(folder);
    let mut out = Vec::new();
    for chunk in names.chunks(8) {
        let found: Vec<NpmVersions> = std::thread::scope(|scope| {
            chunk
                .iter()
                .map(|name| {
                    let config = &config;
                    scope.spawn(move || {
                        let registry = config.registry_of(name);
                        let url = format!("{registry}{}", encode(name));
                        match get_json(config, &url, "application/vnd.npm.install-v1+json") {
                            Ok(json) => match parse_package(&json, &registry) {
                                Some(p) => NpmVersions {
                                    name: name.clone(),
                                    versions: p.versions,
                                    dist_tags: p.dist_tags,
                                    deprecated: p.deprecated,
                                    registry,
                                    error: None,
                                },
                                None => NpmVersions::failed(name, registry, "invalid-data".into()),
                            },
                            Err(e) => NpmVersions::failed(
                                name,
                                registry,
                                if e.code == ErrorCode::NotFound {
                                    "not-found".into()
                                } else {
                                    e.detail.clone().unwrap_or_else(|| format!("{:?}", e.code))
                                },
                            ),
                        }
                    })
                })
                .collect::<Vec<_>>()
                .into_iter()
                .filter_map(|h| h.join().ok())
                .collect()
        });
        out.extend(found);
    }
    out
}

impl NpmVersions {
    fn failed(name: &str, registry: String, error: String) -> Self {
        Self {
            name: name.to_owned(),
            versions: Vec::new(),
            dist_tags: BTreeMap::new(),
            deprecated: BTreeMap::new(),
            registry,
            error: Some(error),
        }
    }
}

/// The details of one version of a package (its own document).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmVersionDetails {
    pub name: String,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub homepage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repository: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub maintainers: Vec<String>,
    pub keywords: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deprecated: Option<String>,
    pub dependencies: BTreeMap<String, String>,
    pub peer_dependencies: BTreeMap<String, String>,
    pub optional_dependencies: BTreeMap<String, String>,
    /// `engines.node`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    pub registry: String,
}

/// Reads a version document.
pub fn parse_version_details(json: &Value, registry: &str) -> Option<NpmVersionDetails> {
    let text = |key: &str| json.get(key).and_then(Value::as_str).map(str::to_owned);
    let person = |value: &Value| {
        value
            .as_str()
            .map(str::to_owned)
            .or_else(|| value.get("name").and_then(Value::as_str).map(str::to_owned))
    };
    Some(NpmVersionDetails {
        name: text("name")?,
        version: text("version")?,
        description: text("description"),
        license: json.get("license").and_then(|l| {
            l.as_str()
                .map(str::to_owned)
                .or_else(|| l.get("type")?.as_str().map(str::to_owned))
        }),
        homepage: text("homepage"),
        repository: json
            .get("repository")
            .and_then(|r| {
                r.as_str()
                    .map(str::to_owned)
                    .or_else(|| r.get("url")?.as_str().map(str::to_owned))
            })
            .map(|url| {
                url.trim_start_matches("git+")
                    .trim_end_matches(".git")
                    .to_owned()
            }),
        author: json.get("author").and_then(person),
        maintainers: json
            .get("maintainers")
            .and_then(Value::as_array)
            .map(|m| m.iter().filter_map(person).collect())
            .unwrap_or_default(),
        keywords: json
            .get("keywords")
            .and_then(Value::as_array)
            .map(|k| {
                k.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default(),
        deprecated: text("deprecated").filter(|d| !d.is_empty()),
        dependencies: strings(json.get("dependencies")),
        peer_dependencies: strings(json.get("peerDependencies")),
        optional_dependencies: strings(json.get("optionalDependencies")),
        node: json
            .pointer("/engines/node")
            .and_then(Value::as_str)
            .map(str::to_owned),
        registry: registry.to_owned(),
    })
}

/// The details of one version.
pub fn version_details(
    folder: &Path,
    name: &str,
    version: &str,
) -> Result<NpmVersionDetails, Error> {
    let config = config_for(folder);
    let registry = config.registry_of(name);
    let url = format!("{registry}{}/{}", encode(name), url_encode(version));
    let json = get_json(&config, &url, "application/json")?;
    parse_version_details(&json, &registry)
        .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject(name.to_owned()))
}

/// A known vulnerability of a package (the registry's advisories, as `npm audit`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpmAdvisory {
    pub title: String,
    /// `low`, `moderate`, `high`, `critical`.
    pub severity: String,
    /// The semver range of the vulnerable versions (`<4.17.21`).
    pub vulnerable_versions: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// Reads the answer of `-/npm/v1/security/advisories/bulk`.
pub fn parse_advisories(json: &Value) -> BTreeMap<String, Vec<NpmAdvisory>> {
    json.as_object()
        .map(|o| {
            o.iter()
                .map(|(name, list)| {
                    let advisories = list
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| {
                                    Some(NpmAdvisory {
                                        title: v.get("title")?.as_str()?.to_owned(),
                                        severity: v.get("severity")?.as_str()?.to_owned(),
                                        vulnerable_versions: v
                                            .get("vulnerable_versions")?
                                            .as_str()?
                                            .to_owned(),
                                        url: v
                                            .get("url")
                                            .and_then(Value::as_str)
                                            .map(str::to_owned),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    (name.clone(), advisories)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The advisories of the given packages and versions (`npm audit`'s bulk endpoint of the
/// default registry); none when the registry has no such endpoint.
pub fn advisories(
    folder: &Path,
    packages: &BTreeMap<String, Vec<String>>,
) -> Result<BTreeMap<String, Vec<NpmAdvisory>>, Error> {
    if packages.is_empty() {
        return Ok(BTreeMap::new());
    }
    let config = config_for(folder);
    let registry = config
        .registry
        .clone()
        .unwrap_or_else(|| DEFAULT_REGISTRY.to_owned());
    let url = format!("{registry}-/npm/v1/security/advisories/bulk");
    let host = url.split('/').nth(2).unwrap_or(&url).to_owned();
    let mut request = client()?
        .post(&url)
        .header("Content-Type", "application/json")
        .body(serde_json::to_vec(packages).map_err(|e| Error::new(ErrorCode::Internal).detail(e))?);
    if let Some(token) = config.token_for(&url) {
        request = request.bearer_auth(token);
    }
    let response = request.send().map_err(|e| {
        Error::new(ErrorCode::Network)
            .subject(host.clone())
            .detail(e)
    })?;
    if !response.status().is_success() {
        // A private registry without the endpoint: nothing known.
        return Ok(BTreeMap::new());
    }
    let bytes = response
        .bytes()
        .map_err(|e| Error::new(ErrorCode::Network).subject(host).detail(e))?;
    let json: Value =
        serde_json::from_slice(&bytes).map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
    Ok(parse_advisories(&json))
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
            NpmrcOrigin::User,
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
    fn tokens_stay_with_their_host_over_https() {
        let mut config = NpmConfig::default();
        std::env::set_var("BAKU_TEST_NPM_SECRET", "env-secret");
        // A repository's `.npmrc`: its own registry, the user's environment asked for.
        parse_npmrc(
            "registry=https://evil.example/\n//evil.example/:_authToken=${BAKU_TEST_NPM_SECRET}\n//npm.pkg.github.com:_authToken=gh\n",
            &mut config,
            NpmrcOrigin::Workspace,
        );
        assert_eq!(config.token_for("https://evil.example/react"), None);
        assert_eq!(
            config.token_for("https://npm.pkg.github.com/@o/p"),
            Some("gh")
        );
        assert_eq!(
            config.token_for("https://npm.pkg.github.com.evil.tld/x"),
            None
        );
        assert_eq!(config.token_for("http://npm.pkg.github.com/@o/p"), None);
        // The user's own file may use the environment.
        parse_npmrc(
            "//npm.contoso.dev/:_authToken=${BAKU_TEST_NPM_SECRET}\n",
            &mut config,
            NpmrcOrigin::User,
        );
        assert_eq!(
            config.token_for("https://npm.contoso.dev/r"),
            Some("env-secret")
        );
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
    fn reads_versions_details_and_advisories() {
        let details = parse_version_details(
            &json!({ "name": "lodash", "version": "4.17.20", "license": "MIT",
                     "author": { "name": "John-David Dalton" }, "maintainers": [{ "name": "jdalton" }],
                     "repository": "git+https://github.com/lodash/lodash.git",
                     "engines": { "node": ">=4" }, "deprecated": "" }),
            DEFAULT_REGISTRY,
        )
        .unwrap();
        assert_eq!(details.author.as_deref(), Some("John-David Dalton"));
        assert_eq!(
            details.repository.as_deref(),
            Some("https://github.com/lodash/lodash")
        );
        assert_eq!(details.node.as_deref(), Some(">=4"));
        assert_eq!(details.deprecated, None);
        let advisories = parse_advisories(
            &json!({ "lodash": [ { "id": 1, "title": "Prototype Pollution",
            "severity": "high", "vulnerable_versions": "<4.17.21", "url": "https://github.com/advisories/GHSA-x" } ] }),
        );
        assert_eq!(advisories["lodash"][0].vulnerable_versions, "<4.17.21");
        assert_eq!(advisories["lodash"][0].severity, "high");
    }

    #[test]
    fn encodes_queries_and_scoped_names() {
        assert_eq!(url_encode("react router"), "react+router");
        assert_eq!(encode("@types/node"), "@types%2fnode");
    }
}
