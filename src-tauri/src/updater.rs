//! Updates of Baku from the Bestiaire website: the downloads manifest
//! (`telechargements/manifeste.json`) lists the published versions, their notes and their
//! files (size, SHA-256). Baku looks for a newer version there, downloads the installer of its
//! system, checks its digest and its minisign signature (`<installer>.sig`, made by `tauri signer
//! sign` in `npm run publication`) with the public key compiled in (`BAKU_UPDATE_PUBKEY`). A
//! build without that key downloads nothing: it announces the version and shows the website.
//! Installing only launches the file checked this way, kept here: the UI never
//! passes a path.
//!
//! From Gitsune ae9906a `src-tauri/src/updater.rs`; differences: English comments, app id
//! `baku`, own HTTP client without a total timeout (a slow installer download is not cut after
//! 30 s), HTTP and network errors mapped locally (`check_status`, `net_error`, `encode`),
//! `baku_core::Error` codes instead of Gitsune's `err!` / `bail!` macros.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use baku_core::{Error, ErrorCode};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Downloads website (HTTPS only).
const SITE: &str = "https://bestiaire-apps.runasp.net";
/// Key of the application in the manifest.
const APP: &str = "baku";
/// Maximum size of an installer (protection against an absurd manifest).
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
    /// Installer for this system; `None`: nothing to download here (website page).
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

/* ── Manifest ─────────────────────────────────────────────────────────────────── */

// Field names are the website's (French): `fichiers`, `nom`, `chemin`, `taille`…
#[derive(Debug, Deserialize)]
struct Manifest {
    #[serde(default)]
    applications: std::collections::HashMap<String, ManifestApp>,
}

#[derive(Debug, Deserialize)]
struct ManifestApp {
    #[serde(default)]
    versions: Vec<ManifestVersion>,
}

#[derive(Debug, Clone, Deserialize)]
struct ManifestVersion {
    version: String,
    date: Option<String>,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    fichiers: Vec<ManifestFile>,
}

#[derive(Debug, Clone, Deserialize)]
struct ManifestFile {
    nom: String,
    chemin: String,
    os: Option<String>,
    arch: Option<String>,
    format: Option<String>,
    nature: Option<String>,
    taille: Option<u64>,
    sha256: Option<String>,
}

/// Version chosen by the last check, with its paths on the website.
#[derive(Debug, Clone)]
struct Candidate {
    version: String,
    file: ManifestFile,
    signature: ManifestFile,
}

