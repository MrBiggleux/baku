//! SourceLink (issue #78, ADR 0015 decision 12): the original source of a type of an assembly,
//! downloaded from the repository its PDB names, instead of decompiled code.
//!
//! - The workspace host reads the PDB (`pdb/sources`, `System.Reflection.Metadata`): the source
//!   files of the type and the SourceLink map of the module ([`documents`] turns its answer into
//!   addresses);
//! - [`SourceLinkMap`]: the `documents` map of the SourceLink JSON (exact paths, and prefixes
//!   ending with `*` whose rest replaces the `*` of the address; the longest key wins);
//! - only `https` addresses of well-known source hosts ([`WELL_KNOWN_HOSTS`]) are downloaded,
//!   through the kit's `bestiaire-net` (public internet only, checked redirects), and only after
//!   the user agreed (a setting, or a question each time: the UI asks);
//! - [`fetch`] keeps each file in a cache folder per address (`<cache>/<hash>/<File.cs>`, with
//!   its `.origin.json`): opened again without the network.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::lsp::decompiled::{Origin, OriginKind};
use crate::{Error, ErrorCode};

/// Hosts of source code that SourceLink addresses may name (`*.` prefix: any subdomain). An
/// address elsewhere is refused (`source-host-denied`): the PDB of a package decides the address,
/// not the user.
pub const WELL_KNOWN_HOSTS: &[&str] = &[
    "raw.githubusercontent.com",
    "github.com",
    "gitlab.com",
    "bitbucket.org",
    "api.bitbucket.org",
    "dev.azure.com",
    "*.visualstudio.com",
    "codeberg.org",
];

/// Largest source file downloaded.
const MAX_SIZE: usize = 8 * 1024 * 1024;
/// Time allowed to a download.
const TIMEOUT: Duration = Duration::from_secs(30);
/// File beside a cached source: where it comes from.
const ORIGIN_FILE: &str = ".origin.json";

/// The `documents` map of a SourceLink JSON, longest keys first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceLinkMap {
    entries: Vec<(String, String)>,
}

impl SourceLinkMap {
    pub fn parse(json: &str) -> Result<Self, Error> {
        let value: Value = serde_json::from_str(json).map_err(|e| {
            Error::new(ErrorCode::InvalidData)
                .subject("SourceLink")
                .detail(e)
        })?;
        let mut entries: Vec<(String, String)> = value
            .get("documents")
            .and_then(Value::as_object)
            .map(|documents| {
                documents
                    .iter()
                    .filter_map(|(k, v)| Some((k.replace('\\', "/"), v.as_str()?.to_owned())))
                    .collect()
            })
            .unwrap_or_default();
        entries.sort_by_key(|(key, _)| std::cmp::Reverse(key.len()));
        Ok(Self { entries })
    }

    /// Address of a document of the PDB (its path at build time), `None` when no entry maps it.
    pub fn resolve(&self, document: &str) -> Option<String> {
        let path = document.replace('\\', "/");
        for (key, url) in &self.entries {
            match key.strip_suffix('*') {
                Some(prefix) => {
                    let head = path.get(..prefix.len())?;
                    if !head.eq_ignore_ascii_case(prefix) {
                        continue;
                    }
                    let rest = escape(&path[prefix.len()..]);
                    return Some(url.replacen('*', &rest, 1));
                }
                None if key.eq_ignore_ascii_case(&path) => return Some(url.clone()),
                None => {}
            }
        }
        None
    }
}

/// The rest of a path in an address: segments percent-encoded, `/` kept.
fn escape(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'/') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Host of an `https` address if it is a well-known source host, else `source-host-denied`.
pub fn allowed_host(url: &str) -> Result<String, Error> {
    let denied =
        |subject: &str| Error::new(ErrorCode::SourceHostDenied).subject(subject.to_owned());
    let parsed = bestiaire_net::reqwest::Url::parse(url).map_err(|_| denied(url))?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if parsed.scheme() != "https" || parsed.port().is_some() {
        return Err(denied(&host));
    }
    let known = WELL_KNOWN_HOSTS
        .iter()
        .any(|known| match known.strip_prefix("*.") {
            Some(domain) => host.len() > domain.len() + 1 && host.ends_with(&format!(".{domain}")),
            None => host == *known,
        });
    if known {
        Ok(host)
    } else {
        Err(denied(&host))
    }
}

