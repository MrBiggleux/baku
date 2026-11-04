//! `.slnx` parser (XML solution format of Visual Studio 17.13+ and the .NET 9 SDK):
//! `<Solution>` with nested `<Folder Name="/src/">`, `<Project Path="…">`, `<File Path="…">`
//! and `<Configurations>`.

use roxmltree::{Document, Node};

use super::{normalize_path, ProjectKind, Solution, SolutionNode};
use crate::{Error, ErrorCode};

/// Last segment of a folder name: `/src/Api/` → `Api`.
fn folder_name(name: &str) -> String {
    name.trim_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .to_owned()
}

/// Project name: file stem of its path.
fn project_name(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    file.rsplit_once('.')
        .map(|(stem, _)| stem)
        .unwrap_or(file)
        .to_owned()
}

fn children(node: Node) -> Vec<SolutionNode> {
    node.children()
        .filter(Node::is_element)
        .filter_map(|child| match child.tag_name().name() {
            "Folder" => Some(SolutionNode::Folder {
                name: folder_name(child.attribute("Name").unwrap_or_default()),
                children: children(child),
            }),
            "Project" => child.attribute("Path").map(|path| {
                let path = normalize_path(path);
                SolutionNode::Project {
                    name: project_name(&path),
                    kind: ProjectKind::from_path(&path),
                    path,
                }
            }),
            "File" => child.attribute("Path").map(|path| SolutionNode::File {
                path: normalize_path(path),
            }),
            _ => None,
        })
        .collect()
}

pub fn parse_slnx(text: &str) -> Result<Solution, Error> {
    let document =
        Document::parse(text).map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
    let root = document.root_element();
    if root.tag_name().name() != "Solution" {
        return Err(Error::new(ErrorCode::InvalidData).detail("root element is not <Solution>"));
    }
    // Configurations: `<BuildType Name="Debug"/>` × `<Platform Name="Any CPU"/>`; the
    // defaults of the SDK when absent.
    let configs = root.children().find(|n| n.has_tag_name("Configurations"));
    let names = |tag: &str| -> Vec<String> {
        configs
            .into_iter()
            .flat_map(|c| c.children())
            .filter(|n| n.has_tag_name(tag))
            .filter_map(|n| n.attribute("Name").map(str::to_owned))
            .collect()
    };
    let mut build_types = names("BuildType");
    let mut platforms = names("Platform");
    if build_types.is_empty() {
        build_types = vec!["Debug".into(), "Release".into()];
    }
    if platforms.is_empty() {
        platforms = vec!["Any CPU".into()];
    }
    let configurations = build_types
        .iter()
        .flat_map(|b| platforms.iter().map(move |p| format!("{b}|{p}")))
        .collect();
    Ok(Solution {
        nodes: children(root),
        configurations,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nested_folders_projects_and_files() {
        let text = r#"<Solution>
  <Folder Name="/Solution Items/">
    <File Path="Directory.Build.props" />
  </Folder>
  <Folder Name="/src/">
    <Project Path="src\Shop.Api\Shop.Api.csproj" />
    <Folder Name="/src/libs/">
      <Project Path="src/libs/Shop.Domain/Shop.Domain.fsproj" />
    </Folder>
  </Folder>
  <Project Path="web/shop.esproj" Type="Classic C#" />
</Solution>"#;
        let solution = parse_slnx(text).unwrap();
        assert_eq!(
            solution.configurations,
            ["Debug|Any CPU", "Release|Any CPU"]
        );
        assert_eq!(
            solution.nodes,
            vec![
                SolutionNode::Folder {
                    name: "Solution Items".into(),
                    children: vec![SolutionNode::File {
                        path: "Directory.Build.props".into()
                    }],
                },
                SolutionNode::Folder {
                    name: "src".into(),
                    children: vec![
                        SolutionNode::Project {
                            name: "Shop.Api".into(),
                            path: "src/Shop.Api/Shop.Api.csproj".into(),
                            kind: ProjectKind::CSharp,
                        },
                        SolutionNode::Folder {
                            name: "libs".into(),
                            children: vec![SolutionNode::Project {
                                name: "Shop.Domain".into(),
                                path: "src/libs/Shop.Domain/Shop.Domain.fsproj".into(),
                                kind: ProjectKind::FSharp,
                            }],
                        },
                    ],
                },
                SolutionNode::Project {
                    name: "shop".into(),
                    path: "web/shop.esproj".into(),
                    kind: ProjectKind::Other,
                },
            ]
        );
    }

    #[test]
    fn reads_configurations_and_rejects_other_xml() {
        let text = r#"<Solution><Configurations><BuildType Name="Debug"/><Platform Name="x64"/><Platform Name="ARM64"/></Configurations></Solution>"#;
        assert_eq!(
            parse_slnx(text).unwrap().configurations,
            ["Debug|x64", "Debug|ARM64"]
        );
        assert_eq!(
            parse_slnx("<Project/>").unwrap_err().code,
            ErrorCode::InvalidData
        );
        assert_eq!(
            parse_slnx("<Solution>").unwrap_err().code,
            ErrorCode::InvalidData
        );
    }
}