/// What can be downloaded and checked: a file with its digest and its signature, whose name
/// carries the version announced (the signature covers the name, see `verify_signature`).
/// Otherwise the website page is shown instead.
fn installable(
    file: ManifestFile,
    signature: Option<ManifestFile>,
    version: &str,
) -> Option<Candidate> {
    let signature = signature.filter(|s| safe_path(&s.chemin))?;
    // Packages write a prerelease their own way (`0.6.0~beta.1`).
    let plain = |text: &str| text.replace(['~', '_'], "-").to_ascii_lowercase();
    let named = plain(&file.nom).contains(&plain(version));
    (named && file.sha256.is_some() && safe_path(&file.chemin)).then(|| Candidate {
        version: version.to_owned(),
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
/// may be long): the manifest and the signature set their own.
fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("Baku/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(15))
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

/// System and architecture of this Baku, with the manifest's names.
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

/// Architecture of a file (`x86_64`, `amd64`, `aarch64`: usual names brought back to the
/// manifest's); absent: valid for all.
fn arch_matches(file: &ManifestFile, arch: &str) -> bool {
    match file.arch.as_deref().map(str::to_ascii_lowercase).as_deref() {
        None | Some("") | Some("universal") => true,
        Some("x64" | "x86_64" | "amd64") => arch == "x64",
        Some("arm64" | "aarch64") => arch == "arm64",
        Some(_) => false,
    }
}

/// Installer of this system in a version, and its signature when it is published.
fn pick_file(
    files: &[ManifestFile],
    os: &str,
    arch: &str,
) -> Option<(ManifestFile, Option<ManifestFile>)> {
    let format_of = |f: &ManifestFile| {
        f.format
            .clone()
            .unwrap_or_else(|| f.nom.rsplit('.').next().unwrap_or_default().to_string())
            .to_ascii_lowercase()
    };
    let chosen = formats(os).iter().find_map(|wanted| {
        files.iter().find(|f| {
            f.os.as_deref() == Some(os)
                && f.nature.as_deref().unwrap_or("installateur") == "installateur"
                && format_of(f) == *wanted
                && arch_matches(f, arch)
        })
    })?;
    let signature = files
        .iter()
        .find(|f| f.nom == format!("{}.sig", chosen.nom))
        .cloned();
    Some((chosen.clone(), signature))
}

/// Safe manifest path: relative, under the application's folder, without `..`.
fn safe_path(chemin: &str) -> bool {
    !chemin.starts_with('/')
        && !chemin.contains('\\')
        && chemin.starts_with(&format!("{APP}/"))
        && chemin
            .split('/')
            .all(|s| !s.is_empty() && s != "." && s != "..")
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

/// Address of a file of the website (encoded segments, as the website does).
fn file_url(chemin: &str) -> String {
    let encoded: Vec<String> = chemin.split('/').map(encode).collect();
    format!("{SITE}/telechargements/{}", encoded.join("/"))
}

/// Newest version beyond `current`: prereleases when asked, and always those of the version
/// being tested (`0.5.0-beta.1` receives `0.5.0-beta.2`).
fn newest(
    versions: &[ManifestVersion],
    current: &semver::Version,
    prerelease: bool,
) -> Option<(semver::Version, ManifestVersion)> {
    versions
        .iter()
        .filter_map(|v| {
            Some((
                semver::Version::parse(v.version.trim_start_matches('v')).ok()?,
                v,
            ))
        })
        .filter(|(parsed, _)| {
            let same_core = (parsed.major, parsed.minor, parsed.patch)
                == (current.major, current.minor, current.patch);
            prerelease || parsed.pre.is_empty() || (!current.pre.is_empty() && same_core)
        })
        .filter(|(parsed, _)| parsed > current)
        .max_by(|(a, _), (b, _)| a.cmp(b))
        .map(|(parsed, v)| (parsed, v.clone()))
}

/// Looks for a newer version; `None`: Baku is up to date.
pub async fn check(prerelease: bool) -> Result<Option<UpdateInfo>, Error> {
    let response = client()
        .get(format!("{SITE}/telechargements/manifeste.json"))
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(net_error)?;
    let manifest: Manifest = check_status(response)?.json().await.map_err(failed)?;
    let versions = manifest
        .applications
        .get(APP)
        .map(|a| a.versions.as_slice())
        .unwrap_or_default();
    let current = current_version();
    let Some((parsed, version)) = newest(versions, &current, prerelease) else {
        return Ok(None);
    };
    let (os, arch) = platform();
    let picked = PUBLIC_KEY
        .and_then(|_| pick_file(&version.fichiers, os, arch))
        .and_then(|(file, signature)| installable(file, signature, &parsed.to_string()));
    let installs = os == "windows" || appimage().is_some();
    let info = UpdateInfo {
        current: current.to_string(),
        version: parsed.to_string(),
        date: version.date.clone(),
        notes: version.notes.clone().unwrap_or_default(),
        prerelease: !parsed.pre.is_empty(),
        file: picked.as_ref().map(|c| UpdateFile {
            name: c.file.nom.clone(),
            size: c.file.taille.unwrap_or(0),
        }),
        signed: picked.is_some(),
        installs: installs && picked.is_some(),
        page_url: format!("{SITE}/#/"),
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
    let expected_size = found.file.taille.unwrap_or(0);
    if expected_size > MAX_SIZE {
        return Err(failed("size"));
    }
    let Some(public_key) = PUBLIC_KEY else {
        return Err(Error::new(ErrorCode::UpdateSignature).detail("no key in this build"));
    };
    let signature = check_status(
        client()
            .get(file_url(&found.signature.chemin))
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
    let target = dir.join(sanitize(&found.file.nom));
    let partial = target.with_extension("part");
    let mut response = check_status(
        client()
            .get(file_url(&found.file.chemin))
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
        .sha256
        .as_deref()
        .is_some_and(|h| h.eq_ignore_ascii_case(&digest));
    if !size_ok || !hash_ok {
        let _ = std::fs::remove_file(&partial);
        return Err(Error::new(ErrorCode::UpdateChecksum).subject(found.file.nom.clone()));
    }
    let data = std::fs::read(&partial)?;
    if let Err(e) = verify_signature(&data, &signature, public_key, &found.file.nom) {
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

    fn file(nom: &str, os: &str, arch: Option<&str>, nature: &str) -> ManifestFile {
        ManifestFile {
            nom: nom.into(),
            chemin: format!("baku/0.5.0/{nom}"),
            os: Some(os.into()),
            arch: arch.map(str::to_string),
            format: Some(nom.rsplit('.').next().unwrap().to_ascii_lowercase()),
            nature: Some(nature.into()),
            taille: Some(10),
            sha256: None,
        }
    }

    #[test]
    fn newest_version() {
        let v = |version: &str| ManifestVersion {
            version: version.into(),
            date: None,
            notes: None,
            fichiers: Vec::new(),
        };
        let versions = [
            v("0.4.0"),
            v("0.6.0-beta.1"),
            v("0.5.0"),
            v("not a version"),
        ];
        let current = semver::Version::parse("0.4.0").unwrap();
        assert_eq!(
            newest(&versions, &current, false).unwrap().0.to_string(),
            "0.5.0"
        );
        assert_eq!(
            newest(&versions, &current, true).unwrap().0.to_string(),
            "0.6.0-beta.1"
        );
        let latest = semver::Version::parse("0.6.0").unwrap();
        assert!(newest(&versions, &latest, true).is_none());
        // Prerelease installed: the next ones of the same version, then the final version.
        let beta = semver::Version::parse("0.6.0-beta.1").unwrap();
        let betas = [v("0.6.0-beta.2"), v("0.7.0-beta.1"), v("0.5.0")];
        assert_eq!(
            newest(&betas, &beta, false).unwrap().0.to_string(),
            "0.6.0-beta.2"
        );
        assert_eq!(
            newest(&[v("0.6.0-beta.2"), v("0.6.0")], &beta, false)
                .unwrap()
                .0
                .to_string(),
            "0.6.0"
        );
    }

    #[test]
    fn installer_of_the_system() {
        let files = [
            file(
                "Baku_0.5.0_x64-setup.exe",
                "windows",
                Some("x64"),
                "installateur",
            ),
            file(
                "Baku_0.5.0_x64-setup.exe.sig",
                "windows",
                Some("x64"),
                "signature",
            ),
            file("Baku-0.5.0-portable.zip", "windows", None, "portable"),
            file(
                "Baku_0.5.0_aarch64.dmg",
                "macos",
                Some("aarch64"),
                "installateur",
            ),
        ];
        let (exe, sig) = pick_file(&files, "windows", "x64").unwrap();
        assert_eq!(exe.nom, "Baku_0.5.0_x64-setup.exe");
        assert_eq!(sig.unwrap().nom, "Baku_0.5.0_x64-setup.exe.sig");
        assert!(pick_file(&files, "windows", "arm64").is_none());
        let (dmg, none) = pick_file(&files, "macos", "arm64").unwrap();
        assert_eq!(dmg.nom, "Baku_0.5.0_aarch64.dmg");
        assert!(none.is_none());
    }

    #[test]
    fn only_signed_files_with_a_digest_are_offered() {
        let nom = "Baku_0.5.0_x64-setup.exe";
        let exe = ManifestFile {
            sha256: Some("00".into()),
            ..file(nom, "windows", None, "installateur")
        };
        let sig = file(&format!("{nom}.sig"), "windows", None, "signature");
        assert!(installable(exe.clone(), Some(sig.clone()), "0.5.0").is_some());
        assert!(installable(exe.clone(), None, "0.5.0").is_none());
        // An older installer announced as a newer version.
        assert!(installable(exe.clone(), Some(sig.clone()), "0.6.0").is_none());
        let no_digest = ManifestFile {
            sha256: None,
            ..exe
        };
        assert!(installable(no_digest, Some(sig), "0.5.0").is_none());
    }

    #[test]
    fn safe_paths_and_names() {
        assert!(safe_path("baku/0.5.0/Baku setup.exe"));
        assert!(!safe_path("baku/../loginu/x.exe"));
        assert!(!safe_path("/baku/x.exe"));
        assert!(!safe_path("loginu/0.1.0/x.exe"));
        assert!(!safe_path("baku\\x.exe"));
        assert_eq!(
            file_url("baku/0.5.0/Baku 0.5.0.exe"),
            "https://bestiaire-apps.runasp.net/telechargements/baku/0.5.0/Baku%200.5.0.exe"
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

    /// Excerpt of the website's real manifest (unknown fields ignored, `historique` included).
    /// Manifest of the website: each installer with its `.sig` next to it (bestiaire#8).
    #[test]
    fn website_manifest() {
        let manifest: Manifest = serde_json::from_str(
            r##"{
              "genere": "2026-10-27T18:30:21.505Z",
              "applications": {
                "baku": {
                  "versions": [{
                    "version": "0.4.0", "date": "2026-10-26", "notes": "News",
                    "fichiers": [{
                      "nom": "Baku_0.4.0_x64-setup.exe",
                      "chemin": "baku/0.4.0/Baku_0.4.0_x64-setup.exe",
                      "os": "windows", "arch": "x64", "format": "exe", "nature": "installateur",
                      "taille": 42553042, "modifie": 1793124941919,
                      "sha256": "7724a0cc51298470adfa444a5459f4d72db4c5f231a95d87b003cdc3cbd37875"
                    }, {
                      "nom": "Baku_0.4.0_x64-setup.exe.sig",
                      "chemin": "baku/0.4.0/Baku_0.4.0_x64-setup.exe.sig",
                      "os": "windows", "arch": "x64", "format": "sig", "nature": "signature",
                      "taille": 420, "modifie": 1793124941919
                    }]
                  }],
                  "historique": [{ "version": "0.4.0", "prerelease": false }]
                }
              }
            }"##,
        )
        .unwrap();
        let versions = &manifest.applications["baku"].versions;
        let older = semver::Version::parse("0.3.0").unwrap();
        let (version, found) = newest(versions, &older, false).unwrap();
        assert_eq!(version.to_string(), "0.4.0");
        let (exe, sig) = pick_file(&found.fichiers, "windows", "x64").unwrap();
        assert_eq!(exe.taille, Some(42553042));
        // The website lists each signature next to its installer (bestiaire#8).
        let sig = sig.expect("signature of the installer");
        assert_eq!(sig.chemin, "baku/0.4.0/Baku_0.4.0_x64-setup.exe.sig");
        assert!(safe_path(&exe.chemin));
    }
}
