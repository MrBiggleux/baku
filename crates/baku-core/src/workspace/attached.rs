//! Folders attached to a workspace (issue #38, like Rider's "Attach Existing Folder"): a
//! front-end `UI/` next to an API solution, any folder on the disk. Baku keeps them in its own
//! application data (`workspaces.json`), keyed by the path of what was opened, and never writes
//! them into the user's `.sln` / `.csproj`.
//!
//! File format (other fields of an entry are kept as they are, for later settings):
//!
//! ```json
//! { "version": 1, "workspaces": { "/src/shop/Shop.sln": { "attached": [
//!   { "id": "k3x9a2", "name": "UI", "path": "/src/shop-ui" } ] } } }
//! ```

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Error, ErrorCode};

/// A folder attached to a workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachedFolder {
    /// Stable id (letters, digits, `-`, `_`): the UI addresses its files as `@<id>/<path>`.
    pub id: String,
    /// Label shown in the explorer (the folder name at first, renamed by the user).
    pub name: String,
    /// Absolute path of the folder.
    pub path: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct StoreFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    workspaces: BTreeMap<String, Value>,
}

/// Key of a workspace in the store: `/` separators, no final separator; without case on
/// Windows, whose paths ignore it.
pub fn workspace_key(path: &str) -> String {
    let key = path.trim().replace('\\', "/");
    let key = key.trim_end_matches('/').to_owned();
    if cfg!(windows) {
        key.to_lowercase()
    } else {
        key
    }
}

/// Checks the folders before they are saved: valid ids (they become part of paths in the UI),
/// distinct, a name, an absolute path.
fn check(folders: &[AttachedFolder]) -> Result<(), Error> {
    let mut ids = std::collections::HashSet::new();
    for folder in folders {
        let valid_id = !folder.id.is_empty()
            && folder.id.len() <= 32
            && folder
                .id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if !valid_id || !ids.insert(folder.id.as_str()) {
            return Err(Error::new(ErrorCode::InvalidData)
                .subject(folder.id.clone())
                .detail("invalid attached folder id"));
        }
        if folder.name.trim().is_empty() {
            return Err(Error::new(ErrorCode::InvalidName).subject(folder.name.clone()));
        }
        if !Path::new(&folder.path).is_absolute() {
            return Err(Error::new(ErrorCode::InvalidData)
                .subject(folder.path.clone())
                .detail("the path of an attached folder must be absolute"));
        }
    }
    Ok(())
}

/// The attached folders of every workspace, in one JSON file of the application data. Reads
/// and writes are serialised (one lock), writes are atomic.
pub struct AttachedStore {
    file: PathBuf,
    lock: Mutex<()>,
}

