//! Git state of a workspace for the editor (issue #75, spec §10, ADR 0005): status of the files
//! (explorer), lines changed against HEAD (gutter), blame, branch and ahead / behind (status bar),
//! the history of a file and its text at a commit (`history.rs`), the branches and their safe
//! checkout (`branches.rs`), and a watcher of the Git directory. Baku stays an editor: commits,
//! staging, merges, rebases, remotes and the rest are Gitsune's, reached by its `gitsune://`
//! links (`gitsune.rs`, ADR 0005).
//!
//! Through libgit2 (`git2`, no `git` process), always off the UI thread (Tauri commands on the
//! blocking pool). Nothing is done for a folder outside a repository: `info` looks for a `.git`
//! in the ancestors with plain file checks before opening anything.
//!
//! From Gitsune 38b947e (`crates/gitsune-core/src/repo.rs`: `open`, `workdir`; `history.rs`:
//! `ahead_behind`); differences: English, Baku's errors, paths relative to the workspace root
//! (which may be a sub-folder of the repository), no ownership repair, no gap cache (one pair).

pub mod blame;
pub mod branch;
pub mod branches;
pub mod gitsune;
pub mod history;
pub mod lines;
pub mod status;
pub mod watch;

use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use git2::Repository;
use serde::Serialize;

use crate::{Error, ErrorCode};

/// Repository of a workspace root, with the root's place in it.
pub struct Repo {
    pub repo: Repository,
    /// Working directory of the repository, without a final separator.
    pub workdir: PathBuf,
    /// Workspace root relative to the working directory (`/` separators, `''`: the same).
    pub prefix: String,
}

impl Repo {
    /// Repository path (`/` separators) of a path relative to the workspace root.
    pub fn repo_path(&self, path: &str) -> String {
        let path = path.trim_start_matches('/');
        match (self.prefix.is_empty(), path.is_empty()) {
            (true, _) => path.to_owned(),
            (false, true) => self.prefix.clone(),
            (false, false) => format!("{}/{path}", self.prefix),
        }
    }

    /// Path relative to the workspace root of a repository path, `None` outside the root.
    pub fn root_path<'a>(&self, path: &'a str) -> Option<&'a str> {
        if self.prefix.is_empty() {
            return Some(path);
        }
        let rest = path.strip_prefix(self.prefix.as_str())?;
        if rest.is_empty() {
            Some("")
        } else {
            rest.strip_prefix('/')
        }
    }
}

pub(crate) fn git_error(error: git2::Error) -> Error {
    Error::new(ErrorCode::Io)
        .subject("git")
        .detail(error.message())
}

/// The editor's text with the line endings of the repository's version (`committed`): on
/// Windows, a file checked out with CRLF (`core.autocrlf`, `text=auto`) is stored with LF, and
/// comparing the two as they are would make every line a change. Only the endings move: the
/// line numbers stay the same.
pub(crate) fn with_committed_eol<'a>(committed: &[u8], content: &'a str) -> Cow<'a, str> {
    let crlf = committed.windows(2).any(|w| w == b"\r\n");
    let lf = committed
        .iter()
        .enumerate()
        .any(|(i, b)| *b == b'\n' && (i == 0 || committed[i - 1] != b'\r'));
    if !crlf && content.contains("\r\n") {
        Cow::Owned(content.replace("\r\n", "\n"))
    } else if crlf && !lf && content.contains('\n') && !content.contains("\r\n") {
        Cow::Owned(content.replace('\n', "\r\n"))
    } else {
        Cow::Borrowed(content)
    }
}

/// Blob of `repo_path` in HEAD, if the file is there.
pub(crate) fn head_blob<'r>(repo: &'r Repository, repo_path: &str) -> Option<git2::Blob<'r>> {
    let tree = repo.head().ok()?.peel_to_tree().ok()?;
    let entry = tree.get_path(Path::new(repo_path)).ok()?;
    repo.find_blob(entry.id()).ok()
}

/// Whether a `.git` (folder, or file of a worktree / submodule) exists in `root` or one of its
/// parents: plain file checks, so that a folder outside any repository costs nothing more.
pub fn has_repository(root: &Path) -> bool {
    root.ancestors().any(|dir| dir.join(".git").exists())
}

/// Opens the repository of a workspace root; `None` outside a repository (and for a bare one).
pub fn open(root: &Path) -> Result<Option<Repo>, Error> {
    if !has_repository(root) {
        return Ok(None);
    }
    let repo = match Repository::discover(root) {
        Ok(repo) => repo,
        Err(e) if e.code() == git2::ErrorCode::NotFound => return Ok(None),
        Err(e) => return Err(git_error(e)),
    };
    let Some(dir) = repo.workdir() else {
        return Ok(None);
    };
    let text = dir.to_string_lossy();
    let trimmed = text.trim_end_matches(['/', '\\']);
    let workdir = PathBuf::from(if trimmed.is_empty() { &*text } else { trimmed });
    let prefix = relative(&workdir, root).unwrap_or_default();
    Ok(Some(Repo {
        repo,
        workdir,
        prefix,
    }))
}

