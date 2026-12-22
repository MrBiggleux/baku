//! Lines changed on the current branch (diff coverage, issue #77): the working tree (commits of
//! the branch and uncommitted changes, new files included) against the merge base of HEAD and
//! the base branch, added and modified lines only, by file relative to the workspace root.
//!
//! The base branch is the remote's default branch (`origin/HEAD`), else `origin/main`,
//! `origin/master`, `main`, `master`; on the base branch itself, its upstream, so that the
//! commits not pushed yet count. With no base at all, HEAD (uncommitted changes only).

use std::collections::BTreeMap;
use std::path::Path;

use bestiaire_coverage::ChangedLines;
use git2::{DiffOptions, Oid, Repository};
use serde::Serialize;

use super::{git_error, with_repo, Repo};
use crate::Error;

/// Lines changed on the branch.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchChanges {
    /// What the branch is compared with (`origin/main`, `HEAD`).
    pub base: String,
    /// Added or modified lines by file (relative to the workspace root, `/` separators).
    pub files: Vec<ChangedLines>,
}

/// Files of one diff at most (a vendored folder must not stall the panel).
const MAX_FILES: usize = 5_000;

fn resolve(r: &Repository, name: &str) -> Option<Oid> {
    r.revparse_single(name)
        .ok()?
        .peel_to_commit()
        .ok()
        .map(|c| c.id())
}

/// The base branch and its merge base with HEAD.
fn base_of(r: &Repository) -> Option<(String, Oid)> {
    let head = r.head().ok()?;
    let head_id = head.target()?;
    let branch = head.shorthand().ok().map(str::to_owned);
    let default = r
        .find_reference("refs/remotes/origin/HEAD")
        .ok()
        .and_then(|reference| {
            reference
                .symbolic_target()
                .ok()
                .flatten()
                .map(str::to_owned)
        })
        .and_then(|target| target.strip_prefix("refs/remotes/").map(str::to_owned));
    let mut candidates: Vec<String> = default.into_iter().collect();
    candidates.extend(["origin/main", "origin/master", "main", "master"].map(str::to_owned));
    for candidate in candidates {
        // On the base branch itself: compared with its upstream (`origin/…`) only.
        if branch.as_deref() == Some(candidate.as_str()) {
            continue;
        }
        let Some(id) = resolve(r, &candidate) else {
            continue;
        };
        if let Ok(base) = r.merge_base(head_id, id) {
            return Some((candidate, base));
        }
    }
    None
}

fn changes(repo: &Repo) -> Result<BranchChanges, Error> {
    let r = &repo.repo;
    // No commit yet: every file is new (no tree to compare with).
    let (base, commit) = match base_of(r) {
        Some((name, id)) => (name, Some(id)),
        None => ("HEAD".to_owned(), r.head().ok().and_then(|h| h.target())),
    };
    let tree = match commit {
        Some(id) => Some(
            r.find_commit(id)
                .map_err(git_error)?
                .tree()
                .map_err(git_error)?,
        ),
        None => None,
    };
    let mut options = DiffOptions::new();
    options
        .context_lines(0)
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .show_untracked_content(true);
    if !repo.prefix.is_empty() {
        options
            .pathspec(format!("{}/", repo.prefix))
            .map_err(git_error)?;
    }
    let diff = r
        .diff_tree_to_workdir_with_index(tree.as_ref(), Some(&mut options))
        .map_err(git_error)?;
    let mut files: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    diff.foreach(
        &mut |_, _| true,
        None,
        None,
        Some(&mut |delta, _, line| {
            if line.origin() != '+' {
                return true;
            }
            let Some(path) = delta
                .new_file()
                .path()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
            else {
                return true;
            };
            let Some(relative) = repo.root_path(&path) else {
                return true;
            };
            if files.len() >= MAX_FILES && !files.contains_key(relative) {
                return true;
            }
            if let Some(number) = line.new_lineno() {
                files.entry(relative.to_owned()).or_default().push(number);
            }
            true
        }),
    )
    .map_err(git_error)?;
    Ok(BranchChanges {
        base,
        files: files
            .into_iter()
            .map(|(path, lines)| ChangedLines { path, lines })
            .collect(),
    })
}

/// Lines changed on the branch of the repository of `root`; `None` outside a repository.
pub fn branch_changes(root: &Path) -> Result<Option<BranchChanges>, Error> {
    with_repo(root, changes)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    #[test]
    fn lines_of_the_branch_and_of_the_working_tree() {
        let (dir, repo) = repository();
        let root = dir.path();
        // `main` is the base; a branch adds a line, then an uncommitted change and a new file.
        let main = repo.head().unwrap().peel_to_commit().unwrap();
        repo.branch("main", &main, true).unwrap();
        repo.branch("feature", &main, false).unwrap();
        repo.set_head("refs/heads/feature").unwrap();
        write(root, "src/a.txt", "one\ntwo\nTWO and a half\nthree\n");
        commit_all(&repo, "Feature");
        write(root, "src/a.txt", "one!\ntwo\nTWO and a half\nthree\n");
        write(root, "src/new.txt", "x\ny\n");
        let changes = branch_changes(root).unwrap().unwrap();
        assert_eq!(changes.base, "main");
        assert_eq!(
            changes.files,
            vec![
                ChangedLines {
                    path: "src/a.txt".into(),
                    lines: vec![1, 3]
                },
                ChangedLines {
                    path: "src/new.txt".into(),
                    lines: vec![1, 2]
                },
            ]
        );
        // Outside a repository: nothing.
        let outside = tempfile::tempdir().unwrap();
        assert_eq!(branch_changes(outside.path()).unwrap(), None);
    }

    #[test]
    fn on_the_base_branch_only_the_working_tree() {
        let (dir, _repo) = repository();
        let root = dir.path();
        write(root, "README.md", "# Demo\nmore\n");
        let changes = branch_changes(root).unwrap().unwrap();
        assert_eq!(changes.base, "HEAD");
        assert_eq!(
            changes.files,
            vec![ChangedLines {
                path: "README.md".into(),
                lines: vec![2]
            }]
        );
    }
}
