//! What the explorer's file nesting reads from the disk (issue #61), without MSBuild: the
//! `DependentUpon` metadata written in the project files (`<Compile Update="X.Designer.cs">
//! <DependentUpon>X.resx</DependentUpon></Compile>`), and Visual Studio's `.filenesting.json` of
//! the solution and of each project, as text (the rules are applied by the UI,
//! `src/lib/nesting/`). The workspace host adds the `DependentUpon` of the evaluation.

use std::path::Path;

use roxmltree::{Document, Node};
use serde::{Deserialize, Serialize};

use crate::workspace::normalize_path;

/// A file and its MSBuild parent, paths relative to the workspace root, `/` separators.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DependentFile {
    pub file: String,
    pub parent: String,
}

/// Nesting sources of one project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectNesting {
    /// Project file, relative to the workspace root.
    pub path: String,
    /// Text of the `.filenesting.json` of the project directory, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rules: Option<String>,
    pub dependent_upon: Vec<DependentFile>,
}

/// Nesting sources of a workspace.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NestingInfo {
    /// Text of the `.filenesting.json` of the workspace root (the solution's), if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub solution_rules: Option<String>,
    pub projects: Vec<ProjectNesting>,
}

/// Rules files larger than this are ignored (a settings file is a few KB).
const MAX_RULES: u64 = 1 << 20;
/// File name of Visual Studio's nesting settings.
pub const RULES_FILE: &str = ".filenesting.json";

/// `dir` + relative `path`, `.` and `..` resolved.
fn join(dir: &str, path: &str) -> String {
    let mut parts: Vec<&str> = if dir.is_empty() {
        Vec::new()
    } else {
        dir.split('/').collect()
    };
    for part in path.split('/') {
        match part {
            ".." => {
                parts.pop();
            }
            "" | "." => {}
            part => parts.push(part),
        }
    }
    parts.join("/")
}

fn parent_dir(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

/// Metadata as an attribute (SDK style) or as a child element.
fn metadata(node: Node, name: &str) -> Option<String> {
    node.attribute(name)
        .map(str::to_owned)
        .or_else(|| {
            node.children()
                .find(|c| c.has_tag_name(name))
                .and_then(|c| c.text().map(str::to_owned))
        })
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

/// `DependentUpon` of the items of a project file whose directory is `project_dir` (relative
/// to the workspace root). The parent is relative to the item's folder, as MSBuild and Visual
/// Studio read it. Items with wildcards or properties (`$(…)`) are left to the evaluation.
pub fn dependent_upon(text: &str, project_dir: &str) -> Vec<DependentFile> {
    let Ok(document) = Document::parse(text) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in document.descendants().filter(Node::is_element) {
        let Some(parent) = metadata(item, "DependentUpon") else {
            continue;
        };
        if item.tag_name().name() == "DependentUpon" {
            continue;
        }
        let Some(include) = item
            .attribute("Include")
            .or_else(|| item.attribute("Update"))
        else {
            continue;
        };
        for include in include.split(';').map(str::trim) {
            if include.is_empty() || include.contains(['*', '?', '$', '@', '%']) {
                continue;
            }
            let file = join(project_dir, &normalize_path(include));
            let parent = join(parent_dir(&file), &normalize_path(&parent));
            out.push(DependentFile { file, parent });
        }
    }
    out
}

fn read_rules(dir: &Path) -> Option<String> {
    let path = dir.join(RULES_FILE);
    let metadata = std::fs::metadata(&path).ok()?;
    if !metadata.is_file() || metadata.len() > MAX_RULES {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// Nesting sources of a workspace: the root's rules and, for each project (relative to the
/// root), its rules and its `DependentUpon`. An unreadable project contributes nothing.
pub fn read(root: &Path, projects: &[String]) -> NestingInfo {
    let projects = projects
        .iter()
        .map(|project| {
            let project = normalize_path(project);
            let dir = parent_dir(&project).to_owned();
            let full = root.join(&project);
            let dependent_upon = std::fs::read_to_string(&full)
                .map(|text| dependent_upon(&text, &dir))
                .unwrap_or_default();
            let rules = if dir.is_empty() {
                None
            } else {
                read_rules(&root.join(&dir))
            };
            ProjectNesting {
                path: project,
                rules,
                dependent_upon,
            }
        })
        .collect();
    NestingInfo {
        solution_rules: read_rules(root),
        projects,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_dependent_upon_of_legacy_and_sdk_projects() {
        let legacy = r#"<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <ItemGroup>
    <Compile Include="Properties\Resources.Designer.cs">
      <AutoGen>True</AutoGen>
      <DesignTime>True</DesignTime>
      <DependentUpon>Resources.resx</DependentUpon>
    </Compile>
    <Compile Include="Forms\Main.Designer.cs"><DependentUpon>Main.cs</DependentUpon></Compile>
    <EmbeddedResource Include="Properties\Resources.resx">
      <Generator>ResXFileCodeGenerator</Generator>
      <LastGenOutput>Resources.Designer.cs</LastGenOutput>
    </EmbeddedResource>
    <Compile Include="Generated\*.cs"><DependentUpon>Model.tt</DependentUpon></Compile>
  </ItemGroup>
</Project>"#;
        assert_eq!(
            dependent_upon(legacy, "src/Legacy"),
            [
                DependentFile {
                    file: "src/Legacy/Properties/Resources.Designer.cs".into(),
                    parent: "src/Legacy/Properties/Resources.resx".into(),
                },
                DependentFile {
                    file: "src/Legacy/Forms/Main.Designer.cs".into(),
                    parent: "src/Legacy/Forms/Main.cs".into(),
                },
            ]
        );
        let sdk = r#"<Project Sdk="Microsoft.NET.Sdk">
  <ItemGroup>
    <Compile Update="Strings.Designer.cs" DependentUpon="Strings.resx" DesignTime="True" />
    <None Update="Notes.txt"><DependentUpon>..\Readme.md</DependentUpon></None>
  </ItemGroup>
</Project>"#;
        assert_eq!(
            dependent_upon(sdk, ""),
            [
                DependentFile {
                    file: "Strings.Designer.cs".into(),
                    parent: "Strings.resx".into(),
                },
                DependentFile {
                    file: "Notes.txt".into(),
                    parent: "Readme.md".into(),
                },
            ]
        );
        assert!(dependent_upon("<not xml", "").is_empty());
    }

    #[test]
    fn reads_rules_files_of_the_root_and_the_projects() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join(RULES_FILE), r#"{ "root": true }"#).unwrap();
        std::fs::create_dir_all(root.join("src/App")).unwrap();
        std::fs::write(
            root.join("src/App/App.csproj"),
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><Compile Update="A.Designer.cs" DependentUpon="A.resx" /></ItemGroup></Project>"#,
        )
        .unwrap();
        std::fs::write(root.join("src/App").join(RULES_FILE), "{}").unwrap();
        let info = read(
            root,
            &["src/App/App.csproj".into(), "src/Gone/Gone.csproj".into()],
        );
        assert_eq!(info.solution_rules.as_deref(), Some(r#"{ "root": true }"#));
        assert_eq!(info.projects[0].rules.as_deref(), Some("{}"));
        assert_eq!(
            info.projects[0].dependent_upon,
            [DependentFile {
                file: "src/App/A.Designer.cs".into(),
                parent: "src/App/A.resx".into()
            }]
        );
        assert_eq!(info.projects[1].rules, None);
        assert!(info.projects[1].dependent_upon.is_empty());
    }
}
