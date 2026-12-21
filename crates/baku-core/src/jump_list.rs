//! Recent workspaces outside Baku's window: the Windows Jump List (right-click on the taskbar
//! button or the Start menu entry; each entry a link that starts `baku.exe "<path>"`) and the
//! macOS Dock menu (AppKit's recent documents). The system side (COM `ICustomDestinationList`,
//! `NSDocumentController`) lives in `src-tauri/src/jump_list.rs`; this module holds what can be
//! tested on every platform: the command line argument of a Windows entry and the choice of the
//! entries shown.

use serde::Deserialize;

/// AppUserModelID of Baku: the `identifier` of `tauri.conf.json`, which the Tauri installers
/// (NSIS and MSI) also write on the Start menu and desktop shortcuts. The process, the
/// shortcuts and the Jump List must share it, or Windows shows the list on another taskbar
/// button (or not at all).
pub const APP_USER_MODEL_ID: &str = "io.github.mrbiggleux.baku";

/// A workspace of the Jump List, as sent by the UI (most recent first).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpListEntry {
    /// What was opened: a folder, a `.sln`, a `.slnx` or a project file.
    pub path: String,
    /// Title shown in the list.
    pub name: String,
    /// The path is a folder (shown with the folder icon, not Baku's).
    pub is_folder: bool,
}

/// Command line argument that names `path`, by the rules of `CommandLineToArgvW` and of the
/// Rust standard library: in quotes, the final backslashes doubled so that `"C:\"` is not read
/// as an escaped quote. Windows paths never contain `"`.
pub fn quote_argument(path: &str) -> String {
    let trailing = path.len() - path.trim_end_matches('\\').len();
    format!("\"{path}{}\"", "\\".repeat(trailing))
}

/// The path named by an argument built by [`quote_argument`] (`None` for anything else): used
/// to recognise the entries the user removed from the list.
pub fn unquote_argument(argument: &str) -> Option<String> {
    let inner = argument.trim().strip_prefix('"')?.strip_suffix('"')?;
    let body = inner.trim_end_matches('\\');
    let trailing = inner.len() - body.len();
    if inner.contains('"') || trailing % 2 == 1 {
        return None;
    }
    Some(format!("{body}{}", "\\".repeat(trailing / 2)))
}

/// Same path for Windows: case-insensitive, `/` and `\` alike.
fn same_path(a: &str, b: &str) -> bool {
    let normal = |p: &str| p.replace('/', "\\").to_lowercase();
    normal(a) == normal(b)
}

/// Entries to show: without those the user removed (Windows refuses a list that adds them
/// back), without duplicates and empty paths, at most `slots` (the "recent items" setting of
/// Windows, 10 by default), in the order given.
pub fn entries_to_show(
    entries: &[JumpListEntry],
    removed: &[String],
    slots: usize,
) -> Vec<JumpListEntry> {
    let mut shown: Vec<JumpListEntry> = Vec::new();
    for entry in entries {
        if shown.len() >= slots {
            break;
        }
        if entry.path.trim().is_empty()
            || removed.iter().any(|r| same_path(r, &entry.path))
            || shown.iter().any(|s| same_path(&s.path, &entry.path))
        {
            continue;
        }
        shown.push(entry.clone());
    }
    shown
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(path: &str) -> JumpListEntry {
        JumpListEntry {
            path: path.to_owned(),
            name: path.rsplit('\\').next().unwrap_or(path).to_owned(),
            is_folder: !path.ends_with(".sln"),
        }
    }

    #[test]
    fn quotes_paths_and_doubles_final_backslashes() {
        assert_eq!(quote_argument(r"C:\src\Shop.sln"), r#""C:\src\Shop.sln""#);
        assert_eq!(
            quote_argument(r"C:\My Projects\app"),
            r#""C:\My Projects\app""#
        );
        assert_eq!(quote_argument(r"C:\"), r#""C:\\""#);
        assert_eq!(quote_argument(r"\\server\share\"), r#""\\server\share\\""#);
    }

    #[test]
    fn unquotes_what_it_quoted() {
        for path in [
            r"C:\src\Shop.sln",
            r"C:\",
            r"\\server\share\",
            r"D:\a b\c",
            "/home/me/app",
        ] {
            assert_eq!(
                unquote_argument(&quote_argument(path)).as_deref(),
                Some(path)
            );
        }
        assert_eq!(unquote_argument("C:\\app"), None);
        assert_eq!(unquote_argument(r#""C:\""#), None);
        assert_eq!(unquote_argument(r#""a" "b""#), None);
    }

    #[test]
    fn leaves_out_removed_duplicates_and_extra_entries() {
        let entries = [
            entry(r"C:\src\Shop.sln"),
            entry(r"C:\src\web"),
            entry(r"c:/SRC/Shop.sln"),
            entry(""),
            entry(r"C:\src\api"),
            entry(r"C:\src\tools"),
        ];
        let shown = entries_to_show(&entries, &[r"C:\SRC\WEB".to_owned()], 2);
        let paths: Vec<&str> = shown.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(paths, [r"C:\src\Shop.sln", r"C:\src\api"]);
        assert!(entries_to_show(&entries, &[], 0).is_empty());
    }

    #[test]
    fn app_user_model_id_is_the_bundle_identifier() {
        let config = include_str!("../../../src-tauri/tauri.conf.json");
        let config: serde_json::Value = serde_json::from_str(config).unwrap();
        assert_eq!(config["identifier"], APP_USER_MODEL_ID);
    }

    #[test]
    fn folders_are_documents_on_macos_without_becoming_their_default_opener() {
        // AppKit keeps only recent documents of a declared type: folders must be declared, but
        // with the `Alternate` rank, so that Finder stays what opens them.
        let config = include_str!("../../../src-tauri/tauri.conf.json");
        let config: serde_json::Value = serde_json::from_str(config).unwrap();
        let associations = config["bundle"]["fileAssociations"].as_array().unwrap();
        let folder = associations
            .iter()
            .find(|a| {
                a["contentTypes"]
                    .as_array()
                    .is_some_and(|t| t.iter().any(|t| t == "public.folder"))
            })
            .expect("a public.folder association");
        assert_eq!(folder["rank"], "Alternate");
        assert_eq!(folder["ext"].as_array().map(Vec::len), Some(0));
    }
}
