//! File watcher of a workspace (issues #14 and #16, live sync with the file system): the
//! callback receives, in batches, the files that changed and the directories whose listing
//! changed, so that the UI reloads only what it shows (an explorer listing, an open document,
//! the search results).
//!
//! On Linux, inotify needs one watch per directory: watching a workspace recursively with
//! `node_modules/`, `bin/` or `obj/` would place tens of thousands of them (the system limit is
//! reached quickly, setting up is slow, every build sends useless events). There, only the
//! directories not ignored by `.gitignore` (nor by Baku's exclusions) are watched, and the
//! watch follows new directories and `.gitignore` changes. macOS and Windows watch a directory
//! recursively with a single resource: the watch stays recursive there, and the events of
//! ignored paths are filtered out everywhere.
//!
//! From Gitsune ae9906a (`src-tauri/src/watch.rs`); differences: no Git state (only the files
//! of the workspace; `.git` is never watched), `.gitignore` rules evaluated with the `ignore`
//! crate instead of libgit2, Baku's exclusions (`node_modules`, `bin`, `obj`, `.vs`…), the
//! changed directories reported for the explorer (creations, deletions, renames), a rescan
//! asked by the system reported as "everything changed", a generic callback (the Tauri glue
//! is `src-tauri/src/watch.rs`), comments in English.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::Match;
use notify::event::{AccessKind, AccessMode, ModifyKind};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

use crate::{Error, ErrorCode};

/// Batching: a batch leaves after this time without a new event…
pub const QUIET: Duration = Duration::from_millis(300);
/// … or, when events keep coming (`git checkout`, `npm install`, a build generating files), at
/// the latest after this one: a batch every 2 s rather than reloads in a row.
pub const MAX_WAIT: Duration = Duration::from_secs(2);
/// Files (or directories) listed at most in a batch; beyond, the batch only says "many".
pub const MAX_PATHS: usize = 500;

/// Folders never watched nor reported, wherever they are: Git internals, IDE state, packages
/// and build outputs (in addition to what `.gitignore` excludes).
pub const WATCH_EXCLUSIONS: &[&str] = &[".git", ".vs", ".idea", "node_modules", "bin", "obj"];

/// Suffix of the temporary files of `files::write_text` (renamed over the target at once).
const TEMP_SUFFIX: &str = ".baku-tmp";

/// What a batch of events changed. Paths are relative to the workspace root, with `/`.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// Directories whose listing changed (an entry created, deleted or renamed); `""` is the
    /// root. `None`: too many, or `.gitignore` rules changed: every listing may have changed.
    pub dirs: Option<Vec<String>>,
    /// Files and directories created, deleted, renamed or written. `None`: more than
    /// `MAX_PATHS`, every file may have changed.
    pub files: Option<Vec<String>>,
}

impl Changes {
    /// Everything may have changed (rescan asked by the system).
    pub fn everything() -> Self {
        Self::default()
    }

    /// Nothing worth reporting.
    pub fn is_empty(&self) -> bool {
        self.dirs.as_ref().is_some_and(Vec::is_empty)
            && self.files.as_ref().is_some_and(Vec::is_empty)
    }
}

/// What an event did to a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ChangeKind {
    /// Content written: the file changed, the listing of its directory did not.
    Content,
    /// Created, deleted or renamed: the listing of its directory changed too.
    Structure,
}

/// Kind of change of an event, `None` when it changes nothing. inotify also reports plain
/// reads (open, close without writing): counting them would loop, since reloading reads the
/// files. Metadata changes (permissions, times) change nothing that Baku shows.
pub fn classify(kind: &EventKind) -> Option<ChangeKind> {
    match kind {
        EventKind::Access(AccessKind::Close(AccessMode::Write)) => Some(ChangeKind::Content),
        EventKind::Access(_) => None,
        EventKind::Modify(ModifyKind::Metadata(_)) => None,
        EventKind::Modify(ModifyKind::Name(_)) => Some(ChangeKind::Structure),
        EventKind::Modify(_) => Some(ChangeKind::Content),
        EventKind::Create(_) | EventKind::Remove(_) => Some(ChangeKind::Structure),
        // Unknown: the safest is to reload the listing too.
        EventKind::Any | EventKind::Other => Some(ChangeKind::Structure),
    }
}

