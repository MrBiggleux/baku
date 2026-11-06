//! Local history of the files (as Rider's and VS Code's Timeline): a copy of a document each
//! time Baku saves it, kept outside the workspace (`<app data>/history`), so that an earlier
//! version can be compared and restored without Git.
//!
//! - One folder per file (`<first 16 hex digits of the SHA-256 of its absolute path>`), holding
//!   `index.json` (the path and the entries, oldest first) and one `<id>.txt` per version.
//! - The first save of a file also keeps what was on the disk before it (`original`), so the
//!   version before Baku's first change can be restored.
//! - A text equal to the last version is not stored again; texts above 2 MB are not kept.
//! - Retention: the 100 most recent versions of a file, and none older than 30 days (the last
//!   one always stays).

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::{Error, ErrorCode};

/// Texts larger than this are not kept (generated files, dumps).
pub const MAX_TEXT: usize = 2 * 1024 * 1024;
/// Versions kept per file.
pub const MAX_ENTRIES: usize = 100;
/// Age after which a version goes (the last one stays).
pub const MAX_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;

/// Why a version was kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Label {
    /// Saved from the editor.
    Save,
    /// What the disk held before the first save of the file seen by Baku.
    Original,
    /// Saved after a version of the history was restored.
    Restore,
}

/// A version of a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Unique among the versions of the file (milliseconds, then a counter if needed).
    pub id: String,
    /// When it was kept, in milliseconds since the Unix epoch.
    pub time: u64,
    /// Size of the text in bytes (UTF-8).
    pub size: u64,
    pub label: Label,
    /// SHA-256 of the text (hex), to skip a save that changes nothing.
    #[serde(default, skip_serializing)]
    pub hash: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Index {
    path: String,
    entries: Vec<StoredEntry>,
}

/// An entry as written in `index.json` (with its hash).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredEntry {
    id: String,
    time: u64,
    size: u64,
    label: Label,
    hash: String,
}

impl From<&StoredEntry> for Entry {
    fn from(e: &StoredEntry) -> Self {
        Self {
            id: e.id.clone(),
            time: e.time,
            size: e.size,
            label: e.label,
            hash: e.hash.clone(),
        }
    }
}

/// The history of every file, in one folder.
#[derive(Debug, Clone)]
pub struct History {
    dir: PathBuf,
}

/// Writes a file of the history through a temporary file renamed over it (never half written).
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), Error> {
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    let result = std::fs::write(&temp, bytes).and_then(|()| std::fs::rename(&temp, path));
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result.map_err(|e| Error::from(e).subject(path.display().to_string()))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default()
}

