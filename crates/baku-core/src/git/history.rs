//! History of a file (the commits that changed it, renames followed) and its text at a commit,
//! for the file history view and the comparison of two revisions.
//!
//! From Gitsune 261099d (`crates/gitsune-core/src/blame.rs`: `file_history`, `entry_in`,
//! `renamed_from`; `explorer.rs`: `file_at`); differences: English, Baku's errors, a plain walk
//! of HEAD by date (no ordered cache), one page with a limit (no `from`), the path given
//! relative to the workspace root, commits summarised as the blame's.

use std::collections::HashMap;
use std::path::Path;

use git2::{DiffFindOptions, Oid, Repository, Sort};
use serde::Serialize;

use super::blame::{BlameCommit, MAX_BYTES};
use super::{git_error, with_repo, Repo};
use crate::{Error, ErrorCode};

/// Commits looked at, at most, for one history (a file untouched for long in a huge repository).
const MAX_SCAN: usize = 20_000;

/// How a commit changed the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FileChange {
    Added,
    Modified,
    Renamed,
    Deleted,
}

/// A commit that changed the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCommit {
    pub commit: BlameCommit,
    /// Path of the file in that commit, in the repository (`/` separators).
    pub path: String,
    /// Path before that commit when it renamed the file.
    pub old_path: Option<String>,
    pub change: FileChange,
    /// First parent (`None`: the first commit).
    pub parent: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHistory {
    /// Newest first.
    pub commits: Vec<FileCommit>,
    /// The limit was reached, or the walk stopped before the first commit.
    pub truncated: bool,
}

/// Commits of HEAD's history that changed the document `path` (relative to the workspace
/// root), newest first, `limit` at most. A merge counts only when it differs from all its
/// parents (as `git log`); a rename is followed (the older commits are those of the old path).
pub fn file_history(root: &Path, path: &str, limit: usize) -> Result<FileHistory, Error> {
    Ok(with_repo(root, |repo| history_of(repo, path, limit))?.unwrap_or_default())
}

fn history_of(repo: &Repo, path: &str, limit: usize) -> Result<FileHistory, Error> {
    let r = &repo.repo;
    let mut out = FileHistory::default();
    let Some(head) = r.head().ok().and_then(|h| h.target()) else {
        return Ok(out);
    };
    let mut walk = r.revwalk().map_err(git_error)?;
    walk.set_sorting(Sort::TIME | Sort::TOPOLOGICAL)
        .map_err(git_error)?;
    walk.push(head).map_err(git_error)?;
    let mut cache = HashMap::new();
    let mut current = repo.repo_path(path);
    for (scanned, id) in walk.enumerate() {
        if scanned >= MAX_SCAN || out.commits.len() >= limit {
            out.truncated = true;
            break;
        }
        let Ok(id) = id else { continue };
        let Ok(commit) = r.find_commit(id) else {
            continue;
        };
        let mine = entry_in(r, &mut cache, id, &current);
        let parents: Vec<Option<Oid>> = commit
            .parent_ids()
            .map(|p| entry_in(r, &mut cache, p, &current))
            .collect();
        let touched = if parents.is_empty() {
            mine.is_some()
        } else {
            parents.iter().all(|p| *p != mine)
        };
        if !touched {
            continue;
        }
        let mut entry = FileCommit {
            commit: summary_of(&commit),
            path: current.clone(),
            old_path: None,
            change: match (parents.first().copied().flatten(), mine) {
                (None, Some(_)) => FileChange::Added,
                (Some(_), None) => FileChange::Deleted,
                _ => FileChange::Modified,
            },
            parent: commit.parent_id(0).ok().map(|p| p.to_string()),
        };
        if entry.change == FileChange::Added && parents.len() == 1 {
            if let Some(old) = renamed_from(r, &commit, &current) {
                entry.change = FileChange::Renamed;
                entry.old_path = Some(old.clone());
                current = old;
            }
        }
        // Added (not renamed): nothing older to find on this path.
        let added = entry.change == FileChange::Added;
        out.commits.push(entry);
        if added && parents.len() <= 1 {
            break;
        }
    }
    Ok(out)
}

/// Text of the file `repo_path` (in the repository) at a revision (`HEAD`, a commit id, `<id>^`
/// for its parent); `None` when the revision does not have it, or is the parent of the first
/// commit. A binary or too large file is refused (`invalid-data`, `too-large`).
pub fn file_at(root: &Path, revision: &str, repo_path: &str) -> Result<Option<String>, Error> {
    let found = with_repo(root, |repo| {
        let r = &repo.repo;
        let commit = match r.revparse_single(revision).and_then(|o| o.peel_to_commit()) {
            Ok(commit) => commit,
            // The parent of the first commit: no file before it.
            Err(_) if revision.ends_with('^') => return Ok(None),
            Err(_) => return Err(Error::new(ErrorCode::NotFound).subject(revision)),
        };
        let tree = commit.tree().map_err(git_error)?;
        let Ok(entry) = tree.get_path(Path::new(repo_path)) else {
            return Ok(None);
        };
        let blob = r.find_blob(entry.id()).map_err(git_error)?;
        if blob.size() > MAX_BYTES {
            return Err(Error::new(ErrorCode::TooLarge).subject(repo_path));
        }
        if blob.is_binary() {
            return Err(Error::new(ErrorCode::InvalidData).subject(repo_path));
        }
        Ok(Some(String::from_utf8_lossy(blob.content()).into_owned()))
    })?;
    Ok(found.flatten())
}

