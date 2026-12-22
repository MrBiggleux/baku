//! Rust and C/C++ servers (ADR 0021): rust-analyzer (server key `rust`) and clangd (server
//! key `cpp`, for C and C++), both the machine's (`crate::native`): rustup installs
//! rust-analyzer matched to the toolchain, LLVM gives clangd.
//!
//! - rust-analyzer finds the Cargo workspaces itself at the root and one level below; deeper
//!   ones (`native/engine/Cargo.toml`) are given as `linkedProjects`. Its diagnostics come
//!   from `cargo check` on save (published), with clippy when asked;
//! - clangd reads the `compile_commands.json` of the newest build folder (CMake with
//!   `CMAKE_EXPORT_COMPILE_COMMANDS`, Meson, Bear for Make); without one it guesses the flags
//!   of each file. Its background index lives in `.cache/clangd` of the project (its default),
//!   which git ignores in most templates.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::server::ServerConfig;

/// Server keys and the languages of the editor they serve.
pub const RUST: &str = "rust";
pub const CPP: &str = "cpp";

fn rust_language_id(_path: &str) -> &'static str {
    "rust"
}

/// `c` for `.c` files, `cpp` for the rest (headers included: clangd decides from the flags).
pub fn cpp_language_id(path: &str) -> &'static str {
    if path.to_ascii_lowercase().ends_with(".c") {
        "c"
    } else {
        "cpp"
    }
}

/// rust-analyzer's settings (its `rust-analyzer.*` configuration, without the prefix).
pub fn rust_settings(linked_projects: &[PathBuf], clippy: bool) -> Value {
    let mut settings = json!({
        "checkOnSave": true,
        "check": { "command": if clippy { "clippy" } else { "check" } },
        "cargo": { "buildScripts": { "enable": true } },
        "procMacro": { "enable": true },
        "inlayHints": {
            "typeHints": { "enable": true },
            "parameterHints": { "enable": true },
            "chainingHints": { "enable": true },
            "closureReturnTypeHints": { "enable": "with_block" },
        },
        "lens": {
            "enable": true,
            // Run and debug lenses would need rust-analyzer's own commands: references and
            // implementations only (editor/lsp.ts shows them).
            "run": { "enable": false },
            "debug": { "enable": false },
            "implementations": { "enable": true },
            "references": {
                "adt": { "enable": true },
                "method": { "enable": true },
                "trait": { "enable": true },
            },
        },
        "completion": { "autoimport": { "enable": true } },
        "diagnostics": { "enable": true },
    });
    if !linked_projects.is_empty() {
        settings["linkedProjects"] = Value::Array(
            linked_projects
                .iter()
                .map(|p| Value::String(p.display().to_string()))
                .collect(),
        );
    }
    settings
}

/// rust-analyzer on the workspace: settings given at `initialize` and through
/// `workspace/configuration` (section `rust-analyzer`).
pub fn rust_config(
    program: &Path,
    root: &Path,
    linked_projects: &[PathBuf],
    clippy: bool,
) -> ServerConfig {
    let settings = rust_settings(linked_projects, clippy);
    let answer = settings.clone();
    ServerConfig {
        language: RUST.into(),
        key: RUST.into(),
        language_id: rust_language_id,
        name: "rust-analyzer".into(),
        program: program.to_owned(),
        args: Vec::new(),
        cwd: root.to_owned(),
        env: Vec::new(),
        root: root.to_owned(),
        initialization_options: settings,
        configuration: Arc::new(move |section| match section {
            "rust-analyzer" => answer.clone(),
            _ => Value::Null,
        }),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

/// Cargo workspaces rust-analyzer would not find alone: deeper than one folder below the root.
pub fn linked_projects(root: &Path, manifests: &[PathBuf]) -> Vec<PathBuf> {
    let deep = manifests.iter().any(|m| {
        m.strip_prefix(root)
            .map(|r| r.components().count() > 2)
            .unwrap_or(false)
    });
    if !deep {
        return Vec::new();
    }
    // Every root manifest then, since `linkedProjects` replaces the discovery.
    manifests.to_vec()
}

/// The arguments of clangd: background index, clang-tidy's checks of the project's
/// `.clang-tidy`, no header inserted on completion, and the compile commands when found
/// (precompiled headers on disk: clangd's default, the smallest footprint).
pub fn clangd_args(compile_commands: Option<&Path>) -> Vec<String> {
    let mut args = vec![
        "--background-index".into(),
        "--clang-tidy".into(),
        "--header-insertion=never".into(),
        "--completion-style=detailed".into(),
        "--log=error".into(),
    ];
    // Low footprint: precompiled headers stay on disk (clangd's default), and glibc gives the
    // memory of closed files back to the system.
    if cfg!(target_os = "linux") {
        args.push("--malloc-trim".into());
    }
    if let Some(dir) = compile_commands {
        args.push(format!("--compile-commands-dir={}", dir.display()));
    }
    args
}

pub fn clangd_config(program: &Path, root: &Path, compile_commands: Option<&Path>) -> ServerConfig {
    ServerConfig {
        language: CPP.into(),
        key: CPP.into(),
        language_id: cpp_language_id,
        name: "clangd".into(),
        program: program.to_owned(),
        args: clangd_args(compile_commands),
        cwd: root.to_owned(),
        env: Vec::new(),
        root: root.to_owned(),
        initialization_options: json!({ "clangdFileStatus": false }),
        configuration: Arc::new(|_| Value::Null),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn configures_rust_analyzer() {
        let settings = rust_settings(&[], true);
        assert_eq!(settings["check"]["command"], "clippy");
        assert!(settings.get("linkedProjects").is_none());
        let root = Path::new("/w");
        let shallow = vec![root.join("Cargo.toml"), root.join("tools/Cargo.toml")];
        assert!(linked_projects(root, &shallow).is_empty());
        let deep = vec![
            root.join("native/engine/Cargo.toml"),
            root.join("Cargo.toml"),
        ];
        assert_eq!(linked_projects(root, &deep).len(), 2);
        let config = rust_config(Path::new("ra"), root, &deep, false);
        let linked = (config.configuration)("rust-analyzer")["linkedProjects"][0].clone();
        assert_eq!(Path::new(linked.as_str().unwrap()), deep[0]);
        assert_eq!((config.language_id)("src/main.rs"), "rust");
    }

    #[test]
    fn configures_clangd() {
        let args = clangd_args(Some(Path::new("/w/build")));
        assert!(args.contains(&"--compile-commands-dir=/w/build".to_owned()));
        assert!(clangd_args(None)
            .iter()
            .all(|a| !a.starts_with("--compile-commands-dir")));
        assert_eq!(cpp_language_id("src/a.c"), "c");
        assert_eq!(cpp_language_id("src/a.hpp"), "cpp");
    }
}
