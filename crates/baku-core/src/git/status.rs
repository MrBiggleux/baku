//! Status of the files of a workspace (explorer decorations): the whole root once, then only the
//! paths of each batch of the file watcher (`paths`), so that a change costs a few `stat`s
//! rather than a walk of the working tree.
//!
//! From Gitsune 38b947e (`crates/gitsune-core/src/diff.rs`: `status_options`, `collect_entries`,
//! `PARALLEL_FROM`); differences: English, one state per path (the explorer does not separate
//! the index from the working tree), untracked folders never expanded (the explorer marks their
//! content), the workspace root as pathspec when it is a sub-folder of the repository, the
//! paths of a batch as literal pathspecs, a cap on the entries returned.

use std::collections::HashMap;
use std::path::Path;

use git2::{Repository, Status, StatusOptions};
use serde::Serialize;

use super::{git_error, with_repo, Repo};
use crate::Error;

/// Beyond this many tracked files, the whole status is read in parallel, by groups of
/// top-level folders (each thread walks only its own).
pub const PARALLEL_FROM: usize = 20_000;
/// Entries returned at most: beyond, the explorer shows what it got and says it is partial.
pub const MAX_ENTRIES: usize = 50_000;

/// State of a path, as the explorer shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FileState {
    Modified,
    Added,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

/// A changed path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEntry {
    /// Relative to the workspace root, `/` separators.
    pub path: String,
    pub state: FileState,
    /// An untracked folder, not expanded: everything in it is untracked.
    pub directory: bool,
}

/// Status of a workspace, or of some of its paths.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub entries: Vec<StatusEntry>,
    /// More than `MAX_ENTRIES` changed paths: the list is partial.
    pub truncated: bool,
}

fn options() -> StatusOptions {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(false)
        .renames_head_to_index(true)
        .exclude_submodules(false);
    opts
}

/// State of a libgit2 status (the most telling one when the index and the working tree
/// differ: a conflict, then a deletion, an addition…).
pub fn state_of(status: Status) -> Option<FileState> {
    if status.is_conflicted() {
        return Some(FileState::Conflicted);
    }
    if status.intersects(Status::WT_DELETED | Status::INDEX_DELETED) {
        return Some(FileState::Deleted);
    }
    if status.contains(Status::INDEX_RENAMED) || status.contains(Status::WT_RENAMED) {
        return Some(FileState::Renamed);
    }
    if status.contains(Status::INDEX_NEW) {
        return Some(FileState::Added);
    }
    if status.contains(Status::WT_NEW) {
        return Some(FileState::Untracked);
    }
    if status.intersects(
        Status::WT_MODIFIED
            | Status::INDEX_MODIFIED
            | Status::WT_TYPECHANGE
            | Status::INDEX_TYPECHANGE,
    ) {
        return Some(FileState::Modified);
    }
    None
}

/// Entries of a libgit2 status list (repository paths).
fn entries_of(statuses: &git2::Statuses<'_>, out: &mut Vec<(String, Status)>) {
    for entry in statuses.iter() {
        // A rename lists the new path.
        let path = entry
            .head_to_index()
            .and_then(|d| {
                d.new_file()
                    .path()
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
            })
            .unwrap_or_else(|| String::from_utf8_lossy(entry.path_bytes()).into_owned());
        out.push((path, entry.status()));
    }
}

