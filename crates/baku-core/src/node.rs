//! Finding Node.js on the machine (ADR 0007): the Node language servers (TypeScript) run on
//! the system Node, never on a bundled one. `PATH` first, then the usual installation folders
//! and version managers, since an app started from the Finder or a desktop menu does not get
//! the `PATH` of the user's shell.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::{Error, ErrorCode};

/// Name of the executable on this platform.
pub const EXECUTABLE: &str = if cfg!(windows) { "node.exe" } else { "node" };

/// A Node.js installation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeInstall {
    pub executable: PathBuf,
    /// `22.23.4` (without the `v` of `node --version`).
    pub version: String,
}

/// `v22.23.4`, `22.23.4-nightly` → `[22, 23, 4]`, for comparisons.
pub fn version_key(version: &str) -> [u32; 3] {
    let mut key = [0; 3];
    let numbers = version
        .trim()
        .trim_start_matches('v')
        .split(['-', '+'])
        .next()
        .unwrap_or_default();
    for (slot, part) in key.iter_mut().zip(numbers.split('.')) {
        *slot = part.parse().unwrap_or(0);
    }
    key
}

/// `version` is `minimum` or newer.
pub fn at_least(version: &str, minimum: &str) -> bool {
    version_key(version) >= version_key(minimum)
}

/// Places where `node` may be, in order of preference.
pub fn candidates() -> Vec<PathBuf> {
    let env = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty());
    let mut out = Vec::new();
    if let Some(path) = env("PATH") {
        out.extend(std::env::split_paths(&path).map(|dir| dir.join(EXECUTABLE)));
    }
    let home = env(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        for name in ["ProgramFiles", "ProgramW6432"] {
            if let Some(dir) = env(name) {
                out.push(PathBuf::from(dir).join("nodejs").join(EXECUTABLE));
            }
        }
        if let Some(dir) = env("NVM_SYMLINK") {
            out.push(PathBuf::from(dir).join(EXECUTABLE));
        }
        if let Some(local) = env("LOCALAPPDATA") {
            out.push(
                PathBuf::from(&local)
                    .join("Volta")
                    .join("bin")
                    .join(EXECUTABLE),
            );
        }
    } else {
        for dir in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/snap/bin",
            "/opt/local/bin",
        ] {
            out.push(Path::new(dir).join(EXECUTABLE));
        }
    }
    if let Some(home) = home {
        out.push(home.join(".volta").join("bin").join(EXECUTABLE));
        // nvm (Unix): the newest installed version first.
        let mut versions: Vec<PathBuf> = std::fs::read_dir(home.join(".nvm/versions/node"))
            .map(|entries| entries.filter_map(Result::ok).map(|e| e.path()).collect())
            .unwrap_or_default();
        versions.sort_by_key(|dir| {
            std::cmp::Reverse(version_key(
                &dir.file_name().unwrap_or_default().to_string_lossy(),
            ))
        });
        out.extend(
            versions
                .into_iter()
                .map(|dir| dir.join("bin").join(EXECUTABLE)),
        );
    }
    out
}

fn version_of(executable: &Path) -> Option<String> {
    let mut command = Command::new(executable);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashing.
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let version = text.trim().trim_start_matches('v');
    version
        .starts_with(|c: char| c.is_ascii_digit())
        .then(|| version.to_owned())
}

/// The first Node.js found that is `minimum` or newer. Starts `node --version` for each
/// candidate (about 30 ms): call it off the UI thread. `node-missing` otherwise, with the
/// versions found in `detail`.
pub fn locate(minimum: &str) -> Result<NodeInstall, Error> {
    let mut seen = Vec::new();
    let mut found = Vec::new();
    for candidate in candidates() {
        if !candidate.is_file() {
            continue;
        }
        let executable = std::fs::canonicalize(&candidate).unwrap_or(candidate);
        if seen.contains(&executable) {
            continue;
        }
        seen.push(executable.clone());
        let Some(version) = version_of(&executable) else {
            continue;
        };
        if at_least(&version, minimum) {
            return Ok(NodeInstall {
                executable: crate::files::plain_path(executable),
                version,
            });
        }
        found.push(format!("{version} ({})", executable.display()));
    }
    let error = Error::new(ErrorCode::NodeMissing).subject(minimum);
    Err(if found.is_empty() {
        error
    } else {
        error.detail(found.join(", "))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert_eq!(version_key("v22.23.4"), [22, 23, 4]);
        assert_eq!(version_key("24.0.0-nightly2026"), [24, 0, 0]);
        assert!(at_least("22.22.2", "22.22.2"));
        assert!(at_least("v24.1.0", "22.22.2"));
        assert!(!at_least("22.12.0", "22.22.2"));
        assert!(!at_least("20.19.5", "22.22.2"));
        assert!(at_least("16.20.0", "14.17"));
    }

    #[test]
    fn a_missing_version_is_explained() {
        // No Node.js can be that new.
        let error = locate("999.0.0").unwrap_err();
        assert_eq!(error.code, ErrorCode::NodeMissing);
        assert_eq!(error.subject.as_deref(), Some("999.0.0"));
    }
}
