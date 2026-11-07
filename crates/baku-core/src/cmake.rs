//! CMake projects (ADR 0020, milestone C1): the top-level `CMakeLists.txt` files of a Baku
//! workspace (those with a `project()` call) and their presets (`CMakePresets.json` and the
//! user's `CMakeUserPresets.json`, `include`s followed), which the Tasks panel turns into
//! configure, build and test commands. Without presets, Baku configures into `build/` with
//! `CMAKE_EXPORT_COMPILE_COMMANDS` on, the file clangd reads (`crate::native`).

use std::path::Path;

use ignore::WalkBuilder;
use serde::Serialize;
use serde_json::Value;

use crate::files::DEFAULT_EXCLUSIONS;
use crate::{Error, ErrorCode};

const SKIPPED: &[&str] = &[
    "build",
    "out",
    "target",
    "node_modules",
    "bin",
    "obj",
    "_deps",
];
const MAX_DEPTH: usize = 4;

/// A CMake source folder and its presets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CmakeProject {
    /// Its folder, relative to the Baku workspace (`''` for the root).
    pub dir: String,
    /// The name given to `project()`, when it is a plain word.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Visible configure presets; empty without a presets file.
    pub configure: Vec<CmakePreset>,
    pub build: Vec<CmakePreset>,
    pub test: Vec<CmakePreset>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CmakePreset {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    /// The configure preset of a build or test preset.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub configure_preset: Option<String>,
}

/// The name of the first `project(Name …)` call, `None` without one.
pub fn project_name(text: &str) -> Option<Option<String>> {
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    while let Some(at) = lower[from..].find("project") {
        let start = from + at;
        from = start + 7;
        // A word of its own (not `my_project(`), not in a comment line.
        let before = lower[..start].chars().next_back();
        if before.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        let line_start = lower[..start].rfind('\n').map_or(0, |i| i + 1);
        if lower[line_start..start].contains('#') {
            continue;
        }
        let rest = text[from..].trim_start();
        let Some(args) = rest.strip_prefix('(') else {
            continue;
        };
        let name: String = args
            .trim_start()
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
            .collect();
        return Some((!name.is_empty()).then_some(name));
    }
    None
}

/// Presets of a file and of the files it includes (relative to it), at most 8 levels deep.
fn read_presets(file: &Path, depth: u8, into: &mut [Vec<(CmakePreset, bool)>; 3]) {
    let Some(json) = std::fs::read_to_string(file)
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
    else {
        return;
    };
    if depth < 8 {
        for include in json
            .get("include")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            if let Some(dir) = file.parent() {
                read_presets(&dir.join(include), depth + 1, into);
            }
        }
    }
    for (index, key) in ["configurePresets", "buildPresets", "testPresets"]
        .iter()
        .enumerate()
    {
        for preset in json
            .get(*key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let Some(name) = preset.get("name").and_then(Value::as_str) else {
                continue;
            };
            let hidden = preset.get("hidden").and_then(Value::as_bool) == Some(true);
            let text = |k: &str| preset.get(k).and_then(Value::as_str).map(str::to_owned);
            into[index].push((
                CmakePreset {
                    name: name.to_owned(),
                    display_name: text("displayName"),
                    configure_preset: text("configurePreset"),
                },
                hidden,
            ));
        }
    }
}

/// The visible presets of a source folder.
pub fn presets(dir: &Path) -> [Vec<CmakePreset>; 3] {
    let mut all: [Vec<(CmakePreset, bool)>; 3] = Default::default();
    read_presets(&dir.join("CMakePresets.json"), 0, &mut all);
    read_presets(&dir.join("CMakeUserPresets.json"), 0, &mut all);
    all.map(|list| {
        let mut seen = std::collections::HashSet::new();
        list.into_iter()
            .filter(|(p, hidden)| !hidden && seen.insert(p.name.clone()))
            .map(|(p, _)| p)
            .collect()
    })
}

/// The CMake projects of a Baku workspace: each `CMakeLists.txt` with a `project()` call that
/// is not below another one (`add_subdirectory` folders belong to their parent).
pub fn discover(root: &Path) -> Result<Vec<CmakeProject>, Error> {
    if !root.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(root.to_string_lossy()));
    }
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .max_depth(Some(MAX_DEPTH))
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            !(is_dir
                && (DEFAULT_EXCLUSIONS.contains(&name.as_ref())
                    || SKIPPED.contains(&name.as_ref())
                    || name.starts_with("cmake-build-")))
        })
        .build();
    let mut lists: Vec<_> = walker
        .flatten()
        .filter(|e| e.file_name() == "CMakeLists.txt" && e.file_type().is_some_and(|t| t.is_file()))
        .map(|e| e.into_path())
        .collect();
    lists.sort_by_key(|p| (p.components().count(), p.clone()));
    let mut found: Vec<CmakeProject> = Vec::new();
    let mut dirs: Vec<std::path::PathBuf> = Vec::new();
    for list in lists {
        let Some(dir) = list.parent() else { continue };
        if dirs.iter().any(|d| dir.starts_with(d)) {
            continue;
        }
        let Some(name) = std::fs::read_to_string(&list)
            .ok()
            .and_then(|t| project_name(&t))
        else {
            continue;
        };
        let [configure, build, test] = presets(dir);
        dirs.push(dir.to_owned());
        let relative = crate::lsp::relative_path(root, dir);
        found.push(CmakeProject {
            dir: if dir == root { String::new() } else { relative },
            name,
            configure,
            build,
            test,
        });
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_project_name() {
        assert_eq!(
            project_name(
                "cmake_minimum_required(VERSION 3.20)\nproject(Engine VERSION 1.0 LANGUAGES CXX)"
            ),
            Some(Some("Engine".into()))
        );
        assert_eq!(
            project_name("# project(Old)\nPROJECT( ${NAME} )"),
            Some(None)
        );
        assert_eq!(project_name("add_library(my_project_lib a.cpp)"), None);
    }

    #[test]
    fn discovers_projects_and_presets() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("native/src")).unwrap();
        std::fs::create_dir_all(root.join("native/build")).unwrap();
        std::fs::write(
            root.join("native/CMakeLists.txt"),
            "project(Engine)\nadd_subdirectory(src)",
        )
        .unwrap();
        std::fs::write(root.join("native/src/CMakeLists.txt"), "project(Inner)").unwrap();
        std::fs::write(
            root.join("native/build/CMakeLists.txt"),
            "project(Generated)",
        )
        .unwrap();
        std::fs::write(
            root.join("native/CMakePresets.json"),
            r#"{ "version": 6, "include": ["more.json"],
                 "configurePresets": [ { "name": "base", "hidden": true }, { "name": "debug", "displayName": "Debug", "inherits": "base" } ],
                 "buildPresets": [ { "name": "debug", "configurePreset": "debug" } ] }"#,
        )
        .unwrap();
        std::fs::write(
            root.join("native/more.json"),
            r#"{ "version": 6, "testPresets": [ { "name": "unit", "configurePreset": "debug" } ] }"#,
        )
        .unwrap();
        let projects = discover(root).unwrap();
        assert_eq!(projects.len(), 1);
        let engine = &projects[0];
        assert_eq!(engine.dir, "native");
        assert_eq!(engine.name.as_deref(), Some("Engine"));
        assert_eq!(engine.configure.len(), 1);
        assert_eq!(engine.configure[0].display_name.as_deref(), Some("Debug"));
        assert_eq!(engine.build[0].configure_preset.as_deref(), Some("debug"));
        assert_eq!(engine.test[0].name, "unit");
    }
}
