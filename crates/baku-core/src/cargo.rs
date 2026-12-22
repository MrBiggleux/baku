//! Cargo workspaces (ADR 0021, milestone R1): the `Cargo.toml` files of a Baku workspace, read
//! by `cargo metadata --format-version 1 --no-deps --offline` (no network, no build script run:
//! nothing of the project executes), their packages, targets and dependencies; and the
//! decoding of cargo's JSON messages (`--message-format=json-diagnostic-rendered-ansi`) into
//! the Output panel's entries, with the exact location of each rustc diagnostic for the Error
//! List.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use ignore::WalkBuilder;
use serde::Serialize;
use serde_json::Value;

use crate::files::DEFAULT_EXCLUSIONS;
use crate::{Error, ErrorCode};

/// Folders never searched for `Cargo.toml` files.
const SKIPPED: &[&str] = &["target", "node_modules", "bin", "obj", "dist"];
const MAX_DEPTH: usize = 6;

/// A Cargo workspace (or a lone package, its own workspace).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CargoWorkspace {
    /// The root `Cargo.toml`, relative to the Baku workspace (`/` separators).
    pub manifest: String,
    /// Its folder (`''` for the root): where cargo runs.
    pub dir: String,
    /// Members first (default members first among them), by name.
    pub packages: Vec<CargoPackage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CargoPackage {
    pub name: String,
    pub version: String,
    /// Its `Cargo.toml`, relative to the Baku workspace.
    pub manifest: String,
    pub edition: String,
    pub targets: Vec<CargoTarget>,
    pub dependencies: Vec<CargoDependency>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CargoTarget {
    pub name: String,
    /// `bin`, `lib`, `example`, `test`, `bench`, `build-script`, `proc-macro`…
    pub kind: String,
    /// Its root source file, relative to the Baku workspace.
    pub src: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CargoDependency {
    pub name: String,
    /// Version requirement (`^1`, `*` for a path dependency).
    pub req: String,
    /// `dev`, `build`, or `None` for a normal dependency.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub optional: bool,
    /// A path dependency (another crate of the repository).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub local: bool,
}

fn relative(root: &Path, path: &Path) -> String {
    crate::lsp::relative_path(root, path)
}

/// Every `Cargo.toml` below `root` (gitignored folders and `target` skipped), shallowest first.
pub fn find_manifests(root: &Path) -> Vec<PathBuf> {
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .max_depth(Some(MAX_DEPTH))
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
            !(is_dir
                && (DEFAULT_EXCLUSIONS.contains(&name.as_ref())
                    || SKIPPED.contains(&name.as_ref())))
        })
        .build();
    let mut found: Vec<PathBuf> = walker
        .flatten()
        .filter(|e| e.file_name() == "Cargo.toml" && e.file_type().is_some_and(|t| t.is_file()))
        .map(|e| e.into_path())
        .collect();
    found.sort_by_key(|p| (p.components().count(), p.clone()));
    found
}

