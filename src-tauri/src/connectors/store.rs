//! Settings of the connectors: `connectors.json` without secrets, every secret field (`token`…)
//! in the OS keychain under `connector:<id>:<path>` (rules of the kit's `credentials`, as Inkoi's
//! `secrets.rs`). Secrets that disappeared from a configuration (site removed, other kind of
//! authentication) are deleted from the keychain.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use bestiaire_connectors::credentials::{fill_secrets, secret_entries, strip_secrets};
use bestiaire_connectors::{Error, ErrorCode};
use bestiaire_secrets::SecretStore;
use serde_json::Value;

pub struct ConfigStore {
    path: PathBuf,
    secrets: Arc<dyn SecretStore>,
    /// Serialises the read-modify-write of the file.
    lock: Mutex<()>,
}

/// Failure to write the settings file: reported as a connector failure, with the reason.
fn io_error(error: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Failed).detail(error)
}

impl ConfigStore {
    pub fn new(path: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            path,
            secrets,
            lock: Mutex::new(()),
        }
    }

    pub fn secrets(&self) -> &dyn SecretStore {
        self.secrets.as_ref()
    }

    fn read(&self) -> BTreeMap<String, Value> {
        std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Saved settings of a connector, secrets put back from the keychain (left empty when it
    /// is unavailable: the settings stay usable without their tokens).
    pub fn load(&self, id: &str) -> Option<Value> {
        let mut value = self.read().remove(id)?;
        let _ = fill_secrets(id, &mut value, self.secrets.as_ref());
        Some(value)
    }

    /// Saves settings as returned by the connector (secrets included): secrets to the keychain,
    /// the rest to the file (atomic write).
    pub fn save(&self, id: &str, config: &Value) -> Result<(), Error> {
        let _guard = self.lock.lock().unwrap_or_else(|p| p.into_inner());
        let mut all = self.read();
        let current = secret_entries(id, config);
        for (key, secret) in &current {
            match secret {
                Some(secret) => self.secrets.set(key, secret)?,
                None => self.secrets.delete(key)?,
            }
        }
        if let Some(previous) = all.get(id) {
            for (key, _) in secret_entries(id, previous) {
                if !current.iter().any(|(k, _)| *k == key) {
                    self.secrets.delete(&key)?;
                }
            }
        }
        let mut stripped = config.clone();
        strip_secrets(&mut stripped);
        all.insert(id.to_owned(), stripped);
        write_json(&self.path, &all)
    }
}

/// Writes JSON next to the target then renames it (never a half-written file).
pub fn write_json(path: &std::path::Path, value: &impl serde::Serialize) -> Result<(), Error> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io_error)?;
    }
    let text = serde_json::to_string_pretty(value).map_err(io_error)?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(io_error)?;
    std::fs::rename(&temp, path).map_err(io_error)
}
