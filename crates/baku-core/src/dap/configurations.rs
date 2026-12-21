//! Launch configurations of a workspace (issue #43): `.baku/launch.json`, next to the custom
//! tasks (`.baku/tasks.json`), meant to be committed and shared. The UI resolves them into
//! [`DebugConfig`](super::DebugConfig)s (src/lib/debug/configurations.ts): paths relative to the
//! workspace root, a .NET configuration's project built and launched with its profile.
//!
//! ```json
//! {
//!   "version": 1,
//!   "configurations": [
//!     { "name": "API", "type": "dotnet", "project": "src/Shop.Api/Shop.Api.csproj", "profile": "https" },
//!     { "name": "ng serve", "type": "node", "npmScript": "start", "cwd": "web" },
//!     { "name": "Chrome", "type": "chrome", "url": "http://localhost:4200", "webRoot": "web" }
//!   ],
//!   "compounds": [{ "name": "Full stack", "configurations": ["API", "ng serve", "Chrome"] }]
//! }
//! ```
//!
//! Comments are accepted (as in VS Code's `launch.json`); writing the file drops them.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::launch::strip_comments;
use super::{AdapterKind, DebugRequest};
use crate::{Error, ErrorCode};

/// Launch configurations of a workspace, relative to its root.
pub const LAUNCH_FILE: &str = ".baku/launch.json";

fn yes() -> bool {
    true
}

fn is_true(value: &bool) -> bool {
    *value
}

fn is_false(value: &bool) -> bool {
    !*value
}

fn is_launch(request: &DebugRequest) -> bool {
    *request == DebugRequest::Launch
}

/// A configuration of `launch.json`. Which fields count depends on its type and request.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchConfiguration {
    /// Unique in the file (compounds name their members).
    pub name: String,
    #[serde(rename = "type", default)]
    pub kind: AdapterKind,
    #[serde(default, skip_serializing_if = "is_launch")]
    pub request: DebugRequest,
    /// .NET: the project to build and launch, relative to the root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    /// .NET: its launch profile (`Properties/launchSettings.json`); the first when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    /// Node: the script, relative to the root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<String>,
    /// Node: a script of the `package.json` of `cwd`, run by its package manager.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub npm_script: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    /// Working directory, relative to the root (the root when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    /// Node: the runtime (`node` found by Baku when absent); browser: its executable.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_executable: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub runtime_args: Vec<String>,
    /// Browser: the page to open.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Browser: the served folder, relative to the root (for the source maps).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub web_root: Option<String>,
    /// Attach: the inspector's port.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub stop_at_entry: bool,
    /// Arduino: the sketch folder, relative to the root (the title bar's sketch when absent),
    /// and its board (the title bar's when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sketch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fqbn: Option<String>,
    /// Arduino: the probe-rs name of the chip (found from the board when absent).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chip: Option<String>,
    /// Arduino: the probe, `VID:PID` or `VID:PID:serial`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub probe: Option<String>,
    /// Arduino: the probe's speed in kHz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<u32>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub connect_under_reset: bool,
}

/// Several configurations started together (an API, its front-end's dev server, the browser).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Compound {
    pub name: String,
    /// Names of the configurations, in start order.
    #[serde(default)]
    pub configurations: Vec<String>,
    /// Stopping one session stops them all (and one ending ends the others).
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub stop_all: bool,
}

/// `.baku/launch.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchFile {
    #[serde(default = "version")]
    pub version: u32,
    #[serde(default)]
    pub configurations: Vec<LaunchConfiguration>,
    #[serde(default)]
    pub compounds: Vec<Compound>,
}

fn version() -> u32 {
    1
}

impl Default for LaunchFile {
    fn default() -> Self {
        Self {
            version: 1,
            configurations: Vec::new(),
            compounds: Vec::new(),
        }
    }
}

