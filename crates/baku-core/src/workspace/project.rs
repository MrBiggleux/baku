//! Fast reading of an MSBuild project file (`.csproj`, `.fsproj`, `.vbproj`) without
//! evaluation: SDK, target frameworks, project and package references, as written in the file.
//! Conditions, imports and properties (`$(…)`) are left to the .NET workspace host.

use roxmltree::{Document, Node};
use serde::Serialize;

use super::normalize_path;
use crate::{Error, ErrorCode};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageReference {
    pub name: String,
    /// `None` with central package management (`Directory.Packages.props`).
    pub version: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    /// `Microsoft.NET.Sdk`, `Microsoft.NET.Sdk.Web`…; `None` for a legacy (non SDK-style) project.
    pub sdk: Option<String>,
    pub target_frameworks: Vec<String>,
    pub output_type: Option<String>,
    /// Referenced projects, relative to the project directory, `/` separators.
    pub project_references: Vec<String>,
    pub package_references: Vec<PackageReference>,
}

fn text_of(node: Node) -> Option<String> {
    node.text()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
}

/// Attribute or child element: MSBuild accepts `<PackageReference Version="1"/>` and
/// `<PackageReference><Version>1</Version></PackageReference>`.
fn value(node: Node, name: &str) -> Option<String> {
    node.attribute(name)
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
        .or_else(|| {
            node.children()
                .find(|c| c.has_tag_name(name))
                .and_then(text_of)
        })
}

pub fn parse_project(text: &str) -> Result<ProjectInfo, Error> {
    let document =
        Document::parse(text).map_err(|e| Error::new(ErrorCode::InvalidData).detail(e))?;
    let root = document.root_element();
    if root.tag_name().name() != "Project" {
        return Err(Error::new(ErrorCode::InvalidData).detail("root element is not <Project>"));
    }
    let mut info = ProjectInfo {
        sdk: root.attribute("Sdk").map(str::to_owned).or_else(|| {
            root.children()
                .find(|c| c.has_tag_name("Sdk"))
                .and_then(|c| c.attribute("Name").map(str::to_owned))
        }),
        ..Default::default()
    };
    for node in root.descendants().filter(Node::is_element) {
        match node.tag_name().name() {
            "TargetFramework" | "TargetFrameworks" => {
                for framework in text_of(node).unwrap_or_default().split(';') {
                    let framework = framework.trim();
                    if !framework.is_empty()
                        && !info.target_frameworks.iter().any(|f| f == framework)
                    {
                        info.target_frameworks.push(framework.to_owned());
                    }
                }
            }
            // Legacy projects: `<TargetFrameworkVersion>v4.8</TargetFrameworkVersion>`.
            "TargetFrameworkVersion" if info.target_frameworks.is_empty() => {
                if let Some(version) = text_of(node) {
                    info.target_frameworks.push(format!(
                        "net{}",
                        version.trim_start_matches('v').replace('.', "")
                    ));
                }
            }
            "OutputType" => info.output_type = text_of(node),
            "ProjectReference" => {
                if let Some(include) = node.attribute("Include") {
                    info.project_references.push(normalize_path(include));
                }
            }
            "PackageReference" => {
                if let Some(name) = node
                    .attribute("Include")
                    .or_else(|| node.attribute("Update"))
                {
                    if node.attribute("Include").is_some() {
                        info.package_references.push(PackageReference {
                            name: name.trim().to_owned(),
                            version: value(node, "Version"),
                        });
                    }
                }
            }
            _ => {}
        }
    }
    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_sdk_style_project() {
        let text = r#"<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFrameworks>net8.0;net9.0</TargetFrameworks>
    <OutputType>Exe</OutputType>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="..\Shop.Domain\Shop.Domain.csproj" />
    <PackageReference Include="Serilog" Version="4.1.0" />
    <PackageReference Include="Dapper"><Version>2.1.35</Version></PackageReference>
    <PackageReference Include="Polly" />
    <PackageReference Update="Serilog" Version="4.2.0" />
  </ItemGroup>
</Project>"#;
        let info = parse_project(text).unwrap();
        assert_eq!(info.sdk.as_deref(), Some("Microsoft.NET.Sdk.Web"));
        assert_eq!(info.target_frameworks, ["net8.0", "net9.0"]);
        assert_eq!(info.output_type.as_deref(), Some("Exe"));
        assert_eq!(
            info.project_references,
            ["../Shop.Domain/Shop.Domain.csproj"]
        );
        let packages: Vec<_> = info
            .package_references
            .iter()
            .map(|p| (p.name.as_str(), p.version.as_deref()))
            .collect();
        assert_eq!(
            packages,
            [
                ("Serilog", Some("4.1.0")),
                ("Dapper", Some("2.1.35")),
                ("Polly", None)
            ]
        );
    }

    #[test]
    fn reads_legacy_project() {
        let text = r#"<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup><TargetFrameworkVersion>v4.8</TargetFrameworkVersion></PropertyGroup>
</Project>"#;
        let info = parse_project(text).unwrap();
        assert_eq!(info.sdk, None);
        assert_eq!(info.target_frameworks, ["net48"]);
    }
}
