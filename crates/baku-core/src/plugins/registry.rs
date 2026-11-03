//! Installed plugins and their state (ADR 0010): built-in plugins read from the application
//! resources, user plugins installed into Baku's data folder (from a folder or a `.bakuplugin`
//! zip), and one state file in Baku's configuration folder (`plugins.json`): enabled per user and
//! per workspace, approved permissions, settings. Plugins are **disabled by default**.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::manifest::{is_item_id, Manifest, SettingContribution, SettingType, MANIFEST_FILE};
use super::permissions::Permissions;
use crate::{Error, ErrorCode};

/// Languages of a plugin's own texts (`locales/<language>.json`).
pub const LOCALES: &[&str] = &["en", "fr", "sr"];
/// Largest package or folder installed, and its number of files.
const MAX_PACKAGE_BYTES: u64 = 200 * 1024 * 1024;
const MAX_PACKAGE_FILES: usize = 10_000;
/// Largest entry module given to the worker.
const MAX_ENTRY_BYTES: u64 = 16 * 1024 * 1024;
const MAX_LOCALE_BYTES: u64 = 512 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PluginSource {
    /// Shipped with Baku (application resources); cannot be uninstalled.
    Builtin,
    /// Installed by the user.
    User,
}

/// A plugin as the UI lists it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    pub manifest: Manifest,
    pub source: PluginSource,
    /// Absolute folder of the plugin.
    pub dir: String,
    /// Enabled for the user (every workspace unless one says otherwise).
    pub enabled: bool,
    /// Choice of the workspace asked about (`None`: it follows the user's).
    pub workspace_enabled: Option<bool>,
    /// Enabled in that workspace, all things considered (and its permissions approved).
    pub active: bool,
    /// Permissions approved by the user (`None`: never enabled).
    pub approved: Option<Permissions>,
    /// The manifest asks for more than was approved: enabling it asks again.
    pub needs_approval: bool,
    /// Values of its settings (secrets excepted: they are in the keychain).
    pub settings: BTreeMap<String, Value>,
    /// Its own texts, by language.
    pub locales: BTreeMap<String, BTreeMap<String, String>>,
}

/// A folder that does not hold a valid plugin (listed so that it can be removed).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrokenPlugin {
    pub dir: String,
    pub source: PluginSource,
    pub error: Error,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginList {
    pub plugins: Vec<PluginInfo>,
    pub broken: Vec<BrokenPlugin>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginState {
    #[serde(default)]
    enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    approved: Option<Permissions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    approved_version: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    settings: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct StateFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    plugins: BTreeMap<String, PluginState>,
    /// Workspace path → plugin id → enabled there.
    #[serde(default)]
    workspaces: BTreeMap<String, BTreeMap<String, bool>>,
}

/// An enabled plugin, with what the core checks its requests against.
#[derive(Debug, Clone)]
pub struct ActivePlugin {
    pub manifest: Manifest,
    pub dir: PathBuf,
    pub source: PluginSource,
    /// The approved permissions (they cover the manifest's).
    pub permissions: Permissions,
    pub settings: BTreeMap<String, Value>,
}

/// How a workspace is named in the state file: what was opened, `/` separators (no case on
/// Windows), as `AttachedStore`.
fn workspace_key(path: &str) -> String {
    let key = path.replace('\\', "/");
    if cfg!(windows) {
        key.to_lowercase()
    } else {
        key
    }
}

pub struct PluginRegistry {
    builtin_dir: Option<PathBuf>,
    user_dir: PathBuf,
    state_path: PathBuf,
    cache_dir: PathBuf,
    baku_version: String,
    /// Read once, then kept (written through on every change).
    state: Mutex<Option<StateFile>>,
}

fn io(subject: &Path) -> impl Fn(std::io::Error) -> Error + '_ {
    move |e| Error::from(e).subject(subject.display().to_string())
}

