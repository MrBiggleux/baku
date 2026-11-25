//! Fast up-to-date check before a start (as Visual Studio's): the inputs of a project and of
//! the projects it references, summed up as a stamp (the size and modification time of every
//! file of their folders, `bin/`, `obj/` and the folders of other tools left out, plus the
//! imported files such as `Directory.Build.props`, `global.json` and `NuGet.config`). The UI
//! keeps the stamp of the last successful build; the same stamp and an existing output mean
//! that `dotnet build` would have nothing to do, so it is not started (a few seconds saved, and
//! no build failing on the files of a program that runs).

use std::collections::BTreeSet;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

/// Folders that are not inputs of a build: its outputs, version control, editors, Node.js.
const SKIPPED: &[&str] = &[
    "bin",
    "obj",
    ".git",
    ".vs",
    ".vscode",
    ".idea",
    ".baku",
    "node_modules",
    "TestResults",
    ".angular",
];

/// Files of the folders above a project that change how it builds.
const ANCESTOR_FILES: &[&str] = &[
    "global.json",
    "nuget.config",
    "NuGet.Config",
    "NuGet.config",
    "Directory.Build.props",
    "Directory.Build.targets",
    "Directory.Packages.props",
];

/// Most files read (a project folder holding a whole front-end with its dependencies outside
/// `node_modules` stops there: no stamp, the build runs).
const MAX_FILES: usize = 50_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildStamp {
    /// Sum of the inputs; `None` when they could not all be read (the build runs).
    pub hash: Option<String>,
    /// Every output exists (a cleaned project builds).
    pub outputs_exist: bool,
    /// Files read.
    pub files: usize,
}

fn add_file(hasher: &mut DefaultHasher, path: &Path) {
    path.hash(hasher);
    match std::fs::metadata(path) {
        Ok(meta) => {
            meta.len().hash(hasher);
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            modified.hash(hasher);
        }
        // Absent: its absence is part of the stamp (created later, it changes it).
        Err(_) => 0u8.hash(hasher),
    }
}

/// Files of a folder, sorted, the skipped folders left out; `None` past `MAX_FILES`.
fn walk(dir: &Path, out: &mut Vec<PathBuf>) -> Option<()> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            let name = entry.file_name();
            if SKIPPED.iter().any(|s| name.eq_ignore_ascii_case(s)) {
                continue;
            }
            walk(&path, out)?;
        } else {
            out.push(path);
            if out.len() > MAX_FILES {
                return None;
            }
        }
    }
    Some(())
}

/// The stamp of projects (absolute paths of their project files) with extra input files (their
/// imports), and whether `outputs` exist.
pub fn build_stamp(projects: &[PathBuf], files: &[PathBuf], outputs: &[PathBuf]) -> BuildStamp {
    let outputs_exist = !outputs.is_empty() && outputs.iter().all(|o| o.is_file());
    let mut folders = BTreeSet::new();
    let mut extra: BTreeSet<PathBuf> = files.iter().cloned().collect();
    for project in projects {
        let Some(folder) = project.parent() else {
            continue;
        };
        folders.insert(folder.to_path_buf());
        for ancestor in folder.ancestors().skip(1) {
            for name in ANCESTOR_FILES {
                extra.insert(ancestor.join(name));
            }
        }
    }
    let mut hasher = DefaultHasher::new();
    let mut count = 0;
    for folder in &folders {
        let mut list = Vec::new();
        if walk(folder, &mut list).is_none() {
            return BuildStamp {
                hash: None,
                outputs_exist,
                files: count,
            };
        }
        count += list.len();
        for file in &list {
            add_file(&mut hasher, file);
        }
    }
    for file in &extra {
        // A file of a project folder is already in.
        if !folders.iter().any(|f| file.starts_with(f)) {
            add_file(&mut hasher, file);
        }
    }
    BuildStamp {
        hash: Some(format!("{:016x}", hasher.finish())),
        outputs_exist,
        files: count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_with_the_inputs_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let app = root.join("App");
        let lib = root.join("Lib");
        for d in [&app, &lib, &app.join("bin"), &app.join("obj")] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(app.join("App.csproj"), "<Project />").unwrap();
        std::fs::write(app.join("Program.cs"), "class P {}").unwrap();
        std::fs::write(lib.join("Lib.csproj"), "<Project />").unwrap();
        let output = app.join("bin/App.dll");
        std::fs::write(&output, "dll").unwrap();
        let projects = [app.join("App.csproj"), lib.join("Lib.csproj")];
        let stamp = || build_stamp(&projects, &[], std::slice::from_ref(&output));
        let first = stamp();
        assert!(first.hash.is_some());
        assert!(first.outputs_exist);
        assert_eq!(first.files, 3);
        // Outputs and intermediate files are not inputs.
        std::fs::write(app.join("obj/project.assets.json"), "{}").unwrap();
        std::fs::write(app.join("bin/App.pdb"), "pdb").unwrap();
        assert_eq!(stamp().hash, first.hash);
        // A source of a referenced project is.
        std::fs::write(lib.join("Util.cs"), "class U {}").unwrap();
        let second = stamp();
        assert_ne!(second.hash, first.hash);
        // So is a `Directory.Build.props` above the projects.
        std::fs::write(root.join("Directory.Build.props"), "<Project />").unwrap();
        assert_ne!(stamp().hash, second.hash);
        // A missing output says so.
        std::fs::remove_file(&output).unwrap();
        assert!(!stamp().outputs_exist);
    }
}
