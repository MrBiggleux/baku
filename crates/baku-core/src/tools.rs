//! Tools downloaded on first use (ADR 0003): language servers, later debug adapters. The
//! manifest (`src-tauri/tools.json`, compiled into Baku) pins each tool: version, and per
//! platform the URL, size and SHA-256 of its archive. A tool is installed under
//! `<app data>/tools/<name>/<version>/`:
//!
//! 1. the archive is streamed to a temporary file while its SHA-256 is computed (progress,
//!    cancellation between chunks);
//! 2. size and digest are checked against the manifest (`tool-checksum` otherwise);
//! 3. it is unpacked into a temporary folder next to the final one (zip, nupkg or tar.gz; only
//!    the `root` subfolder of the archive, paths leaving the folder refused), a marker file
//!    written last;
//! 4. the folder is renamed to `<version>`: a tool folder is either complete or absent.
//!
//! An **offline bundle** (`npm run tools:bundle`) is a zip of the original archives, named
//! `<name>-<version>-<platform>.<ext>`: importing it goes through the same checks, so that a
//! bundle can never install anything the manifest does not pin.
//!
//! An npm package that is not bundled (`vscode-langservers-extracted`, issue #72) lists its
//! runtime packages in `dependencies`: each tarball is pinned and checked the same way and
//! unpacked into `node_modules/<name>` of the tool folder before the marker is written, so that
//! Node.js resolves them from the package as after an `npm install` (in a bundle:
//! `npm-<name>-<version>.tgz`, [`dependency_file_name`]).

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io::{self, BufReader, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{Error, ErrorCode};

/// Written last in a tool folder: its presence means "complete".
const MARKER: &str = ".baku-tool.json";

/// The tools Baku may download (`src-tauri/tools.json`).
#[derive(Debug, Clone, Deserialize)]
pub struct Manifest {
    pub tools: Vec<ToolSpec>,
}

impl Manifest {
    pub fn parse(json: &str) -> Result<Self, Error> {
        serde_json::from_str(json).map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))
    }

    pub fn get(&self, name: &str) -> Option<&ToolSpec> {
        self.tools.iter().find(|t| t.name == name)
    }
}

/// A pinned tool.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSpec {
    /// Folder name and identifier (`roslyn`).
    pub name: String,
    /// Shown in the status bar (`Roslyn Language Server`).
    pub display_name: String,
    pub version: String,
    /// SPDX expression, as checked in docs/licenses.md.
    pub license: String,
    /// Where the archives come from (`nuget.org`).
    #[serde(default)]
    pub source: String,
    /// File to launch, relative to the tool folder (a package may name its own:
    /// [`ToolPackage::entry`]).
    pub entry: String,
    /// Major.minor of the .NET runtime it needs (`10.0`), if any.
    #[serde(default)]
    pub dotnet_runtime: Option<String>,
    /// Minimum version of Node.js it needs (`22.22.2`, its `engines.node`), if any.
    #[serde(default)]
    pub node_runtime: Option<String>,
    /// Archive per platform (`linux-x64`, `win-x64`, `osx-arm64`…), or [`ANY_PLATFORM`] for
    /// a tool that runs everywhere (an npm package).
    pub platforms: BTreeMap<String, ToolPackage>,
    /// npm packages the tool loads at run time, installed into its `node_modules`.
    #[serde(default)]
    pub dependencies: Vec<ToolDependency>,
}

/// An npm tarball installed into `node_modules/<name>` of a tool folder.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDependency {
    /// npm name (`vscode-languageserver`, `@vscode/l10n`).
    pub name: String,
    pub version: String,
    /// SPDX expression, as checked in docs/licenses.md.
    pub license: String,
    pub url: String,
    /// Lowercase hexadecimal SHA-256 of the tarball.
    pub sha256: String,
    pub size: u64,
}

/// Name of a dependency's tarball in an offline bundle (`npm-vscode-l10n-0.0.18.tgz`).
pub fn dependency_file_name(dependency: &ToolDependency) -> String {
    format!(
        "npm-{}-{}.tgz",
        dependency.name.trim_start_matches('@').replace('/', "-"),
        dependency.version
    )
}

/// Platform key of an archive that runs on every platform (npm packages).
pub const ANY_PLATFORM: &str = "any";

impl ToolSpec {
    /// Package for the platform Baku runs on.
    pub fn package(&self) -> Result<&ToolPackage, Error> {
        self.package_for(current_platform())
            .map(|(_, package)| package)
            .ok_or_else(|| Error::new(ErrorCode::ToolUnavailable).subject(&self.name))
    }

    /// Package of a platform and its key in the manifest: the platform's own archive, else
    /// the one of every platform.
    pub fn package_for(&self, platform: &str) -> Option<(&str, &ToolPackage)> {
        self.platforms
            .get_key_value(platform)
            .or_else(|| self.platforms.get_key_value(ANY_PLATFORM))
            .map(|(key, package)| (key.as_str(), package))
    }

