//! Updates of Baku from its GitHub releases (ADR 0025): the public API lists the published
//! versions, their notes and their files (size, SHA-256). Baku looks for a newer version there,
//! downloads the installer of its system, checks its digest and its minisign signature
//! (`<installer>.sig`, made by `tauri signer sign` in `release.yml`) with the public key compiled
//! in (`BAKU_UPDATE_PUBKEY`). A build without that key downloads nothing: it announces the version
//! and shows its page on GitHub. No account and no token: the repository is public.
//! Installing only launches the file checked this way, kept here: the UI never
//! passes a path.
//!
//! From Gitsune ae9906a `src-tauri/src/updater.rs`; differences: English comments, app id
//! `baku`, own HTTP client without a total timeout (a slow installer download is not cut after
//! 30 s), versions read from the GitHub releases instead of the manifest of the Bestiaire website,
//! HTTP and network errors mapped locally (`check_status`, `net_error`, `encode`),
//! `baku_core::Error` codes instead of Gitsune's `err!` / `bail!` macros.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use baku_core::{Error, ErrorCode};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Repository of the releases.
const REPOSITORY: &str = "MrBiggleux/baku";
/// Maximum size of an installer (protection against an absurd answer).
const MAX_SIZE: u64 = 1024 * 1024 * 1024;

/// Minisign public key of the updates (output of `tauri signer generate`), compiled in by the
/// publication; without it, no installer is downloaded (security audit 2026-11-07, M4).
const PUBLIC_KEY: Option<&str> = option_env!("BAKU_UPDATE_PUBKEY");

/// Newer version available, as the UI shows it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub version: String,
    pub date: Option<String>,
    /// Release notes (Markdown).
    pub notes: String,
    pub prerelease: bool,
    /// Installer for this system; `None`: nothing to download here (page on GitHub).
    pub file: Option<UpdateFile>,
    /// The installer will be checked by signature: always, as soon as there is a file.
    pub signed: bool,
    /// In-place installation (Windows, AppImage); otherwise the file is opened.
    pub installs: bool,
    pub page_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFile {
    pub name: String,
    pub size: u64,
}

/// Outcome of the installation.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum InstallOutcome {
    /// The installer is running and Baku closes (then restarts).
    Restarting,
    /// The file is opened by the system (disk image, package): to install by hand.
    Opened,
}

/// Download progress sent to the UI (`update_download` channel).
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub received: u64,
    pub total: u64,
}

/* ── Releases ─────────────────────────────────────────────────────────────────── */

/// Release of the GitHub API (`GET /repos/{owner}/{repo}/releases`, unknown fields ignored).
#[derive(Debug, Clone, Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    published_at: Option<String>,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Debug, Clone, Deserialize)]
struct Asset {
    name: String,
    #[serde(default)]
    size: u64,
    /// `sha256:<hex>`, computed by GitHub when the file is uploaded.
    digest: Option<String>,
}

impl Asset {
    fn sha256(&self) -> Option<&str> {
        self.digest.as_deref()?.strip_prefix("sha256:")
    }
}

/// Version chosen by the last check, with the tag and the files of its release.
#[derive(Debug, Clone)]
struct Candidate {
    version: String,
    tag: String,
    file: Asset,
    signature: Asset,
}

/// What can be downloaded and checked: a file with its digest and its signature, whose name
/// carries the version announced (the signature covers the name, see `verify_signature`).
/// Otherwise the page of the release is shown instead.
fn installable(
    file: Asset,
    signature: Option<Asset>,
    tag: &str,
    version: &str,
) -> Option<Candidate> {
    let signature = signature?;
    // Packages write a prerelease their own way (`0.6.0~beta.1`).
    let plain = |text: &str| text.replace(['~', '_'], "-").to_ascii_lowercase();
    let named = plain(&file.name).contains(&plain(version));
    (named && file.sha256().is_some()).then(|| Candidate {
        version: version.to_owned(),
        tag: tag.to_owned(),
        file,
        signature,
    })
}

fn candidate() -> &'static Mutex<Option<Candidate>> {
    static LAST: OnceLock<Mutex<Option<Candidate>>> = OnceLock::new();
    LAST.get_or_init(Default::default)
}

/// Installer downloaded and checked, ready to be launched.
fn ready() -> &'static Mutex<Option<(String, PathBuf)>> {
    static READY: OnceLock<Mutex<Option<(String, PathBuf)>>> = OnceLock::new();
    READY.get_or_init(Default::default)
}