/// Whole status of the repository, in parallel on large ones (from Gitsune's `collect_entries`).
fn collect_all(repo: &Repo) -> Result<Vec<(String, Status)>, Error> {
    let r = &repo.repo;
    let mut out = Vec::new();
    let threads = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, 8);
    let index = r.index().map_err(git_error)?;
    if !repo.prefix.is_empty() || index.len() < PARALLEL_FROM || threads < 2 {
        let mut opts = options();
        if !repo.prefix.is_empty() {
            // A sub-folder of the repository: libgit2 only walks it.
            opts.disable_pathspec_match(true)
                .pathspec(&repo.prefix)
                .map_err(git_error)?;
        }
        entries_of(&r.statuses(Some(&mut opts)).map_err(git_error)?, &mut out);
        return Ok(out);
    }
    // Top-level names: those of the index (tracked files, even deleted) and of the folder
    // (untracked), weighed by their number of tracked files.
    let mut weights: HashMap<String, usize> = HashMap::new();
    for entry in index.iter() {
        let path = String::from_utf8_lossy(&entry.path).into_owned();
        let top = path.split('/').next().unwrap_or_default().to_owned();
        *weights.entry(top).or_default() += 1;
    }
    if let Ok(read) = std::fs::read_dir(&repo.workdir) {
        for item in read.flatten() {
            let name = item.file_name().to_string_lossy().into_owned();
            if name != ".git" {
                weights.entry(name).or_insert(1);
            }
        }
    }
    drop(index);
    // Greedy split: the heaviest first, in the least loaded group.
    let mut names: Vec<(String, usize)> = weights.into_iter().collect();
    names.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let mut groups: Vec<(usize, Vec<String>)> = vec![(0, Vec::new()); threads];
    for (name, weight) in names {
        if let Some(group) = groups.iter_mut().min_by_key(|g| g.0) {
            group.0 += weight;
            group.1.push(name);
        }
    }
    let dir = repo.workdir.clone();
    let parts: Vec<Result<Vec<(String, Status)>, Error>> = std::thread::scope(|scope| {
        let handles: Vec<_> = groups
            .into_iter()
            .filter(|g| !g.1.is_empty())
            .map(|(_, names)| {
                let dir = dir.clone();
                scope.spawn(move || -> Result<Vec<(String, Status)>, Error> {
                    let repo = Repository::open(&dir).map_err(git_error)?;
                    let mut opts = options();
                    // Literal paths: libgit2 only goes down these folders.
                    opts.disable_pathspec_match(true);
                    for name in &names {
                        opts.pathspec(name).map_err(git_error)?;
                    }
                    let mut out = Vec::new();
                    entries_of(
                        &repo.statuses(Some(&mut opts)).map_err(git_error)?,
                        &mut out,
                    );
                    Ok(out)
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|h| {
                h.join().unwrap_or_else(|_| {
                    Err(Error::new(crate::ErrorCode::Internal).detail("git status thread"))
                })
            })
            .collect()
    });
    for part in parts {
        out.extend(part?);
    }
    Ok(out)
}

/// Status of the workspace at `root` (`paths`: only these paths relative to the root, each a
/// file or a folder, as a batch of the watcher names them). Empty outside a repository.
pub fn status(root: &Path, paths: Option<&[String]>) -> Result<GitStatus, Error> {
    Ok(with_repo(root, |repo| status_of(repo, paths))?.unwrap_or_default())
}

fn status_of(repo: &Repo, paths: Option<&[String]>) -> Result<GitStatus, Error> {
    let raw = match paths {
        None => collect_all(repo)?,
        Some([]) => Vec::new(),
        Some(paths) => {
            let mut opts = options();
            opts.disable_pathspec_match(true);
            for path in paths {
                opts.pathspec(repo.repo_path(path)).map_err(git_error)?;
            }
            let mut out = Vec::new();
            entries_of(
                &repo.repo.statuses(Some(&mut opts)).map_err(git_error)?,
                &mut out,
            );
            out
        }
    };
    let mut status = GitStatus::default();
    for (path, flags) in raw {
        let Some(state) = state_of(flags) else {
            continue;
        };
        if status.entries.len() >= MAX_ENTRIES {
            status.truncated = true;
            break;
        }
        let directory = path.ends_with('/');
        let Some(relative) = repo.root_path(path.trim_end_matches('/')) else {
            continue;
        };
        if relative.is_empty() {
            continue;
        }
        status.entries.push(StatusEntry {
            path: relative.to_owned(),
            state,
            directory,
        });
    }
    status.entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    fn states(status: &GitStatus) -> Vec<(String, FileState, bool)> {
        status
            .entries
            .iter()
            .map(|e| (e.path.clone(), e.state, e.directory))
            .collect()
    }

    #[test]
    fn modified_added_untracked_deleted() {
        let (dir, repo) = repository();
        let root = dir.path();
        write(root, "src/a.txt", "one\nTWO\nthree\n");
        write(root, "new/deep/x.txt", "x\n");
        write(root, "added.txt", "a\n");
        std::fs::remove_file(root.join("README.md")).unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("added.txt")).unwrap();
        index.write().unwrap();

        let all = status(root, None).unwrap();
        assert_eq!(
            states(&all),
            vec![
                ("README.md".into(), FileState::Deleted, false),
                ("added.txt".into(), FileState::Added, false),
                ("new".into(), FileState::Untracked, true),
                ("src/a.txt".into(), FileState::Modified, false),
            ]
        );
        assert!(!all.truncated);

        // Only the paths of a batch.
        let some = status(root, Some(&["src/a.txt".into(), "src/missing.txt".into()])).unwrap();
        assert_eq!(
            states(&some),
            vec![("src/a.txt".into(), FileState::Modified, false)]
        );
        assert!(status(root, Some(&[])).unwrap().entries.is_empty());

        // A sub-folder workspace: its own paths only, relative to it.
        let sub = status(&root.join("src"), None).unwrap();
        assert_eq!(
            states(&sub),
            vec![("a.txt".into(), FileState::Modified, false)]
        );
        let sub = status(&root.join("src"), Some(&["a.txt".into()])).unwrap();
        assert_eq!(
            states(&sub),
            vec![("a.txt".into(), FileState::Modified, false)]
        );
    }

    #[test]
    fn ignored_files_are_not_listed_and_outside_a_repository_is_empty() {
        let (dir, _repo) = repository();
        write(dir.path(), ".gitignore", "build/\n");
        write(dir.path(), "build/out.dll", "x");
        let all = status(dir.path(), None).unwrap();
        assert_eq!(
            states(&all),
            vec![(".gitignore".into(), FileState::Untracked, false)]
        );
        let none = tempfile::tempdir().unwrap();
        assert_eq!(status(none.path(), None).unwrap(), GitStatus::default());
    }

    #[test]
    fn a_conflict_wins() {
        assert_eq!(
            state_of(Status::CONFLICTED | Status::WT_MODIFIED),
            Some(FileState::Conflicted)
        );
        assert_eq!(
            state_of(Status::INDEX_NEW | Status::WT_MODIFIED),
            Some(FileState::Added)
        );
        assert_eq!(state_of(Status::CURRENT), None);
        assert_eq!(state_of(Status::IGNORED), None);
    }
}