fn hash(text: &str) -> String {
    let digest = Sha256::digest(text.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// The absolute path of a file of a root, as one key on every system (`/`, case kept).
fn absolute(root: &Path, path: &str) -> String {
    let joined = if path.is_empty() {
        root.to_path_buf()
    } else {
        root.join(path)
    };
    joined.to_string_lossy().replace('\\', "/")
}

/// A version id: valid in a file name, not starting with a dot.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

impl History {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    fn folder(&self, key: &str) -> PathBuf {
        let digest = hash(key);
        self.dir.join(&digest[..16])
    }

    fn load(&self, folder: &Path) -> Index {
        std::fs::read_to_string(folder.join("index.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    fn save(&self, folder: &Path, index: &Index) -> Result<(), Error> {
        let text = serde_json::to_string_pretty(index)
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        write_atomic(&folder.join("index.json"), text.as_bytes())
    }

    /// Keeps `text` as the new version of `path` (relative to `root`), before it is written to
    /// the disk: the first time, the disk's version is kept first. `None`: nothing kept (same
    /// text as the last version, or too large).
    pub fn record(
        &self,
        root: &Path,
        path: &str,
        text: &str,
        label: Label,
    ) -> Result<Option<Entry>, Error> {
        self.record_at(root, path, text, label, now_ms())
    }

    fn record_at(
        &self,
        root: &Path,
        path: &str,
        text: &str,
        label: Label,
        time: u64,
    ) -> Result<Option<Entry>, Error> {
        if text.len() > MAX_TEXT {
            return Ok(None);
        }
        let key = absolute(root, path);
        let folder = self.folder(&key);
        let mut index = self.load(&folder);
        index.path = key.clone();
        std::fs::create_dir_all(&folder).map_err(|e| Error::from(e).subject(key.clone()))?;

        // The version before Baku's first save of the file.
        if index.entries.is_empty() {
            if let Ok(disk) = std::fs::read_to_string(&key) {
                let disk = disk.strip_prefix('\u{feff}').unwrap_or(&disk);
                if disk != text && disk.len() <= MAX_TEXT {
                    let entry = self.write_version(&folder, &index, disk, Label::Original, time)?;
                    index.entries.push(entry);
                }
            }
        }
        let digest = hash(text);
        if index.entries.last().is_some_and(|last| last.hash == digest) {
            return Ok(None);
        }
        let entry = self.write_version(&folder, &index, text, label, time)?;
        index.entries.push(entry.clone());
        self.prune(&folder, &mut index, time);
        self.save(&folder, &index)?;
        Ok(Some(Entry::from(&entry)))
    }

    fn write_version(
        &self,
        folder: &Path,
        index: &Index,
        text: &str,
        label: Label,
        time: u64,
    ) -> Result<StoredEntry, Error> {
        let mut id = time.to_string();
        let mut n = 1;
        while index.entries.iter().any(|e| e.id == id) {
            id = format!("{time}-{n}");
            n += 1;
        }
        write_atomic(&folder.join(format!("{id}.txt")), text.as_bytes())?;
        Ok(StoredEntry {
            id,
            time,
            size: text.len() as u64,
            label,
            hash: hash(text),
        })
    }

    /// Versions beyond the count or too old go (the most recent one always stays).
    fn prune(&self, folder: &Path, index: &mut Index, now: u64) {
        let total = index.entries.len();
        let mut kept = Vec::with_capacity(total);
        for (i, entry) in index.entries.drain(..).enumerate() {
            let last = i + 1 == total;
            let too_many = total - i > MAX_ENTRIES;
            let too_old = now.saturating_sub(entry.time) > MAX_AGE_MS;
            if !last && (too_many || too_old) {
                let _ = std::fs::remove_file(folder.join(format!("{}.txt", entry.id)));
            } else {
                kept.push(entry);
            }
        }
        index.entries = kept;
    }

    /// The versions of a file, the most recent first.
    pub fn list(&self, root: &Path, path: &str) -> Vec<Entry> {
        let index = self.load(&self.folder(&absolute(root, path)));
        index.entries.iter().rev().map(Entry::from).collect()
    }

    /// The text of a version.
    pub fn read(&self, root: &Path, path: &str, id: &str) -> Result<String, Error> {
        if !valid_id(id) {
            return Err(Error::new(ErrorCode::NotFound).subject(id.to_string()));
        }
        let file = self.folder(&absolute(root, path)).join(format!("{id}.txt"));
        std::fs::read_to_string(&file).map_err(|e| Error::from(e).subject(id.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, History, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let history = History::new(dir.path().join("history"));
        let root = dir.path().join("work");
        std::fs::create_dir_all(&root).unwrap();
        (dir, history, root)
    }

    #[test]
    fn keeps_the_original_then_each_change() {
        let (_dir, history, root) = setup();
        std::fs::write(root.join("a.cs"), "class A {}\n").unwrap();
        let first = history
            .record_at(&root, "a.cs", "class A { int x; }\n", Label::Save, 1_000)
            .unwrap()
            .unwrap();
        assert_eq!(first.label, Label::Save);
        // The same text again: nothing new.
        assert!(history
            .record_at(&root, "a.cs", "class A { int x; }\n", Label::Save, 2_000)
            .unwrap()
            .is_none());
        history
            .record_at(&root, "a.cs", "class A { int y; }\n", Label::Restore, 3_000)
            .unwrap();
        let list = history.list(&root, "a.cs");
        let summary: Vec<(&str, Label)> = list.iter().map(|e| (e.id.as_str(), e.label)).collect();
        assert_eq!(
            summary,
            vec![
                ("3000", Label::Restore),
                ("1000-1", Label::Save),
                ("1000", Label::Original),
            ]
        );
        assert_eq!(
            history.read(&root, "a.cs", &list[2].id).unwrap(),
            "class A {}\n"
        );
        assert_eq!(
            history.read(&root, "a.cs", &list[0].id).unwrap(),
            "class A { int y; }\n"
        );
        assert!(history.read(&root, "a.cs", "../index").is_err());
        assert!(history.list(&root, "other.cs").is_empty());
    }

    #[test]
    fn prunes_by_count_and_age() {
        let (_dir, history, root) = setup();
        for i in 0..(MAX_ENTRIES as u64 + 5) {
            history
                .record_at(&root, "b.ts", &format!("v{i}"), Label::Save, 10 + i)
                .unwrap();
        }
        let list = history.list(&root, "b.ts");
        assert_eq!(list.len(), MAX_ENTRIES);
        assert_eq!(history.read(&root, "b.ts", &list[0].id).unwrap(), "v104");
        // Much later: every older version goes, the new one stays.
        history
            .record_at(&root, "b.ts", "late", Label::Save, MAX_AGE_MS + 1_000)
            .unwrap();
        let list = history.list(&root, "b.ts");
        assert_eq!(list.len(), 1);
        assert_eq!(history.read(&root, "b.ts", &list[0].id).unwrap(), "late");
    }

    #[test]
    fn skips_large_texts() {
        let (_dir, history, root) = setup();
        let big = "x".repeat(MAX_TEXT + 1);
        assert!(history
            .record(&root, "big.json", &big, Label::Save)
            .unwrap()
            .is_none());
        assert!(history.list(&root, "big.json").is_empty());
    }
}
