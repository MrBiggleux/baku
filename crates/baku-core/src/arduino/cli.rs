//! arduino-cli: command lines, and the JSON of its answers (`--json`), read with tolerant
//! types (every field optional: a key missing in another version reads as nothing). The field
//! names are those of arduino-cli 1.5 (`internal/cli/feedback/result/rpc.go`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::process::ProcessSpec;
use crate::{Error, ErrorCode};

/// How Baku runs arduino-cli: the downloaded executable, and its configuration file when
/// Baku keeps its own data folder (decision E3: by default none, so the user's own
/// `arduino-cli.yaml` and Arduino15 folder are shared with Arduino IDE 2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cli {
    pub program: PathBuf,
    pub config_file: Option<PathBuf>,
    /// Additional board manager URLs (third-party cores: ESP32, RP2040…), from the settings.
    pub additional_urls: Vec<String>,
}

impl Cli {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        Self {
            program: program.into(),
            config_file: None,
            additional_urls: Vec::new(),
        }
    }

    /// The common arguments: JSON output, no colours, the configuration file and the
    /// additional URLs if any.
    fn common_args(&self) -> Vec<String> {
        let mut args = vec!["--json".to_owned(), "--no-color".to_owned()];
        if let Some(config) = &self.config_file {
            args.push("--config-file".to_owned());
            args.push(config.to_string_lossy().into_owned());
        }
        if !self.additional_urls.is_empty() {
            args.push("--additional-urls".to_owned());
            args.push(self.additional_urls.join(","));
        }
        args
    }

    /// A command, `args` after the common arguments, output piped.
    pub fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.program);
        command
            .args(self.common_args())
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW: no console flashing.
            command.creation_flags(0x0800_0000);
        }
        command
    }

    /// A command with text output (`compile`, `upload`: their lines are decoded live by the
    /// kit's `gcc` profile), `--no-color` and the configuration file if any.
    pub fn text_command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.program);
        command
            .args(self.common_args().into_iter().filter(|a| a != "--json"))
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        command
    }

    /// A command run as a task of a main tab (`core install`: its progress lines in the
    /// Output panel), text output.
    pub fn spec(&self, cwd: &Path, args: &[&str]) -> ProcessSpec {
        let mut all: Vec<String> = self
            .common_args()
            .into_iter()
            .filter(|a| a != "--json")
            .collect();
        all.extend(args.iter().map(|a| (*a).to_owned()));
        ProcessSpec {
            program: self.program.to_string_lossy().into_owned(),
            args: all,
            cwd: cwd.to_string_lossy().into_owned(),
            env: BTreeMap::new(),
            profile: None,
        }
    }

    /// Runs a command to its end and reads its JSON answer. A non-zero exit with a JSON
    /// `error` is that error; anything else is the text printed.
    pub fn run_json(&self, args: &[&str]) -> Result<serde_json::Value, Error> {
        let output = self.command(args).output().map_err(|e| {
            Error::new(ErrorCode::NotFound)
                .subject(self.program.to_string_lossy())
                .detail(e)
        })?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let parsed = serde_json::from_str::<serde_json::Value>(stdout.trim());
        match (output.status.success(), parsed) {
            (true, Ok(value)) => Ok(value),
            (_, Ok(value)) => Err(Error::new(ErrorCode::ArduinoCliFailed)
                .subject(args.join(" "))
                .detail(
                    value
                        .get("error")
                        .and_then(|e| e.as_str())
                        .map(str::to_owned)
                        .unwrap_or_else(|| stdout.trim().to_owned()),
                )),
            (_, Err(_)) => {
                let stderr = String::from_utf8_lossy(&output.stderr);
                let text = if stderr.trim().is_empty() {
                    stdout
                } else {
                    stderr
                };
                Err(Error::new(ErrorCode::ArduinoCliFailed)
                    .subject(args.join(" "))
                    .detail(text.trim()))
            }
        }
    }

    /// `arduino-cli version`: the version string (`1.5.1`).
    pub fn version(&self) -> Result<String, Error> {
        let value = self.run_json(&["version"])?;
        Ok(value
            .get("VersionString")
            .or_else(|| value.get("version_string"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_owned())
    }

    /// The configuration file for arduino-language-server, which needs one: Baku's own when
    /// it keeps a private data folder, else the user's effective configuration (`config dump`)
    /// written to `dir` (rewritten only when it changes).
    pub fn language_server_config(&self, dir: &Path) -> Result<PathBuf, Error> {
        if let Some(config) = &self.config_file {
            return Ok(config.clone());
        }
        let dump = self.run_json(&["config", "dump"])?;
        let text = crate::lsp::arduino::config_file_text(&dump).ok_or_else(|| {
            Error::new(ErrorCode::ArduinoCliFailed)
                .subject("config dump")
                .detail("no configuration")
        })?;
        std::fs::create_dir_all(dir)?;
        let path = crate::lsp::arduino::generated_config(dir);
        if std::fs::read_to_string(&path).ok().as_deref() != Some(&text) {
            std::fs::write(&path, text)?;
        }
        Ok(path)
    }

    /// `core update-index` and `lib update-index`: the package and library indexes
    /// downloaded (needed before `board listall` knows anything, for `core install` and for
    /// the Library manager).
    pub fn update_index(&self) -> Result<(), Error> {
        self.run_json(&["core", "update-index"])?;
        self.run_json(&["lib", "update-index"]).map(|_| ())
    }

    /// Boards of the installed cores (`board listall`).
    pub fn boards(&self) -> Result<Vec<Board>, Error> {
        let value = self.run_json(&["board", "listall"])?;
        let answer: BoardListAll = serde_json::from_value(value).map_err(invalid)?;
        let mut boards: Vec<Board> = answer
            .boards
            .into_iter()
            .filter(|b| !b.is_hidden && !b.fqbn.is_empty())
            .map(|b| Board {
                name: b.name,
                fqbn: b.fqbn,
                platform: b
                    .platform
                    .as_ref()
                    .and_then(|p| p.metadata.as_ref())
                    .map(|m| m.id.clone())
                    .unwrap_or_default(),
                platform_name: b
                    .platform
                    .and_then(|p| p.release)
                    .map(|r| r.name)
                    .unwrap_or_default(),
            })
            .collect();
        boards.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.fqbn.cmp(&b.fqbn)));
        Ok(boards)
    }

    /// Ports and the boards detected on them (`board list`).
    pub fn detected_ports(&self) -> Result<Vec<DetectedPort>, Error> {
        let value = self.run_json(&["board", "list", "--discovery-timeout", "2s"])?;
        let answer: BoardList = serde_json::from_value(value).map_err(invalid)?;
        Ok(answer.detected_ports)
    }

    /// Installed cores (`core list`).
    pub fn cores(&self) -> Result<Vec<Core>, Error> {
        self.core_summaries(&["core", "list"])
    }

    /// Every core of the package indexes (`core search`), installed or not.
    pub fn cores_available(&self) -> Result<Vec<Core>, Error> {
        self.core_summaries(&["core", "search"])
    }

    fn core_summaries(&self, args: &[&str]) -> Result<Vec<Core>, Error> {
        let value = self.run_json(args)?;
        let answer: CoreList = serde_json::from_value(value).map_err(invalid)?;
        let mut cores: Vec<Core> = answer.platforms.into_iter().map(core_of).collect();
        cores.sort_by(|a, b| {
            b.installed_version
                .is_some()
                .cmp(&a.installed_version.is_some())
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        Ok(cores)
    }

    /// `core install | upgrade | uninstall <id>` as a task of the tab (text output).
    pub fn core_command_spec(&self, cwd: &Path, action: CoreAction, core: &str) -> ProcessSpec {
        self.spec(cwd, &["core", action.verb(), core])
    }

    /// Installed libraries (`lib list`); with a board, also those of its core and of the
    /// IDE (`--all --fqbn`: Wire, SPI, EEPROM… and their examples), or the user's alone when
    /// that core is not installed. A newer release in the index is the library's
    /// `latest_version`.
    pub fn libraries(&self, fqbn: Option<&str>) -> Result<Vec<Library>, Error> {
        let with_core = fqbn
            .filter(|f| !f.is_empty())
            .and_then(|fqbn| {
                self.run_json(&["lib", "list", "--all", "--fqbn", fqbn])
                    .ok()
            })
            .filter(|value| value.get("error").is_none());
        let value = match with_core {
            Some(value) => value,
            None => self.run_json(&["lib", "list"])?,
        };
        let answer: LibraryList = serde_json::from_value(value).map_err(invalid)?;
        let mut libraries: Vec<Library> = answer
            .installed_libraries
            .into_iter()
            .filter_map(installed_of)
            .collect();
        libraries.sort_by_key(|l| l.name.to_lowercase());
        libraries.dedup_by(|a, b| a.name == b.name);
        Ok(libraries)
    }

    /// Libraries of the index matching `query` (`lib search`, latest release only), each
    /// completed by its installed copy if any; at most [`SEARCH_LIMIT`], installed first.
    pub fn library_search(&self, query: &str) -> Result<Vec<Library>, Error> {
        let mut args = vec!["lib", "search", "--omit-releases-details"];
        args.extend(query.split_whitespace());
        let value = self.run_json(&args)?;
        let answer: LibrarySearch = serde_json::from_value(value).map_err(invalid)?;
        let installed = self.libraries(None)?;
        Ok(merge_search(answer, installed))
    }

    /// `lib install <name>[@version] | upgrade <name> | uninstall <name>` as a task of the
    /// tab (text output).
    pub fn library_command_spec(
        &self,
        cwd: &Path,
        action: CoreAction,
        name: &str,
        version: Option<&str>,
    ) -> ProcessSpec {
        let target = match (action, version) {
            (CoreAction::Install, Some(version)) => format!("{name}@{version}"),
            _ => name.to_owned(),
        };
        self.spec(cwd, &["lib", action.verb(), &target])
    }

    /// `board list --watch`: one JSON object per event, until stopped.
    pub fn watch_command(&self) -> Command {
        self.command(&["board", "list", "--watch", "--discovery-timeout", "2s"])
    }

    /// `compile` of a sketch folder, text output (the compiler's lines as they come).
    pub fn compile_command(&self, sketch_dir: &Path, options: &CompileOptions) -> Command {
        let mut args: Vec<String> = vec!["compile".into()];
        args.extend(target_args(options));
        args.push("--warnings".into());
        args.push(options.warnings.clone().unwrap_or_else(|| "default".into()));
        if options.clean {
            args.push("--clean".into());
        }
        if options.export_binaries {
            args.push("--export-binaries".into());
        }
        if options.optimize_for_debug {
            args.push("--optimize-for-debug".into());
        }
        args.push(sketch_dir.to_string_lossy().into_owned());
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let mut command = self.text_command(&refs);
        command.current_dir(sketch_dir);
        command
    }

    /// `upload` of the binaries compiled in the sketch folder's build, text output.
    pub fn upload_command(&self, sketch_dir: &Path, options: &UploadOptions) -> Command {
        let mut args: Vec<String> = vec!["upload".into()];
        args.extend(target_args(&options.target));
        args.push("--port".into());
        args.push(options.port.clone());
        if let Some(protocol) = &options.protocol {
            args.push("--protocol".into());
            args.push(protocol.clone());
        }
        if let Some(programmer) = &options.programmer {
            args.push("--programmer".into());
            args.push(programmer.clone());
        }
        if options.verify {
            args.push("--verify".into());
        }
        args.push(sketch_dir.to_string_lossy().into_owned());
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let mut command = self.text_command(&refs);
        command.current_dir(sketch_dir);
        command
    }
}

/// What the Boards manager does to a core.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CoreAction {
    Install,
    Upgrade,
    Remove,
}