/// Reads the output of `cargo metadata --no-deps` into a workspace.
pub fn parse_metadata(json: &Value, root: &Path) -> Option<CargoWorkspace> {
    let workspace_root = PathBuf::from(json.get("workspace_root")?.as_str()?);
    let members: Vec<&str> = json
        .get("workspace_members")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let defaults: Vec<&str> = json
        .get("workspace_default_members")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let mut packages: Vec<(u8, CargoPackage)> = json
        .get("packages")?
        .as_array()?
        .iter()
        .filter_map(|p| {
            let id = p.get("id")?.as_str()?;
            let rank = if defaults.contains(&id) {
                0
            } else if members.contains(&id) {
                1
            } else {
                2
            };
            let text = |key: &str| p.get(key).and_then(Value::as_str).unwrap_or("").to_owned();
            let targets = p
                .get("targets")?
                .as_array()?
                .iter()
                .filter_map(|t| {
                    Some(CargoTarget {
                        name: t.get("name")?.as_str()?.to_owned(),
                        kind: t.get("kind")?.as_array()?.first()?.as_str()?.to_owned(),
                        src: relative(root, Path::new(t.get("src_path")?.as_str()?)),
                    })
                })
                .collect();
            let dependencies = p
                .get("dependencies")
                .and_then(Value::as_array)
                .map(|deps| {
                    deps.iter()
                        .filter_map(|d| {
                            Some(CargoDependency {
                                name: d
                                    .get("rename")
                                    .and_then(Value::as_str)
                                    .or_else(|| d.get("name").and_then(Value::as_str))?
                                    .to_owned(),
                                req: d.get("req").and_then(Value::as_str).unwrap_or("*").into(),
                                kind: d.get("kind").and_then(Value::as_str).map(str::to_owned),
                                optional: d.get("optional").and_then(Value::as_bool) == Some(true),
                                local: d.get("path").is_some_and(|v| v.is_string()),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            Some((
                rank,
                CargoPackage {
                    name: text("name"),
                    version: text("version"),
                    manifest: relative(root, Path::new(p.get("manifest_path")?.as_str()?)),
                    edition: text("edition"),
                    targets,
                    dependencies,
                },
            ))
        })
        .collect();
    packages.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.name.cmp(&b.1.name)));
    let dir = relative(root, &workspace_root);
    let dir = if workspace_root == root {
        String::new()
    } else {
        dir
    };
    Some(CargoWorkspace {
        manifest: if dir.is_empty() {
            "Cargo.toml".into()
        } else {
            format!("{dir}/Cargo.toml")
        },
        dir,
        packages: packages.into_iter().map(|(_, p)| p).collect(),
    })
}

/// `cargo metadata` of one manifest; `None` when cargo refuses it (a broken `Cargo.toml`).
fn metadata(cargo: &Path, manifest: &Path) -> Option<Value> {
    let mut command = Command::new(cargo);
    command
        .args([
            "metadata",
            "--format-version",
            "1",
            "--no-deps",
            "--offline",
        ])
        .arg("--manifest-path")
        .arg(manifest)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let out = command.output().ok()?;
    out.status
        .success()
        .then(|| serde_json::from_slice(&out.stdout).ok())
        .flatten()
}

/// The Cargo workspaces of a Baku workspace: each `Cargo.toml` not already a member of a
/// workspace found before it. No `Cargo.toml`: an empty list (cargo is not even looked for).
pub fn discover(root: &Path) -> Result<Vec<CargoWorkspace>, Error> {
    if !root.is_dir() {
        return Err(Error::new(ErrorCode::NotFound).subject(root.to_string_lossy()));
    }
    let manifests = find_manifests(root);
    if manifests.is_empty() {
        return Ok(Vec::new());
    }
    // Even `cargo metadata` runs the toolchain the repository names (`rust-toolchain.toml`,
    // `build.rustc` of `.cargo/config.toml`).
    crate::trust::require(root)?;
    let cargo = crate::native::cargo()?;
    let mut found: Vec<CargoWorkspace> = Vec::new();
    for manifest in manifests {
        let known = relative(root, &manifest);
        if found
            .iter()
            .any(|w| w.manifest == known || w.packages.iter().any(|p| p.manifest == known))
        {
            continue;
        }
        if let Some(workspace) = metadata(&cargo, &manifest).and_then(|m| parse_metadata(&m, root))
        {
            // A member's manifest answers with its whole workspace: kept once.
            if !found.iter().any(|w| w.manifest == workspace.manifest) {
                found.push(workspace);
            }
        }
    }
    Ok(found)
}

/// One decoded cargo JSON message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CargoMessage {
    /// A rustc diagnostic: its rendered text (with ANSI colours) and its primary location.
    Diagnostic {
        rendered: String,
        level: String,
        code: Option<String>,
        message: String,
        file: Option<String>,
        line: Option<u32>,
        column: Option<u32>,
    },
    /// A message with nothing to show (`compiler-artifact`, `build-script-executed`…).
    Silent,
    /// The end of the build: whether it succeeded.
    Finished(bool),
}

/// Decodes one line of cargo's standard output; `None` when it is not a cargo message (the
/// output of `cargo run` or of the tests, shown as it is).
pub fn decode_message(line: &str) -> Option<CargoMessage> {
    let trimmed = line.trim_start();
    if !trimmed.starts_with('{') {
        return None;
    }
    let json: Value = serde_json::from_str(trimmed).ok()?;
    let reason = json.get("reason")?.as_str()?;
    Some(match reason {
        "compiler-message" => {
            let message = json.get("message")?;
            let primary = message
                .get("spans")
                .and_then(Value::as_array)
                .and_then(|spans| {
                    spans
                        .iter()
                        .find(|s| s.get("is_primary").and_then(Value::as_bool) == Some(true))
                });
            let number = |key: &str| {
                primary
                    .and_then(|s| s.get(key))
                    .and_then(Value::as_u64)
                    .map(|n| n as u32)
            };
            CargoMessage::Diagnostic {
                rendered: message
                    .get("rendered")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned(),
                level: message
                    .get("level")
                    .and_then(Value::as_str)
                    .unwrap_or("note")
                    .to_owned(),
                code: message
                    .get("code")
                    .and_then(|c| c.get("code"))
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                message: message
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned(),
                file: primary
                    .and_then(|s| s.get("file_name"))
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                line: number("line_start"),
                column: number("column_start"),
            }
        }
        "build-finished" => {
            CargoMessage::Finished(json.get("success").and_then(Value::as_bool) == Some(true))
        }
        _ => CargoMessage::Silent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_a_workspace_from_metadata() {
        let root = Path::new("/w");
        let metadata = json!({
            "workspace_root": "/w/crates",
            "workspace_members": ["path+file:///w/crates/core#0.1.0", "path+file:///w/crates#0.1.0"],
            "workspace_default_members": ["path+file:///w/crates#0.1.0"],
            "packages": [
                {
                    "id": "path+file:///w/crates/core#0.1.0", "name": "core", "version": "0.1.0",
                    "edition": "2024", "manifest_path": "/w/crates/core/Cargo.toml",
                    "targets": [{ "name": "core", "kind": ["lib"], "src_path": "/w/crates/core/src/lib.rs" }],
                    "dependencies": [],
                },
                {
                    "id": "path+file:///w/crates#0.1.0", "name": "app", "version": "0.1.0",
                    "edition": "2021", "manifest_path": "/w/crates/Cargo.toml",
                    "targets": [
                        { "name": "app", "kind": ["bin"], "src_path": "/w/crates/src/main.rs" },
                        { "name": "smoke", "kind": ["test"], "src_path": "/w/crates/tests/smoke.rs" },
                    ],
                    "dependencies": [
                        { "name": "core", "rename": "core2", "req": "*", "kind": null, "optional": false, "path": "/w/crates/core" },
                        { "name": "serde", "req": "^1", "kind": null, "optional": true },
                        { "name": "tempfile", "req": "^3", "kind": "dev", "optional": false },
                    ],
                },
            ],
        });
        let workspace = parse_metadata(&metadata, root).unwrap();
        assert_eq!(workspace.dir, "crates");
        assert_eq!(workspace.manifest, "crates/Cargo.toml");
        assert_eq!(workspace.packages[0].name, "app");
        assert_eq!(workspace.packages[0].targets[1].kind, "test");
        assert_eq!(workspace.packages[0].targets[0].src, "crates/src/main.rs");
        let deps = &workspace.packages[0].dependencies;
        assert_eq!(deps[0].name, "core2");
        assert!(deps[0].local && !deps[1].local && deps[1].optional);
        assert_eq!(deps[2].kind.as_deref(), Some("dev"));
        assert_eq!(workspace.packages[1].manifest, "crates/core/Cargo.toml");
    }

    #[test]
    fn decodes_cargo_messages() {
        let line = json!({
            "reason": "compiler-message",
            "message": {
                "rendered": "\u{1b}[1;31merror[E0308]\u{1b}[0m: mismatched types\n --> src/main.rs:3:18\n",
                "level": "error",
                "message": "mismatched types",
                "code": { "code": "E0308", "explanation": "…" },
                "spans": [
                    { "file_name": "src/lib.rs", "line_start": 9, "column_start": 1, "is_primary": false },
                    { "file_name": "src/main.rs", "line_start": 3, "column_start": 18, "is_primary": true },
                ],
            },
        })
        .to_string();
        match decode_message(&line).unwrap() {
            CargoMessage::Diagnostic {
                level,
                code,
                file,
                line,
                column,
                message,
                rendered,
            } => {
                assert_eq!(level, "error");
                assert_eq!(code.as_deref(), Some("E0308"));
                assert_eq!(file.as_deref(), Some("src/main.rs"));
                assert_eq!((line, column), (Some(3), Some(18)));
                assert_eq!(message, "mismatched types");
                assert!(rendered.contains("--> src/main.rs:3:18"));
            }
            other => panic!("{other:?}"),
        }
        assert_eq!(
            decode_message(r#"{"reason":"compiler-artifact","target":{}}"#),
            Some(CargoMessage::Silent)
        );
        assert_eq!(
            decode_message(r#"{"reason":"build-finished","success":false}"#),
            Some(CargoMessage::Finished(false))
        );
        assert_eq!(decode_message("test tests::adds ... ok"), None);
        assert_eq!(decode_message("{ not json"), None);
    }

    #[test]
    fn finds_manifests_shallowest_first() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("a/b")).unwrap();
        std::fs::create_dir_all(root.join("target/debug")).unwrap();
        for path in ["Cargo.toml", "a/b/Cargo.toml", "target/debug/Cargo.toml"] {
            std::fs::write(root.join(path), "").unwrap();
        }
        let found: Vec<String> = find_manifests(root)
            .iter()
            .map(|p| relative(root, p))
            .collect();
        assert_eq!(found, ["Cargo.toml", "a/b/Cargo.toml"]);
    }
}
