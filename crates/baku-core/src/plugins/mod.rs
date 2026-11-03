//! Plugins (ADR 0010, docs/plugins.md): manifests and their validation, the permission checks
//! of every request a plugin makes through the core, the installed plugins and their state, the
//! native side processes, the core services, and the findings dismissed in a workspace.
//!
//! The UI side (Web Workers, message router, contributions) is `src/plugins/`; the Tauri
//! commands are `src-tauri/src/plugins.rs`.

pub mod analysis;
pub mod codeql;
pub mod kit;
pub mod manifest;
pub mod native;
pub mod net;
pub mod permissions;
pub mod registry;
pub mod sarif;
pub mod services;
pub mod sonar;

use std::path::Path;

pub use manifest::{Manifest, API_VERSION, MANIFEST_FILE};
pub use permissions::{secret_key, HostGrant, Permissions, WorkspaceAccess};
pub use registry::{ActivePlugin, PluginInfo, PluginList, PluginRegistry, PluginSource};

/// Files visited at most by `workspace_contains` (activation events are cheap or not run).
const CONTAINS_LIMIT: usize = 20_000;

/// Patterns of `workspaceContains:<glob>` activation events that match a file of the workspace
/// (`.gitignore` honoured, `node_modules`, `bin`, `obj` skipped, 20 000 files at most). A
/// pattern without `/` matches a file name at any depth.
pub fn workspace_contains(root: &Path, patterns: &[String]) -> Vec<String> {
    let mut matchers = Vec::new();
    for pattern in patterns {
        let glob = if pattern.contains('/') {
            pattern.clone()
        } else {
            format!("**/{pattern}")
        };
        if let Ok(glob) = globset::GlobBuilder::new(&glob)
            .literal_separator(true)
            .build()
        {
            matchers.push((pattern.clone(), glob.compile_matcher()));
        }
    }
    let mut found = Vec::new();
    let walker = ignore::WalkBuilder::new(root)
        .max_depth(Some(10))
        .filter_entry(|e| !matches!(e.file_name().to_str(), Some("node_modules" | "bin" | "obj")))
        .build();
    for entry in walker.filter_map(Result::ok).take(CONTAINS_LIMIT) {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let Ok(relative) = entry.path().strip_prefix(root) else {
            continue;
        };
        let relative = relative.to_string_lossy().replace('\\', "/");
        matchers.retain(|(pattern, matcher)| {
            if matcher.is_match(&relative) {
                found.push(pattern.clone());
                false
            } else {
                true
            }
        });
        if matchers.is_empty() {
            break;
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_patterns_of_activation_events() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(temp.path().join("src/App")).unwrap();
        std::fs::create_dir_all(temp.path().join("node_modules/x")).unwrap();
        std::fs::write(temp.path().join("src/App/sonar-project.properties"), "").unwrap();
        std::fs::write(temp.path().join("node_modules/x/codeql.yml"), "").unwrap();
        let found = workspace_contains(
            temp.path(),
            &[
                "sonar-project.properties".into(),
                "codeql.yml".into(),
                "src/**/*.properties".into(),
            ],
        );
        assert_eq!(found, ["sonar-project.properties", "src/**/*.properties"]);
    }

    #[test]
    fn the_built_in_plugins_are_valid_and_reach_their_services() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src-tauri/resources/plugins");
        let mut ids = Vec::new();
        for entry in std::fs::read_dir(&dir).unwrap().filter_map(Result::ok) {
            let manifest = entry.path().join(MANIFEST_FILE);
            if !manifest.is_file() {
                continue;
            }
            let text = std::fs::read_to_string(&manifest).unwrap();
            let parsed = Manifest::parse(&text, crate::VERSION)
                .unwrap_or_else(|e| panic!("{}: {e}", manifest.display()));
            let services = services::Services::with_defaults();
            for service in &parsed.permissions.services {
                // The connectors' services are registered by the Tauri layer (issue #56).
                let tauri = ["github", "jira", "confluence", "webhooks"];
                assert!(
                    tauri.contains(&service.as_str()) || services.has(service),
                    "{}: unknown service {service}",
                    parsed.id
                );
            }
            ids.push(parsed.id);
        }
        ids.sort();
        assert_eq!(
            ids,
            [
                "baku.codeql",
                "baku.confluence",
                "baku.github",
                "baku.jira",
                "baku.sonarqube",
                "baku.webhooks"
            ]
        );
    }
}