/// A value of the setting's type (secrets are never values: they go to the keychain).
fn value_fits(setting: &SettingContribution, value: &Value) -> bool {
    match setting.kind {
        SettingType::Boolean => value.is_boolean(),
        SettingType::Number => value.is_number(),
        SettingType::Secret => false,
        SettingType::Enum => setting
            .options
            .iter()
            .any(|o| value.as_str() == Some(&o.value)),
        SettingType::String => value.is_string(),
        SettingType::Url => value
            .as_str()
            .is_some_and(|v| v.is_empty() || v.starts_with("https://") || v.starts_with("http://")),
        // Objects with a unique `id` and declared fields only (an empty or `null` field is
        // unset).
        SettingType::List => {
            let Some(items) = value.as_array() else {
                return false;
            };
            let mut seen = std::collections::HashSet::new();
            items.len() <= 100
                && items.iter().all(|item| {
                    let Some(object) = item.as_object() else {
                        return false;
                    };
                    object
                        .get("id")
                        .and_then(Value::as_str)
                        .is_some_and(|id| is_item_id(id) && seen.insert(id.to_owned()))
                        && object.iter().all(|(key, v)| {
                            key == "id"
                                || setting.field(key).is_some_and(|f| {
                                    v.is_null()
                                        || (f.kind == SettingType::Secret && v.as_str() == Some(""))
                                        || value_fits(f, v)
                                })
                        })
                })
        }
    }
}

impl PluginRegistry {
    pub fn new(
        builtin_dir: Option<PathBuf>,
        user_dir: PathBuf,
        state_path: PathBuf,
        cache_dir: PathBuf,
        baku_version: &str,
    ) -> Self {
        Self {
            builtin_dir,
            user_dir,
            state_path,
            cache_dir,
            baku_version: baku_version.to_owned(),
            state: Mutex::new(None),
        }
    }

    fn with_state<T>(&self, change: impl FnOnce(&mut StateFile) -> T) -> T {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let state = guard.get_or_insert_with(|| {
            // A damaged file reads as empty: plugins are then disabled, which is safe.
            fs::read_to_string(&self.state_path)
                .ok()
                .and_then(|text| serde_json::from_str(&text).ok())
                .unwrap_or_default()
        });
        change(state)
    }

    fn save(&self, state: &StateFile) -> Result<(), Error> {
        let dir = self.state_path.parent().unwrap_or_else(|| Path::new("."));
        fs::create_dir_all(dir).map_err(io(dir))?;
        let mut file = state.clone();
        file.version = 1;
        let text = serde_json::to_string_pretty(&file)
            .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
        let temp = self.state_path.with_extension("json.tmp");
        fs::write(&temp, text).map_err(io(&temp))?;
        fs::rename(&temp, &self.state_path).map_err(io(&self.state_path))
    }

    fn update(&self, change: impl FnOnce(&mut StateFile)) -> Result<(), Error> {
        let state = self.with_state(|state| {
            change(state);
            state.clone()
        });
        self.save(&state)
    }

    /// Plugin folders: built-in ones first.
    fn folders(&self) -> Vec<(PathBuf, PluginSource)> {
        let mut out = Vec::new();
        for (root, source) in [
            (self.builtin_dir.as_deref(), PluginSource::Builtin),
            (Some(self.user_dir.as_path()), PluginSource::User),
        ] {
            let Some(root) = root else { continue };
            let Ok(entries) = fs::read_dir(root) else {
                continue;
            };
            let mut dirs: Vec<PathBuf> = entries
                .filter_map(Result::ok)
                .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
                .map(|e| e.path())
                .filter(|p| p.join(MANIFEST_FILE).is_file())
                .collect();
            dirs.sort();
            out.extend(dirs.into_iter().map(|d| (d, source)));
        }
        out
    }

    /// Reads and validates the manifest of a folder (its entry module must exist).
    pub fn read_manifest(&self, dir: &Path) -> Result<Manifest, Error> {
        let path = dir.join(MANIFEST_FILE);
        let text = fs::read_to_string(&path).map_err(|e| {
            Error::new(ErrorCode::PluginInvalid)
                .subject(MANIFEST_FILE)
                .detail(e)
        })?;
        let manifest = Manifest::parse(&text, &self.baku_version)?;
        if let Some(main) = &manifest.main {
            if !dir.join(main).is_file() {
                return Err(Error::new(ErrorCode::PluginInvalid)
                    .subject("main")
                    .detail(format!("{main} not found")));
            }
        }
        Ok(manifest)
    }