/// Is one component of the path an excluded folder name (`WATCH_EXCLUSIONS`)?
fn excluded(relative: &Path) -> bool {
    relative.components().any(|c| {
        c.as_os_str()
            .to_str()
            .is_some_and(|name| WATCH_EXCLUSIONS.contains(&name))
    })
}

/// Relative path with `/` separators (as the explorer and the editors know them).
fn slash_path(relative: &Path) -> String {
    let text = relative.to_string_lossy();
    if cfg!(windows) {
        text.replace('\\', "/")
    } else {
        text.into_owned()
    }
}

/// Ignore rules that do not depend on the directory of a path: the `.gitignore` files above
/// the root up to the repository, `.git/info/exclude` and the global excludes file
/// (`core.excludesFile`), the most specific first. Read once per watcher.
fn base_rules(root: &Path) -> Vec<Gitignore> {
    let mut rules = Vec::new();
    for dir in root.ancestors() {
        if dir != root {
            let file = dir.join(".gitignore");
            if file.is_file() {
                rules.push(Gitignore::new(file).0);
            }
        }
        if dir.join(".git").exists() {
            let exclude = dir.join(".git/info/exclude");
            if exclude.is_file() {
                let mut builder = GitignoreBuilder::new(dir);
                builder.add(exclude);
                if let Ok(gitignore) = builder.build() {
                    rules.push(gitignore);
                }
            }
            break;
        }
    }
    let (global, _) = GitignoreBuilder::new(root).build_global();
    if !global.is_empty() {
        rules.push(global);
    }
    rules
}

/// `.gitignore` rules of a batch: the files of the directories met are read once per batch,
/// and so is the verdict on each directory (the content of an ignored directory is ignored).
struct Rules<'a> {
    root: &'a Path,
    base: &'a [Gitignore],
    /// `.gitignore` of a directory (relative), empty when it has none.
    files: HashMap<PathBuf, Gitignore>,
    /// Ignored directories (relative).
    dirs: HashMap<PathBuf, bool>,
}

impl<'a> Rules<'a> {
    fn new(root: &'a Path, base: &'a [Gitignore]) -> Self {
        Self {
            root,
            base,
            files: HashMap::new(),
            dirs: HashMap::new(),
        }
    }

    fn absolute(&self, relative: &Path) -> PathBuf {
        if relative.as_os_str().is_empty() {
            self.root.to_owned()
        } else {
            self.root.join(relative)
        }
    }

    /// Verdict of the `.gitignore` files on the path itself (not its parents): the deepest
    /// matching rule wins, a `!pattern` keeps the path.
    fn matched(&mut self, relative: &Path, is_dir: bool) -> bool {
        let path = self.absolute(relative);
        let mut dir = relative.parent();
        while let Some(current) = dir {
            let gitignore = match self.files.get(current) {
                Some(gitignore) => gitignore,
                None => {
                    let file = self.absolute(current).join(".gitignore");
                    let gitignore = if file.is_file() {
                        Gitignore::new(file).0
                    } else {
                        Gitignore::empty()
                    };
                    self.files.entry(current.to_owned()).or_insert(gitignore)
                }
            };
            match gitignore.matched(&path, is_dir) {
                Match::Ignore(_) => return true,
                Match::Whitelist(_) => return false,
                Match::None => dir = current.parent(),
            }
        }
        for gitignore in self.base {
            match gitignore.matched(&path, is_dir) {
                Match::Ignore(_) => return true,
                Match::Whitelist(_) => return false,
                Match::None => {}
            }
        }
        false
    }

