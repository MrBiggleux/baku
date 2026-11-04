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
}

impl Cli {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        Self {
            program: program.into(),
            config_file: None,
        }
    }

    /// The common arguments: JSON output, no colours, the configuration file if any.
    fn common_args(&self) -> Vec<String> {
        let mut args = vec!["--json".to_owned(), "--no-color".to_owned()];
        if let Some(config) = &self.config_file {
            args.push("--config-file".to_owned());
            args.push(config.to_string_lossy().into_owned());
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

    /// A command run as a task of a main tab (`core install`: its progress lines in the
    /// Output panel), text output.
    pub fn spec(&self, cwd: &Path, args: &[&str]) -> ProcessSpec {
        let mut all = vec!["--no-color".to_owned()];
        if let Some(config) = &self.config_file {
            all.push("--config-file".to_owned());
            all.push(config.to_string_lossy().into_owned());
        }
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

    /// `core update-index`: the package indexes downloaded (needed before `board listall`
    /// knows anything, and for `core install`).
    pub fn update_index(&self) -> Result<(), Error> {
        self.run_json(&["core", "update-index"]).map(|_| ())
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
        let value = self.run_json(&["core", "list"])?;
        let answer: CoreList = serde_json::from_value(value).map_err(invalid)?;
        Ok(answer
            .platforms
            .into_iter()
            .map(|p| {
                let release = p.installed_version.as_ref().and_then(|v| p.releases.get(v));
                Core {
                    name: release.map(|r| r.name.clone()).unwrap_or_default(),
                    id: p.id,
                    installed_version: p.installed_version,
                    latest_version: p.latest_version,
                }
            })
            .collect())
    }

    /// `board list --watch`: one JSON object per event, until stopped.
    pub fn watch_command(&self) -> Command {
        self.command(&["board", "list", "--watch", "--discovery-timeout", "2s"])
    }

    /// `compile` of a sketch folder, with its JSON result.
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
        args.push(sketch_dir.to_string_lossy().into_owned());
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let mut command = self.command(&refs);
        command.current_dir(sketch_dir);
        command
    }

    /// `upload` of the binaries compiled in the sketch folder's build, with its JSON result.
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
        let mut command = self.command(&refs);
        command.current_dir(sketch_dir);
        command
    }

    /// `core install <id>` as a task of the tab (text output, progress lines).
    pub fn core_install_spec(&self, cwd: &Path, core: &str) -> ProcessSpec {
        self.spec(cwd, &["core", "install", core])
    }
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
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
    #[serde(default, rename = "installed_version", alias = "installedVersion")]
    installed_version: Option<String>,
    #[serde(default, rename = "latest_version", alias = "latestVersion")]
    latest_version: Option<String>,
    #[serde(default)]
    releases: BTreeMap<String, PlatformRelease>,
}

/// A compiler diagnostic of `compile` (`builder_result.diagnostics`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    /// `ERROR`, `WARNING`, `FATAL`…
    #[serde(default)]
    pub severity: String,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub line: u32,
    #[serde(default)]
    pub column: u32,
}

/// Size of a section of the executable (`text`: flash, `data`: RAM).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionSize {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default, rename(deserialize = "max_size"), alias = "maxSize")]
    pub max_size: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct BuilderResult {
    #[serde(default, rename = "build_path", alias = "buildPath")]
    build_path: String,
    #[serde(
        default,
        rename = "executable_sections_size",
        alias = "executableSectionsSize"
    )]
    sections: Vec<SectionSize>,
    #[serde(default)]
    diagnostics: Vec<Diagnostic>,
    #[serde(default, rename = "used_libraries", alias = "usedLibraries")]
    used_libraries: Vec<UsedLibrary>,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct UsedLibrary {
    #[serde(default)]
    name: String,
    #[serde(default)]
    version: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct CompileJson {
    #[serde(default, rename = "compiler_out", alias = "compilerOut")]
    compiler_out: String,
    #[serde(default, rename = "compiler_err", alias = "compilerErr")]
    compiler_err: String,
    #[serde(default, rename = "builder_result", alias = "builderResult")]
    builder_result: Option<BuilderResult>,
    #[serde(default)]
    success: bool,
    #[serde(default)]
    error: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct UploadJson {
    #[serde(default)]
    stdout: String,
    #[serde(default)]
    stderr: String,
    #[serde(default, rename = "updated_upload_port", alias = "updatedUploadPort")]
    updated_upload_port: Option<Port>,
    #[serde(default)]
    error: String,
}

/// Result of a compile, read from its JSON.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    pub success: bool,
    /// Text the compiler printed (stdout, then stderr).
    #[serde(skip)]
    pub output: Vec<(String, bool)>,
    pub diagnostics: Vec<Diagnostic>,
    pub sections: Vec<SectionSize>,
    pub build_path: String,
    /// `Name version` of the libraries used.
    pub libraries: Vec<String>,
    /// arduino-cli's own error (no board, no core…), empty when the compiler failed instead.
    pub error: String,
}

/// Result of an upload, read from its JSON.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadResult {
    pub success: bool,
    #[serde(skip)]
    pub output: Vec<(String, bool)>,
    /// Port of the board after the upload, when it changed (native USB boards).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_port: Option<Port>,
    pub error: String,
}