/// Repositories kept open, most recent last: libgit2 keeps the index in memory and reads it
/// again only when it changed on disk, so the status of a batch or the gutter of a save does
/// not pay for reading a large index each time (65 ms for 58 000 entries).
type Cached = (PathBuf, Arc<Mutex<Repo>>);
static OPEN: Mutex<Vec<Cached>> = Mutex::new(Vec::new());
/// Repositories kept open at most (one per main tab, usually).
const KEPT: usize = 8;

/// Runs `work` on the repository of `root`, kept open between calls; `None` outside a
/// repository. A failure drops the repository from the cache (deleted, moved).
pub fn with_repo<T>(
    root: &Path,
    work: impl FnOnce(&Repo) -> Result<T, Error>,
) -> Result<Option<T>, Error> {
    let lock = |m: &Mutex<Vec<Cached>>| {
        m.lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .find(|(path, _)| path == root)
            .map(|(_, repo)| repo.clone())
    };
    let repo = match lock(&OPEN) {
        Some(repo) => repo,
        None => {
            let Some(opened) = open(root)? else {
                return Ok(None);
            };
            let repo = Arc::new(Mutex::new(opened));
            let mut all = OPEN.lock().unwrap_or_else(|e| e.into_inner());
            all.retain(|(path, _)| path != root);
            if all.len() >= KEPT {
                all.remove(0);
            }
            all.push((root.to_path_buf(), repo.clone()));
            repo
        }
    };
    let result = work(&repo.lock().unwrap_or_else(|e| e.into_inner()));
    if result.is_err() || !has_repository(root) {
        OPEN.lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|(path, _)| path != root);
    }
    result.map(Some)
}

/// `root` relative to `workdir` with `/` separators (both canonicalised: symbolic links and
/// `\\?\` prefixes on Windows).
fn relative(workdir: &Path, root: &Path) -> Option<String> {
    let canonical = |p: &Path| crate::paths::canonical(p);
    let rest = canonical(root)
        .strip_prefix(canonical(workdir))
        .ok()?
        .to_string_lossy()
        .replace('\\', "/");
    Some(rest.trim_matches('/').to_owned())
}

/// Branch and position of a workspace's repository (status bar).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitInfo {
    /// Working directory of the repository (what the `gitsune://` links name).
    pub repo_root: String,
    /// Workspace root relative to the repository (`/` separators, `''`: the same folder).
    pub prefix: String,
    /// Checked-out branch; `None` when detached.
    pub branch: Option<String>,
    /// Commit of HEAD (full id); `None` in a repository without commits.
    pub head: Option<String>,
    /// Upstream branch (`origin/main`).
    pub upstream: Option<String>,
    /// Commits of HEAD missing from the upstream, and the reverse.
    pub ahead: usize,
    pub behind: usize,
    /// An operation in progress: `merge`, `rebase`, `cherry-pick`, `revert`, `bisect`.
    pub operation: Option<String>,
}

/// Branch, HEAD, upstream and ahead / behind of the repository of `root`; `None` outside one.
pub fn info(root: &Path) -> Result<Option<GitInfo>, Error> {
    let Some(repo) = open(root)? else {
        return Ok(None);
    };
    let r = &repo.repo;
    let mut out = GitInfo {
        repo_root: repo.workdir.to_string_lossy().into_owned(),
        prefix: repo.prefix.clone(),
        ..GitInfo::default()
    };
    let head = r.head().ok();
    if let Some(head) = &head {
        out.head = head.target().map(|id| id.to_string());
        if head.is_branch() {
            out.branch = head.shorthand().ok().map(str::to_owned);
        }
    } else if let Ok(reference) = r.find_reference("HEAD") {
        // Unborn branch (no commit yet): HEAD names it all the same.
        out.branch = reference
            .symbolic_target()
            .ok()
            .flatten()
            .and_then(|t| t.strip_prefix("refs/heads/"))
            .map(str::to_owned);
    }
    if let (Some(head), Some(name)) = (&head, &out.branch) {
        if let Ok(branch) = r.find_branch(name, git2::BranchType::Local) {
            if let Ok(upstream) = branch.upstream() {
                out.upstream = upstream.name().ok().map(str::to_owned);
                if let (Some(local), Some(remote)) = (head.target(), upstream.get().target()) {
                    if let Ok((ahead, behind)) = r.graph_ahead_behind(local, remote) {
                        out.ahead = ahead;
                        out.behind = behind;
                    }
                }
            }
        }
    }
    use git2::RepositoryState as S;
    out.operation = match r.state() {
        S::Merge => Some("merge"),
        S::Rebase
        | S::RebaseInteractive
        | S::RebaseMerge
        | S::ApplyMailbox
        | S::ApplyMailboxOrRebase => Some("rebase"),
        S::CherryPick | S::CherryPickSequence => Some("cherry-pick"),
        S::Revert | S::RevertSequence => Some("revert"),
        S::Bisect => Some("bisect"),
        S::Clean => None,
    }
    .map(str::to_owned);
    Ok(Some(out))
}