    /// Is a directory (relative) ignored, itself or through one of its parents?
    fn dir_ignored(&mut self, relative: &Path) -> bool {
        if relative.as_os_str().is_empty() {
            return false;
        }
        if let Some(&known) = self.dirs.get(relative) {
            return known;
        }
        let ignored =
            relative.parent().is_some_and(|p| self.dir_ignored(p)) || self.matched(relative, true);
        self.dirs.insert(relative.to_owned(), ignored);
        ignored
    }

    /// Is a path (relative) left out: excluded, temporary, or ignored by `.gitignore`?
    fn ignored(&mut self, relative: &Path, is_dir: bool) -> bool {
        // The user's exclusions (issue #72), read on each batch: they change at run time.
        let user = || {
            crate::exclusions::of(self.root)
                .is_some_and(|rules| rules.excludes(&slash_path(relative), is_dir))
        };
        if excluded(relative)
            || user()
            || relative
                .file_name()
                .is_some_and(|n| n.to_string_lossy().ends_with(TEMP_SUFFIX))
        {
            return true;
        }
        relative.parent().is_some_and(|p| self.dir_ignored(p)) || self.matched(relative, is_dir)
    }
}

/// A capped, sorted and deduplicated list of paths; `None` once it overflows.
struct Capped(Option<BTreeSet<String>>);

impl Capped {
    fn new() -> Self {
        Self(Some(BTreeSet::new()))
    }

    fn add(&mut self, path: String) {
        if let Some(set) = self.0.as_mut() {
            set.insert(path);
            if set.len() > MAX_PATHS {
                self.0 = None;
            }
        }
    }

    fn full(&self) -> bool {
        self.0.is_none()
    }

    fn into_vec(self) -> Option<Vec<String>> {
        self.0.map(|set| set.into_iter().collect())
    }
}

/// What a batch tells, sorted out.
#[derive(Debug, Default)]
struct Sorted {
    changes: Changes,
    /// Created, deleted or renamed paths that are not ignored (absolute): on Linux, the watch
    /// follows new directories and forgets deleted ones.
    structure: Vec<PathBuf>,
    /// A `.gitignore` changed: what is watched may change.
    rules_changed: bool,
}

/// Sorts a batch of events (absolute paths): ignored paths are left out, the others give the
/// changed files and the directories to list again. `per_dir`: also collect the structural
/// changes needed to follow new directories (Linux).
fn sort_batch(
    root: &Path,
    base: &[Gitignore],
    events: &BTreeMap<PathBuf, ChangeKind>,
    per_dir: bool,
) -> Sorted {
    let mut rules = Rules::new(root, base);
    let mut files = Capped::new();
    let mut dirs = Capped::new();
    let mut sorted = Sorted::default();
    for (path, &kind) in events {
        let rules_file = path.file_name().is_some_and(|n| n == ".gitignore");
        // Already "many" files: a write changes nothing more; once the directories are
        // "many" too, nothing does, except on Linux where new directories must still be found.
        if files.full() {
            if kind == ChangeKind::Content && !rules_file {
                continue;
            }
            if (dirs.full() || sorted.rules_changed) && !per_dir {
                break;
            }
        }
        let Ok(relative) = path.strip_prefix(root) else {
            continue;
        };
        if relative.as_os_str().is_empty() {
            continue;
        }
        let is_dir = path.is_dir();
        if rules.ignored(relative, is_dir) {
            continue;
        }
        files.add(slash_path(relative));
        if rules_file {
            sorted.rules_changed = true;
        }
        if kind == ChangeKind::Structure {
            dirs.add(slash_path(relative.parent().unwrap_or(Path::new(""))));
            if per_dir {
                sorted.structure.push(path.clone());
            }
        }
    }
    sorted.changes = Changes {
        // New `.gitignore` rules may show or hide entries of any listing.
        dirs: if sorted.rules_changed {
            None
        } else {
            dirs.into_vec()
        },
        files: files.into_vec(),
    };
    sorted
}