impl CoreAction {
    fn verb(self) -> &'static str {
        match self {
            Self::Install => "install",
            Self::Upgrade => "upgrade",
            Self::Remove => "uninstall",
        }
    }
}

/// A core of `core list` / `core search`: the name and boards of its installed release,
/// else of its latest one.
fn core_of(p: PlatformSummary) -> Core {
    let release = p
        .installed_version
        .as_ref()
        .and_then(|v| p.releases.get(v))
        .or_else(|| p.latest_version.as_ref().and_then(|v| p.releases.get(v)))
        .or_else(|| p.releases.values().last());
    Core {
        name: release.map(|r| r.name.clone()).unwrap_or_default(),
        boards: release
            .map(|r| r.boards.iter().map(|b| b.name.clone()).collect())
            .unwrap_or_default(),
        deprecated: release.is_some_and(|r| r.deprecated),
        id: p.id,
        maintainer: p.maintainer,
        installed_version: p.installed_version,
        latest_version: p.latest_version,
    }
}

/// Results kept from a library search: the index has thousands of libraries, a short query
/// matches hundreds.
pub const SEARCH_LIMIT: usize = 300;

/// A library of `lib list`, its newer release if the index has one.
fn installed_of(item: InstalledLibrary) -> Option<Library> {
    let l = item.library?;
    if l.name.is_empty() {
        return None;
    }
    let latest = item
        .release
        .map(|r| r.version)
        .filter(|v| !v.is_empty() && *v != l.version);
    Some(Library {
        name: l.name,
        author: l.author,
        maintainer: l.maintainer,
        sentence: l.sentence,
        paragraph: l.paragraph,
        website: l.website,
        category: l.category,
        architectures: l.architectures,
        installed_version: Some(l.version).filter(|v| !v.is_empty()),
        latest_version: latest,
        available_versions: Vec::new(),
        location: Some(l.location).filter(|v| !v.is_empty()),
        install_dir: Some(l.install_dir).filter(|v| !v.is_empty()),
        examples: l.examples,
        provides_includes: l.provides_includes,
    })
}