    fn locales(dir: &Path) -> BTreeMap<String, BTreeMap<String, String>> {
        let mut out = BTreeMap::new();
        for language in LOCALES {
            let path = dir.join("locales").join(format!("{language}.json"));
            let small = fs::metadata(&path).is_ok_and(|m| m.len() <= MAX_LOCALE_BYTES);
            if let Some(texts) = small
                .then(|| fs::read_to_string(&path).ok())
                .flatten()
                .and_then(|t| serde_json::from_str::<BTreeMap<String, String>>(&t).ok())
            {
                out.insert((*language).to_owned(), texts);
            }
        }
        out
    }

    fn info(
        &self,
        manifest: Manifest,
        dir: &Path,
        source: PluginSource,
        state: &StateFile,
        workspace: Option<&str>,
    ) -> PluginInfo {
        let own = state.plugins.get(&manifest.id).cloned().unwrap_or_default();
        let workspace_enabled = workspace.and_then(|w| {
            state
                .workspaces
                .get(&workspace_key(w))
                .and_then(|m| m.get(&manifest.id).copied())
        });
        let needs_approval = !own
            .approved
            .as_ref()
            .is_some_and(|a| a.covers(&manifest.permissions));
        let enabled_here = workspace_enabled.unwrap_or(own.enabled);
        PluginInfo {
            source,
            dir: dir.display().to_string(),
            enabled: own.enabled,
            workspace_enabled,
            active: enabled_here && !needs_approval,
            approved: own.approved,
            needs_approval,
            settings: own.settings,
            locales: Self::locales(dir),
            manifest,
        }
    }

    /// Every plugin, with its state for `workspace` (what a tab opened), and the broken folders.
    pub fn list(&self, workspace: Option<&str>) -> PluginList {
        let state = self.with_state(|s| s.clone());
        let mut list = PluginList::default();
        let mut seen = std::collections::HashSet::new();
        for (dir, source) in self.folders() {
            match self.read_manifest(&dir) {
                // A user plugin cannot shadow a built-in one (install refuses it anyway).
                Ok(manifest) if seen.insert(manifest.id.clone()) => list
                    .plugins
                    .push(self.info(manifest, &dir, source, &state, workspace)),
                Ok(manifest) => list.broken.push(BrokenPlugin {
                    dir: dir.display().to_string(),
                    source,
                    error: Error::new(ErrorCode::AlreadyExists).subject(manifest.id),
                }),
                Err(error) => list.broken.push(BrokenPlugin {
                    dir: dir.display().to_string(),
                    source,
                    error,
                }),
            }
        }
        list
    }

    fn find(&self, id: &str) -> Result<(Manifest, PathBuf, PluginSource), Error> {
        for (dir, source) in self.folders() {
            if let Ok(manifest) = self.read_manifest(&dir) {
                if manifest.id == id {
                    return Ok((manifest, dir, source));
                }
            }
        }
        Err(Error::new(ErrorCode::NotFound).subject(id))
    }

    /// One plugin, as listed.
    pub fn get(&self, id: &str, workspace: Option<&str>) -> Result<PluginInfo, Error> {
        let (manifest, dir, source) = self.find(id)?;
        let state = self.with_state(|s| s.clone());
        Ok(self.info(manifest, &dir, source, &state, workspace))
    }

    /// The plugin, if it is enabled for `workspace` (for the user, or in any workspace, when
    /// `None`) with its permissions approved; `plugin-disabled` otherwise. Every request of a
    /// plugin through the core starts with this check.
    pub fn active(&self, id: &str, workspace: Option<&str>) -> Result<ActivePlugin, Error> {
        let (manifest, dir, source) = self.find(id)?;
        let state = self.with_state(|s| s.clone());
        let own = state.plugins.get(id).cloned().unwrap_or_default();
        let enabled = match workspace {
            Some(w) => state
                .workspaces
                .get(&workspace_key(w))
                .and_then(|m| m.get(id).copied())
                .unwrap_or(own.enabled),
            None => {
                own.enabled
                    || state
                        .workspaces
                        .values()
                        .any(|m| m.get(id).copied() == Some(true))
            }
        };
        let approved = own
            .approved
            .filter(|a| a.covers(&manifest.permissions))
            .ok_or_else(|| Error::new(ErrorCode::PluginDisabled).subject(id))?;
        if !enabled {
            return Err(Error::new(ErrorCode::PluginDisabled).subject(id));
        }
        Ok(ActivePlugin {
            manifest,
            dir,
            source,
            permissions: approved,
            settings: own.settings,
        })
    }

