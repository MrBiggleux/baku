//! "Add existing" of the explorer: files and folders from anywhere on the disk copied into a
//! folder of the workspace (`import`), and what a folder holds for the solution, its projects
//! and its loose files (`scan`). The solution itself is written by the .NET workspace host.

use std::path::{Path, PathBuf};

use ignore::WalkBuilder;
use serde::Serialize;

use crate::error::{Error, ErrorCode};
use crate::files::{existing, free_name, plain_path, relative_of};
use crate::watch::WATCH_EXCLUSIONS;

/// Loose files listed at most by `scan`: a solution folder is not made for thousands of them.
pub const MAX_FILES: usize = 2_000;

/// One entry added to a folder of the workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    /// New path, relative to the root (its own when it already was in the folder).
    pub path: String,
    pub is_dir: bool,
    /// Every file added, relative to the root (a classic .NET project lists each of them).
    pub files: Vec<String>,
}

/// What `scan` finds in a folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderScan {
    pub name: String,
    /// The folder relative to the root (`''`: the root itself), absolute when it is elsewhere;
    /// `/` separators.
    pub base: String,
    /// Project files, relative to the folder.
    pub projects: Vec<String>,
    /// Files outside the folders of these projects, relative to the folder.
    pub files: Vec<String>,
    /// More than `MAX_FILES` loose files: the list is cut.
    pub truncated: bool,
}

/// A project file a solution can hold (as the "Existing project" window).
pub fn is_project(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [
        ".csproj", ".fsproj", ".vbproj", ".esproj", ".sqlproj", ".proj",
    ]
    .iter()
    .any(|extension| lower.ends_with(extension))
}

fn holds_project(dir: &Path) -> bool {
    std::fs::read_dir(dir).is_ok_and(|entries| {
        entries
            .flatten()
            .any(|e| is_project(&e.file_name().to_string_lossy()))
    })
}

/// Left out of a copied folder: repositories, IDE state and packages, and the outputs of a
/// project (`bin`, `obj` next to a project file only: elsewhere they are ordinary folders).
fn left_out(name: &str, in_project: bool) -> bool {
    match name {
        "bin" | "obj" => in_project,
        _ => WATCH_EXCLUSIONS.contains(&name),
    }
}

/// Copies a file or a folder; links to files are followed, links to folders left out (they may
/// lead anywhere, or back to the folder).
fn copy(source: &Path, target: &Path, files: &mut Vec<PathBuf>) -> std::io::Result<()> {
    if !source.is_dir() {
        std::fs::copy(source, target)?;
        files.push(target.to_owned());
        return Ok(());
    }
    // Listed before the target exists.
    let entries = std::fs::read_dir(source)?.collect::<Result<Vec<_>, _>>()?;
    let in_project = holds_project(source);
    std::fs::create_dir(target)?;
    for entry in entries {
        let name = entry.file_name();
        let path = entry.path();
        let is_dir = path.is_dir();
        if is_dir
            && (entry.file_type()?.is_symlink() || left_out(&name.to_string_lossy(), in_project))
        {
            continue;
        }
        // A broken link: nothing to copy.
        if !path.exists() {
            continue;
        }
        copy(&path, &target.join(name), files)?;
    }
    Ok(())
}