/// Directories not ignored under `dir` (itself included), without the excluded folders.
fn visible_dirs(root: &Path, dir: &Path) -> Vec<PathBuf> {
    let mut walk = ignore::WalkBuilder::new(dir);
    walk.hidden(false)
        .ignore(false)
        .parents(true)
        .git_ignore(true)
        .git_exclude(true)
        .git_global(true)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|entry| {
            entry
                .file_name()
                .to_str()
                .is_none_or(|name| !WATCH_EXCLUSIONS.contains(&name))
        });
    // The rules of the parent directories (between the root and `dir`) apply too.
    if dir != root {
        walk.add_custom_ignore_filename(".gitignore");
    }
    walk.build()
        .flatten()
        .filter(|entry| entry.file_type().is_some_and(|t| t.is_dir()))
        .map(ignore::DirEntry::into_path)
        .collect()
}

/// Watch per directory (Linux): what is already watched, to complete it when directories
/// appear or `.gitignore` changes.
#[derive(Default)]
struct PerDir {
    watched: HashSet<PathBuf>,
}

impl PerDir {
    /// Forgets deleted directories (and their content).
    fn forget(&mut self, removed: &[PathBuf]) {
        self.watched
            .retain(|dir| !removed.iter().any(|gone| dir.starts_with(gone)));
    }

    fn add(&mut self, watcher: &mut RecommendedWatcher, dirs: Vec<PathBuf>) {
        for dir in dirs {
            if self.watched.insert(dir.clone())
                && watcher.watch(&dir, RecursiveMode::NonRecursive).is_err()
            {
                self.watched.remove(&dir);
            }
        }
    }
}

/// The system watcher, shared with the batching thread (which completes it on Linux).
type Shared = Arc<Mutex<Option<RecommendedWatcher>>>;

/// What the system watcher sends to the batching thread.
enum Signal {
    Path(PathBuf, ChangeKind),
    /// Events were lost (queue overflow…): everything may have changed.
    Rescan,
}

/// Follows the watch on Linux after a batch: new directories watched, deleted ones forgotten,
/// everything visible again when `.gitignore` changed.
fn follow(
    root: &Path,
    sorted: &Sorted,
    shared: &Weak<Mutex<Option<RecommendedWatcher>>>,
    state: &Mutex<PerDir>,
) {
    let mut new_dirs = Vec::new();
    let mut removed = Vec::new();
    for path in &sorted.structure {
        if path.is_dir() {
            new_dirs.extend(visible_dirs(root, path));
        } else if !path.exists() {
            // Deleted directory (branch switch…): inotify removed its watches; forgotten, so
            // that they are placed again if it comes back.
            removed.push(path.clone());
        }
    }
    if sorted.rules_changed {
        new_dirs.extend(visible_dirs(root, root));
    }
    if let Ok(mut state) = state.lock() {
        if !removed.is_empty() {
            state.forget(&removed);
        }
        if !new_dirs.is_empty() {
            if let Some(shared) = shared.upgrade() {
                if let Ok(mut watcher) = shared.lock() {
                    if let Some(watcher) = watcher.as_mut() {
                        state.add(watcher, new_dirs);
                    }
                }
            }
        }
    }
}

/// Watch of a workspace, alive until `stop` or until dropped.
pub struct WorkspaceWatcher {
    shared: Shared,
    stopped: Arc<AtomicBool>,
}

