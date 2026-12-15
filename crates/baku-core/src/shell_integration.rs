//! "Open in Baku" in the context menu of the file manager, on files, folders and the
//! background of a folder, for the current user only (no administrator rights), added and
//! removed from Settings › General:
//!
//! - Windows: verbs under `HKEY_CURRENT_USER\Software\Classes` (`*`, `Directory`,
//!   `Directory\Background`), shown by Explorer (on Windows 11, under "Show more options");
//!   the uninstaller removes them too (`src-tauri/windows/hooks.nsh`).
//! - Linux: a Dolphin service menu, a Nautilus script and a Nemo action in the user's data
//!   folder (`$XDG_DATA_HOME`, else `~/.local/share`).
//! - macOS: not offered (a Finder extension needs a signed application extension).
//!
//! The launch itself goes through the command line (`launch_args`): a folder opens as a
//! workspace, a file in its folder (single instance: the running window receives it).

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::Error;
#[cfg(not(windows))]
use crate::ErrorCode;

/// Name of the verb (Windows) and of the files (Linux).
pub const VERB: &str = "Baku";

/// Whether the integration is possible here and present.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellIntegration {
    pub supported: bool,
    pub installed: bool,
}

/// One registry value: key under `HKEY_CURRENT_USER`, value name (`None`: the default value),
/// data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegistryValue {
    pub key: String,
    pub name: Option<&'static str>,
    pub data: String,
}

/// Keys of the verb (removed whole).
pub fn windows_keys() -> [String; 3] {
    ["*", "Directory", "Directory\\Background"]
        .map(|class| format!("Software\\Classes\\{class}\\shell\\{VERB}"))
}

/// The registry values of the verb (pure, tested): label, icon and command line of each class.
/// `%1` is the selected file or folder, `%V` the folder whose background was clicked.
pub fn windows_values(exe: &Path, label: &str) -> Vec<RegistryValue> {
    let exe = exe.display().to_string();
    let exe = exe.strip_prefix(r"\\?\").unwrap_or(&exe).to_string();
    let mut values = Vec::new();
    for (key, argument) in windows_keys().into_iter().zip(["%1", "%1", "%V"]) {
        values.push(RegistryValue {
            key: key.clone(),
            name: Some("MUIVerb"),
            data: label.to_string(),
        });
        values.push(RegistryValue {
            key: key.clone(),
            name: Some("Icon"),
            data: format!("\"{exe}\",0"),
        });
        values.push(RegistryValue {
            key: format!("{key}\\command"),
            name: None,
            data: format!("\"{exe}\" \"{argument}\""),
        });
    }
    values
}

/// A file written for a Linux file manager.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopFile {
    pub path: PathBuf,
    pub content: String,
    /// Executable (Nautilus scripts, KDE 6 service menus).
    pub executable: bool,
}