    /// File to launch of the package of this platform (`netcoredbg.exe` on Windows), relative
    /// to the tool folder.
    pub fn entry(&self) -> &str {
        self.package()
            .ok()
            .and_then(|p| p.entry.as_deref())
            .unwrap_or(&self.entry)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolPackage {
    pub url: String,
    /// Lowercase hexadecimal SHA-256 of the archive.
    pub sha256: String,
    /// Size of the archive in bytes.
    pub size: u64,
    pub archive: ArchiveKind,
    /// Folder of the archive to install (`tools/net10.0/linux-x64`); empty: everything.
    #[serde(default)]
    pub root: String,
    /// File to launch when it differs from the tool's `entry` (an `.exe` on Windows).
    #[serde(default)]
    pub entry: Option<String>,
    /// Subfolder of the tool folder that receives `root` (`node_modules/@angular/
    /// language-service`, so that Node.js resolves the package from the tool folder); empty:
    /// the tool folder itself.
    #[serde(default)]
    pub into: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ArchiveKind {
    Zip,
    /// A NuGet package (a zip with packaging metadata).
    Nupkg,
    TarGz,
    /// Arduino's clangd builds (`downloads.arduino.cc/tools`).
    TarBz2,
    /// probe-rs releases for Linux and macOS (`lzma-rs`, pure Rust).
    TarXz,
}

impl ArchiveKind {
    pub fn extension(self) -> &'static str {
        match self {
            ArchiveKind::Zip => "zip",
            ArchiveKind::Nupkg => "nupkg",
            ArchiveKind::TarGz => "tar.gz",
            ArchiveKind::TarBz2 => "tar.bz2",
            ArchiveKind::TarXz => "tar.xz",
        }
    }
}

/// Platform identifier of the manifest (.NET runtime identifiers).
pub fn current_platform() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "aarch64") => "win-arm64",
        ("windows", _) => "win-x64",
        ("macos", "aarch64") => "osx-arm64",
        ("macos", _) => "osx-x64",
        ("linux", "aarch64") => "linux-arm64",
        _ => "linux-x64",
    }
}

/// Name of an archive in an offline bundle.
pub fn bundle_file_name(spec: &ToolSpec, platform: &str, kind: ArchiveKind) -> String {
    format!(
        "{}-{}-{platform}.{}",
        spec.name,
        spec.version,
        kind.extension()
    )
}

/// Step of an installation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallPhase {
    Download,
    Unpack,
}

/// Progress of an installation, for the status bar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub phase: InstallPhase,
    pub received: u64,
    pub total: u64,
}

/// What is installed of a tool (`tools_status`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub name: String,
    pub display_name: String,
    pub version: String,
    pub license: String,
    pub installed: bool,
    /// An archive exists for this platform.
    pub available: bool,
    /// Size of the download, in bytes.
    pub size: u64,
}