impl WorkspaceWatcher {
    /// Starts watching `root`: `on_change` is called from a background thread, once per batch
    /// of events that changed something visible. Setting up walks the directories that are
    /// not ignored on Linux: call it off the UI thread.
    pub fn start(root: &Path, on_change: impl Fn(Changes) + Send + 'static) -> Result<Self, Error> {
        let fail = |e: notify::Error| {
            Error::new(ErrorCode::Io)
                .subject(root.display().to_string())
                .detail(e)
        };
        if !root.is_dir() {
            return Err(Error::new(ErrorCode::NotFound).subject(root.display().to_string()));
        }
        // FSEvents reports resolved paths (`/private/var/…` for `/var/…`).
        #[cfg(target_os = "macos")]
        let root = root.canonicalize().map_err(Error::from)?;
        #[cfg(not(target_os = "macos"))]
        let root = root.to_owned();
        let base = base_rules(&root);
        let per_dir = cfg!(target_os = "linux");
        let shared: Shared = Arc::new(Mutex::new(None));
        let state = Arc::new(Mutex::new(PerDir::default()));
        let stopped = Arc::new(AtomicBool::new(false));

        // Events go to a thread that batches them; it ends when the watch is dropped (the
        // sender, held by the system watcher, goes with it).
        let (sender, receiver) = channel::<Signal>();
        let watcher =
            notify::recommended_watcher(move |result: notify::Result<Event>| match result {
                Ok(event) if event.need_rescan() => {
                    let _ = sender.send(Signal::Rescan);
                }
                Ok(event) => {
                    if let Some(kind) = classify(&event.kind) {
                        for path in event.paths {
                            let _ = sender.send(Signal::Path(path, kind));
                        }
                    }
                }
                Err(e) => log::warn!("file watcher: {e}"),
            })
            .map_err(fail)?;

        let (thread_root, thread_state, weak) =
            (root.clone(), state.clone(), Arc::downgrade(&shared));
        let thread_stopped = stopped.clone();
        std::thread::Builder::new()
            .name("baku-watch".into())
            .spawn(move || {
                while let Ok(first) = receiver.recv() {
                    // Sliding debounce: the batch leaves after QUIET without an event, or after
                    // MAX_WAIT if events keep coming.
                    let limit = Instant::now() + MAX_WAIT;
                    let mut events = BTreeMap::new();
                    let mut rescan = false;
                    let mut take = |signal: Signal| match signal {
                        Signal::Path(path, kind) => {
                            let known = events.entry(path).or_insert(kind);
                            *known = (*known).max(kind);
                        }
                        Signal::Rescan => rescan = true,
                    };
                    take(first);
                    loop {
                        let left = limit.saturating_duration_since(Instant::now()).min(QUIET);
                        if left.is_zero() {
                            break;
                        }
                        match receiver.recv_timeout(left) {
                            Ok(signal) => take(signal),
                            Err(RecvTimeoutError::Timeout) => break,
                            Err(RecvTimeoutError::Disconnected) => return,
                        }
                    }
                    let sorted = sort_batch(&thread_root, &base, &events, per_dir);
                    if per_dir {
                        follow(&thread_root, &sorted, &weak, &thread_state);
                    }
                    let changes = if rescan {
                        Changes::everything()
                    } else {
                        sorted.changes
                    };
                    if !changes.is_empty() && !thread_stopped.load(Ordering::SeqCst) {
                        on_change(changes);
                    }
                }
            })
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;

        let mut guard = shared
            .lock()
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        let watcher = guard.insert(watcher);
        if per_dir {
            let mut state = state
                .lock()
                .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
            state.add(watcher, visible_dirs(&root, &root));
        } else {
            watcher
                .watch(&root, RecursiveMode::Recursive)
                .map_err(fail)?;
        }
        drop(guard);
        Ok(Self { shared, stopped })
    }

    /// Stops watching (also when dropped). A batch being sorted is not reported.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        if let Ok(mut watcher) = self.shared.lock() {
            watcher.take();
        }
    }
}

