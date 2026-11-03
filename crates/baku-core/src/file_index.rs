//! Index of the files of a workspace root for "Go to file" (issue #41): every file not ignored
//! by `.gitignore` (nor by Baku's exclusions: `.git`, `node_modules`, `bin`, `obj`…), walked
//! once in the background with the `ignore` crate, then kept up to date from the batches of the
//! file watcher (`watch::Changes`) without walking again. One index per root: the main root of
//! a workspace and each attached folder (issue #38). Queries are scored by `fuzzy`, in parallel
//! over the files.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use ignore::WalkBuilder;
use serde::Serialize;

use crate::fuzzy::{score_path, PathMatch, Query, Scratch};
use crate::watch::{Changes, WATCH_EXCLUSIONS};

/// Files indexed at most per root: beyond, the walk stops (a home directory opened by mistake).
pub const MAX_FILES: usize = 500_000;

/// One result of a query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMatch {
    /// Path relative to the root, `/` separators.
    pub path: String,
    pub score: i32,
    /// Matched characters of `path` (UTF-16 indices), to highlight them.
    pub positions: Vec<u32>,
}

#[derive(Default)]
struct State {
    files: BTreeSet<String>,
    /// The first walk is not finished: the files are still coming.
    building: bool,
    /// Incremented by each walk: a walk replaced by a newer one stops adding files.
    generation: u64,
}

/// Index of one root.
pub struct FileIndex {
    root: PathBuf,
    state: RwLock<State>,
}

/// Is a file or folder name one that is never indexed?
fn excluded(name: &str) -> bool {
    WATCH_EXCLUSIONS.contains(&name)
}

/// Relative path of `path` under `root`, `/` separators.
fn relative(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut out = String::new();
    for part in rel.components() {
        if !out.is_empty() {
            out.push('/');
        }
        out.push_str(&part.as_os_str().to_string_lossy());
    }
    (!out.is_empty()).then_some(out)
}

/// Files under `dir` (inside `root`), `.gitignore`-aware, at most `limit`.
fn walk(root: &Path, dir: &Path, limit: usize, mut found: impl FnMut(String) -> bool) {
    // The user's exclusions (issue #72).
    let rules = crate::exclusions::of(root);
    let owned_root = root.to_owned();
    let walker = WalkBuilder::new(dir)
        .hidden(false)
        .require_git(false)
        .filter_entry(move |e| {
            !e.file_name().to_str().is_some_and(excluded)
                && !rules.as_ref().is_some_and(|rules| {
                    relative(&owned_root, e.path()).is_some_and(|path| {
                        rules.excludes(&path, e.file_type().is_some_and(|t| t.is_dir()))
                    })
                })
        })
        .build();
    let mut count = 0;
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if let Some(path) = relative(root, entry.path()) {
            if !found(path) {
                return;
            }
            count += 1;
            if count >= limit {
                return;
            }
        }
    }
}

impl FileIndex {
    /// An index of `root`, filled by a walk on a background thread.
    pub fn start(root: &Path) -> Arc<Self> {
        let index = Arc::new(Self {
            root: root.to_owned(),
            state: RwLock::default(),
        });
        index.rebuild();
        index
    }

    /// An index filled at once, on this thread (tests, benchmarks).
    pub fn build_now(root: &Path) -> Arc<Self> {
        let index = Arc::new(Self {
            root: root.to_owned(),
            state: RwLock::default(),
        });
        let mut files = BTreeSet::new();
        walk(root, root, MAX_FILES, |path| {
            files.insert(path);
            true
        });
        index.write().files = files;
        index
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn write(&self) -> std::sync::RwLockWriteGuard<'_, State> {
        self.state.write().unwrap_or_else(|e| e.into_inner())
    }