    /// Enables or disables a plugin for the user (`workspace` `None`) or in one workspace
    /// (`enabled` `None` there: follow the user's choice again). Enabling with `approve` records
    /// the manifest's permissions as approved; enabling a plugin whose permissions are not
    /// approved is refused (`plugin-disabled`).
    pub fn set_enabled(
        &self,
        id: &str,
        workspace: Option<&str>,
        enabled: Option<bool>,
        approve: bool,
    ) -> Result<PluginInfo, Error> {
        let (manifest, _, _) = self.find(id)?;
        let mut refused = false;
        self.update(|state| {
            let own = state.plugins.entry(id.to_owned()).or_default();
            if approve {
                own.approved = Some(manifest.permissions.clone());
                own.approved_version = Some(manifest.version.clone());
            }
            let covered = own
                .approved
                .as_ref()
                .is_some_and(|a| a.covers(&manifest.permissions));
            if enabled == Some(true) && !covered {
                refused = true;
                return;
            }
            match workspace {
                None => own.enabled = enabled.unwrap_or(false),
                Some(w) => {
                    let map = state.workspaces.entry(workspace_key(w)).or_default();
                    match enabled {
                        Some(on) => {
                            map.insert(id.to_owned(), on);
                        }
                        None => {
                            map.remove(id);
                        }
                    }
                    if map.is_empty() {
                        state.workspaces.remove(&workspace_key(w));
                    }
                }
            }
        })?;
        if refused {
            return Err(Error::new(ErrorCode::PluginDisabled)
                .subject(id)
                .detail("permissions not approved"));
        }
        self.get(id, workspace)
    }

    /// Saves settings of a plugin: declared keys only, of their type; secrets never (they go to
    /// the keychain). Only the user changes them (Settings › Plugins): a plugin reads them.
    /// Saves settings typed by the user (`null` removes one). Returns the keychain names of the
    /// secret fields of the `list` items that were removed, for the caller to delete.
    pub fn set_settings(
        &self,
        id: &str,
        values: BTreeMap<String, Value>,
    ) -> Result<Vec<String>, Error> {
        let (manifest, _, _) = self.find(id)?;
        let mut orphans = Vec::new();
        let previous = self.with_state(|state| state.plugins.get(id).map(|p| p.settings.clone()));
        for (key, value) in &values {
            let setting = manifest.setting(key).ok_or_else(|| {
                Error::new(ErrorCode::PluginInvalid)
                    .subject(format!("settings.{key}"))
                    .detail("unknown setting")
            })?;
            if !value.is_null() && !value_fits(setting, value) {
                return Err(Error::new(ErrorCode::PluginInvalid)
                    .subject(format!("settings.{key}"))
                    .detail("value of the wrong type"));
            }
            if setting.kind == SettingType::List {
                let ids = |v: Option<&Value>| -> Vec<String> {
                    v.and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .filter_map(|item| item["id"].as_str().map(str::to_owned))
                        .collect()
                };
                let kept = ids(Some(value));
                for old in ids(previous.as_ref().and_then(|p| p.get(key))) {
                    if !kept.contains(&old) {
                        for field in &setting.fields {
                            if field.kind == SettingType::Secret {
                                orphans.push(format!("{key}.{old}.{}", field.key));
                            }
                        }
                    }
                }
            }
        }
        self.update(|state| {
            let own = state.plugins.entry(id.to_owned()).or_default();
            for (key, value) in values {
                if value.is_null() {
                    own.settings.remove(&key);
                } else {
                    own.settings.insert(key, value);
                }
            }
        })?;
        Ok(orphans)
    }

    /// Source of the entry module, for the worker (only an active plugin's).
    pub fn entry_source(&self, id: &str, workspace: Option<&str>) -> Result<String, Error> {
        let active = self.active(id, workspace)?;
        let main = active.manifest.main.as_deref().ok_or_else(|| {
            Error::new(ErrorCode::PluginInvalid)
                .subject("main")
                .detail("no worker module")
        })?;
        let path = active.dir.join(main);
        let size = fs::metadata(&path).map_err(io(&path))?.len();
        if size > MAX_ENTRY_BYTES {
            return Err(Error::new(ErrorCode::TooLarge).subject(main));
        }
        fs::read_to_string(&path).map_err(io(&path))
    }