/// Search results completed by the installed copies (version, folder, examples, headers),
/// installed first, then in the index's order (best match first).
fn merge_search(answer: LibrarySearch, installed: Vec<Library>) -> Vec<Library> {
    let mut installed: BTreeMap<String, Library> =
        installed.into_iter().map(|l| (l.name.clone(), l)).collect();
    let mut libraries: Vec<Library> = answer
        .libraries
        .into_iter()
        .filter(|l| !l.name.is_empty())
        .take(SEARCH_LIMIT)
        .map(|l| {
            let latest = l.latest.unwrap_or_default();
            let mut library = Library {
                name: l.name,
                author: latest.author,
                maintainer: latest.maintainer,
                sentence: latest.sentence,
                paragraph: latest.paragraph,
                website: latest.website,
                category: latest.category,
                architectures: latest.architectures,
                installed_version: None,
                latest_version: Some(latest.version).filter(|v| !v.is_empty()),
                available_versions: l.available_versions,
                location: None,
                install_dir: None,
                examples: Vec::new(),
                provides_includes: Vec::new(),
            };
            if let Some(mine) = installed.remove(&library.name) {
                if library.latest_version == mine.installed_version {
                    library.latest_version = None;
                }
                library.installed_version = mine.installed_version;
                library.location = mine.location;
                library.install_dir = mine.install_dir;
                library.examples = mine.examples;
                library.provides_includes = mine.provides_includes;
            }
            library
        })
        .collect();
    libraries.sort_by_key(|l| l.installed_version.is_none());
    libraries
}

