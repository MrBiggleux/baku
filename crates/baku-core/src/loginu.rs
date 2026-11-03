//! Loginu, the log viewer of the Bestiaire suite (issue #57): "Open in Loginu" is offered in
//! Baku's log viewer when it is installed. Found like the browsers (`browsers.rs`): the
//! `LOGINU_PATH` variable, then the folders its installers use (Tauri bundles of Loginu, product
//! name `Loginu`), then `PATH`.
//!
//! - Windows: `%LOCALAPPDATA%\Loginu\` (NSIS, per user), `%ProgramFiles%\Loginu\` (MSI);
//! - macOS: `Loginu.app` in `/Applications` or `~/Applications`;
//! - Linux: `loginu` on `PATH` (`.deb`, `.rpm` install `/usr/bin/loginu`). An AppImage has no
//!   fixed place: `LOGINU_PATH` names it.
//!
//! Loginu does not read a file named on its command line yet: Baku starts it with the path as
//! its argument (for the day it does) and the UI copies the path to the clipboard.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::{Error, ErrorCode};

fn env(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// Places where Loginu may be, in order of preference.
pub fn candidates() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = env("LOGINU_PATH").into_iter().collect();
    if cfg!(windows) {
        for base in ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = env(base) {
                out.push(dir.join("Loginu").join("loginu.exe"));
                if base == "LOCALAPPDATA" {
                    out.push(dir.join("Programs").join("Loginu").join("loginu.exe"));
                }
            }
        }
    } else if cfg!(target_os = "macos") {
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Some(home) = env("HOME") {
            roots.push(home.join("Applications"));
        }
        for root in roots {
            for binary in ["Loginu", "loginu"] {
                out.push(root.join("Loginu.app/Contents/MacOS").join(binary));
            }
        }
    } else {
        if let Some(path) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path) {
                out.push(dir.join("loginu"));
            }
        }
        out.push(PathBuf::from("/usr/bin/loginu"));
        if let Some(home) = env("HOME") {
            out.push(home.join(".local/bin/loginu"));
        }
    }
    out
}

/// Loginu's executable, or `None` when it is not installed.
pub fn locate() -> Option<PathBuf> {
    candidates().into_iter().find(|p| p.is_file())
}

/// Starts Loginu (detached) with `file` as its argument; `not-found` (subject `Loginu`) when it
/// is not installed.
pub fn open(file: &Path) -> Result<(), Error> {
    let program = locate().ok_or_else(|| Error::new(ErrorCode::NotFound).subject("Loginu"))?;
    let mut command = Command::new(&program);
    command
        .arg(file)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    crate::process::new_process_group(&mut command);
    command.spawn().map(|_| ()).map_err(|e| {
        Error::new(ErrorCode::Io)
            .subject(program.display().to_string())
            .detail(e)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_in_the_usual_places() {
        let places: Vec<String> = candidates()
            .iter()
            .map(|p| p.to_string_lossy().to_lowercase())
            .collect();
        assert!(!places.is_empty());
        assert!(places.iter().all(|p| p.contains("loginu")));
    }

    #[test]
    fn a_missing_loginu_is_not_found() {
        if locate().is_none() {
            let error = open(Path::new("/tmp/app.log")).unwrap_err();
            assert_eq!(error.code, ErrorCode::NotFound);
        }
    }
}
