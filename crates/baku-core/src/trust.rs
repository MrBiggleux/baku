//! Workspace trust (ADR 0023, finding H1 of the security audit of 2026-11-07): which folders
//! may run their code. Opening a repository only reads it; MSBuild, the language servers that run
//! build scripts, the builds, the tasks, the tests, the debugger and the shells start in a folder
//! the user trusts, and nowhere else.
//!
//! The check is made here, where the processes start ([`require`]), not in the UI: a command that
//! forgets to ask is refused, it does not run. A guard test (`tests/trust_guard.rs`) lists every
//! file of the engine that starts a process.
//!
//! A decision applies to the folder and what it contains; the nearest one wins, so that a
//! restricted folder inside a trusted one stays restricted. Paths are compared once resolved
//! (links, `..`, case on Windows and macOS).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

use serde::{Deserialize, Serialize};

use crate::{Error, ErrorCode};

/// What the user decided for a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TrustDecision {
    /// Its code may run.
    Trusted,
    /// Only read and edited (restricted mode).
    Restricted,
}

/// Trust of a folder, with the decision of the nearest parent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TrustStatus {
    Trusted,
    Restricted,
    /// Never decided: restricted until the user says otherwise.
    Unknown,
}

/// A decision of the list shown in the settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustedFolder {
    pub path: String,
    pub decision: TrustDecision,
}

/// `trust.json`, in the configuration folder of Baku.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Saved {
    #[serde(default)]
    folders: BTreeMap<String, TrustDecision>,
}

#[derive(Debug, Default)]
struct State {
    decisions: BTreeMap<PathBuf, TrustDecision>,
    /// Folders asked about although a parent is trusted (files downloaded from the internet).
    pending: Vec<PathBuf>,
}

/// Decisions of the user, saved outside every workspace: a repository cannot trust itself.
#[derive(Debug)]
pub struct TrustStore {
    file: PathBuf,
    /// Baku's own folders (generated MSBuild files, caches), always trusted.
    own: Vec<PathBuf>,
    state: RwLock<State>,
}

/// The folder with its links and `..` resolved; `None` when it does not exist.
fn resolved(path: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(path).ok()
}

impl TrustStore {
    /// Reads the decisions of `file`; none when it is missing or unreadable (everything is then
    /// asked again, never trusted by accident).
    pub fn new(file: PathBuf, own: impl IntoIterator<Item = PathBuf>) -> Self {
        let saved: Saved = std::fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let decisions = saved
            .folders
            .into_iter()
            .map(|(path, decision)| (PathBuf::from(path), decision))
            .collect();
        Self {
            file,
            own: own.into_iter().collect(),
            state: RwLock::new(State {
                decisions,
                pending: Vec::new(),
            }),
        }
    }

    /// Trust of a folder (or of the folder of a file).
    pub fn status(&self, path: &Path) -> TrustStatus {
        // A folder that cannot be resolved is not known: never trusted by its text.
        let Some(path) = resolved(path) else {
            return TrustStatus::Unknown;
        };
        // Created on first use: resolved here rather than when the store is made.
        if self
            .own
            .iter()
            .filter_map(|own| resolved(own))
            .any(|own| path.starts_with(own))
        {
            return TrustStatus::Trusted;
        }
        let state = self.state.read().unwrap_or_else(|e| e.into_inner());
        for folder in path.ancestors() {
            match state.decisions.get(folder) {
                Some(TrustDecision::Trusted) => return TrustStatus::Trusted,
                Some(TrustDecision::Restricted) => return TrustStatus::Restricted,
                None if state.pending.iter().any(|p| p == folder) => return TrustStatus::Unknown,
                None => {}
            }
        }
        TrustStatus::Unknown
    }

    /// Trust of a workspace being opened: `opened` is the folder or the solution the user chose.
    /// One that comes from the internet is asked about even inside a trusted folder: an archive
    /// unpacked in `~/source` is not the user's code.
    pub fn open(&self, root: &Path, opened: &Path) -> TrustStatus {
        if let Some(root) = resolved(root) {
            let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
            if !state.decisions.contains_key(&root)
                && !state.pending.contains(&root)
                && from_internet(opened)
            {
                state.pending.push(root);
            }
        }
        self.status(root)
    }

