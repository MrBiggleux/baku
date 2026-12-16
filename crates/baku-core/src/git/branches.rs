//! Branches of a workspace's repository (the status bar's branch picker) and their checkout.
//! The checkout is safe: libgit2 refuses to overwrite a local change, and Baku then lists the
//! files in the way (`git-local-changes`) instead of forcing anything. Creating, merging,
//! deleting branches stays Gitsune's (ADR 0005).
//!
//! From Gitsune 261099d (`crates/gitsune-core/src/ops.rs`: `checkout_ref`, `checkout_branch`,
//! `checkout_strict`, `local_changes`); differences: English, Baku's errors, no hooks, no wait
//! for `index.lock`, no tag or commit (detached HEAD), the branches listed by last commit.

use std::cell::RefCell;
use std::path::Path;

use git2::{build::CheckoutBuilder, BranchType, CheckoutNotificationType, Repository};
use serde::Serialize;

use super::{git_error, with_repo};
use crate::{Error, ErrorCode};

/// A branch of the repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    /// Short name: `main`, `origin/main`.
    pub name: String,
    pub remote: bool,
    /// The checked-out branch.
    pub current: bool,
    /// Upstream of a local branch (`origin/main`).
    pub upstream: Option<String>,
    /// Time of its last commit, in seconds since the Unix epoch.
    pub time: i64,
    /// First line of its last commit's message.
    pub summary: String,
}

/// Branches of the repository of a root, local ones first, then the remote ones, each by last
/// commit (newest first); the remote `HEAD` left out. Empty outside a repository.
pub fn branches(root: &Path) -> Result<Vec<BranchInfo>, Error> {
    Ok(with_repo(root, |repo| list(&repo.repo))?.unwrap_or_default())
}

fn list(repo: &Repository) -> Result<Vec<BranchInfo>, Error> {
    let mut out = Vec::new();
    for item in repo.branches(None).map_err(git_error)? {
        let Ok((branch, kind)) = item else { continue };
        let Ok(Some(name)) = branch.name() else {
            continue;
        };
        if kind == BranchType::Remote && name.ends_with("/HEAD") {
            continue;
        }
        let commit = branch.get().peel_to_commit().ok();
        out.push(BranchInfo {
            name: name.to_owned(),
            remote: kind == BranchType::Remote,
            current: branch.is_head(),
            upstream: branch
                .upstream()
                .ok()
                .and_then(|u| u.name().ok().flatten().map(str::to_owned)),
            time: commit.as_ref().map_or(0, |c| c.time().seconds()),
            summary: commit
                .as_ref()
                .and_then(|c| {
                    c.summary_bytes()
                        .map(|b| String::from_utf8_lossy(b).into_owned())
                })
                .unwrap_or_default(),
        });
    }
    out.sort_by(|a, b| a.remote.cmp(&b.remote).then(b.time.cmp(&a.time)));
    Ok(out)
}

/// Checks out a branch: a local one, or a remote one (`origin/x`) through the local branch `x`
/// that follows it (created if needed). Refused with `git-local-changes` (the files in the way
/// as detail, one per line) when local changes would be overwritten.
pub fn checkout(root: &Path, name: &str) -> Result<(), Error> {
    with_repo(root, |repo| checkout_ref(&repo.repo, name))?
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(root.display().to_string()))
}

fn checkout_ref(repo: &Repository, name: &str) -> Result<(), Error> {
    if let Ok(branch) = repo.find_branch(name, BranchType::Local) {
        let refname = branch.get().name().unwrap_or_default().to_owned();
        return checkout_branch(repo, &refname);
    }
    let remote = repo
        .find_branch(name, BranchType::Remote)
        .map_err(|_| Error::new(ErrorCode::NotFound).subject(name))?;
    let local = name.split_once('/').map_or(name, |(_, rest)| rest);
    if repo.find_branch(local, BranchType::Local).is_err() {
        let commit = remote.get().peel_to_commit().map_err(git_error)?;
        let mut branch = repo.branch(local, &commit, false).map_err(git_error)?;
        branch.set_upstream(Some(name)).map_err(git_error)?;
    }
    checkout_branch(repo, &format!("refs/heads/{local}"))
}

fn checkout_branch(repo: &Repository, refname: &str) -> Result<(), Error> {
    let object = repo.revparse_single(refname).map_err(git_error)?;
    let conflicts = RefCell::new(Vec::<String>::new());
    let mut options = CheckoutBuilder::new();
    options.safe().notify_on(CheckoutNotificationType::CONFLICT);
    options.notify(|_, path, _, _, _| {
        if let Some(path) = path {
            conflicts
                .borrow_mut()
                .push(path.to_string_lossy().replace('\\', "/"));
        }
        true
    });
    let result = repo.checkout_tree(&object, Some(&mut options));
    drop(options);
    if let Err(error) = result {
        let files = conflicts.into_inner();
        if !files.is_empty() || error.code() == git2::ErrorCode::Conflict {
            return Err(Error::new(ErrorCode::GitLocalChanges)
                .subject(refname.trim_start_matches("refs/heads/"))
                .detail(files.join("\n")));
        }
        return Err(git_error(error));
    }
    repo.set_head(refname).map_err(git_error)
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;

    #[test]
    fn lists_and_checks_out_branches() {
        let (dir, repo) = repository();
        let root = dir.path();
        let head = repo.head().unwrap().peel_to_commit().unwrap();
        repo.branch("feature", &head, false).unwrap();
        checkout(root, "feature").unwrap();
        write(root, "src/a.txt", "one\nfeature\n");
        commit_all(&repo, "Feature work");

        let names: Vec<_> = branches(root)
            .unwrap()
            .into_iter()
            .map(|b| (b.name, b.current))
            .collect();
        assert!(names.contains(&("feature".to_owned(), true)));
        assert_eq!(names.iter().filter(|(_, current)| *current).count(), 1);

        let main = names
            .iter()
            .find(|(n, _)| n != "feature")
            .unwrap()
            .0
            .clone();
        checkout(root, &main).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("src/a.txt")).unwrap(),
            "one\ntwo\nthree\n"
        );

        // A local change in the way: refused, the file named.
        write(root, "src/a.txt", "local\n");
        let error = checkout(root, "feature").unwrap_err();
        assert_eq!(error.code, ErrorCode::GitLocalChanges);
        assert_eq!(error.detail.as_deref(), Some("src/a.txt"));
        assert_eq!(
            std::fs::read_to_string(root.join("src/a.txt")).unwrap(),
            "local\n"
        );
    }

    #[test]
    fn a_remote_branch_through_a_local_one() {
        let (dir, repo) = repository();
        let root = dir.path();
        let head = repo.head().unwrap().target().unwrap();
        repo.remote("origin", "https://example.com/demo.git")
            .unwrap();
        repo.reference("refs/remotes/origin/topic", head, true, "test")
            .unwrap();
        checkout(root, "origin/topic").unwrap();
        let current = branches(root)
            .unwrap()
            .into_iter()
            .find(|b| b.current)
            .unwrap();
        assert_eq!(current.name, "topic");
        assert_eq!(current.upstream.as_deref(), Some("origin/topic"));
        assert!(checkout(root, "nope").is_err());
    }
}
