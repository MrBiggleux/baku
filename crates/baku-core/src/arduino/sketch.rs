//! Sketches of a workspace: a folder whose `.ino` (or `.pde`) has the folder's name, with its
//! optional `sketch.yaml` (arduino-cli's project file, read by Arduino IDE 2 too).
//!
//! Only the top-level `default_*` keys and the names of the `profiles` are read, and only the
//! `default_*` keys are written, line by line: the rest of the file (profiles, comments) is
//! kept as it is, and no YAML library enters Baku for four scalar keys.

use std::path::{Path, PathBuf};

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

use crate::files::DEFAULT_EXCLUSIONS;
use crate::{Error, ErrorCode};

/// Project file of a sketch.
pub const PROJECT_FILE: &str = "sketch.yaml";
/// Folders never searched for sketches.
const SKIPPED: &[&str] = &["node_modules", "bin", "obj", "dist", "target", "build"];
/// Depth of the search below the root (`examples/Basics/Blink/Blink.ino` is 4).
const MAX_DEPTH: usize = 6;
/// Sketches listed at most (a workspace of every example of every library).
const MAX_SKETCHES: usize = 500;

/// Keys of `sketch.yaml` read and written by Baku.
const KEY_FQBN: &str = "default_fqbn";
const KEY_PORT: &str = "default_port";
const KEY_PROTOCOL: &str = "default_protocol";
const KEY_PROFILE: &str = "default_profile";

/// The `default_*` keys of a `sketch.yaml`, and the names of its profiles.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SketchDefaults {
    /// `default_fqbn` (`arduino:avr:uno`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fqbn: Option<String>,
    /// `default_port` (`/dev/ttyACM0`, `COM3`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<String>,
    /// `default_protocol` (`serial`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
    /// `default_profile`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    /// Names of the `profiles`, in file order (read only).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub profiles: Vec<String>,
}

/// A sketch of the workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sketch {
    /// Its folder, relative to the root, `/` separators (`''` for the root itself).
    pub dir: String,
    /// Folder name, the name of the sketch.
    pub name: String,
    /// Its main file, relative to the root (`Blink/Blink.ino`).
    pub main: String,
    /// `sketch.yaml` exists next to it.
    pub has_project_file: bool,
    pub defaults: SketchDefaults,
}

/// Main file of a sketch folder, if it is one (`<dir>/<dir>.ino`, else `.pde`).
pub fn main_file(dir: &Path) -> Option<PathBuf> {
    let name = dir.file_name()?.to_str()?;
    ["ino", "pde"]
        .iter()
        .map(|ext| dir.join(format!("{name}.{ext}")))
        .find(|path| path.is_file())
}

/// Every sketch of the workspace, `.gitignore`d folders skipped; the root first, then by path.
pub fn discover(root: &Path) -> Result<Vec<Sketch>, Error> {
    if !root.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(root.to_string_lossy()));
    }
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .max_depth(Some(MAX_DEPTH))
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            !(is_dir
                && (DEFAULT_EXCLUSIONS.contains(&name.as_ref())
                    || SKIPPED.contains(&name.as_ref())))
        })
        .build();
    let mut found = Vec::new();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_dir()) {
            continue;
        }
        if let Some(sketch) = read_sketch(root, entry.path()) {
            found.push(sketch);
            if found.len() >= MAX_SKETCHES {
                break;
            }
        }
    }
    found.sort_by(|a, b| {
        b.dir
            .is_empty()
            .cmp(&a.dir.is_empty())
            .then_with(|| a.dir.cmp(&b.dir))
    });
    Ok(found)
}