/// Copies files and folders given by absolute paths into the folder `dir` of the workspace
/// (`''`: the root). A name already taken gets a free one (`Order (2).cs`); an entry already in
/// the folder stays as it is. Answers one result per source, in order.
pub fn import(root: &Path, sources: &[String], dir: &str) -> Result<Vec<Imported>, Error> {
    let target_dir = existing(root, dir)?;
    if !target_dir.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(dir));
    }
    // Everything is checked before the first copy.
    let resolved = sources
        .iter()
        .map(|source| {
            let path = Path::new(source);
            if !path.is_absolute() {
                return Err(Error::new(ErrorCode::InvalidData).subject(source.as_str()));
            }
            let full = path
                .canonicalize()
                .map_err(|e| Error::from(e).subject(source.as_str()))?;
            if full.is_dir() && target_dir.starts_with(&full) {
                return Err(Error::new(ErrorCode::IntoItself).subject(source.as_str()));
            }
            Ok(full)
        })
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(sources.len());
    for (full, source) in resolved.iter().zip(sources) {
        let is_dir = full.is_dir();
        if full.parent() == Some(target_dir.as_path()) {
            let mut files = Vec::new();
            if is_dir {
                collect(full, &mut files);
            } else {
                files.push(full.clone());
            }
            out.push(imported(root, full, is_dir, &files));
            continue;
        }
        let name = full
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .ok_or_else(|| Error::new(ErrorCode::InvalidData).subject(source.as_str()))?;
        let target = target_dir.join(free_name(&target_dir, &name, is_dir));
        let mut files = Vec::new();
        copy(full, &target, &mut files).map_err(|e| Error::from(e).subject(source.as_str()))?;
        out.push(imported(root, &target, is_dir, &files));
    }
    Ok(out)
}

fn imported(root: &Path, path: &Path, is_dir: bool, files: &[PathBuf]) -> Imported {
    Imported {
        path: relative_of(root, path),
        is_dir,
        files: files.iter().map(|f| relative_of(root, f)).collect(),
    }
}

/// Files of a folder already in the workspace, with the same exclusions as a copy.
fn collect(dir: &Path, files: &mut Vec<PathBuf>) {
    let in_project = holds_project(dir);
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_file() {
            files.push(entry.path());
        } else if kind.is_dir() && !left_out(&entry.file_name().to_string_lossy(), in_project) {
            collect(&entry.path(), files);
        }
    }
}

/// Projects and loose files of a folder (relative to the root, or absolute), without what Git
/// ignores nor the folders never watched (`bin`, `obj`, `node_modules`…).
pub fn scan(root: &Path, folder: &str) -> Result<FolderScan, Error> {
    let canonical = |path: &Path| {
        path.canonicalize()
            .map_err(|e| Error::from(e).subject(path.display().to_string()))
    };
    let root = canonical(root)?;
    let full = canonical(&root.join(folder))?;
    if !full.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(folder));
    }
    let base = if full.starts_with(&root) {
        relative_of(&root, &full)
    } else {
        plain_path(full.clone())
            .to_string_lossy()
            .replace('\\', "/")
    };
    let mut projects = Vec::new();
    let mut others = Vec::new();
    let walker = WalkBuilder::new(&full)
        .hidden(false)
        .require_git(false)
        .filter_entry(|e| {
            e.depth() == 0
                || !e
                    .file_name()
                    .to_str()
                    .is_some_and(|name| WATCH_EXCLUSIONS.contains(&name))
        })
        .build();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let path = relative_of(&full, entry.path());
        let name = entry.file_name().to_string_lossy();
        if is_project(&name) {
            projects.push(path);
        } else if !is_state(&name) {
            others.push(path);
        }
    }
    let folders: Vec<String> = projects
        .iter()
        .map(|p| {
            p.rsplit_once('/')
                .map_or(String::new(), |(dir, _)| format!("{dir}/"))
        })
        .collect();
    let mut files: Vec<String> = others
        .into_iter()
        .filter(|file| !folders.iter().any(|dir| file.starts_with(dir.as_str())))
        .collect();
    projects.sort();
    files.sort();
    let truncated = files.len() > MAX_FILES;
    files.truncate(MAX_FILES);
    Ok(FolderScan {
        name: full
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        base,
        projects,
        files,
        truncated,
    })
}

