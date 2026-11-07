//! Windows Workflow Foundation 3 (`System.Workflow.*`, ADR 0020, issue #92): detection of the
//! workflow projects of a solution, cheap enough for its load. The project file is read as
//! written (no MSBuild evaluation), by the plan of the compile check ([`super::netfx::plan`]),
//! which already reads every project when a workspace opens; the counts reach the UI with it
//! (`CompileCheckProject.wf3`).
//!
//! A project is a WF3 project when one of these is in its file:
//! - the project type GUID `{14822709-B5A1-4724-98CA-57A101D1B079}` (workflow projects of
//!   Visual Studio 2005 to 2019);
//! - an item `.xoml` (XOML workflow) or `.rules` (declarative rules);
//! - a reference to `System.Workflow.*` or `System.WorkflowServices` (a host, a library of
//!   activities written without the designer);
//! - an import of `Workflow.Targets`.
//!
//! Counted, as written in the project file (the default globs of an SDK-style project are not
//! expanded; WF3 projects are legacy ones in practice):
//! - `xoml`: `.xoml` items, whatever their item type;
//! - `rules`: `.rules` items;
//! - `codeOnly`: workflows written in code only, recognised by their designer file: a compiled
//!   `*.designer.cs` / `*.designer.vb` (not a `.xoml.cs` code-beside) whose text sets
//!   `CanModifyActivities`, which the workflow designer writes at the start and the end of every
//!   `InitializeComponent` of a composite activity (sequential or state machine workflow, or a
//!   composite custom activity), and nothing else does. Only these files are read, only in
//!   projects already found to be WF3 ones, at most [`MAX_DESIGNER_FILES`] of them, and at most
//!   [`MAX_DESIGNER_BYTES`] of each: Windows Forms designer files of the same project are read
//!   and not counted.

use std::path::Path;

use roxmltree::{Document, Node};
use serde::Serialize;

/// Project type GUID of Windows Workflow Foundation 3 projects (lower case).
pub const TYPE_GUID: &str = "14822709-b5a1-4724-98ca-57a101d1b079";

/// Designer files read at most per project.
pub const MAX_DESIGNER_FILES: usize = 200;

/// Bytes read at most per designer file (the marker is at the start of `InitializeComponent`).
pub const MAX_DESIGNER_BYTES: u64 = 256 * 1024;

/// What a WF3 project holds.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Wf3Project {
    /// `.xoml` workflows (with or without a code-beside).
    pub xoml: u32,
    /// Workflows (or composite activities) written in code only, by the designer.
    pub code_only: u32,
    /// `.rules` files (rule sets and declarative conditions).
    pub rules: u32,
}

/// The import of `Workflow.Targets` of a project, as written (`Project` attribute) and whether
/// it has a condition (then it never fails when the file is missing).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkflowImport {
    pub project: String,
    pub conditional: bool,
}

/// Where an import of `Workflow.Targets` points.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkflowTargets {
    /// Below `$(MSBuildExtensionsPath)` (or `32`, `64`): the relative path as written, with `/`
    /// separators (`Microsoft/Windows Workflow Foundation/v3.5/Workflow.Targets`). The compile
    /// check points that property at a stand-in.
    Extensions(String),
    /// Anywhere else (`$(MSBuildToolsPath)\Workflow.Targets` of Visual Studio 2010 and later,
    /// a reserved property): no stand-in is possible.
    Elsewhere,
}

impl WorkflowImport {
    pub fn targets(&self) -> WorkflowTargets {
        let written = self.project.trim().replace('\\', "/");
        let lower = written.to_ascii_lowercase();
        for prefix in [
            "$(msbuildextensionspath)",
            "$(msbuildextensionspath32)",
            "$(msbuildextensionspath64)",
        ] {
            if let Some(rest) = lower.strip_prefix(prefix) {
                let start = written.len() - rest.len();
                let relative = written[start..].trim_start_matches('/');
                let safe = !relative.is_empty()
                    && !relative.contains("$(")
                    && !relative.contains(':')
                    && relative
                        .split('/')
                        .all(|part| !part.is_empty() && part != "." && part != "..");
                return if safe {
                    WorkflowTargets::Extensions(relative.to_owned())
                } else {
                    WorkflowTargets::Elsewhere
                };
            }
        }
        WorkflowTargets::Elsewhere
    }
}