/// `--fqbn` or `--profile` of a compile or upload.
fn target_args(options: &CompileOptions) -> Vec<String> {
    let mut args = Vec::new();
    if let Some(profile) = &options.profile {
        args.push("--profile".into());
        args.push(profile.clone());
    } else if let Some(fqbn) = &options.fqbn {
        args.push("--fqbn".into());
        args.push(fqbn.clone());
    }
    args
}

fn invalid(e: serde_json::Error) -> Error {
    Error::new(ErrorCode::InvalidData)
        .subject("arduino-cli")
        .detail(e)
}

/// What to compile: a board (`fqbn`), or a profile of the `sketch.yaml`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileOptions {
    #[serde(default)]
    pub fqbn: Option<String>,
    #[serde(default)]
    pub profile: Option<String>,
    /// gcc warning level: `none`, `default`, `more`, `all`.
    #[serde(default)]
    pub warnings: Option<String>,
    #[serde(default)]
    pub clean: bool,
    #[serde(default)]
    pub export_binaries: bool,
    /// `--optimize-for-debug` (`-Og`): the build a debug session runs (E-M4).
    #[serde(default)]
    pub optimize_for_debug: bool,
}

/// What to upload and where.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadOptions {
    #[serde(flatten)]
    pub target: CompileOptions,
    pub port: String,
    #[serde(default)]
    pub protocol: Option<String>,
    #[serde(default)]
    pub programmer: Option<String>,
    #[serde(default)]
    pub verify: bool,
}

/// A board of an installed core (`board listall`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub name: String,
    pub fqbn: String,
    /// Core (`arduino:avr`).
    pub platform: String,
    /// Core name (`Arduino AVR Boards`).
    pub platform_name: String,
}

/// An installed core (`core list`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Core {
    pub id: String,
    pub name: String,
    pub maintainer: String,
    /// Names of its boards.
    pub boards: Vec<String>,
    pub deprecated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
}

/// A library, installed or from the index (Library manager).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub name: String,
    pub author: String,
    pub maintainer: String,
    /// One-line description.
    pub sentence: String,
    pub paragraph: String,
    pub website: String,
    pub category: String,
    pub architectures: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed_version: Option<String>,
    /// The index's latest release, when newer than the installed one (or not installed).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub available_versions: Vec<String>,
    /// `user` (sketchbook), `platform` (of a core), `ide` (built in)…
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub install_dir: Option<String>,
    /// Folders of its examples (absolute paths).
    pub examples: Vec<String>,
    /// Headers a sketch includes to use it (`LiquidCrystal.h`).
    pub provides_includes: Vec<String>,
}

/// A port, as arduino-cli's discoveries describe it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Port {
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub label: String,
    /// `serial`, `network`…
    #[serde(default)]
    pub protocol: String,
    #[serde(
        default,
        rename(deserialize = "protocol_label"),
        alias = "protocolLabel"
    )]
    pub protocol_label: String,
    /// `vid`, `pid`, `serialNumber` of a serial port.
    #[serde(default)]
    pub properties: BTreeMap<String, String>,
    #[serde(default, rename(deserialize = "hardware_id"), alias = "hardwareId")]
    pub hardware_id: String,
}