/// The tools folder of Baku.
pub struct ToolStore {
    root: PathBuf,
    /// One installation of a tool at a time (two tabs opening C# files together).
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl ToolStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            locks: Mutex::default(),
        }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Folder of a version of a tool (installed or not).
    pub fn dir(&self, spec: &ToolSpec) -> PathBuf {
        self.root.join(&spec.name).join(&spec.version)
    }

    /// Entry point of the tool if it is installed completely.
    pub fn installed(&self, spec: &ToolSpec) -> Option<PathBuf> {
        let dir = self.dir(spec);
        dir.join(MARKER).is_file().then(|| dir.join(spec.entry()))
    }

    pub fn status(&self, spec: &ToolSpec) -> ToolStatus {
        let package = spec.package().ok();
        ToolStatus {
            name: spec.name.clone(),
            display_name: spec.display_name.clone(),
            version: spec.version.clone(),
            license: spec.license.clone(),
            installed: self.installed(spec).is_some(),
            available: package.is_some(),
            size: package.map_or(0, |p| p.size)
                + spec.dependencies.iter().map(|d| d.size).sum::<u64>(),
        }
    }

    fn lock(&self, name: &str) -> Arc<Mutex<()>> {
        self.locks
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(name.to_owned())
            .or_default()
            .clone()
    }

    /// Installs a tool from its official source unless it is installed; returns its entry
    /// point. `progress` is called after each chunk (the caller throttles).
    pub fn ensure(
        &self,
        spec: &ToolSpec,
        progress: &mut dyn FnMut(InstallProgress),
        cancel: &AtomicBool,
    ) -> Result<PathBuf, Error> {
        if let Some(entry) = self.installed(spec) {
            return Ok(entry);
        }
        let lock = self.lock(&spec.name);
        let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
        // Installed by another caller meanwhile.
        if let Some(entry) = self.installed(spec) {
            return Ok(entry);
        }
        let package = spec.package()?;
        let response = download(&package.url)?;
        let mut source = Dependencies::Network;
        self.install_with(spec, package, response, &mut source, progress, cancel)
    }

    /// Installs a tool from an archive read from `reader` (download or offline bundle):
    /// digest check, unpacking into a temporary folder, rename. Returns the entry point. Its
    /// dependencies, if any, are downloaded.
    pub fn install_from_reader(
        &self,
        spec: &ToolSpec,
        package: &ToolPackage,
        reader: impl Read,
        progress: &mut dyn FnMut(InstallProgress),
        cancel: &AtomicBool,
    ) -> Result<PathBuf, Error> {
        let mut source = Dependencies::Network;
        self.install_with(spec, package, reader, &mut source, progress, cancel)
    }

    fn install_with(
        &self,
        spec: &ToolSpec,
        package: &ToolPackage,
        reader: impl Read,
        dependencies: &mut Dependencies<'_>,
        progress: &mut dyn FnMut(InstallProgress),
        cancel: &AtomicBool,
    ) -> Result<PathBuf, Error> {
        let tool_dir = self.root.join(&spec.name);
        fs::create_dir_all(&tool_dir)?;
        let unique = format!(
            "{}-{}-{}",
            spec.version,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default()
        );
        let archive_path = tool_dir.join(format!(".download-{unique}"));
        let unpack_dir = tool_dir.join(format!(".unpack-{unique}"));
        let total = package.size + spec.dependencies.iter().map(|d| d.size).sum::<u64>();
        let result = (|| {
            // 1. Download (or copy) while hashing.
            let pinned = Pinned {
                name: &spec.name,
                url: &package.url,
                sha256: &package.sha256,
                size: package.size,
            };
            stage(&archive_path, reader, &pinned, 0, total, progress, cancel)?;

            // 2. Unpack next to the final folder (same volume: the rename is atomic).
            progress(InstallProgress {
                phase: InstallPhase::Unpack,
                received: package.size,
                total,
            });
            let dest = match package.into.as_str() {
                "" => unpack_dir.clone(),
                into => unpack_dir.join(inside(into, "").ok_or_else(|| {
                    Error::new(ErrorCode::InvalidData)
                        .subject(&spec.name)
                        .detail(into)
                })?),
            };
            fs::create_dir_all(&dest)?;
            unpack(&archive_path, package.archive, &package.root, &dest, cancel)?;
            let entry = package.entry.as_deref().unwrap_or(&spec.entry);
            if !unpack_dir.join(entry).is_file() {
                return Err(Error::new(ErrorCode::InvalidData)
                    .subject(&spec.name)
                    .detail(format!("{entry} missing from the archive")));
            }

            // 2b. Its npm dependencies, each checked like the archive.
            let mut received = package.size;
            for dependency in &spec.dependencies {
                let pinned = Pinned {
                    name: &dependency.name,
                    url: &dependency.url,
                    sha256: &dependency.sha256,
                    size: dependency.size,
                };
                let reader = dependencies.open(dependency)?;
                stage(
                    &archive_path,
                    reader,
                    &pinned,
                    received,
                    total,
                    progress,
                    cancel,
                )?;
                received += dependency.size;
                let folder = inside(&format!("node_modules/{}", dependency.name), "")
                    .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject(&dependency.name))?;
                let dest = unpack_dir.join(folder);
                fs::create_dir_all(&dest)?;
                unpack(&archive_path, ArchiveKind::TarGz, "package", &dest, cancel)?;
            }

            let marker = serde_json::json!({
                "name": spec.name,
                "version": spec.version,
                "sha256": package.sha256,
            });
            fs::write(unpack_dir.join(MARKER), marker.to_string())?;

            // 3. Publish: an incomplete folder of an earlier attempt is replaced.
            let dir = self.dir(spec);
            if dir.exists() && !dir.join(MARKER).is_file() {
                fs::remove_dir_all(&dir)?;
            }
            match fs::rename(&unpack_dir, &dir) {
                Ok(()) => {}
                // Installed by another process meanwhile.
                Err(_) if dir.join(MARKER).is_file() => {}
                Err(e) => return Err(e.into()),
            }
            Ok(dir.join(entry))
        })();
        let _ = fs::remove_file(&archive_path);
        if unpack_dir.exists() {
            let _ = fs::remove_dir_all(&unpack_dir);
        }
        result
    }

    /// Installs the tools found in an offline bundle (a zip of archives, or a folder of
    /// them) for this platform; returns the names installed (already installed ones
    /// included). `tool-unavailable` when the bundle has none of them.
    pub fn import_bundle(
        &self,
        manifest: &Manifest,
        bundle: &Path,
        progress: &mut dyn FnMut(&str, InstallProgress),
        cancel: &AtomicBool,
    ) -> Result<Vec<String>, Error> {
        let platform = current_platform();
        let mut installed = Vec::new();
        let mut zip = if bundle.is_dir() {
            None
        } else {
            Some(
                zip::ZipArchive::new(BufReader::new(File::open(bundle)?))
                    .map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?,
            )
        };
        for spec in &manifest.tools {
            let Some((key, package)) = spec.package_for(platform) else {
                continue;
            };
            let name = bundle_file_name(spec, key, package.archive);
            let mut report = |p: InstallProgress| progress(&spec.name, p);
            match zip.as_mut() {
                None => {
                    let path = bundle.join(&name);
                    if !path.is_file() {
                        continue;
                    }
                    if self.installed(spec).is_none() {
                        let file = BufReader::new(File::open(path)?);
                        let mut source = Dependencies::Folder(bundle);
                        self.install_with(spec, package, file, &mut source, &mut report, cancel)?;
                    }
                }
                Some(zip) => {
                    // Anywhere in the zip: the file name is what matters.
                    let Some(index) = (0..zip.len()).find(|&i| {
                        zip.name_for_index(i).is_some_and(|n| {
                            n.is_ok_and(|n| n.rsplit('/').next() == Some(name.as_str()))
                        })
                    }) else {
                        continue;
                    };
                    if self.installed(spec).is_none() && spec.dependencies.is_empty() {
                        let entry = zip
                            .by_index(index)
                            .map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
                        self.install_from_reader(spec, package, entry, &mut report, cancel)?;
                    } else if self.installed(spec).is_none() {
                        // The zip is read again for the dependencies: the archive (a small npm
                        // package) is read into memory first.
                        let mut data = Vec::new();
                        zip.by_index(index)
                            .map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?
                            .take(package.size + 1)
                            .read_to_end(&mut data)?;
                        let mut source = Dependencies::Zip(zip);
                        let reader = io::Cursor::new(data);
                        self.install_with(spec, package, reader, &mut source, &mut report, cancel)?;
                    }
                }
            }
            installed.push(spec.name.clone());
        }
        if installed.is_empty() {
            return Err(Error::new(ErrorCode::ToolUnavailable)
                .subject(bundle.display().to_string())
                .detail(platform));
        }
        Ok(installed)
    }
}

/// Host of a URL, for error messages.
fn host_of(url: &str) -> String {
    url.split("://")
        .nth(1)
        .and_then(|rest| rest.split('/').next())
        .unwrap_or(url)
        .to_owned()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What a staged archive must be.
struct Pinned<'a> {
    name: &'a str,
    url: &'a str,
    sha256: &'a str,
    size: u64,
}