impl Drop for WorkspaceWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{CreateKind, DataChange, MetadataKind, RemoveKind, RenameMode};

    #[test]
    fn classifies_events() {
        use ChangeKind::{Content, Structure};
        let cases = [
            (EventKind::Create(CreateKind::File), Some(Structure)),
            (EventKind::Remove(RemoveKind::Folder), Some(Structure)),
            (
                EventKind::Modify(ModifyKind::Name(RenameMode::Both)),
                Some(Structure),
            ),
            (
                EventKind::Modify(ModifyKind::Data(DataChange::Content)),
                Some(Content),
            ),
            (EventKind::Modify(ModifyKind::Any), Some(Content)),
            (
                EventKind::Access(AccessKind::Close(AccessMode::Write)),
                Some(Content),
            ),
            (EventKind::Access(AccessKind::Close(AccessMode::Read)), None),
            (EventKind::Access(AccessKind::Open(AccessMode::Any)), None),
            (
                EventKind::Modify(ModifyKind::Metadata(MetadataKind::Permissions)),
                None,
            ),
            (EventKind::Other, Some(Structure)),
        ];
        for (kind, expected) in cases {
            assert_eq!(classify(&kind), expected, "{kind:?}");
        }
    }

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join(".gitignore"), "dist/\n*.log\n!keep.log\n").unwrap();
        for folder in ["src/gen", "dist/js", "node_modules/a", "src/App/obj"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
        }
        std::fs::write(root.join("src/.gitignore"), "gen/\n").unwrap();
        dir
    }

    fn sort(root: &Path, events: &[(&str, ChangeKind)]) -> Changes {
        let events = events
            .iter()
            .map(|(path, kind)| (root.join(path), *kind))
            .collect();
        sort_batch(root, &[], &events, false).changes
    }

    #[test]
    fn leaves_ignored_and_excluded_paths_out() {
        let dir = workspace();
        let root = dir.path();
        use ChangeKind::{Content, Structure};
        let changes = sort(
            root,
            &[
                ("src/Program.cs", Content),
                ("src/New.cs", Structure),
                ("README.md", Structure),
                ("trace.log", Structure),
                ("keep.log", Content),
                ("dist/js/app.js", Structure),
                ("src/gen/out.cs", Structure),
                ("node_modules/a/index.js", Structure),
                ("src/App/obj/project.assets.json", Content),
                (".git/index", Content),
                ("src/.Program.cs.42.baku-tmp", Structure),
            ],
        );
        assert_eq!(
            changes,
            Changes {
                dirs: Some(vec!["".into(), "src".into()]),
                files: Some(vec![
                    "README.md".into(),
                    "keep.log".into(),
                    "src/New.cs".into(),
                    "src/Program.cs".into(),
                ]),
            }
        );
        // Only ignored paths: nothing to report.
        assert!(sort(root, &[("dist/a.js", Structure), ("bin/x.dll", Content)]).is_empty());
    }

    #[test]
    fn says_many_beyond_the_limit_and_everything_when_rules_change() {
        let dir = workspace();
        let root = dir.path();
        let many: Vec<String> = (0..=MAX_PATHS).map(|i| format!("gen{i}/f.txt")).collect();
        let events: Vec<_> = many
            .iter()
            .map(|p| (p.as_str(), ChangeKind::Structure))
            .collect();
        let crowd = sort(root, &events);
        assert_eq!(crowd.files, None);
        assert_eq!(crowd.dirs, None);
        // Many files written in one folder: their list overflows, not the folder's.
        let events: Vec<_> = many
            .iter()
            .map(|p| (p.as_str(), ChangeKind::Content))
            .collect();
        let written = sort(root, &events);
        assert_eq!((written.files, written.dirs), (None, Some(vec![])));

        let rules = sort(root, &[("src/.gitignore", ChangeKind::Content)]);
        assert_eq!(rules.dirs, None);
        assert_eq!(rules.files, Some(vec!["src/.gitignore".into()]));
    }

    #[test]
    fn follows_the_ignore_rules_above_the_root() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".git/info")).unwrap();
        std::fs::write(dir.path().join(".gitignore"), "*.tmp\n").unwrap();
        std::fs::write(dir.path().join(".git/info/exclude"), "secret/\n").unwrap();
        let root = dir.path().join("app");
        std::fs::create_dir_all(root.join("secret")).unwrap();
        let base = base_rules(&root);
        let events = [
            (root.join("a.tmp"), ChangeKind::Structure),
            (root.join("secret/key.txt"), ChangeKind::Structure),
            (root.join("a.cs"), ChangeKind::Structure),
        ]
        .into_iter()
        .collect();
        let changes = sort_batch(&root, &base, &events, false).changes;
        assert_eq!(changes.files, Some(vec!["a.cs".into()]));
    }

    #[test]
    fn lists_the_visible_directories_only() {
        let dir = workspace();
        let root = dir.path();
        let mut dirs: Vec<String> = visible_dirs(root, root)
            .iter()
            .map(|d| slash_path(d.strip_prefix(root).unwrap()))
            .collect();
        dirs.sort();
        assert_eq!(dirs, ["", "src", "src/App"]);
        let below: Vec<_> = visible_dirs(root, &root.join("src"));
        assert!(!below.iter().any(|d| d.ends_with("gen")), "{below:?}");
    }

    /// inotify watches of the process (Linux).
    #[cfg(target_os = "linux")]
    fn inotify_watches() -> usize {
        let mut count = 0;
        for fd in std::fs::read_dir("/proc/self/fdinfo").unwrap().flatten() {
            if let Ok(info) = std::fs::read_to_string(fd.path()) {
                count += info
                    .lines()
                    .filter(|l| l.starts_with("inotify wd:"))
                    .count();
            }
        }
        count
    }

    /// A single test with a real watcher: inotify counters are those of the whole process.
    #[test]
    #[cfg(target_os = "linux")]
    fn watches_visible_folders_and_reports_batches() {
        use std::sync::mpsc::Receiver;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join(".gitignore"), "dist/\n").unwrap();
        for i in 0..20 {
            std::fs::create_dir_all(root.join(format!("src/m{i}"))).unwrap();
        }
        for i in 0..300 {
            std::fs::create_dir_all(root.join(format!("node_modules/p{i}/lib"))).unwrap();
            std::fs::create_dir_all(root.join(format!("dist/d{i}"))).unwrap();
            std::fs::create_dir_all(root.join(format!("src/App/obj/o{i}"))).unwrap();
        }

        let before = inotify_watches();
        let (sender, batches) = channel();
        let watcher = WorkspaceWatcher::start(&root, move |changes| {
            let _ = sender.send(changes);
        })
        .unwrap();
        let watches = inotify_watches() - before;
        // The root, src, its 20 folders and src/App: not the 900 ignored or excluded ones.
        assert!(watches < 30, "{watches} watches");

        let next = |batches: &Receiver<Changes>| batches.recv_timeout(Duration::from_secs(5));
        // Writes in ignored folders: nothing.
        std::fs::write(root.join("dist/d1/app.js"), "x").unwrap();
        std::fs::write(root.join("src/App/obj/o1/a.json"), "x").unwrap();
        assert!(batches.recv_timeout(Duration::from_millis(700)).is_err());

        // A new file: its path and its folder.
        std::fs::write(root.join("src/m3/A.cs"), "class A {}").unwrap();
        let changes = next(&batches).unwrap();
        assert_eq!(changes.files, Some(vec!["src/m3/A.cs".into()]));
        assert_eq!(changes.dirs, Some(vec!["src/m3".into()]));

        // A write in an existing file: the file only, no listing to reload.
        std::fs::write(root.join("src/m3/A.cs"), "class B {}").unwrap();
        let changes = next(&batches).unwrap();
        assert_eq!(changes.files, Some(vec!["src/m3/A.cs".into()]));
        assert_eq!(changes.dirs, Some(vec![]));

        // A new folder (created with its content): watched in turn.
        std::fs::create_dir_all(root.join("src/new/deep")).unwrap();
        let changes = next(&batches).unwrap();
        assert_eq!(changes.dirs, Some(vec!["src".into()]));
        std::fs::write(root.join("src/new/deep/b.cs"), "x").unwrap();
        let changes = next(&batches).unwrap();
        assert_eq!(changes.files, Some(vec!["src/new/deep/b.cs".into()]));

        // Stopped: nothing more.
        watcher.stop();
        std::fs::write(root.join("src/m4.cs"), "x").unwrap();
        assert!(batches.recv_timeout(Duration::from_millis(700)).is_err());
    }
}