    fn read(&self) -> std::sync::RwLockReadGuard<'_, State> {
        self.state.read().unwrap_or_else(|e| e.into_inner())
    }

    /// Walks the root again on a background thread; the files already known stay queryable
    /// until the walk ends, then the new list replaces them.
    pub fn rebuild(self: &Arc<Self>) {
        let generation = {
            let mut state = self.write();
            state.generation += 1;
            state.building = true;
            state.generation
        };
        let index = Arc::downgrade(self);
        let root = self.root.clone();
        let _ = std::thread::Builder::new()
            .name("baku-file-index".into())
            .spawn(move || {
                let first = index.upgrade().is_some_and(|i| i.read().files.is_empty());
                let mut files = BTreeSet::new();
                let mut batch = Vec::new();
                walk(&root, &root, MAX_FILES, |path| {
                    // The first walk publishes its files as it goes: a query during it
                    // already finds the ones seen.
                    if first {
                        batch.push(path.clone());
                        if batch.len() >= 2_000 {
                            let Some(index) = index.upgrade() else {
                                return false;
                            };
                            let mut state = index.write();
                            if state.generation != generation {
                                return false;
                            }
                            state.files.extend(batch.drain(..));
                        }
                    }
                    files.insert(path);
                    true
                });
                if let Some(index) = index.upgrade() {
                    let mut state = index.write();
                    if state.generation == generation {
                        state.files = files;
                        state.building = false;
                    }
                }
            });
    }

    /// Number of files indexed, and whether the walk is still running.
    pub fn status(&self) -> (usize, bool) {
        let state = self.read();
        (state.files.len(), state.building)
    }

    /// Applies a batch of the file watcher: the paths it names are looked at again (a new
    /// folder is walked, a deleted one removed with its files); "everything changed" walks
    /// the root again.
    pub fn apply(self: &Arc<Self>, changes: &Changes) {
        let (Some(files), Some(_)) = (&changes.files, &changes.dirs) else {
            self.rebuild();
            return;
        };
        let mut added = Vec::new();
        let mut removed = Vec::new();
        let rules = crate::exclusions::of(&self.root);
        for path in files {
            if path.split('/').any(excluded) {
                continue;
            }
            if rules.as_ref().is_some_and(|r| r.excludes(path, false)) {
                removed.push(path.clone());
                continue;
            }
            let full = self.root.join(path);
            match std::fs::metadata(&full) {
                Ok(meta) if meta.is_file() => added.push(path.clone()),
                Ok(meta) if meta.is_dir() => walk(&self.root, &full, MAX_FILES, |p| {
                    added.push(p);
                    true
                }),
                // Deleted (or renamed away): the file, or a folder and everything under it.
                _ => removed.push(path.clone()),
            }
        }
        let mut state = self.write();
        for path in removed {
            state.files.remove(&path);
            let prefix = format!("{path}/");
            let under: Vec<String> = state
                .files
                .range(prefix.clone()..)
                .take_while(|p| p.starts_with(&prefix))
                .cloned()
                .collect();
            for p in under {
                state.files.remove(&p);
            }
        }
        for path in added {
            if state.files.len() >= MAX_FILES {
                break;
            }
            state.files.insert(path);
        }
    }

    /// The `limit` best files for `query` (all of them, by path, for an empty query), and
    /// whether the walk is still running.
    pub fn query(&self, query: &str, limit: usize) -> (Vec<FileMatch>, bool) {
        let state = self.read();
        let files: Vec<&str> = state.files.iter().map(String::as_str).collect();
        (best_matches(&files, query, limit), state.building)
    }
}

