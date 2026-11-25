//! Settings of the other IDEs installed on the machine, for "Import settings" (VS Code and its
//! forks, JetBrains Rider, Visual Studio): where each one keeps its user settings. Only the
//! folders are found here; the files are read and converted by the UI
//! (`src/lib/import/`), with `files_read` against the folder found.
//!
//! - VS Code: `<config>/Code/User/settings.json` and `keybindings.json` (`Code - Insiders`,
//!   `VSCodium` the same), `<config>` being `%APPDATA%`, `~/Library/Application Support` or
//!   `$XDG_CONFIG_HOME` (`~/.config`);
//! - Rider: `<config>/JetBrains/Rider<version>/` (`options/*.xml`, `keymaps/*.xml`), the most
//!   recent version first;
//! - Visual Studio (Windows): `%LOCALAPPDATA%\Microsoft\VisualStudio\<version>_<id>\Settings\
//!   CurrentSettings.vssettings`, the most recent version first.

use std::path::{Path, PathBuf};

use serde::Serialize;

/// Which IDE a source belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Ide {
    Vscode,
    Rider,
    VisualStudio,
}

/// A folder of settings found, with the files of it that the import reads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSource {
    pub ide: Ide,
    /// Product and version, as shown: `Visual Studio Code`, `Rider 2025.2`, `Visual Studio 17.0`.
    pub name: String,
    /// The folder, read with `files_read`.
    pub root: String,
    /// Files of it that exist (relative, `/` separators).
    pub files: Vec<String>,
}

/// The folders where the user settings of applications live, for one system.
#[derive(Debug, Clone, Default)]
pub struct Places {
    /// `%APPDATA%`, `~/Library/Application Support`, `$XDG_CONFIG_HOME` or `~/.config`.
    pub config: Option<PathBuf>,
    /// `%LOCALAPPDATA%` (Windows only: Visual Studio).
    pub local: Option<PathBuf>,
}

impl Places {
    /// The folders of this machine.
    pub fn current() -> Self {
        let env = |name: &str| {
            std::env::var_os(name)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        };
        let home = env(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
        let config = if cfg!(windows) {
            env("APPDATA")
        } else if cfg!(target_os = "macos") {
            home.map(|h| h.join("Library").join("Application Support"))
        } else {
            env("XDG_CONFIG_HOME").or_else(|| home.map(|h| h.join(".config")))
        };
        let local = if cfg!(windows) {
            env("LOCALAPPDATA")
        } else {
            None
        };
        Self { config, local }
    }
}

const VSCODE_FLAVOURS: [(&str, &str); 3] = [
    ("Code", "Visual Studio Code"),
    ("Code - Insiders", "Visual Studio Code Insiders"),
    ("VSCodium", "VSCodium"),
];

fn existing(root: &Path, candidates: &[&str]) -> Vec<String> {
    candidates
        .iter()
        .filter(|c| root.join(c).is_file())
        .map(|c| (*c).to_string())
        .collect()
}

/// `2025.2` from `Rider2025.2`; versions compared as numbers (`2025.10` after `2025.9`).
fn version_key(version: &str) -> Vec<u32> {
    version
        .split(|c: char| !c.is_ascii_digit())
        .filter(|p| !p.is_empty())
        .filter_map(|p| p.parse().ok())
        .collect()
}

fn vscode(config: &Path) -> Vec<ImportSource> {
    VSCODE_FLAVOURS
        .iter()
        .filter_map(|(folder, name)| {
            let root = config.join(folder).join("User");
            let files = existing(&root, &["settings.json", "keybindings.json"]);
            (!files.is_empty()).then(|| ImportSource {
                ide: Ide::Vscode,
                name: (*name).to_string(),
                root: root.to_string_lossy().into_owned(),
                files,
            })
        })
        .collect()
}

fn rider(config: &Path) -> Vec<ImportSource> {
    let Ok(entries) = std::fs::read_dir(config.join("JetBrains")) else {
        return Vec::new();
    };
    let mut found: Vec<(Vec<u32>, ImportSource)> = entries
        .flatten()
        .filter_map(|entry| {
            let folder = entry.file_name().to_string_lossy().into_owned();
            let version = folder.strip_prefix("Rider")?.to_string();
            let root = entry.path();
            if !root.is_dir() {
                return None;
            }
            let mut files = existing(
                &root,
                &[
                    "options/keymap.xml",
                    "options/editor-font.xml",
                    "options/laf.xml",
                    "options/colors.scheme.xml",
                    "options/editor.xml",
                ],
            );
            if let Ok(keymaps) = std::fs::read_dir(root.join("keymaps")) {
                let mut names: Vec<String> = keymaps
                    .flatten()
                    .map(|k| k.file_name().to_string_lossy().into_owned())
                    .filter(|n| n.ends_with(".xml"))
                    .map(|n| format!("keymaps/{n}"))
                    .collect();
                names.sort();
                files.extend(names);
            }
            // A folder left by an uninstalled version, never configured: nothing to import.
            if files.is_empty() && !root.join("options").is_dir() {
                return None;
            }
            Some((
                version_key(&version),
                ImportSource {
                    ide: Ide::Rider,
                    name: format!("Rider {version}"),
                    root: root.to_string_lossy().into_owned(),
                    files,
                },
            ))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, source)| source).collect()
}

fn visual_studio(local: &Path) -> Vec<ImportSource> {
    let Ok(entries) = std::fs::read_dir(local.join("Microsoft").join("VisualStudio")) else {
        return Vec::new();
    };
    let mut found: Vec<(Vec<u32>, ImportSource)> = entries
        .flatten()
        .filter_map(|entry| {
            let folder = entry.file_name().to_string_lossy().into_owned();
            // `17.0_1a2b3c4d`: an installation (`17.0_1a2b3c4dExp` is the experimental instance).
            let (version, id) = folder.split_once('_')?;
            if id.ends_with("Exp") || !version.chars().next()?.is_ascii_digit() {
                return None;
            }
            let root = entry.path().join("Settings");
            let files = existing(&root, &["CurrentSettings.vssettings"]);
            (!files.is_empty()).then(|| {
                (
                    version_key(version),
                    ImportSource {
                        ide: Ide::VisualStudio,
                        name: format!("Visual Studio {version}"),
                        root: root.to_string_lossy().into_owned(),
                        files,
                    },
                )
            })
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, source)| source).collect()
}

/// The settings of the other IDEs found in these places: VS Code first, then Rider, then
/// Visual Studio.
pub fn sources(places: &Places) -> Vec<ImportSource> {
    let mut out = Vec::new();
    if let Some(config) = &places.config {
        out.extend(vscode(config));
        out.extend(rider(config));
    }
    if let Some(local) = &places.local {
        out.extend(visual_studio(local));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "{}").unwrap();
    }

