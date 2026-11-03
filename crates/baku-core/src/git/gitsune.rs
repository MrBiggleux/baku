//! Gitsune, the Git application of the suite (ADR 0005, issue #75): whether it is installed,
//! seen from the `gitsune:` URL scheme it registers, so that Baku offers "Open in Gitsune" or
//! falls back to copying. The links themselves are built by the UI (`src/lib/git/gitsune.ts`)
//! and opened by the system (`src-tauri/src/git.rs`).
//!
//! - Windows: the `HKEY_CLASSES_ROOT\gitsune\shell\open\command` key (the NSIS and MSI
//!   installers, and Gitsune itself at start-up, register it);
//! - macOS: `Gitsune.app` in `/Applications` or `~/Applications` (the scheme is declared in its
//!   `Info.plist`, registered by Launch Services when the app is there);
//! - Linux: a `.desktop` file of the XDG data folders whose `MimeType` names
//!   `x-scheme-handler/gitsune` (the `.deb` / `.rpm` packages, and Gitsune at start-up).
//!
//! `BAKU_GITSUNE=0` or `1` forces the answer (tests, a portable Gitsune).

use std::path::PathBuf;

/// Longest link Baku opens (Gitsune accepts 16 KiB for its own scheme).
pub const MAX_LINK: usize = 16_384;

/// Whether `url` is a Gitsune link Baku may hand to the system.
pub fn is_link(url: &str) -> bool {
    url.len() <= MAX_LINK
        && url
            .get(..10)
            .is_some_and(|s| s.eq_ignore_ascii_case("gitsune://"))
        && !url.chars().any(|c| c.is_control() || c == ' ')
}

/// Whether Gitsune is installed (its URL scheme is registered).
pub fn installed() -> bool {
    match std::env::var("BAKU_GITSUNE").as_deref() {
        Ok("1") => return true,
        Ok("0") => return false,
        _ => {}
    }
    registered()
}

#[cfg(windows)]
fn registered() -> bool {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, HKEY, HKEY_CLASSES_ROOT, KEY_READ,
    };
    let name: Vec<u16> = "gitsune\\shell\\open\\command\0".encode_utf16().collect();
    let mut key: HKEY = std::ptr::null_mut();
    // SAFETY: a NUL-terminated name, an out pointer to a local, the key closed when opened.
    let status = unsafe { RegOpenKeyExW(HKEY_CLASSES_ROOT, name.as_ptr(), 0, KEY_READ, &mut key) };
    if status == 0 {
        unsafe { RegCloseKey(key) };
        true
    } else {
        false
    }
}

#[cfg(target_os = "macos")]
fn registered() -> bool {
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = std::env::var_os("HOME") {
        roots.push(PathBuf::from(home).join("Applications"));
    }
    roots.iter().any(|root| root.join("Gitsune.app").is_dir())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn registered() -> bool {
    desktop_dirs().iter().any(|dir| declares_scheme(dir))
}

/// `applications` folders of the XDG data folders (user first).
#[cfg_attr(any(windows, target_os = "macos"), allow(dead_code))]
fn desktop_dirs() -> Vec<PathBuf> {
    let var = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty());
    let mut dirs = Vec::new();
    match (var("XDG_DATA_HOME"), var("HOME")) {
        (Some(data), _) => dirs.push(PathBuf::from(data)),
        (None, Some(home)) => dirs.push(PathBuf::from(home).join(".local/share")),
        _ => {}
    }
    let system = var("XDG_DATA_DIRS").unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    dirs.extend(std::env::split_paths(&system));
    dirs.into_iter().map(|d| d.join("applications")).collect()
}

/// Whether a `.desktop` file of `dir` handles `gitsune:` links.
#[cfg_attr(any(windows, target_os = "macos"), allow(dead_code))]
fn declares_scheme(dir: &std::path::Path) -> bool {
    let Ok(read) = std::fs::read_dir(dir) else {
        return false;
    };
    read.flatten().any(|item| {
        let path = item.path();
        path.extension().is_some_and(|e| e == "desktop")
            && std::fs::read_to_string(&path).is_ok_and(|text| {
                text.lines().any(|line| {
                    line.starts_with("MimeType=")
                        && line
                            .split([';', '='])
                            .any(|m| m.trim() == "x-scheme-handler/gitsune")
                })
            })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_gitsune_links() {
        assert!(is_link("gitsune://open?repo=%2Fsrc%2Fbaku"));
        assert!(is_link("GITSUNE://blame?repo=C%3A%5Csrc&path=a.cs&line=3"));
        assert!(!is_link("gitsune:open"));
        assert!(!is_link("https://example.com"));
        assert!(!is_link("file:///etc/passwd"));
        assert!(!is_link("gitsune://open?repo=/a b"));
        assert!(!is_link(&format!(
            "gitsune://open?repo={}",
            "a".repeat(MAX_LINK)
        )));
    }

    #[test]
    fn finds_a_desktop_file_that_declares_the_scheme() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!declares_scheme(dir.path()));
        std::fs::write(
            dir.path().join("other.desktop"),
            "[Desktop Entry]\nMimeType=text/plain;\n",
        )
        .unwrap();
        assert!(!declares_scheme(dir.path()));
        std::fs::write(
            dir.path().join("Gitsune.desktop"),
            "[Desktop Entry]\nName=Gitsune\nMimeType=x-scheme-handler/x-github-client;x-scheme-handler/gitsune;\n",
        )
        .unwrap();
        assert!(declares_scheme(dir.path()));
        assert!(!desktop_dirs().is_empty());
    }
}
