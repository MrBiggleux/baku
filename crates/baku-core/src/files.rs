//! Files view of the explorer: one directory level at a time (folders are expanded on
//! demand, so a huge tree is never walked), `.gitignore`-aware, with configurable exclusions.

use std::path::Path;

use ignore::WalkBuilder;
use serde::Serialize;

use crate::Error;

/// Folders hidden by default, even when not ignored by git.
pub const DEFAULT_EXCLUSIONS: &[&str] = &[".git", ".vs", ".idea"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    /// Path relative to the workspace root, `/` separators.
    pub path: String,
    pub is_dir: bool,
    /// Ignored by `.gitignore` (shown dimmed when the user asks to see ignored files).
    pub ignored: bool,
}

/// Entries of `root/relative`, folders first, then by case-insensitive name.
/// `show_ignored`: also list what `.gitignore` excludes (`bin/`, `obj/`, `node_modules/`…).
pub fn list_dir(
    root: &Path,
    relative: &str,
    exclusions: &[String],
    show_ignored: bool,
) -> Result<Vec<FileEntry>, Error> {
    let dir = if relative.is_empty() {
        root.to_owned()
    } else {
        root.join(relative)
    };
    let prefix = if relative.is_empty() {
        String::new()
    } else {
        format!("{}/", relative.trim_end_matches('/'))
    };
    let excluded =
        |name: &str| DEFAULT_EXCLUSIONS.contains(&name) || exclusions.iter().any(|e| e == name);

    // Names kept by the git rules, to flag the others as ignored.
    let visible: std::collections::HashSet<String> = WalkBuilder::new(&dir)
        .max_depth(Some(1))
        .hidden(false)
        .require_git(false)
        .build()
        .filter_map(Result::ok)
        .filter(|e| e.depth() == 1)
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();

    let mut entries = Vec::new();
    for entry in
        std::fs::read_dir(&dir).map_err(|e| Error::from(e).subject(dir.display().to_string()))?
    {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().into_owned();
        if excluded(&name) {
            continue;
        }
        let ignored = !visible.contains(&name);
        if ignored && !show_ignored {
            continue;
        }
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        entries.push(FileEntry {
            path: format!("{prefix}{name}"),
            name,
            is_dir,
            ignored,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_one_level_with_git_rules_and_exclusions() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join(".gitignore"), "bin/\n*.log\n").unwrap();
        for folder in ["src", "bin", ".git", "node_modules"] {
            std::fs::create_dir(root.join(folder)).unwrap();
        }
        std::fs::write(root.join("src/Program.cs"), "").unwrap();
        std::fs::write(root.join("b.txt"), "").unwrap();
        std::fs::write(root.join("A.md"), "").unwrap();
        std::fs::write(root.join("trace.log"), "").unwrap();

        let names =
            |entries: Vec<FileEntry>| entries.into_iter().map(|e| e.name).collect::<Vec<_>>();
        let exclusions = vec!["node_modules".to_owned()];
        assert_eq!(
            names(list_dir(root, "", &exclusions, false).unwrap()),
            ["src", ".gitignore", "A.md", "b.txt"]
        );
        let all = list_dir(root, "", &exclusions, true).unwrap();
        assert!(all.iter().any(|e| e.name == "bin" && e.ignored && e.is_dir));
        assert!(all.iter().any(|e| e.name == "trace.log" && e.ignored));

        let src = list_dir(root, "src", &[], false).unwrap();
        assert_eq!(src[0].path, "src/Program.cs");
    }
}