    /// Cache folder of a plugin for a workspace root (created): `<cache>/<id>/<hash of root>`.
    pub fn cache_dir(&self, id: &str, root: &str) -> Result<PathBuf, Error> {
        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        workspace_key(root).hash(&mut hasher);
        let dir = self
            .cache_dir
            .join(id)
            .join(format!("{:016x}", hasher.finish()));
        fs::create_dir_all(&dir).map_err(io(&dir))?;
        Ok(dir)
    }

    /// Installs a plugin from a folder or a `.bakuplugin` zip (manifest at its root, or in its
    /// only top folder). An installed version is replaced; its state is kept (permissions are
    /// approved again if the new version asks for more). A built-in plugin's id is refused.
    pub fn install(&self, source: &Path) -> Result<PluginInfo, Error> {
        fs::create_dir_all(&self.user_dir).map_err(io(&self.user_dir))?;
        let staging = self
            .user_dir
            .join(format!(".install-{}", std::process::id()));
        let _ = fs::remove_dir_all(&staging);
        let result = (|| {
            if source.is_dir() {
                copy_tree(source, &staging, &mut Budget::default())?;
            } else {
                let cancel = AtomicBool::new(false);
                crate::tools::unpack(
                    source,
                    crate::tools::ArchiveKind::Zip,
                    "",
                    &staging,
                    &cancel,
                )
                .map_err(|e| {
                    Error::new(ErrorCode::PluginInvalid)
                        .subject(source.display().to_string())
                        .detail(e)
                })?;
                check_size(&staging)?;
            }
            // A zip of the folder itself: its manifest is one level down.
            let root = if staging.join(MANIFEST_FILE).is_file() {
                staging.clone()
            } else {
                let mut dirs = fs::read_dir(&staging)
                    .map_err(io(&staging))?
                    .filter_map(Result::ok)
                    .map(|e| e.path())
                    .filter(|p| p.is_dir());
                match (dirs.next(), dirs.next()) {
                    (Some(only), None) if only.join(MANIFEST_FILE).is_file() => only,
                    _ => {
                        return Err(Error::new(ErrorCode::PluginInvalid)
                            .subject(MANIFEST_FILE)
                            .detail("not found"))
                    }
                }
            };
            let manifest = self.read_manifest(&root)?;
            let builtin = self.folders().into_iter().any(|(dir, source)| {
                source == PluginSource::Builtin
                    && self.read_manifest(&dir).is_ok_and(|m| m.id == manifest.id)
            });
            if builtin {
                return Err(Error::new(ErrorCode::AlreadyExists).subject(manifest.id));
            }
            let target = self.user_dir.join(&manifest.id);
            let old = self.user_dir.join(format!(".old-{}", manifest.id));
            let _ = fs::remove_dir_all(&old);
            if target.exists() {
                fs::rename(&target, &old).map_err(io(&target))?;
            }
            fs::rename(&root, &target).map_err(io(&target))?;
            let _ = fs::remove_dir_all(&old);
            Ok(manifest.id)
        })();
        let _ = fs::remove_dir_all(&staging);
        let id = result?;
        self.get(&id, None)
    }

    /// Removes a user plugin, its state and its cache (its secrets are deleted by the caller,
    /// which holds the keychain). Built-in plugins can only be disabled.
    pub fn uninstall(&self, id: &str) -> Result<Manifest, Error> {
        let (manifest, dir, source) = self.find(id)?;
        if source == PluginSource::Builtin {
            return Err(Error::new(ErrorCode::PermissionDenied)
                .subject(id)
                .detail("built-in plugin"));
        }
        fs::remove_dir_all(&dir).map_err(io(&dir))?;
        let _ = fs::remove_dir_all(self.cache_dir.join(id));
        self.update(|state| {
            state.plugins.remove(id);
            for map in state.workspaces.values_mut() {
                map.remove(id);
            }
            state.workspaces.retain(|_, m| !m.is_empty());
        })?;
        Ok(manifest)
    }
}

