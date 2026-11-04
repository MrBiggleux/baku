//! Watcher of the Git directory of a workspace's repository: a commit, a checkout, a fetch or a
//! stage done elsewhere (Gitsune, a terminal) changes `HEAD`, the index or the references, never
//! the files that the workspace watcher follows (`crate::watch` skips `.git`). The callback is
//! called once per batch (300 ms without a new event, 2 s at most), and the UI reads the status
//! and the branch again.
//!
//! Only a few entries are watched: the Git directory itself (not recursively: `HEAD`, `index`,
//! `packed-refs`, `FETCH_HEAD`, `MERGE_HEAD`…) and `refs/` of the common directory (branches,
//! remote branches, tags), never `objects/` nor `logs/`.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use super::open;
use crate::{Error, ErrorCode};

/// Batching, as the workspace watcher (`crate::watch::QUIET`, `MAX_WAIT`).
const QUIET: Duration = Duration::from_millis(300);
const MAX_WAIT: Duration = Duration::from_secs(2);

/// Entries of the Git directory whose change matters (the others: objects, logs, hooks…).
const TOP_FILES: &[&str] = &[
    "HEAD",
    "index",
    "packed-refs",
    "FETCH_HEAD",
    "MERGE_HEAD",
    "REBASE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
];

/// Whether a changed path of the Git directory matters.
fn relevant(git_dir: &Path, common: &Path, path: &Path) -> bool {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy())
        .unwrap_or_default();
    if name.ends_with(".lock") {
        return false;
    }
    if path.starts_with(common.join("refs")) {
        return true;
    }
    let top = path.parent().is_some_and(|p| p == git_dir || p == common);
    top && TOP_FILES.contains(&name.as_ref())
}

/// A running watcher; dropping it stops it.
pub struct GitWatcher {
    _watcher: RecommendedWatcher,
}

impl GitWatcher {
    /// Watches the Git directory of the repository of `root`; `None` outside a repository.
    pub fn start(
        root: &Path,
        on_change: impl Fn() + Send + 'static,
    ) -> Result<Option<Self>, Error> {
        let Some(repo) = open(root)? else {
            return Ok(None);
        };
        let git_dir: PathBuf = repo.repo.path().to_path_buf();
        let common: PathBuf = repo.repo.commondir().to_path_buf();
        let canonical = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
        let (git_dir, common) = (canonical(&git_dir), canonical(&common));
        drop(repo);

        let (sender, receiver) = channel::<()>();
        let (dir, base) = (git_dir.clone(), common.clone());
        let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
            let Ok(event) = event else {
                let _ = sender.send(());
                return;
            };
            if matches!(event.kind, EventKind::Access(_)) {
                return;
            }
            if event.need_rescan() || event.paths.iter().any(|p| relevant(&dir, &base, p)) {
                let _ = sender.send(());
            }
        })
        .map_err(|e| Error::new(ErrorCode::Io).subject("git").detail(e))?;
        let watch = |watcher: &mut RecommendedWatcher, path: &Path, mode| {
            watcher.watch(path, mode).map_err(|e| {
                Error::new(ErrorCode::Io)
                    .subject(path.display().to_string())
                    .detail(e)
            })
        };
        watch(&mut watcher, &git_dir, RecursiveMode::NonRecursive)?;
        if common != git_dir {
            watch(&mut watcher, &common, RecursiveMode::NonRecursive)?;
        }
        let refs = common.join("refs");
        if refs.is_dir() {
            watch(&mut watcher, &refs, RecursiveMode::Recursive)?;
        }

        // Batches: the sender lives in the watcher, so this thread ends when it is dropped.
        std::thread::Builder::new()
            .name("baku-git-watch".into())
            .spawn(move || {
                while receiver.recv().is_ok() {
                    let first = Instant::now();
                    loop {
                        let left = MAX_WAIT.saturating_sub(first.elapsed());
                        if left.is_zero() {
                            break;
                        }
                        match receiver.recv_timeout(QUIET.min(left)) {
                            Ok(()) => continue,
                            Err(RecvTimeoutError::Timeout) => break,
                            Err(RecvTimeoutError::Disconnected) => return,
                        }
                    }
                    on_change();
                }
            })
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        Ok(Some(Self { _watcher: watcher }))
    }
}

#[cfg(test)]
mod tests {
    use super::super::testing::*;
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[test]
    fn filters_the_entries_of_the_git_directory() {
        let git = Path::new("/r/.git");
        assert!(relevant(git, git, Path::new("/r/.git/HEAD")));
        assert!(relevant(git, git, Path::new("/r/.git/index")));
        assert!(relevant(
            git,
            git,
            Path::new("/r/.git/refs/heads/feature/x")
        ));
        assert!(!relevant(
            git,
            git,
            Path::new("/r/.git/refs/heads/main.lock")
        ));
        assert!(!relevant(git, git, Path::new("/r/.git/index.lock")));
        assert!(!relevant(git, git, Path::new("/r/.git/objects/ab")));
        assert!(!relevant(git, git, Path::new("/r/.git/logs/HEAD")));
    }

    #[test]
    fn reports_a_commit_and_nothing_outside_a_repository() {
        let none = tempfile::tempdir().unwrap();
        assert!(GitWatcher::start(none.path(), || {}).unwrap().is_none());

        let (dir, repo) = repository();
        let count = Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        let watcher = GitWatcher::start(dir.path(), move || {
            seen.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap()
        .unwrap();
        write(dir.path(), "src/a.txt", "changed\n");
        commit_all(&repo, "Second");
        let deadline = Instant::now() + Duration::from_secs(10);
        while count.load(Ordering::SeqCst) == 0 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(count.load(Ordering::SeqCst) >= 1);
        drop(watcher);
    }
}
