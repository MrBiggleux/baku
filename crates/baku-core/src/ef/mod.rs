//! Entity Framework manager, read side (ADR 0018, P2-M2): projects, contexts and migrations
//! found in the workspace (`discover`), the model read by the probe (`probe`, `model`) or from
//! an EDMX (`edmx`), the user's EF tools driven for migrations and scaffolding (`tool`), and the
//! diagram positions shared in the workspace (`.baku/ef/<Context>.diagram.json`, decision 23).

pub mod discover;
pub mod edmx;
pub mod model;
pub mod probe;
pub mod tool;

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use serde::{Deserialize, Serialize};

pub use discover::{discover, EfDiscovery, EfFramework, EfProject};
pub use model::EfModel;
pub use probe::{ProbeRequest, ProbeResult, PROBE_DLL};
pub use tool::{command_spec, parse_prefixed, EfOperation, EfTarget, EfTool, Prefixed};

use crate::process::lifetime::Supervised;
use crate::process::{resolve_program, ProcessSpec};
use crate::{Error, ErrorCode};

/// Folder of the diagram positions, relative to the workspace root.
pub const DIAGRAM_DIR: &str = ".baku/ef";

/// Positions of the entities of a context's diagram, by entity name (top-left corner).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagramPositions {
    #[serde(default = "one")]
    pub version: u32,
    /// Full name of the context (`Shop.Data.ShopContext`).
    #[serde(default)]
    pub context: String,
    #[serde(default)]
    pub nodes: BTreeMap<String, Point>,
}

fn one() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// `.baku/ef/<Context>.diagram.json` for a context name (its short name; characters no file
/// system accepts replaced).
pub fn diagram_file(context: &str) -> String {
    let short = context.rsplit('.').next().unwrap_or(context);
    let safe: String = short
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!(
        "{DIAGRAM_DIR}/{}.diagram.json",
        if safe.is_empty() { "Context" } else { &safe }
    )
}

/// Positions saved for a context, `None` when there are none yet.
pub fn read_diagram(root: &Path, context: &str) -> Result<Option<DiagramPositions>, Error> {
    let file = diagram_file(context);
    match std::fs::read_to_string(root.join(&file)) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|e| Error::new(ErrorCode::InvalidData).subject(file).detail(e)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(Error::from(e).subject(file)),
    }
}

/// Saves the positions (indented, rounded, sorted: a readable diff in git), atomically.
pub fn write_diagram(root: &Path, positions: &DiagramPositions) -> Result<(), Error> {
    let file = diagram_file(&positions.context);
    let path = root.join(&file);
    let dir = path.parent().unwrap_or(root);
    std::fs::create_dir_all(dir).map_err(|e| Error::from(e).subject(DIAGRAM_DIR))?;
    let rounded = DiagramPositions {
        version: 1,
        context: positions.context.clone(),
        nodes: positions
            .nodes
            .iter()
            .map(|(k, p)| {
                (
                    k.clone(),
                    Point {
                        x: p.x.round(),
                        y: p.y.round(),
                    },
                )
            })
            .collect(),
    };
    let mut text = serde_json::to_string_pretty(&rounded)
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?;
    text.push('\n');
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|e| Error::from(e).subject(file.clone()))?;
    std::fs::rename(&temp, &path).map_err(|e| Error::from(e).subject(file))
}

/// An `.edmx` file of the workspace, read.
pub fn read_edmx_file(root: &Path, path: &str) -> Result<EfModel, Error> {
    let full = crate::files::existing(root, path)?;
    let text = std::fs::read_to_string(&full).map_err(|e| Error::from(e).subject(path))?;
    edmx::read(&text, path)
}

/// Output of an EF command run to its end (lists, `dbcontext info`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EfQuery {
    pub output: Prefixed,
    pub exit_code: Option<i32>,
}

/// A query (migrations list, dbcontext info) needs the database for some providers: bounded.
pub const QUERY_TIMEOUT: Duration = Duration::from_secs(180);

/// Runs a command to its end and reads its prefixed output; `ef-command-failed` with the tools'
/// errors (or the last lines) when it fails.
pub fn query(spec: &ProcessSpec, timeout: Duration) -> Result<EfQuery, Error> {
    crate::trust::require(Path::new(&spec.cwd))?;
    let mut command = Command::new(resolve_program(&spec.program));
    crate::dotnet::quiet(&mut command)
        .args(&spec.args)
        .current_dir(&spec.cwd)
        .envs(&spec.env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = Supervised::spawn(command)
        .map_err(|e| Error::from(e).subject(&spec.program))?
        .keep_leftovers();
    let pipes = child.child();
    let readers: Vec<_> = [
        pipes
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
        pipes
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|mut pipe| {
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = pipe.read_to_end(&mut text);
            String::from_utf8_lossy(&text).into_owned()
        })
    })
    .collect();
    if !child.wait_exit(timeout) {
        child.kill();
        return Err(Error::new(ErrorCode::Timeout).subject("dotnet ef"));
    }
    let exit_code = child
        .child()
        .try_wait()
        .ok()
        .flatten()
        .and_then(|s| s.code());
    let text = readers
        .into_iter()
        .filter_map(|r| r.join().ok())
        .collect::<Vec<_>>()
        .join("\n");
    let output = parse_prefixed(&text);
    if exit_code != Some(0) {
        let detail = if output.errors.is_empty() {
            text.lines()
                .filter(|l| !l.trim().is_empty())
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            output.errors.join("\n")
        };
        return Err(Error::new(ErrorCode::EfCommandFailed)
            .subject(
                spec.args
                    .iter()
                    .take(3)
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" "),
            )
            .detail(detail));
    }
    Ok(EfQuery { output, exit_code })
}

/// Folder of the EntityFramework package (EF6 tools) in the NuGet packages, or a
/// `packages.config` solution's `packages/EntityFramework.<version>`.
pub fn ef6_package_dir(root: &Path, version: &str) -> Option<PathBuf> {
    let global = probe::nuget_packages()
        .map(|p| p.join("entityframework").join(version.to_ascii_lowercase()));
    let local = root
        .join("packages")
        .join(format!("EntityFramework.{version}"));
    [global, Some(local)]
        .into_iter()
        .flatten()
        .find(|p| p.join("tools").is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_diagram_positions_in_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read_diagram(dir.path(), "Shop.ShopContext").unwrap(), None);
        let mut positions = DiagramPositions {
            version: 1,
            context: "Shop.Data.ShopContext".into(),
            nodes: BTreeMap::new(),
        };
        positions
            .nodes
            .insert("Shop.Customer".into(), Point { x: 10.4, y: 20.6 });
        write_diagram(dir.path(), &positions).unwrap();
        let file = dir.path().join(".baku/ef/ShopContext.diagram.json");
        let text = std::fs::read_to_string(file).unwrap();
        assert!(text.contains("\"Shop.Customer\""));
        let read = read_diagram(dir.path(), "Shop.Data.ShopContext")
            .unwrap()
            .unwrap();
        assert_eq!(read.nodes["Shop.Customer"], Point { x: 10.0, y: 21.0 });
        assert_eq!(diagram_file("A<B>"), ".baku/ef/A_B_.diagram.json");
    }
}