    /// Records a decision for a folder (`None`: forgets it), and saves it.
    pub fn set(&self, path: &Path, decision: Option<TrustDecision>) -> Result<(), Error> {
        // A folder deleted since is still forgotten, by the path of the list.
        let folder = match (resolved(path), decision) {
            (Some(folder), _) => folder,
            (None, None) => path.to_owned(),
            (None, Some(_)) => {
                return Err(Error::new(ErrorCode::NotFound).subject(path.display().to_string()))
            }
        };
        let mut state = self.state.write().unwrap_or_else(|e| e.into_inner());
        let mut decisions = state.decisions.clone();
        match decision {
            Some(decision) => decisions.insert(folder.clone(), decision),
            None => decisions.remove(&folder),
        };
        self.save(&decisions)?;
        state.decisions = decisions;
        if decision.is_some() {
            state.pending.retain(|p| *p != folder);
        }
        Ok(())
    }

    /// Every decision, by path.
    pub fn list(&self) -> Vec<TrustedFolder> {
        let state = self.state.read().unwrap_or_else(|e| e.into_inner());
        state
            .decisions
            .iter()
            .map(|(path, decision)| TrustedFolder {
                path: path.display().to_string(),
                decision: *decision,
            })
            .collect()
    }

    /// Written whole beside the file, then renamed: never half a list.
    fn save(&self, decisions: &BTreeMap<PathBuf, TrustDecision>) -> Result<(), Error> {
        let saved = Saved {
            folders: decisions
                .iter()
                .map(|(path, decision)| (path.to_string_lossy().into_owned(), *decision))
                .collect(),
        };
        let failed = |e: std::io::Error| Error::from(e).subject(self.file.display().to_string());
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir).map_err(failed)?;
        }
        let text = serde_json::to_vec_pretty(&saved)
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        let staged = self.file.with_extension("json.new");
        std::fs::write(&staged, text).map_err(failed)?;
        std::fs::rename(&staged, &self.file).map_err(failed)
    }
}

/// Decisions of the running application.
static STORE: OnceLock<TrustStore> = OnceLock::new();

/// Turns the check on, before anything else of the application starts. Without it (unit tests,
/// benchmarks: the engine alone, on its own fixtures) every folder may run its code.
pub fn install(store: TrustStore) -> &'static TrustStore {
    STORE.get_or_init(|| store)
}

/// The decisions of the application, once [`install`]ed.
pub fn store() -> Option<&'static TrustStore> {
    STORE.get()
}

/// Whether the code of a folder may run.
pub fn is_trusted(path: &Path) -> bool {
    store().is_none_or(|store| store.status(path) == TrustStatus::Trusted)
}

/// `workspace-untrusted` (subject: the folder) unless its code may run. Called where a process
/// starts in a folder of the user, or reads one.
pub fn require(path: &Path) -> Result<(), Error> {
    if is_trusted(path) {
        Ok(())
    } else {
        Err(Error::new(ErrorCode::WorkspaceUntrusted).subject(path.display().to_string()))
    }
}

/// Files looked at in a folder to tell whether it was unpacked from a download.
const MARKED_SAMPLE: usize = 64;

/// The file, or one of the files of the folder, carries the mark of a download: Mark of the Web on
/// Windows (kept by the Explorer when it unpacks an archive), quarantine on macOS.
pub fn from_internet(path: &Path) -> bool {
    if marked(path) {
        return true;
    }
    std::fs::read_dir(path).is_ok_and(|entries| {
        entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .take(MARKED_SAMPLE)
            .any(|e| marked(&e.path()))
    })
}

#[cfg(windows)]
fn marked(path: &Path) -> bool {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    std::fs::read(PathBuf::from(stream))
        .is_ok_and(|bytes| internet_zone(&String::from_utf8_lossy(&bytes)))
}

#[cfg(target_os = "macos")]
fn marked(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: both strings end with a NUL; a null buffer of size 0 only asks for the length.
    let length = unsafe {
        libc::getxattr(
            path.as_ptr(),
            c"com.apple.quarantine".as_ptr(),
            std::ptr::null_mut(),
            0,
            0,
            0,
        )
    };
    length > 0
}

/// Linux has no such mark.
#[cfg(not(any(windows, target_os = "macos")))]
fn marked(_path: &Path) -> bool {
    false
}