/// The sketch of a folder, if it is one.
pub fn read_sketch(root: &Path, dir: &Path) -> Option<Sketch> {
    let main = main_file(dir)?;
    let relative = |path: &Path| {
        path.strip_prefix(root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/")
    };
    let project = dir.join(PROJECT_FILE);
    let defaults = std::fs::read_to_string(&project)
        .map(|text| parse_defaults(&text))
        .unwrap_or_default();
    Some(Sketch {
        dir: relative(dir),
        name: dir.file_name()?.to_string_lossy().into_owned(),
        main: relative(&main),
        has_project_file: project.is_file(),
        defaults,
    })
}

/// A top-level `key: value` line of the YAML (no indentation); the value without its quotes.
fn top_level(line: &str) -> Option<(&str, String)> {
    if line.starts_with([' ', '\t', '#']) {
        return None;
    }
    let (key, value) = line.split_once(':')?;
    let key = key.trim();
    if key.is_empty() || key.contains(' ') {
        return None;
    }
    let value = value.trim();
    // A quoted value keeps its `#`; an unquoted one ends at its comment.
    let value = match value.chars().next() {
        Some(quote @ ('"' | '\'')) => {
            let inner = &value[1..];
            let end = inner.find(quote).unwrap_or(inner.len());
            inner[..end].replace("''", "'")
        }
        _ => value
            .split_once(" #")
            .map_or(value, |(v, _)| v)
            .trim()
            .to_owned(),
    };
    Some((key, value))
}

/// The `default_*` keys and the profile names of a `sketch.yaml`.
pub fn parse_defaults(text: &str) -> SketchDefaults {
    let mut defaults = SketchDefaults::default();
    let mut in_profiles = false;
    let mut profile_indent: Option<usize> = None;
    for line in text.lines() {
        if let Some((key, value)) = top_level(line) {
            in_profiles = key == "profiles";
            let value = (!value.is_empty()).then_some(value);
            match key {
                KEY_FQBN => defaults.fqbn = value,
                KEY_PORT => defaults.port = value,
                KEY_PROTOCOL => defaults.protocol = value,
                KEY_PROFILE => defaults.profile = value,
                _ => {}
            }
            continue;
        }
        // A profile: a key at the first indentation level under `profiles:` (`  uno:`); what
        // is nested deeper (`    libraries:`) is the profile's content.
        if in_profiles {
            let trimmed = line.trim_start();
            let indent = line.len() - trimmed.len();
            if indent == 0 || trimmed.starts_with(['#', '-']) || !trimmed.ends_with(':') {
                continue;
            }
            let level = *profile_indent.get_or_insert(indent);
            if indent == level {
                defaults
                    .profiles
                    .push(trimmed.trim_end_matches(':').trim().to_owned());
            }
        }
    }
    defaults
}

/// A YAML scalar, quoted when it needs to be (`COM3` and FQBNs never do; a port with a space
/// or a `#` would).
fn scalar(value: &str) -> String {
    if value.is_empty()
        || value.contains([
            ' ', '\'', '"', '{', '}', '[', ']', ',', '&', '*', '!', '|', '#',
        ])
        || value.starts_with(['-', '?', '%', '@', '`'])
        || value.ends_with(':')
    {
        format!("'{}'", value.replace('\'', "''"))
    } else {
        value.to_owned()
    }
}

/// The text of a `sketch.yaml` with the `default_*` keys of `defaults` set (a `None` key is
/// removed); other lines are kept as they are, new keys go first.
pub fn with_defaults(text: &str, defaults: &SketchDefaults) -> String {
    let wanted = [
        (KEY_FQBN, defaults.fqbn.as_deref()),
        (KEY_PORT, defaults.port.as_deref()),
        (KEY_PROTOCOL, defaults.protocol.as_deref()),
        (KEY_PROFILE, defaults.profile.as_deref()),
    ];
    let managed = |key: &str| wanted.iter().any(|(k, _)| *k == key);
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut out: Vec<String> = Vec::new();
    let mut written: Vec<&str> = Vec::new();
    for line in text.lines() {
        match top_level(line) {
            Some((key, _)) if managed(key) => {
                if let Some((_, Some(value))) = wanted.iter().find(|(k, _)| *k == key) {
                    out.push(format!("{key}: {}", scalar(value)));
                    written.push(key);
                }
            }
            _ => out.push(line.to_owned()),
        }
    }
    let mut head: Vec<String> = wanted
        .iter()
        .filter(|(key, value)| value.is_some() && !written.contains(key))
        .map(|(key, value)| format!("{key}: {}", scalar(value.unwrap_or_default())))
        .collect();
    head.extend(out);
    let mut result = head.join(newline);
    if !result.is_empty() {
        result.push_str(newline);
    }
    result
}

/// Writes the `default_*` keys into the `sketch.yaml` of a sketch folder (created if needed).
pub fn write_defaults(dir: &Path, defaults: &SketchDefaults) -> Result<(), Error> {
    let path = dir.join(PROJECT_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => {
            return Err(Error::new(ErrorCode::Io)
                .subject(path.to_string_lossy())
                .detail(e))
        }
    };
    std::fs::write(&path, with_defaults(&text, defaults)).map_err(|e| {
        Error::new(ErrorCode::Io)
            .subject(path.to_string_lossy())
            .detail(e)
    })
}

/// Copies an example sketch (`…/LiquidCrystal/examples/HelloWorld`) into `dest_root` as a
/// new sketch of the user: `HelloWorld`, else `HelloWorld_2`… with its main file renamed to
/// match (a sketch's folder and main file share their name). Links are skipped. Returns the
/// new folder.
pub fn copy_example(source: &Path, dest_root: &Path) -> Result<PathBuf, Error> {
    let io = |path: &Path| {
        let subject = path.to_string_lossy().into_owned();
        move |e: std::io::Error| Error::new(ErrorCode::Io).subject(subject).detail(e)
    };
    let main = main_file(source)
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(source.to_string_lossy()))?;
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Sketch")
        .to_owned();
    let mut target_name = name.clone();
    let mut index = 2;
    while dest_root.join(&target_name).exists() {
        target_name = format!("{name}_{index}");
        index += 1;
    }
    let target = dest_root.join(&target_name);
    copy_tree(source, &target, 0).map_err(io(&target))?;
    if target_name != name {
        let ext = main.extension().and_then(|e| e.to_str()).unwrap_or("ino");
        let from = target.join(format!("{name}.{ext}"));
        let to = target.join(format!("{target_name}.{ext}"));
        std::fs::rename(&from, &to).map_err(io(&to))?;
    }
    Ok(target)
}