#[derive(Default)]
struct Budget {
    bytes: u64,
    files: usize,
}

fn too_large() -> Error {
    Error::new(ErrorCode::PluginInvalid)
        .subject("package")
        .detail("more than 200 MiB or 10 000 files")
}

/// Copies a plugin folder (files and folders only: links are skipped, they could point
/// anywhere), within the size budget.
fn copy_tree(from: &Path, to: &Path, budget: &mut Budget) -> Result<(), Error> {
    fs::create_dir_all(to).map_err(io(to))?;
    for entry in fs::read_dir(from).map_err(io(from))? {
        let entry = entry.map_err(io(from))?;
        let kind = entry.file_type().map_err(io(from))?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            if entry.file_name() == ".git" || entry.file_name() == "node_modules" {
                continue;
            }
            copy_tree(&entry.path(), &target, budget)?;
        } else if kind.is_file() {
            budget.files += 1;
            budget.bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
            if budget.files > MAX_PACKAGE_FILES || budget.bytes > MAX_PACKAGE_BYTES {
                return Err(too_large());
            }
            fs::copy(entry.path(), &target).map_err(io(&target))?;
        }
    }
    Ok(())
}

fn check_size(dir: &Path) -> Result<(), Error> {
    fn walk(dir: &Path, budget: &mut Budget) -> Result<(), Error> {
        for entry in fs::read_dir(dir).map_err(io(dir))?.filter_map(Result::ok) {
            let path = entry.path();
            if path.is_dir() {
                walk(&path, budget)?;
            } else {
                budget.files += 1;
                budget.bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                if budget.files > MAX_PACKAGE_FILES || budget.bytes > MAX_PACKAGE_BYTES {
                    return Err(too_large());
                }
            }
        }
        Ok(())
    }
    walk(dir, &mut Budget::default())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Write;

    pub(crate) fn write_plugin(dir: &Path, manifest: &Value) {
        fs::create_dir_all(dir.join("locales")).unwrap();
        fs::write(dir.join(MANIFEST_FILE), manifest.to_string()).unwrap();
        fs::write(dir.join("main.js"), "definePlugin({ activate() {} });").unwrap();
        fs::write(dir.join("locales/en.json"), r#"{ "name": "Hello" }"#).unwrap();
    }

    pub(crate) fn hello(id: &str, network: &[&str]) -> Value {
        json!({
            "id": id,
            "name": "%name%",
            "version": "1.0.0",
            "license": "MIT",
            "engines": { "baku": ">=0.1.0", "api": "^1.0.0" },
            "main": "main.js",
            "activationEvents": ["onCommand:greet"],
            "contributes": {
                "commands": [{ "id": "greet", "title": "Greet" }],
                "settings": [{ "key": "greeting", "type": "string", "title": "Greeting" }]
            },
            "permissions": { "network": network }
        })
    }

    struct Fixture {
        _temp: tempfile::TempDir,
        registry: PluginRegistry,
        builtin: PathBuf,
        source: PathBuf,
    }

    fn fixture() -> Fixture {
        let temp = tempfile::tempdir().unwrap();
        let builtin = temp.path().join("resources/plugins");
        write_plugin(&builtin.join("baku.sample"), &hello("baku.sample", &[]));
        let source = temp.path().join("src/hello");
        write_plugin(&source, &hello("acme.hello", &["api.acme.dev"]));
        let registry = PluginRegistry::new(
            Some(builtin.clone()),
            temp.path().join("data/plugins"),
            temp.path().join("config/plugins.json"),
            temp.path().join("cache/plugins"),
            "0.1.0",
        );
        Fixture {
            _temp: temp,
            registry,
            builtin,
            source,
        }
    }

    #[test]
    fn built_in_plugins_are_listed_disabled() {
        let f = fixture();
        let list = f.registry.list(None);
        assert_eq!(list.plugins.len(), 1);
        let plugin = &list.plugins[0];
        assert_eq!(plugin.source, PluginSource::Builtin);
        assert!(!plugin.enabled && !plugin.active && plugin.needs_approval);
        assert_eq!(plugin.locales["en"]["name"], "Hello");
        assert_eq!(
            f.registry.active("baku.sample", None).unwrap_err().code,
            ErrorCode::PluginDisabled
        );
        assert!(f.registry.uninstall("baku.sample").is_err());
    }

    #[test]
    fn enabling_needs_the_approval_and_an_update_asking_more_needs_it_again() {
        let f = fixture();
        f.registry.install(&f.source).unwrap();
        let refused = f
            .registry
            .set_enabled("acme.hello", None, Some(true), false)
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PluginDisabled);
        let info = f
            .registry
            .set_enabled("acme.hello", None, Some(true), true)
            .unwrap();
        assert!(info.active && !info.needs_approval);
        assert!(f.registry.active("acme.hello", Some("/w")).is_ok());

        // Version 1.1 asks for another host: disabled until approved again.
        let mut manifest = hello("acme.hello", &["api.acme.dev", "evil.dev"]);
        manifest["version"] = json!("1.1.0");
        write_plugin(&f.source, &manifest);
        let info = f.registry.install(&f.source).unwrap();
        assert!(info.enabled && info.needs_approval && !info.active);
        assert_eq!(
            f.registry.active("acme.hello", None).unwrap_err().code,
            ErrorCode::PluginDisabled
        );
        let info = f
            .registry
            .set_enabled("acme.hello", None, Some(true), true)
            .unwrap();
        assert!(info.active);
    }

    #[test]
    fn enabled_per_workspace() {
        let f = fixture();
        f.registry
            .set_enabled("baku.sample", Some("/work/a"), Some(true), true)
            .unwrap();
        assert!(f.registry.active("baku.sample", Some("/work/a")).is_ok());
        assert!(f.registry.active("baku.sample", Some("/work/b")).is_err());
        assert!(f.registry.active("baku.sample", None).is_ok());
        // Enabled for the user, disabled in one workspace.
        f.registry
            .set_enabled("baku.sample", None, Some(true), false)
            .unwrap();
        f.registry
            .set_enabled("baku.sample", Some("/work/b"), Some(false), false)
            .unwrap();
        assert!(f.registry.active("baku.sample", Some("/work/b")).is_err());
        assert!(f.registry.active("baku.sample", Some("/work/c")).is_ok());
        let info = f.registry.get("baku.sample", Some("/work/b")).unwrap();
        assert_eq!(info.workspace_enabled, Some(false));
        // Back to the user's choice.
        f.registry
            .set_enabled("baku.sample", Some("/work/b"), None, false)
            .unwrap();
        assert!(f.registry.active("baku.sample", Some("/work/b")).is_ok());
        // The state survives a new registry (persisted).
        let again = PluginRegistry::new(
            Some(f.builtin.clone()),
            f.registry.user_dir.clone(),
            f.registry.state_path.clone(),
            f.registry.cache_dir.clone(),
            "0.1.0",
        );
        assert!(again.active("baku.sample", Some("/work/c")).is_ok());
    }

    #[test]
    fn settings_are_typed_and_secrets_never_stored() {
        let f = fixture();
        let mut values = BTreeMap::new();
        values.insert("greeting".to_owned(), json!("Hi"));
        f.registry.set_settings("baku.sample", values).unwrap();
        assert_eq!(
            f.registry.get("baku.sample", None).unwrap().settings["greeting"],
            "Hi"
        );
        let mut values = BTreeMap::new();
        values.insert("greeting".to_owned(), json!(3));
        assert!(f.registry.set_settings("baku.sample", values).is_err());
        let mut values = BTreeMap::new();
        values.insert("other".to_owned(), json!("x"));
        assert!(f.registry.set_settings("baku.sample", values).is_err());
    }

    #[test]
    fn list_settings_are_checked_and_removed_items_give_their_secrets_back() {
        let f = fixture();
        let mut manifest = hello("baku.sites", &[]);
        manifest["contributes"]["settings"] = json!([{
            "key": "sites", "type": "list", "title": "Sites", "fields": [
                { "key": "baseUrl", "type": "url", "title": "Address" },
                { "key": "token", "type": "secret", "title": "Token" },
                { "key": "local", "type": "boolean", "title": "Local" },
            ],
        }]);
        manifest["permissions"] = json!({
            "network": ["setting:sites.baseUrl"],
            "secrets": ["sites.*.token"],
        });
        write_plugin(&f.builtin.join("baku.sites"), &manifest);
        let set = |value: Value| {
            let mut values = BTreeMap::new();
            values.insert("sites".to_owned(), value);
            f.registry.set_settings("baku.sites", values)
        };
        let two = json!([
            { "id": "acme", "baseUrl": "https://acme.atlassian.net", "local": false, "token": "" },
            { "id": "dc", "baseUrl": "http://jira.lan:8080" },
        ]);
        assert_eq!(set(two).unwrap(), Vec::<String>::new());
        // Removing an item gives the keychain names of its secret fields.
        assert_eq!(
            set(json!([{ "id": "dc", "baseUrl": "http://jira.lan:8080" }])).unwrap(),
            ["sites.acme.token"]
        );
        // A secret value, an unknown field, a bad id, twice the same id, a wrong type.
        for bad in [
            json!([{ "id": "a", "token": "secret" }]),
            json!([{ "id": "a", "other": 1 }]),
            json!([{ "id": "A" }]),
            json!([{ "id": "a" }, { "id": "a" }]),
            json!([{ "id": "a", "local": "yes" }]),
            json!({ "id": "a" }),
        ] {
            assert!(set(bad).is_err());
        }
    }

    #[test]
    fn installs_a_zip_and_refuses_the_id_of_a_built_in_plugin() {
        let f = fixture();
        let zip_path = f.source.parent().unwrap().join("hello.bakuplugin");
        {
            let mut zip = zip::ZipWriter::new(fs::File::create(&zip_path).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            for name in ["baku-plugin.json", "main.js", "locales/en.json"] {
                zip.start_file(format!("hello/{name}"), options).unwrap();
                zip.write_all(&fs::read(f.source.join(name)).unwrap())
                    .unwrap();
            }
            // A path leaving the folder is skipped.
            zip.start_file("../evil.js", options).unwrap();
            zip.write_all(b"x").unwrap();
            zip.finish().unwrap();
        }
        let info = f.registry.install(&zip_path).unwrap();
        assert_eq!(info.manifest.id, "acme.hello");
        assert_eq!(info.source, PluginSource::User);
        assert!(!f.source.parent().unwrap().join("evil.js").exists());
        assert!(!f.registry.user_dir.join("evil.js").exists());

        let shadow = f.source.parent().unwrap().join("shadow");
        write_plugin(&shadow, &hello("baku.sample", &[]));
        assert_eq!(
            f.registry.install(&shadow).unwrap_err().code,
            ErrorCode::AlreadyExists
        );
        // An invalid manifest is refused, nothing installed.
        let bad = f.source.parent().unwrap().join("bad");
        write_plugin(&bad, &json!({ "id": "x" }));
        assert_eq!(
            f.registry.install(&bad).unwrap_err().code,
            ErrorCode::PluginInvalid
        );
        assert_eq!(f.registry.list(None).plugins.len(), 2);
        f.registry.uninstall("acme.hello").unwrap();
        assert_eq!(f.registry.list(None).plugins.len(), 1);
    }

    #[test]
    fn the_sample_plugin_is_valid() {
        let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/plugins/hello");
        let f = fixture();
        let manifest = f.registry.read_manifest(&sample).unwrap();
        assert_eq!(manifest.id, "example.hello");
        assert_eq!(manifest.permissions, Permissions::default());
        // Installed from its folder like any plugin, with its texts.
        let info = f.registry.install(&sample).unwrap();
        assert_eq!(info.locales["fr"]["name"], "Bonjour");
        assert!(info.needs_approval && !info.active);
    }

    #[test]
    fn the_entry_module_only_for_an_active_plugin() {
        let f = fixture();
        assert!(f.registry.entry_source("baku.sample", None).is_err());
        f.registry
            .set_enabled("baku.sample", None, Some(true), true)
            .unwrap();
        assert!(f
            .registry
            .entry_source("baku.sample", None)
            .unwrap()
            .contains("definePlugin"));
        let a = f.registry.cache_dir("baku.sample", "/work/a").unwrap();
        let b = f.registry.cache_dir("baku.sample", "/work/b").unwrap();
        assert!(a.is_dir() && a != b);
    }
}