/// HTTP client of the updates, created on first use. No total timeout (the installer download
/// may be long): the list of releases and the signature set their own.
fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("Baku/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(15))
            // Also after a redirect: GitHub serves the files from another host.
            .https_only(true)
            .build()
            .unwrap_or_default()
    })
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

fn failed(detail: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::UpdateFailed).detail(detail)
}

/// Network error with its host as subject.
fn net_error(e: reqwest::Error) -> Error {
    let host = e
        .url()
        .and_then(|u| u.host_str())
        .unwrap_or_default()
        .to_string();
    if e.is_timeout() {
        Error::new(ErrorCode::Timeout).subject(host)
    } else {
        Error::new(ErrorCode::Network).subject(host).detail(e)
    }
}

/// HTTP status other than success: network error with the host and the status.
fn check_status(response: reqwest::Response) -> Result<reqwest::Response, Error> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let host = response.url().host_str().unwrap_or_default().to_string();
    Err(Error::new(ErrorCode::Network)
        .subject(host)
        .detail(format!("HTTP {status}")))
}

fn current_version() -> semver::Version {
    semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap_or(semver::Version::new(0, 0, 0))
}

/// System and architecture of this Baku.
fn platform() -> (&'static str, &'static str) {
    let os = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "macos",
        _ => "linux",
    };
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        _ => "x64",
    };
    (os, arch)
}

/// Launched from an AppImage (Linux): it can be replaced in place.
fn appimage() -> Option<PathBuf> {
    std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|p| p.is_file())
}

/// Formats accepted for this system, by order of preference.
fn formats(os: &str) -> &'static [&'static str] {
    match os {
        "windows" => &["exe", "msi"],
        "macos" => &["dmg"],
        _ if appimage().is_some() => &["appimage"],
        _ => &["deb", "rpm", "appimage"],
    }
}

/// System and format of an installer, from its name; `None`: not an installer (signature…).
fn installer(name: &str) -> Option<(&'static str, &'static str)> {
    let name = name.to_ascii_lowercase();
    [
        // The NSIS installer only: the arguments of `install` are its own.
        ("-setup.exe", "windows", "exe"),
        (".msi", "windows", "msi"),
        (".dmg", "macos", "dmg"),
        (".appimage", "linux", "appimage"),
        (".deb", "linux", "deb"),
        (".rpm", "linux", "rpm"),
    ]
    .into_iter()
    .find(|(end, ..)| name.ends_with(end))
    .map(|(_, os, format)| (os, format))
}

/// The architecture written in the name of a file (each packager has its own word) is `arch`; a
/// name without any is valid for all.
fn arch_matches(name: &str, arch: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| name.contains(w));
    if has(&["aarch64", "arm64"]) {
        arch == "arm64"
    } else if has(&["x86_64", "amd64", "x64"]) {
        arch == "x64"
    } else {
        !has(&["x86", "i386", "i686", "armv7", "armhf"])
    }
}

/// Installer of this system in a release, and its signature when it is published.
fn pick_file(files: &[Asset], os: &str, arch: &str) -> Option<(Asset, Option<Asset>)> {
    let chosen = formats(os).iter().find_map(|wanted| {
        files
            .iter()
            .find(|f| installer(&f.name) == Some((os, wanted)) && arch_matches(&f.name, arch))
    })?;
    let signature = files
        .iter()
        .find(|f| f.name == format!("{}.sig", chosen.name))
        .cloned();
    Some((chosen.clone(), signature))
}

