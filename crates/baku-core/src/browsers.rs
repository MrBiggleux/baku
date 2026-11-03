//! Browsers of the machine (issue #43): Chrome (or Chromium) and Edge, launched by js-debug to
//! debug a web front-end. Nothing is bundled or downloaded: the browser must be installed.
//! `CHROME_PATH` / `EDGE_PATH` name one explicitly (the variable js-debug and other tools read),
//! then the usual installation folders, then `PATH` (Linux).

use std::path::PathBuf;

use serde::Serialize;

use crate::dap::AdapterKind;
use crate::{Error, ErrorCode};

/// A browser and where it was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInfo {
    /// `chrome` or `msedge`.
    #[serde(rename = "type")]
    pub kind: AdapterKind,
    /// Its executable; absent when it is not installed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

/// Name shown in the errors.
pub fn display_name(kind: AdapterKind) -> &'static str {
    match kind {
        AdapterKind::Msedge => "Microsoft Edge",
        _ => "Google Chrome",
    }
}

fn env(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// Places where the browser may be, in order of preference.
pub fn candidates(kind: AdapterKind) -> Vec<PathBuf> {
    let edge = kind == AdapterKind::Msedge;
    let mut out: Vec<PathBuf> = env(if edge { "EDGE_PATH" } else { "CHROME_PATH" })
        .into_iter()
        .collect();
    if cfg!(windows) {
        let (vendor, app, exe) = if edge {
            ("Microsoft", "Edge", "msedge.exe")
        } else {
            ("Google", "Chrome", "chrome.exe")
        };
        for base in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Some(dir) = env(base) {
                out.push(dir.join(vendor).join(app).join("Application").join(exe));
            }
        }
    } else if cfg!(target_os = "macos") {
        let apps: &[(&str, &str)] = if edge {
            &[("Microsoft Edge.app", "Microsoft Edge")]
        } else {
            &[
                ("Google Chrome.app", "Google Chrome"),
                ("Chromium.app", "Chromium"),
            ]
        };
        let mut roots = vec![PathBuf::from("/Applications")];
        if let Some(home) = env("HOME") {
            roots.push(home.join("Applications"));
        }
        for root in &roots {
            for (bundle, binary) in apps {
                out.push(root.join(bundle).join("Contents/MacOS").join(binary));
            }
        }
    } else {
        let names: &[&str] = if edge {
            &["microsoft-edge", "microsoft-edge-stable"]
        } else {
            &[
                "google-chrome",
                "google-chrome-stable",
                "chromium",
                "chromium-browser",
            ]
        };
        if let Some(path) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path) {
                out.extend(names.iter().map(|name| dir.join(name)));
            }
        }
        let fixed: &[&str] = if edge {
            &["/opt/microsoft/msedge/msedge"]
        } else {
            &[
                "/opt/google/chrome/chrome",
                "/snap/bin/chromium",
                "/usr/lib/chromium/chromium",
            ]
        };
        out.extend(fixed.iter().map(PathBuf::from));
    }
    out
}

fn first_file(candidates: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    candidates.into_iter().find(|p| p.is_file())
}

/// The browser's executable; `browser-missing` (subject: its name, detail: where Baku looked)
/// when it is not installed.
pub fn locate(kind: AdapterKind) -> Result<PathBuf, Error> {
    let candidates = candidates(kind);
    first_file(candidates.iter().cloned()).ok_or_else(|| {
        let places: Vec<String> = candidates
            .iter()
            .take(8)
            .map(|p| p.display().to_string())
            .collect();
        Error::new(ErrorCode::BrowserMissing)
            .subject(display_name(kind))
            .detail(places.join(", "))
    })
}

/// Chrome and Edge, found or not (the launch configuration editor shows it).
pub fn detect() -> Vec<BrowserInfo> {
    [AdapterKind::Chrome, AdapterKind::Msedge]
        .into_iter()
        .map(|kind| BrowserInfo {
            kind,
            path: first_file(candidates(kind)).map(|p| p.display().to_string()),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_in_the_usual_places() {
        let chrome = candidates(AdapterKind::Chrome);
        let edge = candidates(AdapterKind::Msedge);
        assert!(!chrome.is_empty() && !edge.is_empty());
        let text = |list: &[PathBuf]| {
            list.iter()
                .map(|p| p.to_string_lossy().to_lowercase())
                .collect::<Vec<_>>()
                .join("\n")
        };
        assert!(text(&chrome).contains("chrom"));
        assert!(text(&edge).contains("edge"));
        assert!(!text(&edge).contains("chrome"));
    }

    #[test]
    fn a_missing_browser_is_explained() {
        let found = first_file([PathBuf::from("/nowhere/at/all/chrome")]);
        assert_eq!(found, None);
        let error =
            Error::new(ErrorCode::BrowserMissing).subject(display_name(AdapterKind::Msedge));
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            serde_json::json!({ "code": "browser-missing", "subject": "Microsoft Edge" })
        );
        let infos = detect();
        assert_eq!(infos.len(), 2);
        assert_eq!(infos[1].kind, AdapterKind::Msedge);
    }
}