/// A source file of a type, as the PDB names it, with its address when SourceLink maps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceDocument {
    /// Path at build time (`/_/src/libraries/System.Console/src/System/Console.cs`).
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Host of the address (shown when the UI asks before downloading).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    /// The host is a well-known source host.
    pub allowed: bool,
}

/// Source files of a type of an assembly, from its PDB.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceDocuments {
    /// Where the PDB was found (`embedded`, or its path).
    pub pdb: String,
    /// The most likely file of the type first (its name is the type's).
    pub documents: Vec<SourceDocument>,
}

/// Answer of the workspace host's `pdb/sources`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PdbAnswer {
    pdb: Option<String>,
    source_link: Option<String>,
    #[serde(default)]
    documents: Vec<String>,
}

/// Turns the answer of `pdb/sources` for `type_name` (`System.Console`) of `assembly` into
/// addresses; `source-link-missing` when the assembly has no PDB, no SourceLink, or no file of
/// the type that SourceLink maps.
pub fn documents(
    answer: &Value,
    assembly: &str,
    type_name: &str,
) -> Result<SourceDocuments, Error> {
    let missing = |detail: &str| {
        Error::new(ErrorCode::SourceLinkMissing)
            .subject(assembly.to_owned())
            .detail(detail.to_owned())
    };
    let answer: PdbAnswer = serde_json::from_value(answer.clone())
        .map_err(|e| Error::new(ErrorCode::DotnetHostFailed).detail(e))?;
    let pdb = answer.pdb.ok_or_else(|| missing("no PDB"))?;
    let map = SourceLinkMap::parse(
        answer
            .source_link
            .as_deref()
            .ok_or_else(|| missing("no SourceLink"))?,
    )?;
    // `List`1` → `List`: the usual file name of the type.
    let simple = type_name
        .rsplit('.')
        .next()
        .unwrap_or(type_name)
        .split('`')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mut documents: Vec<SourceDocument> = answer
        .documents
        .iter()
        .filter_map(|name| {
            let url = map.resolve(name)?;
            let host = allowed_host(&url);
            Some(SourceDocument {
                name: name.clone(),
                allowed: host.is_ok(),
                host: Some(host.unwrap_or_else(|e| e.subject.unwrap_or_default())),
                url: Some(url),
            })
        })
        .collect();
    if documents.is_empty() {
        return Err(missing("no document mapped"));
    }
    let stem = |d: &SourceDocument| {
        let file = d
            .name
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(&d.name)
            .to_ascii_lowercase();
        file.split('.').next().unwrap_or_default().to_owned()
    };
    // Stable: the PDB's order among equals.
    documents.sort_by_key(|d| stem(d) != simple);
    Ok(SourceDocuments { pdb, documents })
}