/// Percent-encodes one path segment (unreserved characters of RFC 3986 kept).
fn encode(segment: &str) -> String {
    let mut out = String::new();
    for b in segment.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Address of a file of a release: built here, never read from the answer.
fn file_url(tag: &str, name: &str) -> String {
    format!(
        "https://github.com/{REPOSITORY}/releases/download/{}/{}",
        encode(tag),
        encode(name)
    )
}

/// Page of a release.
fn page_url(tag: &str) -> String {
    format!(
        "https://github.com/{REPOSITORY}/releases/tag/{}",
        encode(tag)
    )
}

/// Newest version beyond `current`: prereleases when asked, and always those of the version
/// being tested (`0.5.0-beta.1` receives `0.5.0-beta.2`). A release without any installer is
/// still being compiled (`release.yml` attaches them all at the end): not announced yet.
fn newest<'a>(
    releases: &'a [Release],
    current: &semver::Version,
    prerelease: bool,
) -> Option<(semver::Version, &'a Release)> {
    releases
        .iter()
        .filter(|r| !r.draft && r.assets.iter().any(|a| installer(&a.name).is_some()))
        .filter_map(|r| {
            Some((
                semver::Version::parse(r.tag_name.trim_start_matches('v')).ok()?,
                r,
            ))
        })
        .filter(|(parsed, r)| {
            let same_core = (parsed.major, parsed.minor, parsed.patch)
                == (current.major, current.minor, current.patch);
            prerelease
                || (parsed.pre.is_empty() && !r.prerelease)
                || (!current.pre.is_empty() && same_core)
        })
        .filter(|(parsed, _)| parsed > current)
        .max_by(|(a, _), (b, _)| a.cmp(b))
}

/// Looks for a newer version; `None`: Baku is up to date.
pub async fn check(prerelease: bool) -> Result<Option<UpdateInfo>, Error> {
    let response = client()
        .get(format!(
            "https://api.github.com/repos/{REPOSITORY}/releases?per_page=30"
        ))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(net_error)?;
    let releases: Vec<Release> = check_status(response)?.json().await.map_err(failed)?;
    let current = current_version();
    let Some((parsed, release)) = newest(&releases, &current, prerelease) else {
        return Ok(None);
    };
    let (os, arch) = platform();
    let version = parsed.to_string();
    let picked = PUBLIC_KEY
        .and_then(|_| pick_file(&release.assets, os, arch))
        .and_then(|(file, signature)| installable(file, signature, &release.tag_name, &version));
    let installs = os == "windows" || appimage().is_some();
    let info = UpdateInfo {
        current: current.to_string(),
        version,
        // The day of `2026-12-23T10:09:56Z`.
        date: release
            .published_at
            .as_deref()
            .and_then(|d| d.split('T').next())
            .map(str::to_owned),
        notes: release.body.clone().unwrap_or_default(),
        prerelease: release.prerelease || !parsed.pre.is_empty(),
        file: picked.as_ref().map(|c| UpdateFile {
            name: c.file.name.clone(),
            size: c.file.size,
        }),
        signed: picked.is_some(),
        installs: installs && picked.is_some(),
        page_url: page_url(&release.tag_name),
    };
    if let Ok(mut last) = candidate().lock() {
        *last = picked;
    }
    Ok(Some(info))
}

/// Folder of the update downloads.
fn download_dir(version: &str) -> PathBuf {
    std::env::temp_dir().join("baku-update").join(version)
}

/// Checks the minisign signature (`.sig` of `tauri signer sign`: signature file encoded in
/// base64) with the compiled public key. The name of the file is part of what is signed (trusted
/// comment `file:<name>`): an older installer, though signed, cannot be served as a newer one.
fn verify_signature(
    data: &[u8],
    signature_b64: &str,
    public_key_b64: &str,
    name: &str,
) -> Result<(), Error> {
    let decode = |text: &str| {
        base64::engine::general_purpose::STANDARD
            .decode(text.trim())
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
    };
    let key = decode(public_key_b64)
        .and_then(|k| minisign_verify::PublicKey::decode(&k).ok())
        .ok_or_else(|| Error::new(ErrorCode::UpdateSignature).detail("unreadable public key"))?;
    let signature = decode(signature_b64)
        .and_then(|s| minisign_verify::Signature::decode(&s).ok())
        .ok_or_else(|| Error::new(ErrorCode::UpdateSignature).detail("unreadable signature"))?;
    key.verify(data, &signature, false)
        .map_err(|e| Error::new(ErrorCode::UpdateSignature).detail(e))?;
    let signed_name = signature
        .trusted_comment()
        .split('\t')
        .find_map(|part| part.strip_prefix("file:"));
    if signed_name != Some(name) {
        return Err(Error::new(ErrorCode::UpdateSignature).detail("signature of another file"));
    }
    Ok(())
}

