//! `.sln` parser (Visual Studio text format): projects, solution folders and their items,
//! nesting (`NestedProjects`) and configurations. Tolerant: unknown lines are ignored, so a
//! solution edited by hand or by another tool still opens.

use std::collections::HashMap;

use super::{normalize_path, ProjectKind, Solution, SolutionNode};

/// Type GUID of a solution folder.
const FOLDER_TYPE: &str = "2150E333-8FDC-42A3-9474-1A3956D46DE8";

/// Type GUID of a Visual Studio "Web Site" (no project file: a folder, or an IIS address).
const WEB_SITE_TYPE: &str = "E24C65DC-7377-472B-9ABA-BC803B73C61A";

struct Entry {
    guid: String,
    name: String,
    /// `None` for a solution folder.
    path: Option<String>,
    items: Vec<String>,
    web_site: bool,
    /// Folder of a web site (`SlnRelativePath` of its `WebsiteProperties`, else
    /// `Debug.AspNetCompiler.PhysicalPath`), relative to the solution.
    site_folder: Option<String>,
}

/// Folder of a web site as the solution names it: its own path when it is one (`Site\`),
/// else the folder of its properties; `None` for an address without one (IIS site elsewhere).
fn web_site_path(entry: &Entry) -> Option<String> {
    let own = entry.path.as_deref().unwrap_or_default();
    let folder = if own.contains("://") {
        entry.site_folder.clone()?
    } else {
        own.to_owned()
    };
    let folder = folder.trim_end_matches('/');
    (!folder.is_empty()).then(|| format!("{folder}/"))
}

/// Values between double quotes of a `Project(...)` line, in order.
fn quoted(line: &str) -> Vec<&str> {
    line.split('"').skip(1).step_by(2).collect()
}

fn guid(text: &str) -> String {
    text.trim().trim_matches(['{', '}']).to_ascii_uppercase()
}