/// A board identified on a port.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardMatch {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub fqbn: String,
}

/// A port and the boards that match it (`board list`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPort {
    #[serde(
        default,
        rename(deserialize = "matching_boards"),
        alias = "matchingBoards"
    )]
    pub matching_boards: Vec<BoardMatch>,
    #[serde(default)]
    pub port: Port,
}

/// An event of `board list --watch`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct WatchEvent {
    /// `add` or `remove`.
    #[serde(default, rename = "eventType", alias = "event_type", alias = "type")]
    pub event_type: String,
    #[serde(
        default,
        rename = "matching_boards",
        alias = "matchingBoards",
        alias = "boards"
    )]
    pub matching_boards: Vec<BoardMatch>,
    #[serde(default)]
    pub port: Option<Port>,
    #[serde(default)]
    pub error: String,
}

#[derive(Debug, Deserialize)]
struct BoardList {
    #[serde(default, rename = "detected_ports", alias = "detectedPorts")]
    detected_ports: Vec<DetectedPort>,
}

#[derive(Debug, Deserialize)]
struct BoardListAll {
    #[serde(default)]
    boards: Vec<BoardListItem>,
}

#[derive(Debug, Deserialize)]
struct BoardListItem {
    #[serde(default)]
    name: String,
    #[serde(default)]
    fqbn: String,
    #[serde(default, rename = "is_hidden", alias = "isHidden")]
    is_hidden: bool,
    #[serde(default)]
    platform: Option<PlatformRef>,
}

#[derive(Debug, Deserialize)]
struct PlatformRef {
    #[serde(default)]
    metadata: Option<PlatformMetadata>,
    #[serde(default)]
    release: Option<PlatformRelease>,
}

#[derive(Debug, Deserialize)]
struct PlatformMetadata {
    #[serde(default)]
    id: String,
}

#[derive(Debug, Clone, Deserialize)]
struct PlatformRelease {
    #[serde(default)]
    name: String,
    #[serde(default)]
    boards: Vec<BoardMatch>,
    #[serde(default)]
    deprecated: bool,
}

#[derive(Debug, Deserialize)]
struct CoreList {
    #[serde(default)]
    platforms: Vec<PlatformSummary>,
}

#[derive(Debug, Deserialize)]
struct PlatformSummary {
    #[serde(default)]
    id: String,
    #[serde(default)]
    maintainer: String,
    #[serde(default, rename = "installed_version", alias = "installedVersion")]
    installed_version: Option<String>,
    #[serde(default, rename = "latest_version", alias = "latestVersion")]
    latest_version: Option<String>,
    #[serde(default)]
    releases: BTreeMap<String, PlatformRelease>,
}

#[derive(Debug, Deserialize)]
struct LibraryList {
    #[serde(default, rename = "installed_libraries", alias = "installedLibraries")]
    installed_libraries: Vec<InstalledLibrary>,
}

#[derive(Debug, Deserialize)]
struct InstalledLibrary {
    #[serde(default)]
    library: Option<LibraryInfo>,
    #[serde(default)]
    release: Option<LibraryRelease>,
}