/// Is `include` (`System.Workflow.Activities, Version=3.0.0.0, …`) a WF3 assembly?
fn is_workflow_reference(include: &str) -> bool {
    let name = include
        .split(',')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    name.starts_with("system.workflow.") || name == "system.workflowservices"
}

/// The `Workflow.Targets` import of a parsed project file, if any.
pub fn workflow_import(root: Node) -> Option<WorkflowImport> {
    root.descendants()
        .filter(|n| n.has_tag_name("Import"))
        .find_map(|n| {
            let project = n.attribute("Project")?;
            let file = project.replace('\\', "/");
            let file = file.rsplit('/').next().unwrap_or_default();
            file.eq_ignore_ascii_case("workflow.targets")
                .then(|| WorkflowImport {
                    project: project.to_owned(),
                    conditional: n
                        .attribute("Condition")
                        .is_some_and(|c| !c.trim().is_empty()),
                })
        })
}

fn ends_with(include: &str, suffix: &str) -> bool {
    include.to_ascii_lowercase().ends_with(suffix)
}

/// Does the designer file `path` belong to a workflow (see the module)?
fn is_workflow_designer(path: &Path) -> bool {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(path) else {
        return false;
    };
    let mut text = Vec::new();
    if file
        .take(MAX_DESIGNER_BYTES)
        .read_to_end(&mut text)
        .is_err()
    {
        return false;
    }
    String::from_utf8_lossy(&text).contains("CanModifyActivities")
}

/// The WF3 content of a project file (`dir`: its folder, where its designer files are);
/// `None` for another project.
pub fn detect(root: Node, dir: &Path) -> Option<Wf3Project> {
    let mut found = false;
    let mut project = Wf3Project::default();
    let mut designers = Vec::new();
    for node in root.descendants().filter(Node::is_element) {
        match node.tag_name().name() {
            "ProjectTypeGuids" => {
                found |= node
                    .text()
                    .is_some_and(|t| t.to_ascii_lowercase().contains(TYPE_GUID));
            }
            "Reference" => {
                found |= node.attribute("Include").is_some_and(is_workflow_reference);
            }
            "Import" | "ProjectReference" | "PackageReference" => {}
            name => {
                // An item (its parent is an `ItemGroup`, possibly inside a target).
                let Some(include) = node.attribute("Include") else {
                    continue;
                };
                if !node.parent().is_some_and(|p| p.has_tag_name("ItemGroup")) {
                    continue;
                }
                let include = include.trim();
                if ends_with(include, ".xoml") {
                    project.xoml += 1;
                } else if ends_with(include, ".rules") {
                    project.rules += 1;
                } else if name == "Compile"
                    && (ends_with(include, ".designer.cs") || ends_with(include, ".designer.vb"))
                    && designers.len() < MAX_DESIGNER_FILES
                {
                    designers.push(include.replace('\\', "/"));
                }
            }
        }
    }
    found |= project.xoml > 0 || project.rules > 0 || workflow_import(root).is_some();
    if !found {
        return None;
    }
    project.code_only = designers
        .iter()
        .filter(|include| !include.contains('*'))
        .filter(|include| is_workflow_designer(&dir.join(include)))
        .count() as u32;
    Some(project)
}

/// [`detect`] from the text of a project file.
pub fn detect_text(text: &str, dir: &Path) -> Option<Wf3Project> {
    let document = Document::parse(text).ok()?;
    detect(document.root_element(), dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, text).unwrap();
    }

    const DESIGNER: &str = "partial class Order { private void InitializeComponent() { this.CanModifyActivities = true; this.CanModifyActivities = false; } }";
    const FORM: &str =
        "partial class MainForm { private void InitializeComponent() { this.SuspendLayout(); } }";

    #[test]
    fn detects_code_only_xoml_and_rules() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "Order.designer.cs", DESIGNER);
        write(dir.path(), "Forms/MainForm.Designer.cs", FORM);
        let text = r#"<Project ToolsVersion="3.5" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <ProjectTypeGuids>{14822709-B5A1-4724-98CA-57A101D1B079};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Order.cs" />
    <Compile Include="Order.designer.cs"><DependentUpon>Order.cs</DependentUpon></Compile>
    <Compile Include="Forms\MainForm.Designer.cs" />
    <Compile Include="Missing.designer.cs" />
    <Compile Include="Shipping.xoml.cs"><DependentUpon>Shipping.xoml</DependentUpon></Compile>
    <Content Include="Shipping.xoml" />
    <None Include="Returns.XOML" />
    <EmbeddedResource Include="Order.rules"><DependentUpon>Order.cs</DependentUpon></EmbeddedResource>
  </ItemGroup>
  <Import Project="$(MSBuildBinPath)\Microsoft.CSharp.targets" />
  <Import Project="$(MSBuildExtensionsPath)\Microsoft\Windows Workflow Foundation\v3.5\Workflow.Targets" />