/// Where the dependencies of a tool come from: their URLs, or the offline bundle.
enum Dependencies<'a> {
    Network,
    Folder(&'a Path),
    Zip(&'a mut zip::ZipArchive<BufReader<File>>),
}

impl Dependencies<'_> {
    fn open(&mut self, dependency: &ToolDependency) -> Result<Box<dyn Read + '_>, Error> {
        let name = dependency_file_name(dependency);
        let missing = || Error::new(ErrorCode::ToolUnavailable).subject(&name);
        match self {
            Dependencies::Network => Ok(Box::new(download(&dependency.url)?)),
            Dependencies::Folder(dir) => {
                let path = dir.join(&name);
                if !path.is_file() {
                    return Err(missing());
                }
                Ok(Box::new(BufReader::new(File::open(path)?)))
            }
            Dependencies::Zip(zip) => {
                let index = (0..zip.len())
                    .find(|&i| {
                        zip.name_for_index(i).is_some_and(|n| {
                            n.is_ok_and(|n| n.rsplit('/').next() == Some(name.as_str()))
                        })
                    })
                    .ok_or_else(missing)?;
                let entry = zip
                    .by_index(index)
                    .map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
                Ok(Box::new(entry))
            }
        }
    }
}

/// Copies `reader` to `path` while hashing it, then checks its size and SHA-256 against the
/// manifest. `offset` and `total`: progress of the whole installation.
fn stage(
    path: &Path,
    mut reader: impl Read,
    pinned: &Pinned<'_>,
    offset: u64,
    total: u64,
    progress: &mut dyn FnMut(InstallProgress),
    cancel: &AtomicBool,
) -> Result<(), Error> {
    let mut file = File::create(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    let mut received = 0u64;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::new(ErrorCode::Cancelled).subject(pinned.name));
        }
        let n = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => {
                return Err(Error::new(ErrorCode::Network)
                    .subject(host_of(pinned.url))
                    .detail(e))
            }
        };
        received += n as u64;
        // A larger stream than announced is not the pinned archive: stop early.
        if received > pinned.size {
            return Err(Error::new(ErrorCode::ToolChecksum)
                .subject(pinned.name)
                .detail(format!("more than {} bytes", pinned.size)));
        }
        hasher.update(&buffer[..n]);
        file.write_all(&buffer[..n])?;
        progress(InstallProgress {
            phase: InstallPhase::Download,
            received: offset + received,
            total,
        });
    }
    file.sync_all()?;
    drop(file);
    let digest = hex(&hasher.finalize());
    if received != pinned.size || !digest.eq_ignore_ascii_case(pinned.sha256) {
        return Err(Error::new(ErrorCode::ToolChecksum)
            .subject(pinned.name)
            .detail(format!("{received} bytes, SHA-256 {digest}")));
    }
    Ok(())
}