#[cfg(test)]
pub(crate) mod testing {
    //! A small repository on disk for the tests of the module.
    use std::path::Path;

    use git2::{Repository, Signature};

    pub fn commit_all(repo: &Repository, message: &str) -> git2::Oid {
        let mut index = repo.index().unwrap();
        index
            .add_all(["*"], git2::IndexAddOption::DEFAULT, None)
            .unwrap();
        index.update_all(["*"], None).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let signature =
            Signature::new("Ada", "ada@example.com", &git2::Time::new(1_700_000_000, 0)).unwrap();
        let parents: Vec<git2::Commit> = repo
            .head()
            .ok()
            .and_then(|h| h.peel_to_commit().ok())
            .into_iter()
            .collect();
        let parents: Vec<&git2::Commit> = parents.iter().collect();
        repo.commit(
            Some("HEAD"),
            &signature,
            &signature,
            message,
            &tree,
            &parents,
        )
        .unwrap()
    }

    pub fn write(root: &Path, path: &str, text: &str) {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }

    /// A repository with `src/a.txt` (three lines) and `README.md`, committed once.
    pub fn repository() -> (tempfile::TempDir, Repository) {
        let dir = tempfile::tempdir().unwrap();
        let repo = Repository::init(dir.path()).unwrap();
        // The line endings of the tests, whatever Git's settings on the machine (`autocrlf` is
        // usual on Windows).
        let mut config = repo.config().unwrap();
        config.set_bool("core.autocrlf", false).unwrap();
        write(dir.path(), "src/a.txt", "one\ntwo\nthree\n");
        write(dir.path(), "README.md", "# Demo\n");
        commit_all(&repo, "Initial commit");
        (dir, repo)
    }
}

#[cfg(test)]
mod tests {
    use super::testing::*;
    use super::*;

    #[test]
    fn line_endings_follow_the_repository() {
        assert_eq!(with_committed_eol(b"a\nb\n", "a\r\nb\r\n"), "a\nb\n");
        assert_eq!(with_committed_eol(b"a\r\nb\r\n", "a\nb\n"), "a\r\nb\r\n");
        // Same endings, or mixed ones in the repository: the text as it is.
        assert!(matches!(
            with_committed_eol(b"a\nb\n", "a\nb"),
            Cow::Borrowed(_)
        ));
        assert!(matches!(
            with_committed_eol(b"a\r\nb\n", "a\nb\n"),
            Cow::Borrowed(_)
        ));
    }

    #[test]
    fn nothing_outside_a_repository() {
        let dir = tempfile::tempdir().unwrap();
        assert!(info(dir.path()).unwrap().is_none());
        assert!(open(dir.path()).unwrap().is_none());
    }

    #[test]
    fn branch_head_and_prefix() {
        let (dir, _repo) = repository();
        let found = info(dir.path()).unwrap().unwrap();
        assert!(found.branch.is_some());
        assert_eq!(found.head.as_ref().map(String::len), Some(40));
        assert_eq!(found.prefix, "");
        assert_eq!((found.ahead, found.behind), (0, 0));
        assert!(found.operation.is_none());

        let sub = info(&dir.path().join("src")).unwrap().unwrap();
        assert_eq!(sub.prefix, "src");
        let repo = open(&dir.path().join("src")).unwrap().unwrap();
        assert_eq!(repo.repo_path("a.txt"), "src/a.txt");
        assert_eq!(repo.root_path("src/a.txt"), Some("a.txt"));
        assert_eq!(repo.root_path("srcx/a.txt"), None);
        assert_eq!(repo.root_path("README.md"), None);
    }

    #[test]
    fn ahead_of_the_upstream() {
        let (dir, repo) = repository();
        let head = repo.head().unwrap().peel_to_commit().unwrap();
        let name = repo.head().unwrap().shorthand().unwrap().to_owned();
        // A "remote" branch at the first commit, set as the upstream.
        repo.reference("refs/remotes/origin/main", head.id(), true, "test")
            .unwrap();
        let mut config = repo.config().unwrap();
        config
            .set_str(&format!("branch.{name}.remote"), "origin")
            .unwrap();
        config
            .set_str(&format!("branch.{name}.merge"), "refs/heads/main")
            .unwrap();
        config
            .set_str("remote.origin.url", "https://example.com/r.git")
            .unwrap();
        config
            .set_str("remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")
            .unwrap();
        write(dir.path(), "src/b.txt", "b\n");
        commit_all(&repo, "Second");
        let found = info(dir.path()).unwrap().unwrap();
        assert_eq!(found.upstream.as_deref(), Some("origin/main"));
        assert_eq!((found.ahead, found.behind), (1, 0));
    }
}