/// Best `limit` matches of `query` among `files`, scored on all the cores.
pub fn best_matches(files: &[&str], query: &str, limit: usize) -> Vec<FileMatch> {
    let query = Query::new(query);
    let threads = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(8);
    let chunk = files.len().div_ceil(threads).max(4_096);
    let mut found: Vec<(i32, &str, Vec<u32>)> = std::thread::scope(|scope| {
        let handles: Vec<_> = files
            .chunks(chunk)
            .map(|part| {
                let query = &query;
                scope.spawn(move || {
                    let mut scratch = Scratch::default();
                    part.iter()
                        .filter_map(|path| {
                            score_path(query, path, &mut scratch)
                                .map(|PathMatch { score, positions }| (score, *path, positions))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    });
    let order = |a: &(i32, &str, Vec<u32>), b: &(i32, &str, Vec<u32>)| {
        b.0.cmp(&a.0)
            .then(a.1.len().cmp(&b.1.len()))
            .then(a.1.cmp(b.1))
    };
    if found.len() > limit && limit > 0 {
        found.select_nth_unstable_by(limit - 1, order);
        found.truncate(limit);
    }
    found.sort_by(order);
    found
        .into_iter()
        .map(|(score, path, positions)| FileMatch {
            path: path.to_owned(),
            score,
            positions,
        })
        .collect()
}

/// The indexes of every root in use, shared by the main tabs (two tabs on one folder share its
/// index). An index lives while a watcher of its root does (`acquire` / `release`); a root
/// queried without a watcher gets one too, kept until a watcher of that root releases it.
#[derive(Default)]
pub struct FileIndexes {
    roots: Mutex<Vec<(Arc<FileIndex>, usize)>>,
}

impl FileIndexes {
    fn find(roots: &[(Arc<FileIndex>, usize)], root: &Path) -> Option<usize> {
        roots.iter().position(|(index, _)| index.root() == root)
    }

    /// The index of `root`, started if needed, counted as used once more.
    pub fn acquire(&self, root: &Path) -> Arc<FileIndex> {
        let mut roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = Self::find(&roots, root) {
            roots[i].1 += 1;
            return roots[i].0.clone();
        }
        let index = FileIndex::start(root);
        roots.push((index.clone(), 1));
        index
    }

    /// One use less of the index of `root`; dropped at none.
    pub fn release(&self, root: &Path) {
        let mut roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = Self::find(&roots, root) {
            roots[i].1 = roots[i].1.saturating_sub(1);
            if roots[i].1 == 0 {
                roots.remove(i);
            }
        }
    }

    /// The index of `root`, started (and kept, unused) if no watcher uses it yet.
    pub fn get(&self, root: &Path) -> Arc<FileIndex> {
        let mut roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = Self::find(&roots, root) {
            return roots[i].0.clone();
        }
        let index = FileIndex::start(root);
        roots.push((index.clone(), 0));
        index
    }

    /// Walks `root` again, if it has an index (its exclusions changed, issue #72).
    pub fn rebuild(&self, root: &Path) {
        let index = {
            let roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
            Self::find(&roots, root).map(|i| roots[i].0.clone())
        };
        if let Some(index) = index {
            index.rebuild();
        }
    }

    /// Applies a batch of the watcher of `root` to its index, if there is one.
    pub fn apply(&self, root: &Path, changes: &Changes) {
        let index = {
            let roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
            Self::find(&roots, root).map(|i| roots[i].0.clone())
        };
        if let Some(index) = index {
            index.apply(changes);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tree() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for path in [
            "src/Api/OrdersController.cs",
            "src/Api/Program.cs",
            "src/Domain/Order.cs",
            "src/Api/bin/Debug/Api.dll",
            "node_modules/x/index.js",
            "dist/app.js",
            ".gitignore",
        ] {
            let full = root.join(path);
            fs::create_dir_all(full.parent().unwrap()).unwrap();
            fs::write(full, "x").unwrap();
        }
        fs::write(root.join(".gitignore"), "dist/\n").unwrap();
        dir
    }

    fn paths(index: &FileIndex) -> Vec<String> {
        index
            .query("", 1000)
            .0
            .into_iter()
            .map(|m| m.path)
            .collect()
    }

    #[test]
    fn indexes_files_not_ignored() {
        let dir = tree();
        let index = FileIndex::build_now(dir.path());
        assert_eq!(
            paths(&index),
            [
                ".gitignore",
                "src/Api/Program.cs",
                "src/Domain/Order.cs",
                "src/Api/OrdersController.cs",
            ]
        );
        let (found, building) = index.query("oc", 10);
        assert!(!building);
        assert_eq!(found[0].path, "src/Api/OrdersController.cs");
        assert_eq!(found[0].positions, [8, 14]);
    }

    #[test]
    fn follows_the_watcher() {
        let dir = tree();
        let root = dir.path();
        let index = FileIndex::build_now(root);
        fs::create_dir_all(root.join("src/Web/app")).unwrap();
        fs::write(root.join("src/Web/app/main.ts"), "x").unwrap();
        fs::write(root.join("README.md"), "x").unwrap();
        fs::remove_dir_all(root.join("src/Domain")).unwrap();
        fs::remove_file(root.join("src/Api/Program.cs")).unwrap();
        index.apply(&Changes {
            dirs: Some(vec!["".into(), "src".into(), "src/Api".into()]),
            files: Some(vec![
                "src/Web".into(),
                "README.md".into(),
                "src/Domain".into(),
                "src/Api/Program.cs".into(),
                "node_modules/y.js".into(),
            ]),
        });
        assert_eq!(
            paths(&index),
            [
                "README.md",
                ".gitignore",
                "src/Web/app/main.ts",
                "src/Api/OrdersController.cs",
            ]
        );
    }

    #[test]
    fn walks_in_the_background_and_shares_indexes() {
        let dir = tree();
        let indexes = FileIndexes::default();
        let index = indexes.acquire(dir.path());
        for _ in 0..200 {
            if !index.status().1 {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert_eq!(index.status(), (4, false));
        assert!(Arc::ptr_eq(&index, &indexes.get(dir.path())));
        indexes.release(dir.path());
        assert!(!Arc::ptr_eq(&index, &indexes.get(dir.path())));
    }
}