pub(crate) fn summary_of(commit: &git2::Commit<'_>) -> BlameCommit {
    let author = commit.author();
    BlameCommit {
        id: commit.id().to_string(),
        author: String::from_utf8_lossy(author.name_bytes()).into_owned(),
        email: String::from_utf8_lossy(author.email_bytes()).into_owned(),
        time: author.when().seconds(),
        summary: commit
            .summary_bytes()
            .map(|s| String::from_utf8_lossy(s).into_owned())
            .unwrap_or_default(),
    }
}

/// Blob of the path in a commit, kept so that each tree is read once.
fn entry_in(
    repo: &Repository,
    cache: &mut HashMap<(Oid, String), Option<Oid>>,
    commit: Oid,
    path: &str,
) -> Option<Oid> {
    if let Some(known) = cache.get(&(commit, path.to_owned())) {
        return *known;
    }
    let entry = repo
        .find_commit(commit)
        .and_then(|c| c.tree())
        .ok()
        .and_then(|tree| tree.get_path(Path::new(path)).ok().map(|e| e.id()));
    if cache.len() > 4096 {
        cache.clear();
    }
    cache.insert((commit, path.to_owned()), entry);
    entry
}

/// Old path of the file if `commit` renamed it (Git's rename detection).
fn renamed_from(repo: &Repository, commit: &git2::Commit<'_>, path: &str) -> Option<String> {
    let parent = commit.parent(0).ok()?;
    let mut diff = repo
        .diff_tree_to_tree(Some(&parent.tree().ok()?), Some(&commit.tree().ok()?), None)
        .ok()?;
    let mut find = DiffFindOptions::new();
    find.renames(true);
    diff.find_similar(Some(&mut find)).ok()?;
    diff.deltas()
        .find(|d| {
            d.status() == git2::Delta::Renamed
                && d.new_file().path().is_some_and(|p| p == Path::new(path))
        })
        .and_then(|d| d.old_file().path())
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    #[test]
    fn follows_the_changes_and_a_rename() {
        let (dir, repo) = repository();
        let root = dir.path();
        write(root, "README.md", "# Demo\nMore\n");
        commit_all(&repo, "Unrelated");
        write(root, "src/a.txt", "one\ntwo\nthree\nfour\n");
        let second = commit_all(&repo, "Add a line");
        std::fs::rename(root.join("src/a.txt"), root.join("src/b.txt")).unwrap();
        commit_all(&repo, "Rename a to b");

        let history = file_history(root, "src/b.txt", 50).unwrap();
        let summaries: Vec<_> = history
            .commits
            .iter()
            .map(|c| (c.commit.summary.as_str(), c.change, c.path.as_str()))
            .collect();
        assert_eq!(
            summaries,
            [
                ("Rename a to b", FileChange::Renamed, "src/b.txt"),
                ("Add a line", FileChange::Modified, "src/a.txt"),
                ("Initial commit", FileChange::Added, "src/a.txt"),
            ]
        );
        assert_eq!(history.commits[0].old_path.as_deref(), Some("src/a.txt"));
        assert!(!history.truncated);

        let limited = file_history(root, "src/b.txt", 1).unwrap();
        assert_eq!((limited.commits.len(), limited.truncated), (1, true));

        let text = file_at(root, &second.to_string(), "src/a.txt").unwrap();
        assert_eq!(text.as_deref(), Some("one\ntwo\nthree\nfour\n"));
        assert_eq!(
            file_at(root, &second.to_string(), "src/b.txt").unwrap(),
            None
        );
        let first = history.commits[2].commit.id.clone();
        assert_eq!(
            file_at(root, &format!("{first}^"), "src/a.txt").unwrap(),
            None
        );
        assert_eq!(
            file_at(root, "HEAD", "src/b.txt").unwrap().as_deref(),
            Some("one\ntwo\nthree\nfour\n")
        );
        assert!(file_at(root, "nope", "src/b.txt").is_err());
    }

    #[test]
    fn nothing_outside_a_repository() {
        let none = tempfile::tempdir().unwrap();
        assert_eq!(
            file_history(none.path(), "a.txt", 10).unwrap(),
            FileHistory::default()
        );
    }
}