/// Downloads the installer of `version` (the one of the last check), checks its size, digest
/// and signature, and keeps it ready for `install`.
pub async fn download(version: &str, progress: impl Fn(u64, u64)) -> Result<(), Error> {
    let found = candidate()
        .lock()
        .map_err(internal)?
        .clone()
        .filter(|c| c.version == version)
        .ok_or_else(|| failed("unknown version: check again"))?;
    let expected_size = found.file.size;
    if expected_size > MAX_SIZE {
        return Err(failed("size"));
    }
    let Some(public_key) = PUBLIC_KEY else {
        return Err(Error::new(ErrorCode::UpdateSignature).detail("no key in this build"));
    };
    let signature = check_status(
        client()
            .get(file_url(&found.tag, &found.signature.name))
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(net_error)?,
    )?
    .text()
    .await
    .map_err(net_error)?;

    let dir = download_dir(version);
    std::fs::create_dir_all(&dir)?;
    let target = dir.join(sanitize(&found.file.name));
    let partial = target.with_extension("part");
    let mut response = check_status(
        client()
            .get(file_url(&found.tag, &found.file.name))
            .send()
            .await
            .map_err(net_error)?,
    )?;
    let total = response.content_length().unwrap_or(expected_size);
    let mut out = std::fs::File::create(&partial)?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    while let Some(chunk) = response.chunk().await.map_err(net_error)? {
        received += chunk.len() as u64;
        if received > MAX_SIZE {
            drop(out);
            let _ = std::fs::remove_file(&partial);
            return Err(failed("size"));
        }
        hasher.update(&chunk);
        out.write_all(&chunk)?;
        progress(received, total);
    }
    out.flush()?;
    drop(out);
    let digest = format!("{:x}", hasher.finalize());
    let size_ok = expected_size == 0 || received == expected_size;
    let hash_ok = found
        .file
        .sha256()
        .is_some_and(|h| h.eq_ignore_ascii_case(&digest));
    if !size_ok || !hash_ok {
        let _ = std::fs::remove_file(&partial);
        return Err(Error::new(ErrorCode::UpdateChecksum).subject(found.file.name.clone()));
    }
    let data = std::fs::read(&partial)?;
    if let Err(e) = verify_signature(&data, &signature, public_key, &found.file.name) {
        let _ = std::fs::remove_file(&partial);
        return Err(e);
    }
    drop(data);
    std::fs::rename(&partial, &target)?;
    *ready().lock().map_err(internal)? = Some((version.to_string(), target));
    Ok(())
}

/// Safe file name (last segment, without separator).
fn sanitize(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base
        .chars()
        .map(|c| if c.is_control() || c == ':' { '_' } else { c })
        .collect();
    if clean.is_empty() || clean == "." || clean == ".." {
        "baku-update".into()
    } else {
        clean
    }
}

/// Launches the downloaded installer. Windows: NSIS installer in passive mode (`/P`, progress
/// bar only) that restarts Baku (`/R`), or MSI with `msiexec /passive`; Baku then closes.
/// AppImage: replaced in place then restarted. Disk image (macOS) or package (Linux): opened
/// by the system.
pub fn install(app: &tauri::AppHandle) -> Result<InstallOutcome, Error> {
    let (_, path) = ready()
        .lock()
        .map_err(internal)?
        .clone()
        .ok_or_else(|| failed("no update downloaded"))?;
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "exe" => {
            spawn_detached(std::process::Command::new(&path).args(["/P", "/R"]))?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        "msi" => {
            spawn_detached(
                std::process::Command::new("msiexec")
                    .arg("/i")
                    .arg(&path)
                    .arg("/passive"),
            )?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        "appimage" => {
            let current = appimage().ok_or_else(|| failed("AppImage"))?;
            replace_appimage(&path, &current)?;
            spawn_detached(&mut std::process::Command::new(&current))?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        _ => {
            tauri_plugin_opener::open_path(&path, None::<&str>).map_err(failed)?;
            Ok(InstallOutcome::Opened)
        }
    }
}

/// Replaces the running AppImage (copy next to it, execute permission, then rename).
fn replace_appimage(new: &Path, current: &Path) -> Result<(), Error> {
    let staged = current.with_extension("new");
    std::fs::copy(new, &staged)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&staged, current)?;
    Ok(())
}

fn spawn_detached(command: &mut std::process::Command) -> Result<(), Error> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS: the installer survives Baku closing.
        command.creation_flags(0x0000_0008);
    }
    command
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(failed)
}