    #[test]
    fn finds_vscode_rider_and_visual_studio() {
        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("config");
        let local = dir.path().join("local");
        touch(&config.join("Code/User/settings.json"));
        touch(&config.join("Code/User/keybindings.json"));
        touch(&config.join("VSCodium/User/keybindings.json"));
        // An empty VS Code Insiders folder is not offered.
        std::fs::create_dir_all(config.join("Code - Insiders/User")).unwrap();
        touch(&config.join("JetBrains/Rider2025.9/options/laf.xml"));
        touch(&config.join("JetBrains/Rider2025.10/options/keymap.xml"));
        touch(&config.join("JetBrains/Rider2025.10/keymaps/Mine.xml"));
        touch(&config.join("JetBrains/IntelliJIdea2025.2/options/laf.xml"));
        std::fs::create_dir_all(config.join("JetBrains/Rider2023.1")).unwrap();
        touch(&local.join("Microsoft/VisualStudio/17.0_abcd/Settings/CurrentSettings.vssettings"));
        touch(
            &local.join("Microsoft/VisualStudio/17.0_abcdExp/Settings/CurrentSettings.vssettings"),
        );
        touch(&local.join("Microsoft/VisualStudio/16.0_ef01/Settings/CurrentSettings.vssettings"));

        let found = sources(&Places {
            config: Some(config.clone()),
            local: Some(local),
        });
        let summary: Vec<(Ide, &str, Vec<&str>)> = found
            .iter()
            .map(|s| {
                (
                    s.ide,
                    s.name.as_str(),
                    s.files.iter().map(String::as_str).collect(),
                )
            })
            .collect();
        assert_eq!(
            summary,
            vec![
                (
                    Ide::Vscode,
                    "Visual Studio Code",
                    vec!["settings.json", "keybindings.json"]
                ),
                (Ide::Vscode, "VSCodium", vec!["keybindings.json"]),
                (
                    Ide::Rider,
                    "Rider 2025.10",
                    vec!["options/keymap.xml", "keymaps/Mine.xml"]
                ),
                (Ide::Rider, "Rider 2025.9", vec!["options/laf.xml"]),
                (
                    Ide::VisualStudio,
                    "Visual Studio 17.0",
                    vec!["CurrentSettings.vssettings"]
                ),
                (
                    Ide::VisualStudio,
                    "Visual Studio 16.0",
                    vec!["CurrentSettings.vssettings"]
                ),
            ]
        );
        assert_eq!(
            Path::new(&found[0].root),
            config.join("Code").join("User").as_path()
        );
    }

    #[test]
    fn nothing_without_places() {
        assert!(sources(&Places::default()).is_empty());
    }
}