/// Starts the download of an archive (redirects followed, as NuGet's CDN needs).
fn download(url: &str) -> Result<reqwest::blocking::Response, Error> {
    let network = |e: &dyn std::fmt::Display| {
        Error::new(ErrorCode::Network)
            .subject(host_of(url))
            .detail(e)
    };
    let client = reqwest::blocking::Client::builder()
        .user_agent(concat!("Baku/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        // No limit for the whole download (it can be cancelled from the status bar).
        .timeout(None)
        .build()
        .map_err(|e| network(&e))?;
    let response = client.get(url).send().map_err(|e| {
        if e.is_timeout() {
            Error::new(ErrorCode::Timeout).subject(host_of(url))
        } else {
            network(&e)
        }
    })?;
    if !response.status().is_success() {
        return Err(network(&format!("HTTP {}", response.status())));
    }
    Ok(response)
}

/// Relative path of an archive entry inside `root` (`/` separators), without `.` / `..` /
/// absolute parts; `None` for entries outside `root` or unsafe ones.
pub(crate) fn inside(name: &str, root: &str) -> Option<PathBuf> {
    let name = name.replace('\\', "/");
    let root = root.trim_matches('/');
    let rest = if root.is_empty() {
        name.as_str()
    } else {
        name.strip_prefix(root)?.strip_prefix('/')?
    };
    let path = Path::new(rest);
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!out.as_os_str().is_empty()).then_some(out)
}

/// NuGet packaging metadata, never installed.
fn is_package_metadata(name: &str) -> bool {
    name == "[Content_Types].xml"
        || name.starts_with("_rels/")
        || name.starts_with("package/")
        || name == ".signature.p7s"
        || (!name.contains('/') && name.ends_with(".nuspec"))
}

pub(crate) fn unpack(
    archive: &Path,
    kind: ArchiveKind,
    root: &str,
    dest: &Path,
    cancel: &AtomicBool,
) -> Result<(), Error> {
    let invalid = |e: &dyn std::fmt::Display| Error::new(ErrorCode::InvalidData).detail(e);
    let cancelled = || Error::new(ErrorCode::Cancelled);
    match kind {
        ArchiveKind::Zip | ArchiveKind::Nupkg => {
            let mut zip = zip::ZipArchive::new(BufReader::new(File::open(archive)?))
                .map_err(|e| invalid(&e))?;
            for i in 0..zip.len() {
                if cancel.load(Ordering::Relaxed) {
                    return Err(cancelled());
                }
                let mut entry = zip.by_index(i).map_err(|e| invalid(&e))?;
                let name = entry.name().map_err(|e| invalid(&e))?.into_owned();
                if kind == ArchiveKind::Nupkg && is_package_metadata(&name) {
                    continue;
                }
                let Some(relative) = inside(&name, root) else {
                    continue;
                };
                let target = dest.join(relative);
                if entry.is_dir() {
                    fs::create_dir_all(&target)?;
                    continue;
                }
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                let mut out = File::create(&target)?;
                io::copy(&mut entry, &mut out)?;
                #[cfg(unix)]
                if let Some(mode) = entry.unix_mode() {
                    use std::os::unix::fs::PermissionsExt;
                    fs::set_permissions(&target, fs::Permissions::from_mode(mode & 0o755))?;
                }
            }
        }
        ArchiveKind::TarGz | ArchiveKind::TarBz2 | ArchiveKind::TarXz => {
            let mut file = BufReader::new(File::open(archive)?);
            // `lzma-rs` writes what it decodes: a thread decodes into a pipe the tar reader
            // reads, so the archive is never held whole in memory.
            let mut decoder = None;
            let stream: Box<dyn Read> = match kind {
                ArchiveKind::TarGz => Box::new(flate2::read::GzDecoder::new(file)),
                ArchiveKind::TarBz2 => Box::new(bzip2::read::BzDecoder::new(file)),
                _ => {
                    let (reader, mut writer) = io::pipe()?;
                    decoder = Some(std::thread::spawn(move || {
                        lzma_rs::xz_decompress(&mut file, &mut writer).map_err(|e| e.to_string())
                    }));
                    Box::new(reader)
                }
            };
            unpack_tar(stream, root, dest, cancel)?;
            if let Some(decoder) = decoder {
                decoder
                    .join()
                    .map_err(|_| invalid(&"xz decoder panicked"))?
                    .map_err(|e| invalid(&e))?;
            }
        }
    }
    Ok(())
}

/// Files and folders of a tar stream under `root`, written to `dest`.
fn unpack_tar(
    stream: Box<dyn Read>,
    root: &str,
    dest: &Path,
    cancel: &AtomicBool,
) -> Result<(), Error> {
    let invalid = |e: &dyn std::fmt::Display| Error::new(ErrorCode::InvalidData).detail(e);
    {
        {
            let mut tar = tar::Archive::new(stream);
            for entry in tar.entries().map_err(|e| invalid(&e))? {
                if cancel.load(Ordering::Relaxed) {
                    return Err(Error::new(ErrorCode::Cancelled));
                }
                let mut entry = entry.map_err(|e| invalid(&e))?;
                let kind = entry.header().entry_type();
                // Files and folders only: no links that could point outside the folder.
                if !(kind.is_file() || kind.is_dir()) {
                    continue;
                }
                let name = entry.path().map_err(|e| invalid(&e))?;
                let Some(relative) = inside(&name.to_string_lossy(), root) else {
                    continue;
                };
                let target = dest.join(relative);
                if kind.is_dir() {
                    fs::create_dir_all(&target)?;
                    continue;
                }
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                entry.unpack(&target).map_err(|e| invalid(&e))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn zip_bytes(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        let mut zip = zip::ZipWriter::new(&mut out);
        for (name, data) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap();
        out.into_inner()
    }

    fn sha(data: &[u8]) -> String {
        hex(&Sha256::digest(data))
    }

    fn spec(data: &[u8], kind: ArchiveKind, root: &str) -> ToolSpec {
        let mut platforms = BTreeMap::new();
        platforms.insert(
            current_platform().to_owned(),
            ToolPackage {
                url: "https://example.org/tool".into(),
                sha256: sha(data),
                size: data.len() as u64,
                archive: kind,
                root: root.into(),
                entry: None,
                into: String::new(),
            },
        );
        ToolSpec {
            name: "demo".into(),
            display_name: "Demo".into(),
            version: "1.2.3".into(),
            license: "MIT".into(),
            source: String::new(),
            entry: "bin/Demo.dll".into(),
            dotnet_runtime: None,
            node_runtime: None,
            platforms,
            dependencies: Vec::new(),
        }
    }

    fn install(store: &ToolStore, spec: &ToolSpec, data: &[u8]) -> Result<PathBuf, Error> {
        let cancel = AtomicBool::new(false);
        store.install_from_reader(
            spec,
            spec.package().unwrap(),
            Cursor::new(data.to_vec()),
            &mut |_| {},
            &cancel,
        )
    }

    #[test]
    fn installs_the_root_of_a_nupkg_atomically() {
        let data = zip_bytes(&[
            ("[Content_Types].xml", b"x"),
            ("_rels/.rels", b"x"),
            ("demo.nuspec", b"x"),
            ("tools/net10.0/any/bin/Demo.dll", b"dll"),
            ("tools/net10.0/any/bin/Demo.deps.json", b"{}"),
            ("tools/net10.0/other/ignored.txt", b"no"),
        ]);
        let spec = spec(&data, ArchiveKind::Nupkg, "tools/net10.0/any");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        assert!(store.installed(&spec).is_none());
        let mut seen = Vec::new();
        let entry = store
            .install_from_reader(
                &spec,
                spec.package().unwrap(),
                Cursor::new(data.clone()),
                &mut |p| seen.push(p.phase),
                &AtomicBool::new(false),
            )
            .unwrap();
        assert_eq!(entry, temp.path().join("demo/1.2.3/bin/Demo.dll"));
        assert_eq!(fs::read(&entry).unwrap(), b"dll");
        assert!(temp.path().join("demo/1.2.3/bin/Demo.deps.json").is_file());
        assert!(!temp.path().join("demo/1.2.3/ignored.txt").exists());
        assert!(seen.contains(&InstallPhase::Download) && seen.contains(&InstallPhase::Unpack));
        assert_eq!(store.installed(&spec), Some(entry));
        // Nothing temporary left.
        let names: Vec<_> = fs::read_dir(temp.path().join("demo"))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, ["1.2.3"]);
        assert!(store.status(&spec).installed);
    }

    #[test]
    fn refuses_a_wrong_digest_and_leaves_nothing() {
        let data = zip_bytes(&[("bin/Demo.dll", b"dll")]);
        let mut spec = spec(&data, ArchiveKind::Zip, "");
        let package = spec.platforms.values_mut().next().unwrap();
        package.sha256 = "00".repeat(32);
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let error = install(&store, &spec, &data).unwrap_err();
        assert_eq!(error.code, ErrorCode::ToolChecksum);
        assert_eq!(fs::read_dir(temp.path().join("demo")).unwrap().count(), 0);

        // Longer than announced: stopped as soon as it is.
        let spec = self::spec(&data, ArchiveKind::Zip, "");
        let mut longer = data.clone();
        longer.push(0);
        assert_eq!(
            install(&store, &spec, &longer).unwrap_err().code,
            ErrorCode::ToolChecksum
        );
    }

    #[test]
    fn can_be_cancelled() {
        let data = zip_bytes(&[("bin/Demo.dll", b"dll")]);
        let spec = spec(&data, ArchiveKind::Zip, "");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let error = store
            .install_from_reader(
                &spec,
                spec.package().unwrap(),
                Cursor::new(data),
                &mut |_| {},
                &AtomicBool::new(true),
            )
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Cancelled);
        assert!(store.installed(&spec).is_none());
    }

    #[test]
    fn refuses_archives_without_the_entry_point_or_with_paths_leaving_the_folder() {
        let data = zip_bytes(&[("../evil.dll", b"x"), ("bin/Other.dll", b"x")]);
        let spec = spec(&data, ArchiveKind::Zip, "");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path().join("tools"));
        assert_eq!(
            install(&store, &spec, &data).unwrap_err().code,
            ErrorCode::InvalidData
        );
        assert!(!temp.path().join("evil.dll").exists());
        assert_eq!(inside("a/../b", ""), None);
        assert_eq!(inside("/etc/passwd", ""), None);
        assert_eq!(inside("root/x/y", "root"), Some(PathBuf::from("x/y")));
        assert_eq!(inside("rooted/x", "root"), None);
    }

    #[test]
    fn unpacks_tar_gz() {
        let mut tar_data = Vec::new();
        {
            let gz = flate2::write::GzEncoder::new(&mut tar_data, flate2::Compression::fast());
            let mut builder = tar::Builder::new(gz);
            let mut header = tar::Header::new_gnu();
            header.set_size(3);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(&mut header, "pkg/bin/Demo.dll", &b"dll"[..])
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let spec = spec(&tar_data, ArchiveKind::TarGz, "pkg");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let entry = install(&store, &spec, &tar_data).unwrap();
        assert_eq!(fs::read(entry).unwrap(), b"dll");
    }

    #[test]
    fn unpacks_tar_bz2() {
        let mut tar_data = Vec::new();
        {
            let bz = bzip2::write::BzEncoder::new(&mut tar_data, bzip2::Compression::fast());
            let mut builder = tar::Builder::new(bz);
            let mut header = tar::Header::new_gnu();
            header.set_size(6);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(
                    &mut header,
                    "clang_Linux_64bit/bin/Demo.dll",
                    &b"clangd"[..],
                )
                .unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let spec = spec(&tar_data, ArchiveKind::TarBz2, "clang_Linux_64bit");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let entry = install(&store, &spec, &tar_data).unwrap();
        assert_eq!(fs::read(entry).unwrap(), b"clangd");
    }

    #[test]
    fn unpacks_tar_xz() {
        let mut tar = tar::Builder::new(Vec::new());
        let mut header = tar::Header::new_gnu();
        header.set_size(8);
        header.set_mode(0o755);
        header.set_cksum();
        tar.append_data(
            &mut header,
            "probe-rs-tools-x86_64-unknown-linux-gnu/bin/Demo.dll",
            &b"probe-rs"[..],
        )
        .unwrap();
        let plain = tar.into_inner().unwrap();
        let mut data = Vec::new();
        lzma_rs::xz_compress(&mut &plain[..], &mut data).unwrap();
        let root = "probe-rs-tools-x86_64-unknown-linux-gnu";
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let entry = install(&store, &spec(&data, ArchiveKind::TarXz, root), &data).unwrap();
        assert_eq!(fs::read(entry).unwrap(), b"probe-rs");

        // A damaged archive is an error, not a partial tool.
        let mut broken = data.clone();
        let middle = broken.len() / 2;
        broken.truncate(middle);
        let other = tempfile::tempdir().unwrap();
        let broken_spec = spec(&broken, ArchiveKind::TarXz, root);
        assert!(install(&ToolStore::new(other.path()), &broken_spec, &broken).is_err());
    }

    fn npm_tarball(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut data = Vec::new();
        {
            let gz = flate2::write::GzEncoder::new(&mut data, flate2::Compression::fast());
            let mut builder = tar::Builder::new(gz);
            for (name, content) in files {
                let mut header = tar::Header::new_gnu();
                header.set_size(content.len() as u64);
                header.set_mode(0o644);
                header.set_cksum();
                builder
                    .append_data(&mut header, format!("package/{name}"), *content)
                    .unwrap();
            }
            builder.into_inner().unwrap().finish().unwrap();
        }
        data
    }

    #[test]
    fn installs_the_npm_dependencies_of_a_tool() {
        let main = npm_tarball(&[("bin/Demo.dll", b"main")]);
        let dep = npm_tarball(&[("index.js", b"module.exports = 1;")]);
        let mut spec = spec(&main, ArchiveKind::TarGz, "package");
        spec.dependencies.push(ToolDependency {
            name: "@scope/dep".into(),
            version: "1.0.0".into(),
            license: "MIT".into(),
            url: "https://example.org/dep.tgz".into(),
            sha256: sha(&dep),
            size: dep.len() as u64,
        });
        assert_eq!(
            dependency_file_name(&spec.dependencies[0]),
            "npm-scope-dep-1.0.0.tgz"
        );
        let temp = tempfile::tempdir().unwrap();
        let bundle = temp.path().join("bundle");
        fs::create_dir(&bundle).unwrap();
        let name = bundle_file_name(&spec, current_platform(), ArchiveKind::TarGz);
        fs::write(bundle.join(&name), &main).unwrap();
        let manifest = Manifest {
            tools: vec![spec.clone()],
        };
        let store = ToolStore::new(temp.path().join("tools"));
        // The dependency is missing from the bundle: nothing installed.
        let error = store
            .import_bundle(&manifest, &bundle, &mut |_, _| {}, &AtomicBool::new(false))
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::ToolUnavailable);
        assert!(store.installed(&spec).is_none());
        // A wrong one is refused.
        let dep_name = dependency_file_name(&spec.dependencies[0]);
        fs::write(bundle.join(&dep_name), b"not the tarball").unwrap();
        let error = store
            .import_bundle(&manifest, &bundle, &mut |_, _| {}, &AtomicBool::new(false))
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::ToolChecksum);
        // From a folder, then from a zip.
        fs::write(bundle.join(&dep_name), &dep).unwrap();
        store
            .import_bundle(&manifest, &bundle, &mut |_, _| {}, &AtomicBool::new(false))
            .unwrap();
        let dir = store.dir(&spec);
        assert_eq!(
            fs::read(dir.join("node_modules/@scope/dep/index.js")).unwrap(),
            b"module.exports = 1;"
        );
        assert_eq!(store.status(&spec).size, (main.len() + dep.len()) as u64);

        let zip_path = temp.path().join("bundle.zip");
        fs::write(&zip_path, zip_bytes(&[(&name, &main), (&dep_name, &dep)])).unwrap();
        let other = ToolStore::new(temp.path().join("other"));
        other
            .import_bundle(
                &manifest,
                &zip_path,
                &mut |_, _| {},
                &AtomicBool::new(false),
            )
            .unwrap();
        assert!(other
            .dir(&spec)
            .join("node_modules/@scope/dep/index.js")
            .is_file());
    }

    #[test]
    fn unpacks_into_a_subfolder() {
        let data = zip_bytes(&[("package/index.js", b"js")]);
        let mut spec = spec(&data, ArchiveKind::Zip, "package");
        spec.entry = "node_modules/@scope/pkg/index.js".into();
        let package = spec.platforms.values_mut().next().unwrap();
        package.into = "node_modules/@scope/pkg".into();
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let entry = install(&store, &spec, &data).unwrap();
        assert_eq!(fs::read(&entry).unwrap(), b"js");
        assert_eq!(store.installed(&spec), Some(entry));
        // Never outside the tool folder.
        spec.platforms.values_mut().next().unwrap().into = "../escape".into();
        let store = ToolStore::new(temp.path().join("other"));
        assert_eq!(
            install(&store, &spec, &data).unwrap_err().code,
            ErrorCode::InvalidData
        );
    }

    #[test]
    fn imports_an_offline_bundle() {
        let data = zip_bytes(&[("bin/Demo.dll", b"dll")]);
        let spec = spec(&data, ArchiveKind::Zip, "");
        let manifest = Manifest {
            tools: vec![spec.clone()],
        };
        let name = bundle_file_name(&spec, current_platform(), ArchiveKind::Zip);
        let bundle = zip_bytes(&[(&format!("baku-tools/{name}"), &data)]);
        let temp = tempfile::tempdir().unwrap();
        let bundle_path = temp.path().join("bundle.zip");
        fs::write(&bundle_path, bundle).unwrap();
        let store = ToolStore::new(temp.path().join("tools"));
        let names = store
            .import_bundle(
                &manifest,
                &bundle_path,
                &mut |_, _| {},
                &AtomicBool::new(false),
            )
            .unwrap();
        assert_eq!(names, ["demo"]);
        assert!(store.installed(&spec).is_some());

        // A folder works too; an empty one has nothing for this platform.
        let empty = temp.path().join("empty");
        fs::create_dir(&empty).unwrap();
        assert_eq!(
            store
                .import_bundle(&manifest, &empty, &mut |_, _| {}, &AtomicBool::new(false))
                .unwrap_err()
                .code,
            ErrorCode::ToolUnavailable
        );
    }

    #[test]
    fn parses_the_manifest_of_the_app() {
        let manifest =
            Manifest::parse(include_str!("../../../src-tauri/tools.json")).expect("tools.json");
        let roslyn = manifest.get("roslyn").expect("roslyn");
        for platform in ["linux-x64", "win-x64", "osx-arm64"] {
            let package = &roslyn.platforms[platform];
            assert_eq!(package.sha256.len(), 64, "{platform}");
            assert!(package.url.starts_with("https://"), "{platform}");
            assert!(package.root.ends_with(platform), "{platform}");
        }
        // npm packages: one archive for every platform, unpacked from `package/`.
        for name in [
            "typescript-language-server",
            "typescript",
            "angular-language-server",
            "angular-language-service",
        ] {
            let spec = manifest.get(name).expect(name);
            let (key, package) = spec.package_for("win-arm64").expect(name);
            assert_eq!(key, ANY_PLATFORM);
            assert_eq!(package.archive, ArchiveKind::TarGz);
            assert_eq!(package.root, "package");
            assert_eq!(package.sha256.len(), 64, "{name}");
            assert!(spec.package().is_ok());
        }
        assert!(manifest
            .get("typescript-language-server")
            .and_then(|s| s.node_runtime.as_deref())
            .is_some());
        // Angular (#51): the language service where Node.js resolves it from its tool folder.
        let service = manifest.get("angular-language-service").unwrap();
        assert_eq!(
            format!("{}/", service.package().unwrap().into),
            service.entry.trim_end_matches("index.js")
        );
        // netcoredbg (#42): a native executable per platform, `.exe` on Windows only.
        let netcoredbg = manifest.get("netcoredbg").expect("netcoredbg");
        for platform in ["linux-x64", "linux-arm64", "win-x64", "osx-arm64"] {
            let package = &netcoredbg.platforms[platform];
            assert_eq!(package.sha256.len(), 64, "{platform}");
            assert_eq!(package.root, "netcoredbg", "{platform}");
            assert_eq!(
                package.entry.as_deref(),
                (platform == "win-x64").then_some("netcoredbg.exe"),
                "{platform}"
            );
        }
        assert!(netcoredbg.dotnet_runtime.is_none());
        // js-debug (#43): one archive for every platform, its DAP server run by Node.js.
        let js = manifest.get("js-debug").expect("js-debug");
        let (key, package) = js.package_for("osx-arm64").expect("js-debug");
        assert_eq!(key, ANY_PLATFORM);
        assert_eq!(package.archive, ArchiveKind::TarGz);
        assert_eq!(package.root, "js-debug");
        assert_eq!(package.sha256.len(), 64);
        assert_eq!(js.entry, "src/dapDebugServer.js");
        assert!(js.node_runtime.is_some());
        // HTML, CSS and JSON (#72): the package and the npm packages it loads.
        let web = manifest.get("vscode-langservers-extracted").expect("web");
        assert_eq!(web.package_for("win-x64").unwrap().0, ANY_PLATFORM);
        assert!(web
            .dependencies
            .iter()
            .any(|d| d.name == "vscode-languageserver"));
        assert!(web.dependencies.iter().all(|d| d.sha256.len() == 64
            && d.url.starts_with("https://registry.npmjs.org/")
            && !d.license.is_empty()));
    }

    #[test]
    fn a_package_may_name_its_own_entry() {
        let data = zip_bytes(&[("bin/Demo.exe", b"exe")]);
        let mut spec = spec(&data, ArchiveKind::Zip, "");
        spec.platforms
            .values_mut()
            .for_each(|p| p.entry = Some("bin/Demo.exe".into()));
        assert_eq!(spec.entry(), "bin/Demo.exe");
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let entry = install(&store, &spec, &data).unwrap();
        assert!(entry.ends_with("bin/Demo.exe"));
        assert_eq!(store.installed(&spec), Some(entry));
    }

    #[test]
    fn imports_an_archive_of_every_platform_from_a_bundle() {
        let data = zip_bytes(&[("bin/Demo.dll", b"dll")]);
        let mut spec = spec(&data, ArchiveKind::Zip, "");
        let package = spec.platforms.pop_first().unwrap().1;
        spec.platforms.insert(ANY_PLATFORM.into(), package);
        let manifest = Manifest {
            tools: vec![spec.clone()],
        };
        let name = bundle_file_name(&spec, ANY_PLATFORM, ArchiveKind::Zip);
        assert_eq!(name, "demo-1.2.3-any.zip");
        let temp = tempfile::tempdir().unwrap();
        fs::write(temp.path().join(&name), &data).unwrap();
        let store = ToolStore::new(temp.path().join("tools"));
        let names = store
            .import_bundle(
                &manifest,
                temp.path(),
                &mut |_, _| {},
                &AtomicBool::new(false),
            )
            .unwrap();
        assert_eq!(names, ["demo"]);
    }

    /// Real installation of the pinned Roslyn LS from a local copy of its nupkg:
    /// `BAKU_ROSLYN_NUPKG=<file> cargo test -p baku-core -- --ignored installs_roslyn`.
    #[test]
    #[ignore = "needs the Roslyn LS nupkg (BAKU_ROSLYN_NUPKG)"]
    fn installs_roslyn_from_a_local_nupkg() {
        let Some(path) = std::env::var_os("BAKU_ROSLYN_NUPKG") else {
            return;
        };
        let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).unwrap();
        let spec = manifest.get("roslyn").unwrap();
        let temp = tempfile::tempdir().unwrap();
        let store = ToolStore::new(temp.path());
        let file = BufReader::new(File::open(path).unwrap());
        let entry = store
            .install_from_reader(
                spec,
                spec.package().unwrap(),
                file,
                &mut |_| {},
                &AtomicBool::new(false),
            )
            .unwrap();
        assert!(entry.is_file());

        // And from an offline bundle (`npm run tools:bundle`), if one is given.
        if let Some(bundle) = std::env::var_os("BAKU_TOOLS_BUNDLE") {
            let other = tempfile::tempdir().unwrap();
            let store = ToolStore::new(other.path());
            let names = store
                .import_bundle(
                    &manifest,
                    Path::new(&bundle),
                    &mut |_, _| {},
                    &AtomicBool::new(false),
                )
                .unwrap();
            assert_eq!(names, ["roslyn"]);
            assert!(store.installed(spec).is_some_and(|e| e.is_file()));
        }
    }
}
