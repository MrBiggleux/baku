//! Project dependency diagram (issue #54): the fast stage, read from the project files without
//! MSBuild. Each project of the solution is parsed once (`workspace::parse_project`), its project
//! references resolved against its own folder into paths relative to the workspace root, so that
//! the UI can draw the graph before the workspace host evaluates the projects (it then refines
//! the target frameworks and the references). Cycles are found by the UI (`lib/diagrams/graph.ts`),
//! which also handles the evaluated graph.

use std::path::Path;

use serde::Serialize;

use crate::workspace::{parse_project, PackageReference};
use crate::Error;

/// What the project file says, for the diagram.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFacts {
    /// Relative to the workspace root, `/` separators (as given).
    pub path: String,
    pub sdk: Option<String>,
    pub target_frameworks: Vec<String>,
    pub output_type: Option<String>,
    /// Referenced projects, relative to the workspace root (`..` resolved), `/` separators.
    pub references: Vec<String>,
    pub packages: Vec<PackageReference>,
    /// The file could not be read or parsed: the project is drawn without its edges.
    pub error: Option<Error>,
}

/// Joins a reference (relative to the project's folder) to the project's folder, `..` and `.`
/// resolved lexically. A reference leaving the root keeps its leading `..` (drawn as an
/// external project).
pub fn resolve_reference(project: &str, reference: &str) -> String {
    let mut parts: Vec<&str> = project.split('/').collect();
    parts.pop();
    for part in reference.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if parts.last().is_some_and(|p| *p != "..") {
                    parts.pop();
                } else {
                    parts.push("..");
                }
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

/// Reads the projects (`paths` relative to `root`) one after the other: a project file parses
/// in well under a millisecond, the disk dominates.
pub fn project_facts(root: &Path, paths: &[String]) -> Vec<ProjectFacts> {
    paths
        .iter()
        .map(|path| {
            let read = std::fs::read_to_string(root.join(path))
                .map_err(|e| Error::from(e).subject(path.clone()))
                .and_then(|text| parse_project(&text).map_err(|e| e.subject(path.clone())));
            match read {
                Ok(info) => ProjectFacts {
                    path: path.clone(),
                    sdk: info.sdk,
                    target_frameworks: info.target_frameworks,
                    output_type: info.output_type,
                    references: info
                        .project_references
                        .iter()
                        .map(|r| resolve_reference(path, r))
                        .collect(),
                    packages: info.package_references,
                    error: None,
                },
                Err(error) => ProjectFacts {
                    path: path.clone(),
                    error: Some(error),
                    ..Default::default()
                },
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ErrorCode;

    #[test]
    fn resolves_references_against_the_project_folder() {
        assert_eq!(
            resolve_reference("src/Api/Api.csproj", "../Domain/Domain.csproj"),
            "src/Domain/Domain.csproj"
        );
        assert_eq!(
            resolve_reference("tests/Unit/Unit.csproj", "../../src/./Domain/Domain.csproj"),
            "src/Domain/Domain.csproj"
        );
        assert_eq!(
            resolve_reference("App.csproj", "../Shared/Shared.csproj"),
            "../Shared/Shared.csproj"
        );
        assert_eq!(
            resolve_reference("A/A.csproj", "Sub/B.csproj"),
            "A/Sub/B.csproj"
        );
    }

    #[test]
    fn reads_the_projects_of_a_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write(
            "src/Api/Api.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup><TargetFramework>net9.0</TargetFramework></PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="..\Domain\Domain.csproj" />
    <PackageReference Include="Serilog" Version="4.1.0" />
  </ItemGroup>
</Project>"#,
        );
        write(
            "src/Domain/Domain.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><TargetFrameworks>net8.0;net9.0</TargetFrameworks></PropertyGroup>
</Project>"#,
        );
        write("src/Broken/Broken.csproj", "<Project");
        let facts = project_facts(
            dir.path(),
            &[
                "src/Api/Api.csproj".into(),
                "src/Domain/Domain.csproj".into(),
                "src/Broken/Broken.csproj".into(),
                "src/Missing/Missing.csproj".into(),
            ],
        );
        assert_eq!(facts[0].references, ["src/Domain/Domain.csproj"]);
        assert_eq!(facts[0].sdk.as_deref(), Some("Microsoft.NET.Sdk.Web"));
        assert_eq!(facts[0].packages[0].name, "Serilog");
        assert_eq!(facts[1].target_frameworks, ["net8.0", "net9.0"]);
        assert!(facts[1].error.is_none());
        assert_eq!(
            facts[2].error.as_ref().map(|e| e.code),
            Some(ErrorCode::InvalidData)
        );
        assert_eq!(
            facts[3].error.as_ref().map(|e| e.code),
            Some(ErrorCode::NotFound)
        );
    }
}