impl AttachedStore {
    pub fn new(file: impl Into<PathBuf>) -> Self {
        Self {
            file: file.into(),
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> StoreFile {
        // A missing or damaged file is an empty store: attached folders are a convenience,
        // opening the workspace must never fail because of them.
        std::fs::read(&self.file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Attached folders of a workspace (none when it has never had any).
    pub fn load(&self, workspace: &str) -> Vec<AttachedFolder> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        self.read()
            .workspaces
            .get(&workspace_key(workspace))
            .and_then(|entry| entry.get("attached"))
            .and_then(|list| serde_json::from_value(list.clone()).ok())
            .unwrap_or_default()
    }

    /// Replaces the attached folders of a workspace (an empty list forgets the workspace).
    pub fn save(&self, workspace: &str, folders: &[AttachedFolder]) -> Result<(), Error> {
        check(folders)?;
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut store = self.read();
        store.version = 1;
        let key = workspace_key(workspace);
        let mut entry = store
            .workspaces
            .remove(&key)
            .filter(Value::is_object)
            .unwrap_or_else(|| Value::Object(Default::default()));
        let map = entry.as_object_mut().expect("an object");
        if folders.is_empty() {
            map.remove("attached");
        } else {
            map.insert(
                "attached".into(),
                serde_json::to_value(folders)
                    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?,
            );
        }
        if !map.is_empty() {
            store.workspaces.insert(key, entry);
        }
        let text = serde_json::to_vec_pretty(&store)
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        self.write(&text)
    }

    /// Temporary file then rename: a crash never leaves a half-written store.
    fn write(&self, bytes: &[u8]) -> Result<(), Error> {
        let subject = || self.file.display().to_string();
        let dir = self
            .file
            .parent()
            .ok_or_else(|| Error::new(ErrorCode::Io).subject(subject()))?;
        std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(subject()))?;
        let temp = self
            .file
            .with_extension(format!("json.{}.tmp", std::process::id()));
        let result = (|| {
            let mut file = std::fs::File::create(&temp)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            std::fs::rename(&temp, &self.file)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        result.map_err(|e| Error::from(e).subject(subject()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(id: &str, name: &str, path: &Path) -> AttachedFolder {
        AttachedFolder {
            id: id.into(),
            name: name.into(),
            path: path.display().to_string(),
        }
    }

    #[test]
    fn saves_and_loads_by_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let store = AttachedStore::new(dir.path().join("baku").join("workspaces.json"));
        let ui = folder("ui1", "UI", &dir.path().join("ui"));
        assert!(store.load("/src/Shop.sln").is_empty());

        store
            .save("/src/Shop.sln", std::slice::from_ref(&ui))
            .unwrap();
        assert_eq!(store.load("/src/Shop.sln"), vec![ui.clone()]);
        // Same workspace written differently; another workspace has none.
        assert_eq!(store.load("/src/Shop.sln/"), vec![ui.clone()]);
        assert!(store.load("/src/Other.sln").is_empty());

        // A second store on the same file (next start) reads the same.
        let again = AttachedStore::new(dir.path().join("baku").join("workspaces.json"));
        assert_eq!(again.load("/src/Shop.sln"), vec![ui]);

        // Detaching everything forgets the workspace.
        store.save("/src/Shop.sln", &[]).unwrap();
        assert!(store.load("/src/Shop.sln").is_empty());
        let text =
            std::fs::read_to_string(dir.path().join("baku").join("workspaces.json")).unwrap();
        assert!(!text.contains("Shop.sln"));
    }

    #[test]
    fn keeps_other_fields_and_survives_a_damaged_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workspaces.json");
        std::fs::write(&file, "{ not json").unwrap();
        let store = AttachedStore::new(&file);
        assert!(store.load("/a.sln").is_empty());

        std::fs::write(
            &file,
            r#"{"version":1,"workspaces":{"/a.sln":{"later":true}}}"#,
        )
        .unwrap();
        let ui = folder("x", "UI", &dir.path().join("ui"));
        store.save("/a.sln", std::slice::from_ref(&ui)).unwrap();
        let value: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(value["workspaces"]["/a.sln"]["later"], Value::Bool(true));
        assert_eq!(store.load("/a.sln"), vec![ui]);
    }

    #[test]
    fn refuses_invalid_folders() {
        let dir = tempfile::tempdir().unwrap();
        let store = AttachedStore::new(dir.path().join("workspaces.json"));
        let path = dir.path().join("ui");
        let bad_id = folder("a/b", "UI", &path);
        assert!(store.save("/a.sln", &[bad_id]).is_err());
        let twice = [folder("a", "UI", &path), folder("a", "UI 2", &path)];
        assert!(store.save("/a.sln", &twice).is_err());
        let relative = AttachedFolder {
            id: "a".into(),
            name: "UI".into(),
            path: "ui".into(),
        };
        assert!(store.save("/a.sln", &[relative]).is_err());
        let unnamed = folder("a", " ", &path);
        assert_eq!(
            store.save("/a.sln", &[unnamed]).unwrap_err().code,
            ErrorCode::InvalidName
        );
    }
}