/// Closes Baku a moment later (the time to answer the UI).
fn restart_soon(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(800));
        app.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str) -> Asset {
        Asset {
            name: name.into(),
            size: 10,
            digest: Some("sha256:00".into()),
        }
    }

    #[test]
    fn newest_version() {
        let r = |version: &str| Release {
            tag_name: format!("v{version}"),
            draft: false,
            prerelease: false,
            published_at: None,
            body: None,
            assets: vec![file("Baku_x64-setup.exe")],
        };
        let found = |releases: &[Release], current: &str, prerelease: bool| {
            let current = semver::Version::parse(current).unwrap();
            newest(releases, &current, prerelease).map(|(v, _)| v.to_string())
        };
        let releases = [
            r("0.4.0"),
            r("0.6.0-beta.1"),
            r("0.5.0"),
            r("not a version"),
        ];
        assert_eq!(found(&releases, "0.4.0", false).unwrap(), "0.5.0");
        assert_eq!(found(&releases, "0.4.0", true).unwrap(), "0.6.0-beta.1");
        assert!(found(&releases, "0.6.0", true).is_none());
        // Prerelease installed: the next ones of the same version, then the final version.
        let betas = [r("0.6.0-beta.2"), r("0.7.0-beta.1"), r("0.5.0")];
        assert_eq!(
            found(&betas, "0.6.0-beta.1", false).unwrap(),
            "0.6.0-beta.2"
        );
        let last = [r("0.6.0-beta.2"), r("0.6.0")];
        assert_eq!(found(&last, "0.6.0-beta.1", false).unwrap(), "0.6.0");

        // Not announced: a draft, a release whose installers are not there yet, and one marked as
        // a prerelease on GitHub (unless asked).
        let draft = Release {
            draft: true,
            ..r("0.5.0")
        };
        let compiling = Release {
            assets: Vec::new(),
            ..r("0.5.0")
        };
        let marked = Release {
            prerelease: true,
            ..r("0.5.0")
        };
        assert!(found(&[draft, compiling], "0.4.0", true).is_none());
        assert!(found(std::slice::from_ref(&marked), "0.4.0", false).is_none());
        assert_eq!(found(&[marked], "0.4.0", true).unwrap(), "0.5.0");
    }

    /// Names of the files of the release v0.2.0.
    #[test]
    fn installer_of_the_system() {
        let names = [
            "Baku-0.2.0-1.x86_64.rpm",
            "Baku_0.2.0_aarch64.dmg",
            "Baku_0.2.0_amd64.AppImage",
            "Baku_0.2.0_amd64.deb",
            "Baku_0.2.0_x64-setup.exe",
            "Baku_0.2.0_x64_en-US.msi",
        ];
        let files: Vec<Asset> = names
            .iter()
            .flat_map(|n| [file(n), file(&format!("{n}.sig"))])
            .collect();
        let picked = |os: &str, arch: &str| {
            pick_file(&files, os, arch).map(|(f, sig)| (f.name, sig.unwrap().name))
        };
        let (exe, sig) = picked("windows", "x64").unwrap();
        assert_eq!(exe, "Baku_0.2.0_x64-setup.exe");
        assert_eq!(sig, "Baku_0.2.0_x64-setup.exe.sig");
        assert_eq!(
            picked("macos", "arm64").unwrap().0,
            "Baku_0.2.0_aarch64.dmg"
        );
        assert_eq!(picked("linux", "x64").unwrap().0, "Baku_0.2.0_amd64.deb");
        assert!(picked("windows", "arm64").is_none());
        assert!(picked("macos", "x64").is_none());

        assert_eq!(installer("Baku-0.2.0-portable.exe"), None);
        assert_eq!(installer("Baku_0.2.0_amd64.deb.sig"), None);
        assert!(!arch_matches("Baku_0.2.0_x86-setup.exe", "x64"));
        assert!(arch_matches("Baku_0.2.0.dmg", "arm64"));
    }

    #[test]
    fn only_signed_files_with_a_digest_are_offered() {
        let name = "Baku_0.5.0_x64-setup.exe";
        let sig = || Some(file(&format!("{name}.sig")));
        assert!(installable(file(name), sig(), "v0.5.0", "0.5.0").is_some());
        assert!(installable(file(name), None, "v0.5.0", "0.5.0").is_none());
        // An older installer announced as a newer version.
        assert!(installable(file(name), sig(), "v0.6.0", "0.6.0").is_none());
        for digest in [None, Some("md5:00".to_string())] {
            let unknown = Asset {
                digest,
                ..file(name)
            };
            assert!(installable(unknown, sig(), "v0.5.0", "0.5.0").is_none());
        }
    }

    #[test]
    fn addresses_and_names() {
        assert_eq!(
            file_url("v0.5.0", "Baku 0.5.0.exe"),
            "https://github.com/MrBiggleux/baku/releases/download/v0.5.0/Baku%200.5.0.exe"
        );
        // Nothing in an answer leaves the folder of the release.
        assert_eq!(
            file_url("v0.5.0", "../../evil.exe"),
            "https://github.com/MrBiggleux/baku/releases/download/v0.5.0/..%2F..%2Fevil.exe"
        );
        assert_eq!(
            page_url("v0.5.0"),
            "https://github.com/MrBiggleux/baku/releases/tag/v0.5.0"
        );
        assert_eq!(sanitize("../../evil.exe"), "evil.exe");
        assert_eq!(sanitize(".."), "baku-update");
    }

    /// Test key and signature made by `tauri signer` (minisign), over "gitsune" (kept from
    /// Gitsune's test: the data signed does not matter).
    #[test]
    fn minisign_signature() {
        const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDAyNDI2RDk2M0NFOUIyNzQKUldSMHN1azhsbTFDQXRSbHJsbkplSHUvUmJWV0JPSGc3ejB1WllXRU5JbFBhSkRrWm5KSXdJVlQK";
        const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSMHN1azhsbTFDQW1wVnJIWWVzc2h3VzY3cnFLdXdqd0kxemRLZmt5NXg4eFp4Y1FKVytweTdxd0RoSTE3YUFXU2ZQWXQ3bXRHWE1Sd21pTTk0S3VaQ2JGYW1vQ1NYaVFZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkzMTI2NTYxCWZpbGU6ZGF0YS50eHQKZms2bjU3NDBjYVBpTHM5VnEyS2NDdWZrenZzMWsydGtoeVZ0QlpUd2Y5NTJKS3k4QzM0em1ERkhMUEpjMlFBNkplSnhPeUtVekJrRlUvK1RGMmdZQkE9PQo=";
        assert!(verify_signature(b"gitsune", SIG, KEY, "data.txt").is_ok());
        let altered = verify_signature(b"gitsunf", SIG, KEY, "data.txt").unwrap_err();
        assert_eq!(altered.code, ErrorCode::UpdateSignature);
        // The same signature under the name of another version.
        let renamed = verify_signature(b"gitsune", SIG, KEY, "data-2.txt").unwrap_err();
        assert_eq!(renamed.code, ErrorCode::UpdateSignature);
        let unreadable = verify_signature(b"x", "not base64 !", "not a key", "x").unwrap_err();
        assert_eq!(unreadable.code, ErrorCode::UpdateSignature);
    }

    /// Excerpt of the real answer of GitHub for v0.2.0 (unknown fields ignored).
    #[test]
    fn github_releases() {
        let releases: Vec<Release> = serde_json::from_str(
            r##"[{
              "html_url": "https://github.com/MrBiggleux/baku/releases/tag/v0.2.0",
              "tag_name": "v0.2.0", "name": "v0.2.0", "draft": false, "prerelease": false,
              "published_at": "2026-12-23T10:09:56Z", "body": "News",
              "assets": [{
                "name": "Baku_0.2.0_x64-setup.exe", "state": "uploaded", "size": 22714605,
                "digest": "sha256:793762b3365e7"
              }, {
                "name": "Baku_0.2.0_x64-setup.exe.sig", "state": "uploaded", "size": 412,
                "digest": "sha256:7aaf01d0d8667"
              }]
            }]"##,
        )
        .unwrap();
        let older = semver::Version::parse("0.1.0").unwrap();
        let (version, found) = newest(&releases, &older, false).unwrap();
        assert_eq!(version.to_string(), "0.2.0");
        let (exe, sig) = pick_file(&found.assets, "windows", "x64").unwrap();
        assert_eq!(exe.size, 22714605);
        let ready = installable(exe, sig, &found.tag_name, "0.2.0").unwrap();
        assert_eq!(ready.file.sha256(), Some("793762b3365e7"));
        assert_eq!(ready.signature.name, "Baku_0.2.0_x64-setup.exe.sig");
    }
}
