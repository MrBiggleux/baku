//! What Baku is asked to open when it starts or is started again: the paths of its command line
//! (`baku .`, `baku Shop.sln`, a solution double-clicked in the file manager on Windows and
//! Linux), or the files the system hands to it (macOS: `RunEvent::Opened`). Options (`-x`,
//! `--flag`, the `-psn_…` of an old Finder) are ignored, relative paths resolved against the
//! working directory of the launch, and only paths that exist are kept.

use std::path::{Path, PathBuf};

use serde::Serialize;

/// A path to open, and whether it is a folder (a file other than a solution or a project opens
/// its folder, then the file).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchPath {
    pub path: String,
    pub is_dir: bool,
}

impl LaunchPath {
    /// A path handed by the system (already absolute).
    pub fn of(path: &Path) -> Self {
        Self {
            path: display(path),
            is_dir: path.is_dir(),
        }
    }
}

/// The existing files and folders named by a command line (`args[0]`, the program, excluded).
pub fn paths_to_open(args: &[String], cwd: &Path) -> Vec<LaunchPath> {
    let mut out: Vec<LaunchPath> = Vec::new();
    for arg in args.iter().skip(1) {
        if arg.is_empty() || arg.starts_with('-') {
            continue;
        }
        if let Some(path) = existing(arg, cwd) {
            let entry = LaunchPath::of(&path);
            if !out.contains(&entry) {
                out.push(entry);
            }
        }
    }
    out
}

/// A path of the command line, absolute and without `.` / `..` (`None`: it does not exist).
fn existing(arg: &str, cwd: &Path) -> Option<PathBuf> {
    let path = Path::new(arg);
    let full: PathBuf = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    if !full.exists() {
        return None;
    }
    Some(std::fs::canonicalize(&full).unwrap_or(full))
}

/// A path as the UI shows and opens it: no `\\?\` prefix of a canonical Windows path.
fn display(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\")
        .map(str::to_string)
        .unwrap_or_else(|| text.into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_existing_paths_and_skips_options() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        std::fs::write(root.join("Shop.sln"), "").unwrap();
        std::fs::create_dir(root.join("web")).unwrap();
        let args: Vec<String> = [
            "baku",
            "--verbose",
            "-psn_0_12345",
            "Shop.sln",
            "web",
            "./web",
            "missing.sln",
            "",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        assert_eq!(
            paths_to_open(&args, &root),
            vec![
                LaunchPath {
                    path: display(&root.join("Shop.sln")),
                    is_dir: false
                },
                LaunchPath {
                    path: display(&root.join("web")),
                    is_dir: true
                },
            ]
        );
    }

    #[test]
    fn resolves_the_current_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let args = vec!["baku".to_string(), ".".to_string()];
        assert_eq!(
            paths_to_open(&args, &root),
            vec![LaunchPath {
                path: display(&root),
                is_dir: true
            }]
        );
        assert!(paths_to_open(&["baku".to_string()], &root).is_empty());
    }
}