/// Cache file of an address: a folder per address, the document's own file name in it.
pub fn cache_path(cache: &Path, url: &str, name: &str) -> PathBuf {
    let hash = Sha256::digest(url.as_bytes());
    let folder: String = hash[..8].iter().map(|b| format!("{b:02x}")).collect();
    let file = name
        .rsplit(['/', '\\'])
        .next()
        .filter(|f| !f.is_empty() && *f != "." && *f != "..")
        .unwrap_or("source.cs");
    // Characters refused by some systems become `_` (the name is only shown).
    let file: String = file
        .chars()
        .map(|c| {
            if "<>:\"|?*".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    cache.join(folder).join(file)
}

/// Origin of a cached SourceLink file (its `.origin.json`).
pub fn origin_of_cached(path: &Path) -> Option<Origin> {
    let text = std::fs::read_to_string(path.parent()?.join(ORIGIN_FILE)).ok()?;
    let mut origin: Origin = serde_json::from_str::<CachedOrigin>(&text).ok()?.into();
    origin.kind = Some(OriginKind::SourceLink);
    Some(origin)
}

/// What `.origin.json` keeps (the `Origin` of the decompiled document, and the address).
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedOrigin {
    url: String,
    assembly: Option<String>,
    version: Option<String>,
    file: Option<String>,
    type_name: Option<String>,
}

impl From<CachedOrigin> for Origin {
    fn from(c: CachedOrigin) -> Self {
        Origin {
            kind: Some(OriginKind::SourceLink),
            assembly: c.assembly,
            version: c.version,
            file: c.file,
            decompiler: None,
            type_name: c.type_name,
            url: Some(c.url),
            debuggable: false,
        }
    }
}

/// The original source at `url` (document `name` of the PDB), from the cache or downloaded
/// once (well-known hosts only, at most 8 MB, 30 s, cancellable). `origin`: the document of the
/// assembly it replaces. Returns the cached file.
pub fn fetch(
    cache: &Path,
    url: &str,
    name: &str,
    origin: &Origin,
    cancel: Option<&AtomicBool>,
) -> Result<PathBuf, Error> {
    let path = cache_path(cache, url, name);
    if path.is_file() && path.with_file_name(ORIGIN_FILE).is_file() {
        return Ok(path);
    }
    allowed_host(url)?;
    let text = crate::plugins::kit::block_on(cancel, download(url))?;
    let folder = path.parent().unwrap_or(cache);
    std::fs::create_dir_all(folder)?;
    let record = CachedOrigin {
        url: url.to_owned(),
        assembly: origin.assembly.clone(),
        version: origin.version.clone(),
        file: origin.file.clone(),
        type_name: origin.type_name.clone(),
    };
    std::fs::write(&path, text)?;
    std::fs::write(
        folder.join(ORIGIN_FILE),
        serde_json::to_vec_pretty(&record)
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?,
    )?;
    Ok(path)
}

fn net_error(e: bestiaire_net::Error) -> Error {
    use bestiaire_net::ErrorCode as Net;
    let error = match e.code {
        Net::Timeout => Error::new(ErrorCode::Timeout),
        Net::Blocked | Net::InvalidUrl => Error::new(ErrorCode::SourceHostDenied),
        _ => Error::new(ErrorCode::Network),
    };
    let error = error.subject(e.subject.unwrap_or_default());
    match e.detail {
        Some(detail) => error.detail(detail),
        None => error,
    }
}

async fn download(url: &str) -> Result<Vec<u8>, Error> {
    // Redirections followed here, each one checked before it is requested: it may only lead
    // to another well-known host (security audit 2026-11-07).
    let client = crate::plugins::kit::client_config()
        .timeout(TIMEOUT)
        .max_redirects(0)
        .build()
        .map_err(net_error)?;
    let mut current = url.to_owned();
    let mut response = client.send(client.get(&current)).await.map_err(net_error)?;
    for _ in 0..3 {
        if !response.status().is_redirection() {
            break;
        }
        let Some(next) = response
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .and_then(|location| {
                bestiaire_net::reqwest::Url::parse(&current)
                    .ok()?
                    .join(location)
                    .ok()
            })
        else {
            break;
        };
        allowed_host(next.as_str())?;
        current = next.to_string();
        response = client.send(client.get(&current)).await.map_err(net_error)?;
    }
    allowed_host(response.url().as_str())?;
    if !response.status().is_success() {
        return Err(Error::new(ErrorCode::Network)
            .subject(response.url().host_str().unwrap_or_default())
            .detail(format!("HTTP {}", response.status())));
    }
    let host = response.url().host_str().unwrap_or_default().to_owned();
    if response
        .content_length()
        .is_some_and(|length| length as usize > MAX_SIZE)
    {
        return Err(Error::new(ErrorCode::TooLarge).subject(host));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| net_error(bestiaire_net::net_error(e)))?;
    if bytes.len() > MAX_SIZE {
        return Err(Error::new(ErrorCode::TooLarge).subject(host));
    }
    Ok(bytes.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const RUNTIME: &str = r#"{"documents":{"/_/*":"https://raw.githubusercontent.com/dotnet/runtime/5535e31a/*","/_/src/generated/Gen.cs":"https://example.com/gen.cs"}}"#;

    #[test]
    fn maps_documents_to_addresses() {
        let map = SourceLinkMap::parse(RUNTIME).unwrap();
        assert_eq!(
            map.resolve("/_/src/libraries/System.Console/src/System/Console.cs")
                .as_deref(),
            Some("https://raw.githubusercontent.com/dotnet/runtime/5535e31a/src/libraries/System.Console/src/System/Console.cs")
        );
        // An exact key wins over a shorter prefix.
        assert_eq!(
            map.resolve("/_/src/generated/Gen.cs").as_deref(),
            Some("https://example.com/gen.cs")
        );
        assert_eq!(map.resolve("/other/A.cs"), None);
        // Windows paths of the build machine, case-insensitive, escaped.
        let windows = SourceLinkMap::parse(
            r#"{"documents":{"C:\\build\\*":"https://gitlab.com/acme/lib/-/raw/abc/*"}}"#,
        )
        .unwrap();
        assert_eq!(
            windows.resolve("c:\\Build\\src\\My File.cs").as_deref(),
            Some("https://gitlab.com/acme/lib/-/raw/abc/src/My%20File.cs")
        );
        assert!(SourceLinkMap::parse("not json").is_err());
    }

    #[test]
    fn only_well_known_hosts() {
        assert_eq!(
            allowed_host("https://raw.githubusercontent.com/a/b/c.cs").unwrap(),
            "raw.githubusercontent.com"
        );
        assert!(allowed_host("https://acme.visualstudio.com/_apis/x").is_ok());
        assert!(allowed_host("https://visualstudio.com.evil.example/x").is_err());
        assert!(allowed_host("http://raw.githubusercontent.com/a").is_err());
        assert!(allowed_host("https://raw.githubusercontent.com:8443/a").is_err());
        let denied = allowed_host("https://example.com/gen.cs").unwrap_err();
        assert_eq!(denied.code, ErrorCode::SourceHostDenied);
        assert_eq!(denied.subject.as_deref(), Some("example.com"));
    }

    #[test]
    fn documents_of_a_type() {
        let answer = json!({
            "pdb": "embedded",
            "sourceLink": RUNTIME,
            "documents": [
                "/_/src/libraries/System.Console/src/System/ConsolePal.Unix.cs",
                "/_/src/libraries/System.Console/src/System/Console.cs",
                "/_/src/generated/Gen.cs",
                "/elsewhere/Unmapped.cs",
            ],
        });
        let found = documents(&answer, "System.Console", "System.Console").unwrap();
        assert_eq!(found.pdb, "embedded");
        assert_eq!(found.documents.len(), 3);
        assert!(found.documents[0].name.ends_with("/Console.cs"));
        assert!(found.documents[0].allowed);
        let generated = found
            .documents
            .iter()
            .find(|d| d.name.ends_with("Gen.cs"))
            .unwrap();
        assert!(!generated.allowed);
        assert_eq!(generated.host.as_deref(), Some("example.com"));
        let missing = documents(&json!({ "pdb": null }), "Lib", "Lib.A").unwrap_err();
        assert_eq!(missing.code, ErrorCode::SourceLinkMissing);
        assert_eq!(missing.subject.as_deref(), Some("Lib"));
        let no_link = documents(
            &json!({ "pdb": "embedded", "documents": ["/a.cs"] }),
            "Lib",
            "A",
        );
        assert_eq!(
            no_link.unwrap_err().detail.as_deref(),
            Some("no SourceLink")
        );
    }

    #[test]
    fn caches_by_address() {
        let cache = Path::new("/cache");
        let a = cache_path(cache, "https://h/a/Console.cs", "/_/src/Console.cs");
        let b = cache_path(cache, "https://h/b/Console.cs", "/_/src/Console.cs");
        assert_ne!(a, b);
        assert_eq!(a.file_name().unwrap(), "Console.cs");
        assert_eq!(
            cache_path(cache, "u", "C:\\src\\a<b>.cs")
                .file_name()
                .unwrap(),
            "a_b_.cs"
        );
        assert_eq!(
            cache_path(cache, "u", "/src/").file_name().unwrap(),
            "source.cs"
        );
    }

    #[test]
    fn opens_a_cached_file_without_the_network() {
        let temp = tempfile::tempdir().unwrap();
        let url = "https://raw.githubusercontent.com/dotnet/runtime/x/Console.cs";
        let path = cache_path(temp.path(), url, "/_/Console.cs");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, "class Console {}").unwrap();
        std::fs::write(
            path.with_file_name(ORIGIN_FILE),
            json!({ "url": url, "assembly": "System.Console", "version": "8.0.0.0" }).to_string(),
        )
        .unwrap();
        let origin = Origin {
            assembly: Some("System.Console".into()),
            ..Origin::default()
        };
        assert_eq!(
            fetch(temp.path(), url, "/_/Console.cs", &origin, None).unwrap(),
            path
        );
        let cached = origin_of_cached(&path).unwrap();
        assert_eq!(cached.kind, Some(OriginKind::SourceLink));
        assert_eq!(cached.url.as_deref(), Some(url));
        assert_eq!(cached.version.as_deref(), Some("8.0.0.0"));
        // Refused before any request.
        let denied = fetch(
            temp.path(),
            "https://example.com/a.cs",
            "a.cs",
            &origin,
            None,
        );
        assert_eq!(denied.unwrap_err().code, ErrorCode::SourceHostDenied);
    }
}