/// Copies a folder, files and sub-folders (an example's `data/`, `src/`), links skipped, at
/// most 8 levels deep.
fn copy_tree(from: &Path, to: &Path, depth: usize) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    if depth > 8 {
        return Ok(());
    }
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let dest = to.join(entry.file_name());
        if kind.is_dir() {
            copy_tree(&entry.path(), &dest, depth + 1)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_an_example_as_a_new_sketch() {
        let dir = tempfile::tempdir().unwrap();
        let example = dir.path().join("lib/examples/HelloWorld");
        std::fs::create_dir_all(example.join("data")).unwrap();
        std::fs::write(example.join("HelloWorld.ino"), "void setup() {}").unwrap();
        std::fs::write(example.join("data/page.html"), "<p>").unwrap();
        let root = dir.path().join("work");
        std::fs::create_dir_all(&root).unwrap();

        let first = copy_example(&example, &root).unwrap();
        assert_eq!(first, root.join("HelloWorld"));
        assert!(first.join("HelloWorld.ino").is_file());
        assert!(first.join("data/page.html").is_file());

        let second = copy_example(&example, &root).unwrap();
        assert_eq!(second, root.join("HelloWorld_2"));
        assert_eq!(
            std::fs::read_to_string(second.join("HelloWorld_2.ino")).unwrap(),
            "void setup() {}"
        );
        assert!(!second.join("HelloWorld.ino").exists());

        let err = copy_example(&root.join("missing"), &root).unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }

    #[test]
    fn discovers_the_sketches_of_a_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for path in [
            "Blink/Blink.ino",
            "Blink/sketch.yaml",
            "examples/Fade/Fade.pde",
            "Other/Blink.ino",
            "node_modules/x/x.ino",
        ] {
            let full = root.join(path);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(&full, "").unwrap();
        }
        std::fs::write(
            root.join("Blink/sketch.yaml"),
            "default_fqbn: arduino:avr:uno\ndefault_port: /dev/ttyACM0\nprofiles:\n  uno:\n    fqbn: arduino:avr:uno\n",
        )
        .unwrap();
        let found = discover(root).unwrap();
        let dirs: Vec<&str> = found.iter().map(|s| s.dir.as_str()).collect();
        assert_eq!(dirs, ["Blink", "examples/Fade"]);
        assert_eq!(found[0].main, "Blink/Blink.ino");
        assert!(found[0].has_project_file);
        assert_eq!(found[0].defaults.fqbn.as_deref(), Some("arduino:avr:uno"));
        assert_eq!(found[0].defaults.profiles, ["uno"]);
        assert_eq!(found[1].name, "Fade");
        assert!(!found[1].has_project_file);
    }

    #[test]
    fn reads_the_default_keys_and_profiles() {
        let defaults = parse_defaults(
            "# project\ndefault_fqbn: \"esp32:esp32:esp32\" # board\ndefault_port: 'COM3'\ndefault_protocol: serial\nprofiles:\n  nano:\n    fqbn: arduino:avr:nano\n    libraries:\n      - Servo (1.2.0)\n  uno_r4:\n    fqbn: arduino:renesas_uno:minima\n",
        );
        assert_eq!(defaults.fqbn.as_deref(), Some("esp32:esp32:esp32"));
        assert_eq!(defaults.port.as_deref(), Some("COM3"));
        assert_eq!(defaults.protocol.as_deref(), Some("serial"));
        assert_eq!(defaults.profile, None);
        assert_eq!(defaults.profiles, ["nano", "uno_r4"]);
    }

    #[test]
    fn writes_the_default_keys_and_keeps_the_rest() {
        let text = "# project\ndefault_fqbn: arduino:avr:uno\nprofiles:\n  uno:\n    fqbn: arduino:avr:uno\n";
        let defaults = SketchDefaults {
            fqbn: Some("esp32:esp32:esp32".into()),
            port: Some("/dev/ttyUSB0".into()),
            protocol: Some("serial".into()),
            profile: None,
            profiles: vec![],
        };
        let written = with_defaults(text, &defaults);
        assert_eq!(
            written,
            "default_port: /dev/ttyUSB0\ndefault_protocol: serial\n# project\ndefault_fqbn: esp32:esp32:esp32\nprofiles:\n  uno:\n    fqbn: arduino:avr:uno\n"
        );
        // A key set to nothing is removed; a value needing quotes gets them.
        let removed = with_defaults(
            &written,
            &SketchDefaults {
                fqbn: Some("a:b:c".into()),
                port: Some("Serial #1".into()),
                ..Default::default()
            },
        );
        assert_eq!(
            removed,
            "default_port: 'Serial #1'\n# project\ndefault_fqbn: a:b:c\nprofiles:\n  uno:\n    fqbn: arduino:avr:uno\n"
        );
        assert_eq!(with_defaults("", &SketchDefaults::default()), "");
        assert_eq!(parse_defaults(&removed).port.as_deref(), Some("Serial #1"));
    }

    #[test]
    fn writes_the_project_file_of_a_sketch() {
        let dir = tempfile::tempdir().unwrap();
        let sketch = dir.path().join("Blink");
        std::fs::create_dir_all(&sketch).unwrap();
        std::fs::write(sketch.join("Blink.ino"), "void setup() {}\n").unwrap();
        write_defaults(
            &sketch,
            &SketchDefaults {
                fqbn: Some("arduino:avr:uno".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let read = read_sketch(dir.path(), &sketch).unwrap();
        assert!(read.has_project_file);
        assert_eq!(read.defaults.fqbn.as_deref(), Some("arduino:avr:uno"));
        assert_eq!(read.dir, "Blink");
    }
}