fn lines_of(text: &str, stderr: bool) -> Vec<(String, bool)> {
    text.lines()
        .map(|line| (line.trim_end().to_owned(), stderr))
        .collect()
}

/// The result of a `compile --json` (its stdout), whatever its exit code.
pub fn parse_compile(stdout: &str, success: bool) -> CompileResult {
    let json: CompileJson = serde_json::from_str(stdout.trim()).unwrap_or_default();
    let builder = json.builder_result.unwrap_or_default();
    let mut output = lines_of(&json.compiler_out, false);
    output.extend(lines_of(&json.compiler_err, true));
    CompileResult {
        success: success && json.success,
        output,
        diagnostics: builder.diagnostics,
        sections: builder.sections,
        build_path: builder.build_path,
        libraries: builder
            .used_libraries
            .iter()
            .map(|l| format!("{} {}", l.name, l.version).trim().to_owned())
            .collect(),
        error: json.error,
    }
}

/// The result of an `upload --json` (its stdout), whatever its exit code.
pub fn parse_upload(stdout: &str, success: bool) -> UploadResult {
    let json: UploadJson = serde_json::from_str(stdout.trim()).unwrap_or_default();
    let mut output = lines_of(&json.stdout, false);
    output.extend(lines_of(&json.stderr, true));
    UploadResult {
        success,
        output,
        updated_port: json.updated_upload_port.filter(|p| !p.address.is_empty()),
        error: json.error,
    }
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
    fn reads_the_result_of_a_compile() {
        let json = r#"{
  "compiler_out": "Sketch uses 924 bytes (2%) of program storage space.\n",
  "compiler_err": "/tmp/Blink/Blink.ino: In function 'void loop()':\n/tmp/Blink/Blink.ino:7:3: error: 'foo' was not declared in this scope\n",
  "builder_result": {
    "build_path": "/home/me/.cache/arduino/sketches/ABC",
    "used_libraries": [{ "name": "Servo", "version": "1.2.2" }],
    "executable_sections_size": [
      { "name": "text", "size": 924, "max_size": 32256 },
      { "name": "data", "size": 9, "max_size": 2048 }
    ],
    "diagnostics": [
      { "severity": "ERROR", "message": "'foo' was not declared in this scope", "file": "/tmp/Blink/Blink.ino", "line": 7, "column": 3 }
    ]
  },
  "success": false,
  "error": "exit status 1"
}"#;
        let result = parse_compile(json, false);
        assert!(!result.success);
        assert_eq!(result.diagnostics.len(), 1);
        assert_eq!(result.diagnostics[0].line, 7);
        assert_eq!(result.sections[1].max_size, 2048);
        assert_eq!(result.libraries, ["Servo 1.2.2"]);
        assert_eq!(result.output.len(), 3);
        assert!(result.output[1].1);
        assert_eq!(result.build_path, "/home/me/.cache/arduino/sketches/ABC");
        // Nothing readable: an empty result, failed.
        assert!(!parse_compile("garbage", true).success);
    }

    #[test]
    fn reads_the_result_of_an_upload() {
        let json = r#"{"stdout":"Writing | ################ | 100%\n","stderr":"","updated_upload_port":{"address":"/dev/ttyACM1","label":"/dev/ttyACM1","protocol":"serial","protocol_label":"Serial Port (USB)","properties":{"pid":"0x8037","vid":"0x2341"},"hardware_id":"ABC"}}"#;
        let result = parse_upload(json, true);
        assert!(result.success);
        assert_eq!(result.updated_port.unwrap().address, "/dev/ttyACM1");
        assert_eq!(result.output.len(), 1);
        assert!(parse_upload(r#"{"stdout":"","stderr":""}"#, true)
            .updated_port
            .is_none());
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
                "--json",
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
            args(&upload)[4..],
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
        let install =
            Cli::new("/tools/arduino-cli").core_install_spec(Path::new("/src"), "arduino:avr");
        assert_eq!(
            install.args,
            ["--no-color", "core", "install", "arduino:avr"]
        );
        assert_eq!(install.cwd, "/src");
    }
}