pub fn parse_sln(text: &str) -> Solution {
    let mut entries: Vec<Entry> = Vec::new();
    let mut parents: HashMap<String, String> = HashMap::new();
    let mut configurations = Vec::new();
    let mut section: Option<String> = None;
    let mut in_items = false;
    let mut in_website = false;

    for raw in text.lines() {
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("Project(") {
            let values = quoted(rest);
            if values.len() >= 4 {
                let is_folder = guid(values[0]) == FOLDER_TYPE;
                entries.push(Entry {
                    guid: guid(values[3]),
                    name: values[1].to_owned(),
                    path: (!is_folder).then(|| normalize_path(values[2])),
                    items: Vec::new(),
                    web_site: guid(values[0]) == WEB_SITE_TYPE,
                    site_folder: None,
                });
            }
        } else if line.starts_with("ProjectSection(SolutionItems)") {
            in_items = true;
        } else if line.starts_with("ProjectSection(WebsiteProperties)") {
            in_website = true;
        } else if line.starts_with("EndProjectSection") {
            in_items = false;
            in_website = false;
        } else if in_website {
            if let (Some((key, value)), Some(entry)) = (line.split_once('='), entries.last_mut()) {
                let value = value.trim().trim_matches('"');
                match key.trim() {
                    "SlnRelativePath" => entry.site_folder = Some(normalize_path(value)),
                    "Debug.AspNetCompiler.PhysicalPath" if entry.site_folder.is_none() => {
                        entry.site_folder = Some(normalize_path(value));
                    }
                    _ => {}
                }
            }
        } else if in_items {
            if let Some((item, _)) = line.split_once('=') {
                if let Some(entry) = entries.last_mut() {
                    entry.items.push(normalize_path(item));
                }
            }
        } else if let Some(rest) = line.strip_prefix("GlobalSection(") {
            section = rest.split(')').next().map(str::to_owned);
        } else if line.starts_with("EndGlobalSection") {
            section = None;
        } else if let (Some(name), Some((left, right))) = (section.as_deref(), line.split_once('='))
        {
            match name {
                "NestedProjects" => {
                    parents.insert(guid(left), guid(right));
                }
                "SolutionConfigurationPlatforms" => configurations.push(left.trim().to_owned()),
                _ => {}
            }
        }
    }

    // Children of each folder, in file order; top-level entries are those without a known parent.
    let known: HashMap<&str, usize> = entries
        .iter()
        .enumerate()
        .map(|(i, e)| (e.guid.as_str(), i))
        .collect();
    let mut children: HashMap<usize, Vec<usize>> = HashMap::new();
    let mut roots = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        match parents.get(&entry.guid).and_then(|p| known.get(p.as_str())) {
            Some(&parent) if parent != index && entries[parent].path.is_none() => {
                children.entry(parent).or_default().push(index)
            }
            _ => roots.push(index),
        }
    }

    fn build(
        index: usize,
        entries: &[Entry],
        children: &HashMap<usize, Vec<usize>>,
        depth: usize,
    ) -> SolutionNode {
        let entry = &entries[index];
        match &entry.path {
            Some(_) if entry.web_site => SolutionNode::Project {
                name: entry.name.clone(),
                kind: ProjectKind::WebSite,
                // An IIS site elsewhere: its address, which lists nothing.
                path: web_site_path(entry)
                    .unwrap_or_else(|| entry.path.clone().unwrap_or_default()),
            },
            Some(path) => SolutionNode::Project {
                name: entry.name.clone(),
                kind: ProjectKind::from_path(path),
                path: path.clone(),
            },
            None => {
                // A cycle in NestedProjects (hand-edited file) must not recurse forever.
                let nested = if depth < 64 {
                    children.get(&index).map(Vec::as_slice).unwrap_or_default()
                } else {
                    &[]
                };
                let mut nodes: Vec<SolutionNode> = nested
                    .iter()
                    .map(|&child| build(child, entries, children, depth + 1))
                    .collect();
                nodes.extend(
                    entry
                        .items
                        .iter()
                        .map(|path| SolutionNode::File { path: path.clone() }),
                );
                SolutionNode::Folder {
                    name: entry.name.clone(),
                    children: nodes,
                }
            }
        }
    }

    Solution {
        nodes: roots
            .into_iter()
            .map(|i| build(i, &entries, &children, 0))
            .collect(),
        configurations,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"
Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio Version 17
Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "src", "src", "{11111111-0000-0000-0000-000000000001}"
EndProject
Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Shop.Api", "src\Shop.Api\Shop.Api.csproj", "{22222222-0000-0000-0000-000000000002}"
EndProject
Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "Solution Items", "Solution Items", "{33333333-0000-0000-0000-000000000003}"
	ProjectSection(SolutionItems) = preProject
		Directory.Build.props = Directory.Build.props
		docs\README.md = docs\README.md
	EndProjectSection
EndProject
Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Shop.Tests", "tests\Shop.Tests\Shop.Tests.csproj", "{44444444-0000-0000-0000-000000000004}"
EndProject
Global
	GlobalSection(SolutionConfigurationPlatforms) = preSolution
		Debug|Any CPU = Debug|Any CPU
		Release|Any CPU = Release|Any CPU
	EndGlobalSection
	GlobalSection(NestedProjects) = preSolution
		{22222222-0000-0000-0000-000000000002} = {11111111-0000-0000-0000-000000000001}
	EndGlobalSection
EndGlobal
"#;

    #[test]
    fn parses_folders_projects_items_and_configurations() {
        let solution = parse_sln(SAMPLE);
        assert_eq!(
            solution.configurations,
            ["Debug|Any CPU", "Release|Any CPU"]
        );
        assert_eq!(
            solution.nodes,
            vec![
                SolutionNode::Folder {
                    name: "src".into(),
                    children: vec![SolutionNode::Project {
                        name: "Shop.Api".into(),
                        path: "src/Shop.Api/Shop.Api.csproj".into(),
                        kind: ProjectKind::CSharp,
                    }],
                },
                SolutionNode::Folder {
                    name: "Solution Items".into(),
                    children: vec![
                        SolutionNode::File {
                            path: "Directory.Build.props".into()
                        },
                        SolutionNode::File {
                            path: "docs/README.md".into()
                        },
                    ],
                },
                SolutionNode::Project {
                    name: "Shop.Tests".into(),
                    path: "tests/Shop.Tests/Shop.Tests.csproj".into(),
                    kind: ProjectKind::CSharp,
                },
            ]
        );
        assert_eq!(solution.projects().len(), 2);
    }

    #[test]
    fn web_sites_are_their_folders() {
        let text = r#"
Project("{E24C65DC-7377-472B-9ABA-BC803B73C61A}") = "Orders.Service", "Services\Orders.Service\", "{55555555-0000-0000-0000-000000000005}"
	ProjectSection(WebsiteProperties) = preProject
		TargetFrameworkMoniker = ".NETFramework,Version%3Dv4.6"
		Debug.AspNetCompiler.VirtualPath = "/Orders.Service"
	EndProjectSection
EndProject
Project("{E24C65DC-7377-472B-9ABA-BC803B73C61A}") = "Billing", "http://localhost:8080/Billing", "{66666666-0000-0000-0000-000000000006}"
	ProjectSection(WebsiteProperties) = preProject
		Debug.AspNetCompiler.PhysicalPath = "..\Sites\Billing\"
		SlnRelativePath = "Sites\Billing\"
	EndProjectSection
EndProject
Project("{E24C65DC-7377-472B-9ABA-BC803B73C61A}") = "Remote", "http://server/Remote", "{77777777-0000-0000-0000-000000000007}"
EndProject
"#;
        let site = |name: &str, path: &str| SolutionNode::Project {
            name: name.into(),
            path: path.into(),
            kind: ProjectKind::WebSite,
        };
        assert_eq!(
            parse_sln(text).nodes,
            vec![
                site("Orders.Service", "Services/Orders.Service/"),
                // On IIS: the folder of its properties.
                site("Billing", "Sites/Billing/"),
                // Elsewhere: its address (nothing to list).
                site("Remote", "http://server/Remote"),
            ]
        );
    }

    #[test]
    fn tolerates_cycles_and_garbage() {
        let text = r#"
Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "a", "a", "{A}"
EndProject
Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "b", "b", "{B}"
EndProject
Project("broken
Global
	GlobalSection(NestedProjects) = preSolution
		{A} = {B}
		{B} = {A}
	EndGlobalSection
EndGlobal
"#;
        // Both folders are nested in each other: neither is a root, so nothing is shown,
        // but parsing terminates without panicking.
        let solution = parse_sln(text);
        assert!(solution.projects().is_empty());
    }
}
