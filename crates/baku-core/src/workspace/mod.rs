//! Workspace model: what the user opened (a folder, a `.sln`, a `.slnx` or a project file)
//! and the solution tree shown by the explorer.
//!
//! This is the **fast stage** of the explorer (ADR 0008, spec review §1.2): solutions and
//! SDK-style projects are parsed directly in Rust, in milliseconds, so that the explorer is
//! visible well within the 2 s budget. MSBuild evaluation by the .NET workspace host refines
//! it afterwards (conditions, imports, `Directory.Build.props`).

mod attached;
mod project;
mod sln;
mod slnx;
mod unloaded;

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::{Error, ErrorCode};

pub use attached::{workspace_key, AttachedFolder, AttachedStore};
pub use project::{parse_project, PackageReference, ProjectInfo};
pub use sln::parse_sln;
pub use slnx::parse_slnx;
pub use unloaded::{loaded_projects, unloaded, write_filter, UNLOADED_FILE};

/// What was opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum WorkspaceKind {
    Folder,
    Sln,
    Slnx,
    /// A project file opened directly: implicit single-project solution.
    Project,
}

/// Kind of project, from its file extension (`.csproj`…) or the type GUID of a `.sln`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectKind {
    CSharp,
    FSharp,
    VisualBasic,
    /// A Visual Studio "Web Site" (type `{E24C65DC-…}` of a `.sln`, WCF services and ASP.NET
    /// sites without a project file): its path is the site's folder (`Site/`), its files are
    /// those of the folder; not evaluated.
    WebSite,
    /// `.sqlproj`, `.esproj`, `.njsproj`, `.vcxproj`… shown but not evaluated.
    Other,
}

impl ProjectKind {
    pub fn from_path(path: &str) -> Self {
        let lower = path.to_ascii_lowercase();
        if lower.ends_with(".csproj") {
            ProjectKind::CSharp
        } else if lower.ends_with(".fsproj") {
            ProjectKind::FSharp
        } else if lower.ends_with(".vbproj") {
            ProjectKind::VisualBasic
        } else {
            ProjectKind::Other
        }
    }
}

/// Node of the solution tree, in file order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum SolutionNode {
    /// Solution folder (virtual, not a directory).
    Folder {
        name: String,
        children: Vec<SolutionNode>,
    },
    Project {
        name: String,
        /// Path relative to the solution directory, with `/` separators.
        path: String,
        kind: ProjectKind,
    },
    /// Solution item (README, `Directory.Build.props`…), relative path with `/` separators.
    File { path: String },
}

/// A parsed solution: its tree and its configurations (`Debug|Any CPU`…).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Solution {
    pub nodes: Vec<SolutionNode>,
    pub configurations: Vec<String>,
}

impl Solution {
    /// Projects of the tree, depth first, in file order.
    pub fn projects(&self) -> Vec<&SolutionNode> {
        fn walk<'a>(nodes: &'a [SolutionNode], out: &mut Vec<&'a SolutionNode>) {
            for node in nodes {
                match node {
                    SolutionNode::Folder { children, .. } => walk(children, out),
                    SolutionNode::Project { .. } => out.push(node),
                    SolutionNode::File { .. } => {}
                }
            }
        }
        let mut out = Vec::new();
        walk(&self.nodes, &mut out);
        out
    }
}

/// An opened workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub kind: WorkspaceKind,
    /// Display name: solution or project file stem, or folder name.
    pub name: String,
    /// What the user opened.
    pub path: PathBuf,
    /// Root directory of the workspace (the folder, or the directory of the file).
    pub root: PathBuf,
    /// Solution tree; empty for a folder (the explorer then shows the Files view).
    pub solution: Solution,
    /// Folders attached to the workspace (issue #38), from Baku's application data
    /// ([`AttachedStore`]); empty as parsed, filled by the Tauri command.
    pub attached: Vec<AttachedFolder>,
}

/// `\` → `/`, and no leading `./`: paths of the model are always written the same way.
pub(crate) fn normalize_path(path: &str) -> String {
    let path = path.trim().replace('\\', "/");
    path.strip_prefix("./").unwrap_or(&path).to_owned()
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .or_else(|| path.file_name())
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Opens a folder, a `.sln`, a `.slnx` or a project file.
pub fn open(path: &Path) -> Result<Workspace, Error> {
    let metadata =
        std::fs::metadata(path).map_err(|e| Error::from(e).subject(path.display().to_string()))?;
    let subject = || path.display().to_string();
    if metadata.is_dir() {
        return Ok(Workspace {
            kind: WorkspaceKind::Folder,
            name: stem(path),
            path: path.to_owned(),
            root: path.to_owned(),
            solution: Solution::default(),
            attached: Vec::new(),
        });
    }
    let root = path.parent().map(Path::to_owned).unwrap_or_default();
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let read = || std::fs::read_to_string(path).map_err(|e| Error::from(e).subject(subject()));
    let (kind, solution) = match extension.as_str() {
        "sln" => (WorkspaceKind::Sln, parse_sln(&read()?)),
        "slnx" => (
            WorkspaceKind::Slnx,
            parse_slnx(&read()?).map_err(|e| e.subject(subject()))?,
        ),
        "csproj" | "fsproj" | "vbproj" => {
            let file = path
                .file_name()
                .map(|f| f.to_string_lossy().into_owned())
                .unwrap_or_default();
            let solution = Solution {
                nodes: vec![SolutionNode::Project {
                    name: stem(path),
                    kind: ProjectKind::from_path(&file),
                    path: file,
                }],
                configurations: vec!["Debug|Any CPU".into(), "Release|Any CPU".into()],
            };
            (WorkspaceKind::Project, solution)
        }
        _ => {
            return Err(Error::new(ErrorCode::InvalidData)
                .subject(subject())
                .detail("unsupported file type"))
        }
    };
    Ok(Workspace {
        kind,
        name: stem(path),
        path: path.to_owned(),
        root,
        solution,
        attached: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_folder_and_project_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = open(dir.path()).unwrap();
        assert_eq!(folder.kind, WorkspaceKind::Folder);
        assert!(folder.solution.nodes.is_empty());

        let csproj = dir.path().join("Api.csproj");
        std::fs::write(&csproj, r#"<Project Sdk="Microsoft.NET.Sdk.Web" />"#).unwrap();
        let project = open(&csproj).unwrap();
        assert_eq!(project.kind, WorkspaceKind::Project);
        assert_eq!(project.name, "Api");
        assert_eq!(
            project.solution.nodes,
            vec![SolutionNode::Project {
                name: "Api".into(),
                path: "Api.csproj".into(),
                kind: ProjectKind::CSharp
            }]
        );
    }

    #[test]
    fn rejects_missing_and_unknown_files() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            open(&dir.path().join("none.sln")).unwrap_err().code,
            ErrorCode::NotFound
        );
        let txt = dir.path().join("notes.txt");
        std::fs::write(&txt, "").unwrap();
        assert_eq!(open(&txt).unwrap_err().code, ErrorCode::InvalidData);
    }
}