/// An argument of a desktop entry's `Exec` line, quoted (Desktop Entry Specification).
fn exec_quoted(path: &str) -> String {
    let mut out = String::from("\"");
    for c in path.chars() {
        if matches!(c, '"' | '`' | '$' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('"');
    out
}

/// A path quoted for `sh` (single quotes).
fn sh_quoted(path: &str) -> String {
    format!("'{}'", path.replace('\'', r"'\''"))
}

/// A label usable as a file name (Nautilus shows the script's name).
fn script_name(label: &str) -> String {
    let name: String = label
        .chars()
        .map(|c| if c == '/' || c.is_control() { ' ' } else { c })
        .collect();
    let name = name.trim();
    if name.is_empty() {
        VERB.to_string()
    } else {
        name.to_string()
    }
}

/// The files of the Linux file managers (pure, tested), under the user's data folder `data`.
pub fn linux_files(data: &Path, exe: &Path, label: &str) -> Vec<DesktopFile> {
    let exe = exe.display().to_string();
    let header = "# Written by Baku (Settings › General › Open in Baku); removed there.";
    vec![
        // Dolphin (KDE 5 and 6): every file and folder (`all/all`).
        DesktopFile {
            path: data.join("kio/servicemenus/baku-open.desktop"),
            content: format!(
                "{header}\n[Desktop Entry]\nType=Service\nX-KDE-ServiceTypes=KonqPopupMenu/Plugin\n\
                 MimeType=all/all;\nActions=openInBaku;\n\n[Desktop Action openInBaku]\n\
                 Name={label}\nIcon=baku\nExec={} %F\n",
                exec_quoted(&exe)
            ),
            executable: true,
        },
        // Nautilus (GNOME Files): a script of its "Scripts" submenu; with nothing selected, the
        // folder shown (the script runs in it).
        DesktopFile {
            path: data.join("nautilus/scripts").join(script_name(label)),
            content: format!(
                "#!/bin/sh\n{header}\nif [ \"$#\" -eq 0 ]; then set -- \"$(pwd)\"; fi\nexec {} \"$@\"\n",
                sh_quoted(&exe)
            ),
            executable: true,
        },
        // Nemo (Cinnamon).
        DesktopFile {
            path: data.join("nemo/actions/baku-open.nemo_action"),
            content: format!(
                "{header}\n[Nemo Action]\nActive=true\nName={label}\nIcon-Name=baku\n\
                 Exec={} %F\nSelection=any\nExtensions=any;\n",
                exec_quoted(&exe)
            ),
            executable: false,
        },
    ]
}

/// The program the menu starts: the AppImage itself rather than its mounted copy.
pub fn launcher() -> Result<PathBuf, Error> {
    if cfg!(target_os = "linux") {
        if let Some(image) = std::env::var_os("APPIMAGE").filter(|p| !p.is_empty()) {
            return Ok(PathBuf::from(image));
        }
    }
    std::env::current_exe().map_err(Error::from)
}

#[cfg(target_os = "linux")]
fn data_dir() -> Result<PathBuf, Error> {
    if let Some(dir) = std::env::var_os("XDG_DATA_HOME").filter(|d| !d.is_empty()) {
        return Ok(PathBuf::from(dir));
    }
    std::env::var_os("HOME")
        .filter(|h| !h.is_empty())
        .map(|home| PathBuf::from(home).join(".local/share"))
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject("HOME"))
}

/// Files of a previous label (another language) are found by their header.
#[cfg(target_os = "linux")]
fn nautilus_scripts(data: &Path) -> Vec<PathBuf> {
    let dir = data.join("nautilus/scripts");
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    std::fs::read_to_string(p)
                        .map(|text| text.contains("Written by Baku"))
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The state of the integration.
pub fn status() -> ShellIntegration {
    #[cfg(windows)]
    {
        ShellIntegration {
            supported: true,
            installed: windows::exists(&windows_keys()[1]),
        }
    }
    #[cfg(target_os = "linux")]
    {
        let installed = data_dir()
            .map(|data| data.join("kio/servicemenus/baku-open.desktop").is_file())
            .unwrap_or(false);
        ShellIntegration {
            supported: true,
            installed,
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        ShellIntegration {
            supported: false,
            installed: false,
        }
    }
}

/// Adds (or rewrites, in the language of `label`) "Open in Baku".
pub fn install(label: &str) -> Result<ShellIntegration, Error> {
    let exe = launcher()?;
    #[cfg(windows)]
    {
        uninstall()?;
        for value in windows_values(&exe, label) {
            windows::set(&value)?;
        }
    }
    #[cfg(target_os = "linux")]
    {
        let data = data_dir()?;
        remove_linux(&data)?;
        for file in linux_files(&data, &exe, label) {
            write_linux(&file)?;
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (exe, label);
        return Err(Error::new(ErrorCode::Internal).detail("shell integration: unsupported system"));
    }
    #[allow(unreachable_code)]
    Ok(status())
}

/// Removes "Open in Baku".
pub fn uninstall() -> Result<ShellIntegration, Error> {
    #[cfg(windows)]
    for key in windows_keys() {
        windows::remove(&key)?;
    }
    #[cfg(target_os = "linux")]
    remove_linux(&data_dir()?)?;
    Ok(status())
}

#[cfg(target_os = "linux")]
fn write_linux(file: &DesktopFile) -> Result<(), Error> {
    use std::os::unix::fs::PermissionsExt;
    let subject = || file.path.display().to_string();
    if let Some(dir) = file.path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(subject()))?;
    }
    std::fs::write(&file.path, &file.content).map_err(|e| Error::from(e).subject(subject()))?;
    let mode = if file.executable { 0o755 } else { 0o644 };
    std::fs::set_permissions(&file.path, std::fs::Permissions::from_mode(mode))
        .map_err(|e| Error::from(e).subject(subject()))
}

#[cfg(target_os = "linux")]
fn remove_linux(data: &Path) -> Result<(), Error> {
    let mut paths = vec![
        data.join("kio/servicemenus/baku-open.desktop"),
        data.join("nemo/actions/baku-open.nemo_action"),
    ];
    paths.extend(nautilus_scripts(data));
    for path in paths {
        match std::fs::remove_file(&path) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(Error::from(e).subject(path.display().to_string())),
        }
    }
    Ok(())
}

#[cfg(windows)]
mod windows {
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegOpenKeyExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
    };

    use super::RegistryValue;
    use crate::{Error, ErrorCode};

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn failed(key: &str, status: u32) -> Error {
        Error::new(ErrorCode::Io)
            .subject(format!("HKEY_CURRENT_USER\\{key}"))
            .detail(std::io::Error::from_raw_os_error(status as i32))
    }

    pub fn exists(key: &str) -> bool {
        let name = wide(key);
        let mut handle: HKEY = std::ptr::null_mut();
        let status =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, name.as_ptr(), 0, KEY_READ, &mut handle) };
        if status == ERROR_SUCCESS {
            unsafe { RegCloseKey(handle) };
        }
        status == ERROR_SUCCESS
    }

    pub fn set(value: &RegistryValue) -> Result<(), Error> {
        let key = wide(&value.key);
        let mut handle: HKEY = std::ptr::null_mut();
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                0,
                std::ptr::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                std::ptr::null(),
                &mut handle,
                std::ptr::null_mut(),
            )
        };
        if status != ERROR_SUCCESS {
            return Err(failed(&value.key, status));
        }
        let name = value.name.map(wide);
        let data = wide(&value.data);
        let status = unsafe {
            RegSetValueExW(
                handle,
                name.as_ref().map_or(std::ptr::null(), |n| n.as_ptr()),
                0,
                REG_SZ,
                data.as_ptr().cast(),
                (data.len() * 2) as u32,
            )
        };
        unsafe { RegCloseKey(handle) };
        if status != ERROR_SUCCESS {
            return Err(failed(&value.key, status));
        }
        Ok(())
    }

    pub fn remove(key: &str) -> Result<(), Error> {
        let name = wide(key);
        let status = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, name.as_ptr()) };
        if status == ERROR_SUCCESS || status == ERROR_FILE_NOT_FOUND {
            Ok(())
        } else {
            Err(failed(key, status))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_verbs_for_files_folders_and_backgrounds() {
        let values = windows_values(
            Path::new(r"\\?\C:\Program Files\Baku\baku.exe"),
            "Ouvrir dans Baku",
        );
        assert_eq!(values.len(), 9);
        let command = |key: &str| {
            values
                .iter()
                .find(|v| v.key == format!("Software\\Classes\\{key}\\shell\\Baku\\command"))
                .map(|v| v.data.clone())
                .unwrap()
        };
        assert_eq!(command("*"), r#""C:\Program Files\Baku\baku.exe" "%1""#);
        assert_eq!(
            command("Directory"),
            r#""C:\Program Files\Baku\baku.exe" "%1""#
        );
        assert_eq!(
            command("Directory\\Background"),
            r#""C:\Program Files\Baku\baku.exe" "%V""#
        );
        assert!(values
            .iter()
            .any(|v| v.name == Some("MUIVerb") && v.data == "Ouvrir dans Baku"));
        assert!(values
            .iter()
            .any(|v| v.name == Some("Icon") && v.data == r#""C:\Program Files\Baku\baku.exe",0"#));
    }

    #[test]
    fn linux_menus_quote_the_program() {
        let files = linux_files(
            Path::new("/home/me/.local/share"),
            Path::new("/opt/My $Apps/baku"),
            "Open in Baku",
        );
        assert_eq!(files.len(), 3);
        let dolphin = &files[0];
        assert_eq!(
            dolphin.path,
            Path::new("/home/me/.local/share/kio/servicemenus/baku-open.desktop")
        );
        assert!(dolphin.content.contains(r#"Exec="/opt/My \$Apps/baku" %F"#));
        assert!(dolphin.content.contains("Name=Open in Baku"));
        let nautilus = &files[1];
        assert_eq!(
            nautilus.path,
            Path::new("/home/me/.local/share/nautilus/scripts/Open in Baku")
        );
        assert!(nautilus.content.starts_with("#!/bin/sh\n"));
        assert!(nautilus
            .content
            .contains("exec '/opt/My $Apps/baku' \"$@\""));
        assert!(nautilus.executable);
        assert!(files[2].content.contains("Selection=any"));
    }

    #[test]
    fn script_names_are_file_names() {
        assert_eq!(script_name("Otvori u Baku"), "Otvori u Baku");
        assert_eq!(script_name(" a/b "), "a b");
        assert_eq!(script_name("  "), "Baku");
        assert_eq!(sh_quoted("it's"), r"'it'\''s'");
    }
}