/// `ZoneId=3` (internet) or `4` (restricted sites) of a `Zone.Identifier` stream.
#[cfg_attr(not(windows), allow(dead_code))]
fn internet_zone(text: &str) -> bool {
    text.lines()
        .filter_map(|line| line.trim().strip_prefix("ZoneId="))
        .any(|zone| matches!(zone.trim(), "3" | "4"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(dir: &Path) -> TrustStore {
        TrustStore::new(dir.join("config/trust.json"), [dir.join("cache")])
    }

    fn folder(path: PathBuf) -> PathBuf {
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn an_unknown_folder_is_not_trusted() {
        let dir = tempfile::tempdir().unwrap();
        let repo = folder(dir.path().join("repo"));
        assert_eq!(store(dir.path()).status(&repo), TrustStatus::Unknown);
        assert_eq!(
            store(dir.path()).status(&dir.path().join("missing")),
            TrustStatus::Unknown
        );
    }

    #[test]
    fn a_decision_covers_the_content_and_the_nearest_one_wins() {
        let dir = tempfile::tempdir().unwrap();
        let source = folder(dir.path().join("source"));
        let shop = folder(source.join("shop/src"));
        let cloned = folder(source.join("cloned/src"));
        let beside = folder(dir.path().join("source-other"));
        let store = store(dir.path());
        store.set(&source, Some(TrustDecision::Trusted)).unwrap();
        store
            .set(&source.join("cloned"), Some(TrustDecision::Restricted))
            .unwrap();
        assert_eq!(store.status(&shop), TrustStatus::Trusted);
        assert_eq!(store.status(&cloned), TrustStatus::Restricted);
        // A name that starts the same is another folder.
        assert_eq!(store.status(&beside), TrustStatus::Unknown);
    }

    #[test]
    fn decisions_are_saved_and_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        let repo = folder(dir.path().join("repo"));
        store(dir.path())
            .set(&repo, Some(TrustDecision::Trusted))
            .unwrap();
        let again = store(dir.path());
        assert_eq!(again.status(&repo), TrustStatus::Trusted);
        let listed = again.list();
        assert_eq!(listed.len(), 1);
        // Forgotten by the path of the list, even once the folder is gone.
        std::fs::remove_dir(&repo).unwrap();
        again.set(Path::new(&listed[0].path), None).unwrap();
        assert!(store(dir.path()).list().is_empty());
    }

    #[test]
    fn a_damaged_file_trusts_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let repo = folder(dir.path().join("repo"));
        folder(dir.path().join("config"));
        std::fs::write(dir.path().join("config/trust.json"), "{ not json").unwrap();
        assert_eq!(store(dir.path()).status(&repo), TrustStatus::Unknown);
    }

    #[test]
    fn own_folders_are_trusted_once_they_exist() {
        let dir = tempfile::tempdir().unwrap();
        let store = store(dir.path());
        let generated = folder(dir.path().join("cache/netfx/1"));
        assert_eq!(store.status(&generated), TrustStatus::Trusted);
    }

    #[test]
    fn dots_do_not_leave_a_trusted_folder() {
        let dir = tempfile::tempdir().unwrap();
        let trusted = folder(dir.path().join("trusted"));
        folder(dir.path().join("evil"));
        let store = store(dir.path());
        store.set(&trusted, Some(TrustDecision::Trusted)).unwrap();
        assert_eq!(store.status(&trusted.join("../evil")), TrustStatus::Unknown);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_another_folder_is_that_folder() {
        let dir = tempfile::tempdir().unwrap();
        let trusted = folder(dir.path().join("trusted"));
        let evil = folder(dir.path().join("evil"));
        std::os::unix::fs::symlink(&evil, trusted.join("link")).unwrap();
        let store = store(dir.path());
        store.set(&trusted, Some(TrustDecision::Trusted)).unwrap();
        assert_eq!(store.status(&trusted.join("link")), TrustStatus::Unknown);
    }

    #[test]
    fn a_download_is_asked_about_inside_a_trusted_folder() {
        let dir = tempfile::tempdir().unwrap();
        let source = folder(dir.path().join("source"));
        let unpacked = folder(source.join("unpacked"));
        let store = store(dir.path());
        store.set(&source, Some(TrustDecision::Trusted)).unwrap();
        // What `open` records for a marked folder (no mark can be written on every system).
        let real = resolved(&unpacked).unwrap();
        store.state.write().unwrap().pending.push(real);
        assert_eq!(store.status(&unpacked), TrustStatus::Unknown);
        store.set(&unpacked, Some(TrustDecision::Trusted)).unwrap();
        assert_eq!(store.status(&unpacked), TrustStatus::Trusted);
    }

    #[test]
    fn reads_the_zone_of_a_download() {
        assert!(internet_zone(
            "[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://example.com/a.zip\r\n"
        ));
        assert!(!internet_zone("[ZoneTransfer]\r\nZoneId=1\r\n"));
        assert!(!internet_zone(""));
    }
}