/// Solutions and the per-user files of the IDEs: never solution items.
fn is_state(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".sln", ".slnx", ".user", ".suo", ".ds_store"]
        .iter()
        .any(|suffix| lower.ends_with(suffix))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str) -> String {
        let full = root.join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(&full, path).unwrap();
        full.to_string_lossy().into_owned()
    }

    #[test]
    fn imports_files_and_folders_from_elsewhere() {
        let workspace = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let (root, other) = (workspace.path(), elsewhere.path());
        let here = write(root, "src/App/logo.png");
        let logo = write(other, "logo.png");
        write(other, "Lib/Lib.csproj");
        write(other, "Lib/Deep/A.cs");
        write(other, "Lib/bin/Lib.dll");
        write(other, "Lib/.git/HEAD");
        write(other, "Lib/tools/bin/run.sh");
        let lib = other.join("Lib").to_string_lossy().into_owned();

        let done = import(root, &[logo.clone(), lib, here], "src/App").unwrap();
        // A name taken gets a free one, the workspace's own file stays.
        assert_eq!(done[0].path, "src/App/logo (2).png");
        assert_eq!(done[0].files, ["src/App/logo (2).png"]);
        assert!(done[1].is_dir);
        let mut files = done[1].files.clone();
        files.sort();
        // `bin` is left out next to a project only.
        assert_eq!(
            files,
            [
                "src/App/Lib/Deep/A.cs",
                "src/App/Lib/Lib.csproj",
                "src/App/Lib/tools/bin/run.sh"
            ]
        );
        assert!(!root.join("src/App/Lib/.git").exists());
        assert_eq!(done[2].path, "src/App/logo.png");
        assert_eq!(std::fs::read_dir(root.join("src/App")).unwrap().count(), 3);
        // The sources are copied, not moved.
        assert!(Path::new(&logo).exists());
    }

    #[test]
    fn refuses_a_wrong_source_before_copying_anything() {
        let workspace = tempfile::tempdir().unwrap();
        let root = workspace.path();
        let file = write(root, "a.txt");
        std::fs::create_dir(root.join("in")).unwrap();
        let itself = root.to_string_lossy().into_owned();
        let code = |sources: &[String]| import(root, sources, "in").unwrap_err().code;
        assert_eq!(code(&[file.clone(), itself]), ErrorCode::IntoItself);
        let missing = root.join("none").to_string_lossy().into_owned();
        assert_eq!(code(&[file.clone(), missing]), ErrorCode::NotFound);
        assert_eq!(code(&[file, "a.txt".to_owned()]), ErrorCode::InvalidData);
        assert_eq!(std::fs::read_dir(root.join("in")).unwrap().count(), 0);
        assert!(import(root, &[], "../").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_a_link_to_a_folder() {
        let workspace = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        write(elsewhere.path(), "docs/a.md");
        std::os::unix::fs::symlink(elsewhere.path(), elsewhere.path().join("docs/loop")).unwrap();
        let docs = elsewhere.path().join("docs").to_string_lossy().into_owned();
        let done = import(workspace.path(), &[docs], "").unwrap();
        assert_eq!(done[0].files, ["docs/a.md"]);
    }

    #[test]
    fn scans_the_projects_and_loose_files_of_a_folder() {
        let workspace = tempfile::tempdir().unwrap();
        let root = workspace.path();
        for path in [
            "tools/A/A.csproj",
            "tools/A/Program.cs",
            "tools/A/obj/project.assets.json",
            "tools/group/B/B.fsproj",
            "tools/readme.md",
            "tools/scripts/run.ps1",
            "tools/Tools.sln",
            "tools/out.log",
        ] {
            write(root, path);
        }
        std::fs::write(root.join(".gitignore"), "*.log\n").unwrap();
        let found = scan(root, "tools").unwrap();
        assert_eq!(
            (found.name.as_str(), found.base.as_str()),
            ("tools", "tools")
        );
        assert_eq!(found.projects, ["A/A.csproj", "group/B/B.fsproj"]);
        assert_eq!(found.files, ["readme.md", "scripts/run.ps1"]);
        assert!(!found.truncated);

        // A folder of a project itself: no loose file.
        let one = scan(root, &root.join("tools/A").to_string_lossy()).unwrap();
        assert_eq!((one.base.as_str(), one.projects.len()), ("tools/A", 1));
        assert!(one.files.is_empty());
        // Elsewhere on the disk: absolute.
        let elsewhere = tempfile::tempdir().unwrap();
        write(elsewhere.path(), "x.txt");
        let other = scan(root, &elsewhere.path().to_string_lossy()).unwrap();
        assert!(Path::new(&other.base).is_absolute());
        assert_eq!(scan(root, "none").unwrap_err().code, ErrorCode::NotFound);
    }
}
