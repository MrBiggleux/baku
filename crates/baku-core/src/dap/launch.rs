//! Launch profiles of a project: `Properties/launchSettings.json`, as Visual Studio, Rider and
//! `dotnet run` read it. Profiles keep the order of the file (the first one is the default);
//! comments are accepted, as Visual Studio accepts them. The UI turns a profile into a
//! `DebugConfig` (src/lib/debug/launch.ts): `applicationUrl` becomes `ASPNETCORE_URLS`, as
//! `dotnet run` does.

use std::collections::BTreeMap;
use std::fmt;
use std::path::Path;

use serde::de::{MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};

use crate::{Error, ErrorCode};

/// A launch profile.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProfile {
    /// Its key in `profiles`.
    #[serde(default)]
    pub name: String,
    /// `Project` (run the project), `Executable`, `IISExpress`, `Docker`…: Baku launches
    /// `Project` and `Executable` profiles.
    #[serde(default)]
    pub command_name: String,
    /// Arguments, as one command line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command_line_args: Option<String>,
    #[serde(default)]
    pub environment_variables: BTreeMap<String, String>,
    /// `https://localhost:7043;http://localhost:5043`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub application_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub working_directory: Option<String>,
    /// `Executable` profiles: the program.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub executable_path: Option<String>,
    #[serde(default)]
    pub launch_browser: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub launch_url: Option<String>,
}

/// `profiles` in the order of the file (a JSON object, read entry by entry).
struct Ordered(Vec<LaunchProfile>);

impl<'de> Deserialize<'de> for Ordered {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Profiles;
        impl<'de> Visitor<'de> for Profiles {
            type Value = Ordered;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                write!(f, "an object of launch profiles")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Ordered, A::Error> {
                let mut out = Vec::new();
                while let Some((name, value)) = map.next_entry::<String, serde_json::Value>()? {
                    // A profile that cannot be read is skipped, not the whole file.
                    if let Ok(mut profile) = serde_json::from_value::<LaunchProfile>(value) {
                        profile.name = name;
                        out.push(profile);
                    }
                }
                Ok(Ordered(out))
            }
        }
        deserializer.deserialize_map(Profiles)
    }
}

#[derive(Deserialize)]
struct LaunchSettings {
    #[serde(default)]
    profiles: Option<Ordered>,
}

/// JSON with its `//` and `/* */` comments removed (strings kept as they are).
pub fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut in_string = false;
    while let Some(c) = chars.next() {
        if in_string {
            out.push(c);
            match c {
                '\\' => {
                    if let Some(next) = chars.next() {
                        out.push(next);
                    }
                }
                '"' => in_string = false,
                _ => {}
            }
            continue;
        }
        match (c, chars.peek()) {
            ('"', _) => {
                in_string = true;
                out.push(c);
            }
            ('/', Some('/')) => {
                for c in chars.by_ref() {
                    if c == '\n' {
                        out.push('\n');
                        break;
                    }
                }
            }
            ('/', Some('*')) => {
                chars.next();
                let mut last = ' ';
                for c in chars.by_ref() {
                    if last == '*' && c == '/' {
                        break;
                    }
                    if c == '\n' {
                        out.push('\n');
                    }
                    last = c;
                }
            }
            _ => out.push(c),
        }
    }
    out
}

/// Profiles of a `launchSettings.json` text.
pub fn parse_launch_settings(text: &str) -> Result<Vec<LaunchProfile>, Error> {
    let text = strip_comments(text.trim_start_matches('\u{feff}'));
    let settings: LaunchSettings = serde_json::from_str(&text).map_err(|e| {
        Error::new(ErrorCode::InvalidData)
            .subject("launchSettings.json")
            .detail(e)
    })?;
    Ok(settings.profiles.map(|p| p.0).unwrap_or_default())
}

/// Profiles of a project (its directory): none when it has no `Properties/launchSettings.json`.
pub fn launch_profiles(project_dir: &Path) -> Result<Vec<LaunchProfile>, Error> {
    let path = project_dir.join("Properties").join("launchSettings.json");
    match std::fs::read_to_string(&path) {
        Ok(text) => parse_launch_settings(&text).map_err(|e| e.subject(path.display().to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(Error::from(e).subject(path.display().to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SETTINGS: &str = r#"{
  "$schema": "https://json.schemastore.org/launchsettings.json",
  // Visual Studio accepts comments.
  "profiles": {
    "https": {
      "commandName": "Project",
      "launchBrowser": true,
      "launchUrl": "swagger",
      "applicationUrl": "https://localhost:7043;http://localhost:5043",
      "environmentVariables": { "ASPNETCORE_ENVIRONMENT": "Development" }
    },
    /* IIS Express: not launched by Baku. */
    "IIS Express": { "commandName": "IISExpress" },
    "console": {
      "commandName": "Project",
      "commandLineArgs": "--seed \"two words\" // not a comment",
      "workingDirectory": "../data"
    }
  }
}"#;

    #[test]
    fn reads_profiles_in_file_order() {
        let profiles = parse_launch_settings(SETTINGS).unwrap();
        let names: Vec<&str> = profiles.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["https", "IIS Express", "console"]);
        let https = &profiles[0];
        assert_eq!(https.command_name, "Project");
        assert_eq!(
            https.application_url.as_deref(),
            Some("https://localhost:7043;http://localhost:5043")
        );
        assert_eq!(
            https.environment_variables["ASPNETCORE_ENVIRONMENT"],
            "Development"
        );
        assert!(https.launch_browser);
        assert_eq!(
            profiles[2].command_line_args.as_deref(),
            Some("--seed \"two words\" // not a comment")
        );
        assert_eq!(profiles[2].working_directory.as_deref(), Some("../data"));
    }

    #[test]
    fn a_project_without_settings_has_no_profile() {
        let temp = tempfile::tempdir().unwrap();
        assert!(launch_profiles(temp.path()).unwrap().is_empty());
        std::fs::create_dir(temp.path().join("Properties")).unwrap();
        std::fs::write(
            temp.path().join("Properties/launchSettings.json"),
            "\u{feff}{ \"profiles\": { \"App\": { \"commandName\": \"Project\" } } }",
        )
        .unwrap();
        assert_eq!(launch_profiles(temp.path()).unwrap()[0].name, "App");
        std::fs::write(temp.path().join("Properties/launchSettings.json"), "{ nope").unwrap();
        assert_eq!(
            launch_profiles(temp.path()).unwrap_err().code,
            ErrorCode::InvalidData
        );
    }
}