</Project>"#;
        assert_eq!(
            detect_text(text, dir.path()),
            Some(Wf3Project {
                xoml: 2,
                code_only: 1,
                rules: 1
            })
        );
    }

    #[test]
    fn detects_a_host_by_its_references_only() {
        let dir = tempfile::tempdir().unwrap();
        let host = r#"<Project><ItemGroup>
  <Reference Include="System" />
  <Reference Include="System.Workflow.Runtime, Version=3.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35" />
</ItemGroup></Project>"#;
        assert_eq!(detect_text(host, dir.path()), Some(Wf3Project::default()));
        let services = r#"<Project><ItemGroup><Reference Include="System.WorkflowServices" /></ItemGroup></Project>"#;
        assert!(detect_text(services, dir.path()).is_some());
        // Neither WF3 nor WF4 (`System.Activities`), nor a file that merely looks alike.
        for other in [
            r#"<Project><ItemGroup><Reference Include="System.Activities" /><Reference Include="System.WorkflowModel" /></ItemGroup></Project>"#,
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><Compile Include="Rules.cs" /><PackageReference Include="My.rules" /></ItemGroup></Project>"#,
            r#"<Project><PropertyGroup><ProjectTypeGuids>{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids></PropertyGroup></Project>"#,
            "not xml",
        ] {
            assert_eq!(detect_text(other, dir.path()), None, "{other}");
        }
    }

    #[test]
    fn classifies_the_workflow_targets_imports() {
        let import = |project: &str| WorkflowImport {
            project: project.to_owned(),
            conditional: false,
        };
        assert_eq!(
            import(r"$(MSBuildExtensionsPath)\Microsoft\Windows Workflow Foundation\v3.5\Workflow.Targets")
                .targets(),
            WorkflowTargets::Extensions(
                "Microsoft/Windows Workflow Foundation/v3.5/Workflow.Targets".into()
            )
        );
        assert_eq!(
            import(r"$(MSBuildExtensionsPath32)\Microsoft\Windows Workflow Foundation\v3.0\workflow.targets")
                .targets(),
            WorkflowTargets::Extensions(
                "Microsoft/Windows Workflow Foundation/v3.0/workflow.targets".into()
            )
        );
        for elsewhere in [
            r"$(MSBuildToolsPath)\Workflow.Targets",
            r"$(MSBuildBinPath)\Workflow.Targets",
            r"$(MSBuildExtensionsPath)\..\Workflow.Targets",
            r"$(MSBuildExtensionsPath)\$(WfVersion)\Workflow.Targets",
            r"C:\WF\Workflow.Targets",
        ] {
            assert_eq!(
                import(elsewhere).targets(),
                WorkflowTargets::Elsewhere,
                "{elsewhere}"
            );
        }

        let text = r#"<Project>
  <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
  <Import Project="$(MSBuildToolsPath)\Workflow.targets" Condition="Exists('$(MSBuildToolsPath)\Workflow.targets')" />
</Project>"#;
        let document = Document::parse(text).unwrap();
        let found = workflow_import(document.root_element()).unwrap();
        assert_eq!(found.project, r"$(MSBuildToolsPath)\Workflow.targets");
        assert!(found.conditional);
        let none = Document::parse("<Project><Import Project=\"a.targets\" /></Project>").unwrap();
        assert_eq!(workflow_import(none.root_element()), None);
    }
}