#[derive(Debug, Default, Deserialize)]
struct LibraryInfo {
    #[serde(default)]
    name: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    maintainer: String,
    #[serde(default)]
    sentence: String,
    #[serde(default)]
    paragraph: String,
    #[serde(default)]
    website: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    architectures: Vec<String>,
    #[serde(default)]
    version: String,
    #[serde(default)]
    location: String,
    #[serde(default, rename = "install_dir", alias = "installDir")]
    install_dir: String,
    #[serde(default)]
    examples: Vec<String>,
    #[serde(default, rename = "provides_includes", alias = "providesIncludes")]
    provides_includes: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
struct LibraryRelease {
    #[serde(default)]
    author: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    maintainer: String,
    #[serde(default)]
    sentence: String,
    #[serde(default)]
    paragraph: String,
    #[serde(default)]
    website: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    architectures: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct LibrarySearch {
    #[serde(default)]
    libraries: Vec<SearchedLibrary>,
}

#[derive(Debug, Deserialize)]
struct SearchedLibrary {
    #[serde(default)]
    name: String,
    #[serde(default)]
    latest: Option<LibraryRelease>,
    #[serde(default, rename = "available_versions", alias = "availableVersions")]
    available_versions: Vec<String>,
}

/// Size of a section of the executable (`text`: program storage, `data`: dynamic memory),
/// read from the summary lines of a compile.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionSize {
    pub name: String,
    pub size: u64,
    pub max_size: u64,
}

/// A number followed by `suffix` in `text` (`924 bytes` → 924).
fn number_before(text: &str, suffix: &str) -> Option<u64> {
    let end = text.find(suffix)?;
    text[..end]
        .trim()
        .chars()
        .filter(char::is_ascii_digit)
        .collect::<String>()
        .parse()
        .ok()
}

/// The memory use of a compile, from its summary lines: `Sketch uses 924 bytes (2%) of
/// program storage space. Maximum is 32256 bytes.` (`text`) and `Global variables use 9 bytes
/// (0%) of dynamic memory, leaving 2039 bytes for local variables. Maximum is 2048 bytes.`
/// (`data`); `None` for any other line.
pub fn parse_section_size(line: &str) -> Option<SectionSize> {
    let line = line.trim();
    let (name, rest) = line
        .strip_prefix("Sketch uses ")
        .map(|rest| ("text", rest))
        .or_else(|| {
            line.strip_prefix("Global variables use ")
                .map(|rest| ("data", rest))
        })?;
    let size = number_before(rest, " bytes")?;
    let max_size = rest
        .rsplit_once("Maximum is ")
        .and_then(|(_, max)| number_before(max, " bytes"))?;
    Some(SectionSize {
        name: name.to_owned(),
        size,
        max_size,
    })
}

/// The port of the board after an upload, from `New upload port: /dev/ttyACM1 (serial)`;
/// `None` for any other line.
pub fn parse_new_port(line: &str) -> Option<Port> {
    let rest = line.trim().strip_prefix("New upload port: ")?;
    let (address, protocol) = match rest.rsplit_once(" (") {
        Some((address, protocol)) => (address.trim(), protocol.trim_end_matches(')').trim()),
        None => (rest.trim(), "serial"),
    };
    if address.is_empty() {
        return None;
    }
    Some(Port {
        address: address.to_owned(),
        label: address.to_owned(),
        protocol: protocol.to_owned(),
        ..Default::default()
    })
}

/// Splits a stream of JSON objects (`board list --watch` prints one per event, pretty-printed
/// over several lines) into complete objects; what is left (an object still arriving) stays in
/// `buffer`.
pub fn split_json_objects(buffer: &mut String) -> Vec<String> {
    let mut objects = Vec::new();
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    let mut start: Option<usize> = None;
    let mut consumed = 0;
    for (index, c) in buffer.char_indices() {
        if in_string {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                in_string = false;
            }
            continue;
        }
        match c {
            '"' => in_string = true,
            '{' => {
                if depth == 0 {
                    start = Some(index);
                }
                depth += 1;
            }
            '}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    if let Some(begin) = start.take() {
                        objects.push(buffer[begin..=index].to_owned());
                        consumed = index + c.len_utf8();
                    }
                }
            }
            _ => {}
        }
    }
    buffer.drain(..consumed);
    objects
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_memory_use_and_the_new_port() {
        let text = parse_section_size(
            "Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.",
        )
        .unwrap();
        assert_eq!(
            (text.name.as_str(), text.size, text.max_size),
            ("text", 924, 32256)
        );
        let data = parse_section_size(
            "Global variables use 9 bytes (0%) of dynamic memory, leaving 2039 bytes for local variables. Maximum is 2048 bytes.",
        )
        .unwrap();
        assert_eq!(
            (data.name.as_str(), data.size, data.max_size),
            ("data", 9, 2048)
        );
        assert!(parse_section_size("Compiling sketch...").is_none());
        assert!(parse_section_size("Sketch uses 924 bytes of program storage space.").is_none());

        let port = parse_new_port("New upload port: /dev/ttyACM1 (serial)").unwrap();
        assert_eq!(
            (port.address.as_str(), port.protocol.as_str()),
            ("/dev/ttyACM1", "serial")
        );
        assert_eq!(
            parse_new_port("New upload port: COM4").unwrap().address,
            "COM4"
        );
        assert!(parse_new_port("Waiting for upload port...").is_none());
    }

    #[test]
    fn reads_and_merges_the_libraries() {
        let list = r#"{"installed_libraries":[{"library":{"name":"LiquidCrystal","author":"Arduino","sentence":"Allows communication with alphanumerical liquid crystal displays (LCDs).","category":"Display","architectures":["*"],"install_dir":"/home/me/Arduino/libraries/LiquidCrystal","version":"1.0.6","location":"user","examples":["/home/me/Arduino/libraries/LiquidCrystal/examples/HelloWorld"],"provides_includes":["LiquidCrystal.h"]},"release":{"version":"1.0.7"}},{"library":{"name":"Wire","version":"1.0","location":"platform","examples":[],"provides_includes":["Wire.h"]}},{"library":{"name":""}}]}"#;
        let answer: LibraryList = serde_json::from_str(list).unwrap();
        let installed: Vec<Library> = answer
            .installed_libraries
            .into_iter()
            .filter_map(installed_of)
            .collect();
        assert_eq!(installed.len(), 2);
        assert_eq!(installed[0].installed_version.as_deref(), Some("1.0.6"));
        assert_eq!(installed[0].latest_version.as_deref(), Some("1.0.7"));
        assert_eq!(installed[0].provides_includes, ["LiquidCrystal.h"]);
        assert_eq!(installed[1].location.as_deref(), Some("platform"));
        assert!(installed[1].latest_version.is_none());

        let search = r#"{"libraries":[{"name":"LiquidCrystal I2C","releases":{},"latest":{"author":"Frank de Brabander","version":"1.1.2","sentence":"A library for I2C LCD displays.","category":"Display","architectures":["avr"]},"available_versions":["1.1.1","1.1.2"]},{"name":"LiquidCrystal","latest":{"version":"1.0.7"}}],"status":"success"}"#;
        let answer: LibrarySearch = serde_json::from_str(search).unwrap();
        let merged = merge_search(answer, installed);
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].name, "LiquidCrystal");
        assert_eq!(merged[0].installed_version.as_deref(), Some("1.0.6"));
        assert_eq!(merged[0].latest_version.as_deref(), Some("1.0.7"));
        assert_eq!(merged[0].examples.len(), 1);
        assert_eq!(merged[1].latest_version.as_deref(), Some("1.1.2"));
        assert_eq!(merged[1].available_versions, ["1.1.1", "1.1.2"]);
        assert!(merged[1].installed_version.is_none());

        let cli = Cli::new("arduino-cli");
        let install = cli.library_command_spec(
            Path::new("."),
            CoreAction::Install,
            "LiquidCrystal I2C",
            Some("1.1.2"),
        );
        assert!(install.args.ends_with(&[
            "lib".to_owned(),
            "install".to_owned(),
            "LiquidCrystal I2C@1.1.2".to_owned()
        ]));
        let remove = cli.library_command_spec(Path::new("."), CoreAction::Remove, "Servo", None);
        assert!(remove
            .args
            .ends_with(&["uninstall".to_owned(), "Servo".to_owned()]));
    }

    #[test]
    fn reads_the_ports_and_boards() {
        let json = r#"{"detected_ports":[{"matching_boards":[{"name":"Arduino Uno","fqbn":"arduino:avr:uno"}],"port":{"address":"/dev/ttyACM0","label":"/dev/ttyACM0","protocol":"serial","protocol_label":"Serial Port (USB)","properties":{"pid":"0x0043","serialNumber":"5573","vid":"0x2341"},"hardware_id":"5573"}},{"port":{"address":"/dev/ttyS0","label":"/dev/ttyS0","protocol":"serial","protocol_label":"Serial Port"}}]}"#;
        let answer: BoardList = serde_json::from_str(json).unwrap();
        assert_eq!(answer.detected_ports.len(), 2);
        assert_eq!(
            answer.detected_ports[0].matching_boards[0].fqbn,
            "arduino:avr:uno"
        );
        assert_eq!(answer.detected_ports[0].port.properties["vid"], "0x2341");
        assert!(answer.detected_ports[1].matching_boards.is_empty());

        let json = r#"{"boards":[{"name":"Arduino Uno","fqbn":"arduino:avr:uno","platform":{"metadata":{"id":"arduino:avr"},"release":{"name":"Arduino AVR Boards","version":"1.8.6","installed":true}}},{"name":"Hidden","fqbn":"x:y:z","is_hidden":true}]}"#;
        let answer: BoardListAll = serde_json::from_str(json).unwrap();
        assert_eq!(answer.boards.len(), 2);
        assert!(answer.boards[1].is_hidden);
        assert_eq!(
            answer.boards[0]
                .platform
                .as_ref()
                .unwrap()
                .metadata
                .as_ref()
                .unwrap()
                .id,
            "arduino:avr"
        );
    }

    #[test]
    fn reads_the_cores_of_core_search() {
        let json = r#"{"platforms":[{"id":"esp32:esp32","maintainer":"Espressif Systems","latest_version":"3.3.2","releases":{"3.3.2":{"name":"esp32","version":"3.3.2","boards":[{"name":"ESP32 Dev Module","fqbn":"esp32:esp32:esp32"}],"compatible":true}}},{"id":"arduino:avr","maintainer":"Arduino","installed_version":"1.8.6","latest_version":"1.8.6","releases":{"1.8.6":{"name":"Arduino AVR Boards","version":"1.8.6","installed":true,"boards":[{"name":"Arduino Uno"}],"compatible":true}}},{"id":"arduino:sam","maintainer":"Arduino","latest_version":"1.6.12","releases":{"1.6.12":{"name":"Arduino SAM Boards","deprecated":true,"compatible":true}}}]}"#;
        let answer: CoreList = serde_json::from_str(json).unwrap();
        let mut cores: Vec<Core> = answer.platforms.into_iter().map(core_of).collect();
        cores.sort_by(|a, b| {
            b.installed_version
                .is_some()
                .cmp(&a.installed_version.is_some())
        });
        assert_eq!(cores[0].id, "arduino:avr");
        assert_eq!(cores[0].boards, ["Arduino Uno"]);
        assert_eq!(cores[1].name, "esp32");
        assert_eq!(cores[1].maintainer, "Espressif Systems");
        assert_eq!(cores[1].installed_version, None);
        assert!(cores[2].deprecated);
    }

    #[test]
    fn reads_watch_events_from_a_stream() {
        let mut buffer = String::from(
            "{\n  \"eventType\": \"add\",\n  \"matching_boards\": [{\"name\": \"Arduino Uno\", \"fqbn\": \"arduino:avr:uno\"}],\n  \"port\": {\"address\": \"/dev/ttyACM0\", \"label\": \"a } b\"}\n}\n{\n  \"eventType\": \"remo",
        );
        let objects = split_json_objects(&mut buffer);
        assert_eq!(objects.len(), 1);
        let event: WatchEvent = serde_json::from_str(&objects[0]).unwrap();
        assert_eq!(event.event_type, "add");
        assert_eq!(event.port.unwrap().label, "a } b");
        assert_eq!(event.matching_boards[0].name, "Arduino Uno");
        assert!(buffer.starts_with("\n{"));
        buffer.push_str("ve\",\n  \"port\": {\"address\": \"/dev/ttyACM0\"}\n}");
        let objects = split_json_objects(&mut buffer);
        assert_eq!(objects.len(), 1);
        let event: WatchEvent = serde_json::from_str(&objects[0]).unwrap();
        assert_eq!(event.event_type, "remove");
        assert!(buffer.is_empty());
    }

    #[test]
    fn builds_the_command_lines() {
        let cli = Cli {
            program: PathBuf::from("/tools/arduino-cli"),
            config_file: Some(PathBuf::from("/data/arduino-cli.yaml")),
            additional_urls: Vec::new(),
        };
        let args = |command: &Command| -> Vec<String> {
            command
                .get_args()
                .map(|a| a.to_string_lossy().into_owned())
                .collect()
        };
        let compile = cli.compile_command(
            Path::new("/src/Blink"),
            &CompileOptions {
                fqbn: Some("arduino:avr:uno".into()),
                ..Default::default()
            },
        );
        assert_eq!(
            args(&compile),
            [
                "--no-color",
                "--config-file",
                "/data/arduino-cli.yaml",
                "compile",
                "--fqbn",
                "arduino:avr:uno",
                "--warnings",
                "default",
                "/src/Blink"
            ]
        );
        let debug = cli.compile_command(
            Path::new("/src/Blink"),
            &CompileOptions {
                fqbn: Some("arduino:renesas_uno:minima".into()),
                optimize_for_debug: true,
                ..Default::default()
            },
        );
        assert_eq!(
            args(&debug)[args(&debug).len() - 2..],
            ["--optimize-for-debug", "/src/Blink"]
        );
        let upload = cli.upload_command(
            Path::new("/src/Blink"),
            &UploadOptions {
                target: CompileOptions {
                    profile: Some("uno".into()),
                    ..Default::default()
                },
                port: "/dev/ttyACM0".into(),
                protocol: Some("serial".into()),
                programmer: None,
                verify: true,
            },
        );
        assert_eq!(
            args(&upload)[3..],
            [
                "upload",
                "--profile",
                "uno",
                "--port",
                "/dev/ttyACM0",
                "--protocol",
                "serial",
                "--verify",
                "/src/Blink"
            ]
        );
        let mut plain = Cli::new("/tools/arduino-cli");
        plain.additional_urls = vec!["https://example.test/package_x_index.json".into()];
        let install =
            plain.core_command_spec(Path::new("/src"), CoreAction::Install, "arduino:avr");
        assert_eq!(
            install.args,
            [
                "--no-color",
                "--additional-urls",
                "https://example.test/package_x_index.json",
                "core",
                "install",
                "arduino:avr"
            ]
        );
        assert_eq!(install.cwd, "/src");
        let remove = plain.core_command_spec(Path::new("/src"), CoreAction::Remove, "esp32:esp32");
        assert_eq!(&remove.args[3..], ["core", "uninstall", "esp32:esp32"]);
    }
}