/// Launch configurations of a workspace; an empty file when it does not exist.
pub fn read(root: &Path) -> Result<LaunchFile, Error> {
    let path = root.join(LAUNCH_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(LaunchFile::default()),
        Err(e) => return Err(Error::from(e).subject(LAUNCH_FILE)),
    };
    serde_json::from_str(&strip_comments(&text)).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject(LAUNCH_FILE)
            .detail(e)
    })
}

/// Saves the launch configurations of a workspace (indented JSON, written atomically).
pub fn write(root: &Path, file: &LaunchFile) -> Result<(), Error> {
    let path = root.join(LAUNCH_FILE);
    let dir = path.parent().unwrap_or(root);
    std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(LAUNCH_FILE))?;
    let file = LaunchFile {
        version: 1,
        ..file.clone()
    };
    let mut text = serde_json::to_string_pretty(&file)
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    text.push('\n');
    let temp = dir.join(".launch.json.tmp");
    std::fs::write(&temp, text).map_err(|e| Error::from(e).subject(LAUNCH_FILE))?;
    std::fs::rename(&temp, &path).map_err(|e| Error::from(e).subject(LAUNCH_FILE))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_writes_and_keeps_defaults_out_of_the_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()).unwrap(), LaunchFile::default());
        let file = LaunchFile {
            version: 1,
            configurations: vec![
                LaunchConfiguration {
                    name: "API".into(),
                    project: Some("src/Api/Api.csproj".into()),
                    profile: Some("https".into()),
                    ..Default::default()
                },
                LaunchConfiguration {
                    name: "ng serve".into(),
                    kind: AdapterKind::Node,
                    npm_script: Some("start".into()),
                    cwd: Some("web".into()),
                    ..Default::default()
                },
                LaunchConfiguration {
                    name: "Attach".into(),
                    kind: AdapterKind::Node,
                    request: DebugRequest::Attach,
                    port: Some(9229),
                    ..Default::default()
                },
                LaunchConfiguration {
                    name: "Pico".into(),
                    kind: AdapterKind::Arduino,
                    sketch: Some("Blink".into()),
                    fqbn: Some("arduino:mbed_rp2040:pico".into()),
                    probe: Some("2e8a:000c".into()),
                    connect_under_reset: true,
                    ..Default::default()
                },
            ],
            compounds: vec![Compound {
                name: "Full stack".into(),
                configurations: vec!["API".into(), "ng serve".into()],
                stop_all: true,
            }],
        };
        write(dir.path(), &file).unwrap();
        assert_eq!(read(dir.path()).unwrap(), file);
        let saved: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(dir.path().join(LAUNCH_FILE)).unwrap())
                .unwrap();
        assert_eq!(
            saved["configurations"][0],
            json!({ "name": "API", "type": "dotnet", "project": "src/Api/Api.csproj", "profile": "https" })
        );
        assert_eq!(saved["configurations"][2]["request"], "attach");
        assert_eq!(
            saved["configurations"][3],
            json!({ "name": "Pico", "type": "arduino", "sketch": "Blink",
                "fqbn": "arduino:mbed_rp2040:pico", "probe": "2e8a:000c", "connectUnderReset": true })
        );
        assert!(saved["compounds"][0].get("stopAll").is_none());
    }

    #[test]
    fn accepts_comments_and_reports_unreadable_files() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".baku")).unwrap();
        std::fs::write(
            dir.path().join(LAUNCH_FILE),
            r#"{
              // The front-end.
              "configurations": [{ "name": "Chrome", "type": "chrome", "url": "http://localhost:4200" }],
              "compounds": [{ "name": "All", "configurations": ["Chrome"], "stopAll": false }]
            }"#,
        )
        .unwrap();
        let file = read(dir.path()).unwrap();
        assert_eq!(file.configurations[0].kind, AdapterKind::Chrome);
        assert!(!file.compounds[0].stop_all);
        std::fs::write(dir.path().join(LAUNCH_FILE), "{ nope").unwrap();
        let error = read(dir.path()).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidData);
        assert_eq!(error.subject.as_deref(), Some(LAUNCH_FILE));
    }
}
