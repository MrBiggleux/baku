//! Which projects are test projects, with which framework and platform.

use std::path::Path;

use super::{DotnetProjectHint, TestFramework, TestPlatform, TestProject};
use crate::tasks::{discover_npm, task_dir};
use crate::Error;

/// MSBuild properties that switch a project to Microsoft.Testing.Platform.
const MTP_PROPERTIES: &[&str] = &[
    "UseMicrosoftTestingPlatformRunner",
    "EnableMSTestRunner",
    "EnableNUnitRunner",
    "TestingPlatformDotnetTestSupport",
];

/// What a project file (and the nearest `Directory.Build.props`) says about tests.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct ProjectFacts {
    pub packages: Vec<String>,
    /// `IsTestProject`: `Some(false)` excludes the project even with test packages.
    pub is_test_project: Option<bool>,
    /// A [`MTP_PROPERTIES`] property is `true`.
    pub mtp: bool,
    /// `UseVSTest` is `true` (MSTest.Sdk back on VSTest).
    pub use_vstest: bool,
    /// `<Project Sdk="MSTest.Sdk/…">`.
    pub mstest_sdk: bool,
}

/// Reads the facts of MSBuild XML text; unreadable XML gives nothing.
pub fn project_facts(text: &str, facts: &mut ProjectFacts) {
    let Ok(document) = roxmltree::Document::parse(text) else {
        return;
    };
    let root = document.root_element();
    if root
        .attribute("Sdk")
        .is_some_and(|sdk| sdk.to_ascii_lowercase().starts_with("mstest.sdk"))
    {
        facts.mstest_sdk = true;
    }
    for node in root.descendants().filter(|n| n.is_element()) {
        let name = node.tag_name().name();
        let is_true = || {
            node.text()
                .is_some_and(|t| t.trim().eq_ignore_ascii_case("true"))
        };
        match name {
            "PackageReference" => {
                if let Some(package) = node.attribute("Include").or(node.attribute("Update")) {
                    facts.packages.push(package.trim().to_owned());
                }
            }
            "IsTestProject" => facts.is_test_project = Some(is_true()),
            "UseVSTest" => facts.use_vstest |= is_true(),
            "Sdk"
                if node
                    .attribute("Name")
                    .is_some_and(|n| n.eq_ignore_ascii_case("MSTest.Sdk")) =>
            {
                facts.mstest_sdk = true;
            }
            _ if MTP_PROPERTIES.contains(&name) => facts.mtp |= is_true(),
            _ => {}
        }
    }
}

/// Framework of a set of package references; `None`: not a test framework.
pub fn framework_of(packages: &[String]) -> Option<TestFramework> {
    let lower: Vec<String> = packages.iter().map(|p| p.to_ascii_lowercase()).collect();
    let has = |f: &dyn Fn(&str) -> bool| lower.iter().any(|p| f(p));
    if has(&|p| p.starts_with("xunit.v3")) {
        Some(TestFramework::XunitV3)
    } else if has(&|p| p == "xunit" || p == "xunit.core" || p.starts_with("xunit.runner")) {
        Some(TestFramework::Xunit)
    } else if has(&|p| p == "nunit" || p.starts_with("nunit3testadapter") || p == "nunitlite") {
        Some(TestFramework::Nunit)
    } else if has(&|p| p.starts_with("mstest")) {
        Some(TestFramework::Mstest)
    } else if has(&|p| p == "microsoft.net.test.sdk") {
        Some(TestFramework::Dotnet)
    } else {
        None
    }
}

/// `global.json` of the root asks for Microsoft.Testing.Platform (`"test": { "runner": … }`,
/// .NET 10 SDK).
pub fn global_json_mtp(root: &Path) -> bool {
    std::fs::read_to_string(root.join("global.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|json| {
            json.get("test")?
                .get("runner")?
                .as_str()
                .map(|r| r.eq_ignore_ascii_case("Microsoft.Testing.Platform"))
        })
        .unwrap_or(false)
}

/// Facts of a project: its file, then the nearest `Directory.Build.props` up to the root.
pub fn read_facts(root: &Path, project_file: &Path) -> ProjectFacts {
    let mut facts = ProjectFacts::default();
    if let Ok(text) = std::fs::read_to_string(project_file) {
        project_facts(&text, &mut facts);
    }
    let mut dir = project_file.parent();
    while let Some(folder) = dir {
        let props = folder.join("Directory.Build.props");
        if let Ok(text) = std::fs::read_to_string(&props) {
            let mut shared = ProjectFacts::default();
            project_facts(&text, &mut shared);
            facts.packages.extend(shared.packages);
            facts.is_test_project = facts.is_test_project.or(shared.is_test_project);
            facts.mtp |= shared.mtp;
            facts.use_vstest |= shared.use_vstest;
            break;
        }
        if folder == root {
            break;
        }
        dir = folder.parent().filter(|p| p.starts_with(root));
    }
    facts
}

/// A .NET test project (without its tests), or `None` when it is not one.
pub fn dotnet_project(root: &Path, hint: &DotnetProjectHint) -> Option<TestProject> {
    let file = root.join(&hint.path);
    let mut facts = read_facts(root, &file);
    facts.packages.extend(hint.packages.iter().cloned());
    classify(&facts, global_json_mtp(root)).map(|(framework, platform)| {
        let path = hint.path.replace('\\', "/");
        let dir = path
            .rsplit_once('/')
            .map(|(d, _)| d)
            .unwrap_or("")
            .to_owned();
        let name = path
            .rsplit('/')
            .next()
            .unwrap_or(&path)
            .rsplit_once('.')
            .map(|(stem, _)| stem)
            .unwrap_or(&path)
            .to_owned();
        TestProject {
            id: format!("dotnet:{path}"),
            name,
            framework,
            platform,
            path,
            dir,
            manager: None,
            tests: Vec::new(),
        }
    })
}

/// Framework and platform from the facts of a project.
pub fn classify(facts: &ProjectFacts, global_mtp: bool) -> Option<(TestFramework, TestPlatform)> {
    if facts.is_test_project == Some(false) {
        return None;
    }
    let framework = if facts.mstest_sdk {
        Some(TestFramework::Mstest)
    } else {
        framework_of(&facts.packages)
    };
    let framework = match (framework, facts.is_test_project) {
        (Some(f), _) => f,
        (None, Some(true)) => TestFramework::Dotnet,
        (None, _) => return None,
    };
    let mtp = facts.mtp || global_mtp || (facts.mstest_sdk && !facts.use_vstest);
    Some((
        framework,
        if mtp {
            TestPlatform::Mtp
        } else {
            TestPlatform::Vstest
        },
    ))
}

/// Config files of each JavaScript runner (any extension).
fn has_config(dir: &Path, stems: &[&str]) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let name = entry.file_name().to_string_lossy().into_owned();
        stems.iter().any(|stem| {
            name.strip_prefix(stem)
                .is_some_and(|rest| rest.starts_with('.') && !rest.ends_with(".map"))
        })
    })
}

/// Runners of a `package.json` folder: the unit runner (Vitest, then Jest, then Karma) and
/// Playwright Test.
pub fn js_runners(dir: &Path, package: &serde_json::Value) -> Vec<TestFramework> {
    let has_dep = |name: &str| {
        ["dependencies", "devDependencies"]
            .iter()
            .any(|field| package.get(field).and_then(|d| d.get(name)).is_some())
    };
    let angular_karma = std::fs::read_to_string(dir.join("angular.json"))
        .is_ok_and(|text| text.contains(":karma\""));
    let mut runners = Vec::new();
    if has_dep("vitest") || has_config(dir, &["vitest.config", "vitest.workspace"]) {
        runners.push(TestFramework::Vitest);
    } else if has_dep("jest") || package.get("jest").is_some() || has_config(dir, &["jest.config"])
    {
        runners.push(TestFramework::Jest);
    } else if has_dep("karma") || angular_karma || has_config(dir, &["karma.conf"]) {
        runners.push(TestFramework::Karma);
    }
    if has_dep("@playwright/test") || has_config(dir, &["playwright.config"]) {
        runners.push(TestFramework::Playwright);
    }
    runners
}

/// JavaScript test projects of a root: one per runner of each `package.json` that the Tasks
/// panel lists (`tasks::discover_npm`: `.gitignore` honoured, `node_modules` skipped).
pub fn js_projects(root: &Path) -> Result<Vec<TestProject>, Error> {
    let mut projects = Vec::new();
    for package in discover_npm(root)? {
        let dir = task_dir(root, &package.dir);
        let Some(json) = std::fs::read_to_string(root.join(&package.path))
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        else {
            continue;
        };
        let label = package
            .name
            .clone()
            .unwrap_or_else(|| match package.dir.rsplit('/').next() {
                Some(last) if !last.is_empty() => last.to_owned(),
                _ => root
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
            });
        for framework in js_runners(&dir, &json) {
            let suffix = match framework {
                TestFramework::Playwright => " (Playwright)",
                _ => "",
            };
            projects.push(TestProject {
                id: format!("{}:{}", runner_id(framework), package.path),
                name: format!("{label}{suffix}"),
                framework,
                platform: TestPlatform::Node,
                path: package.path.clone(),
                dir: package.dir.clone(),
                manager: Some(package.manager),
                tests: Vec::new(),
            });
        }
    }
    Ok(projects)
}

fn runner_id(framework: TestFramework) -> &'static str {
    match framework {
        TestFramework::Vitest => "vitest",
        TestFramework::Jest => "jest",
        TestFramework::Karma => "karma",
        TestFramework::Playwright => "playwright",
        _ => "dotnet",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts(text: &str) -> ProjectFacts {
        let mut facts = ProjectFacts::default();
        project_facts(text, &mut facts);
        facts
    }

    #[test]
    fn frameworks_from_package_references() {
        let xunit = facts(
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
                <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.8.0" />
                <PackageReference Include="xunit" Version="2.5.3" />
              </ItemGroup></Project>"#,
        );
        assert_eq!(
            classify(&xunit, false),
            Some((TestFramework::Xunit, TestPlatform::Vstest))
        );
        let v3 = facts(
            r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>
                <UseMicrosoftTestingPlatformRunner>true</UseMicrosoftTestingPlatformRunner>
              </PropertyGroup><ItemGroup><PackageReference Include="xunit.v3" /></ItemGroup></Project>"#,
        );
        assert_eq!(
            classify(&v3, false),
            Some((TestFramework::XunitV3, TestPlatform::Mtp))
        );
        let nunit = facts(
            r#"<Project><ItemGroup><PackageReference Include="NUnit" /><PackageReference Include="NUnit3TestAdapter" /></ItemGroup></Project>"#,
        );
        assert_eq!(classify(&nunit, false).unwrap().0, TestFramework::Nunit);
        // The .NET 10 `global.json` switch moves every project to the testing platform.
        assert_eq!(classify(&nunit, true).unwrap().1, TestPlatform::Mtp);
    }

    #[test]
    fn mstest_sdk_runs_on_the_testing_platform_unless_asked() {
        let sdk = facts(r#"<Project Sdk="MSTest.Sdk/3.6.4"></Project>"#);
        assert_eq!(
            classify(&sdk, false),
            Some((TestFramework::Mstest, TestPlatform::Mtp))
        );
        let vstest = facts(
            r#"<Project Sdk="MSTest.Sdk/3.6.4"><PropertyGroup><UseVSTest>true</UseVSTest></PropertyGroup></Project>"#,
        );
        assert_eq!(classify(&vstest, false).unwrap().1, TestPlatform::Vstest);
    }

    #[test]
    fn non_test_projects_are_left_out() {
        let library = facts(
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Serilog" /></ItemGroup></Project>"#,
        );
        assert_eq!(classify(&library, false), None);
        // Test helpers referencing xunit.assert only, marked as not a test project.
        let helpers = facts(
            r#"<Project><PropertyGroup><IsTestProject>false</IsTestProject></PropertyGroup><ItemGroup><PackageReference Include="xunit" /></ItemGroup></Project>"#,
        );
        assert_eq!(classify(&helpers, false), None);
        let marked = facts(
            r#"<Project><PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup></Project>"#,
        );
        assert_eq!(classify(&marked, false).unwrap().0, TestFramework::Dotnet);
    }

    #[test]
    fn directory_build_props_and_hints_count() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(
            root.join("Directory.Build.props"),
            r#"<Project><ItemGroup><PackageReference Include="Microsoft.NET.Test.Sdk" /></ItemGroup></Project>"#,
        )
        .unwrap();
        std::fs::create_dir_all(root.join("tests/A.Tests")).unwrap();
        std::fs::write(
            root.join("tests/A.Tests/A.Tests.csproj"),
            r#"<Project Sdk="Microsoft.NET.Sdk"></Project>"#,
        )
        .unwrap();
        let hint = DotnetProjectHint {
            path: "tests/A.Tests/A.Tests.csproj".into(),
            packages: vec!["NUnit".into()],
        };
        let project = dotnet_project(root, &hint).unwrap();
        assert_eq!(project.framework, TestFramework::Nunit);
        assert_eq!(project.name, "A.Tests");
        assert_eq!(project.dir, "tests/A.Tests");
        assert_eq!(project.id, "dotnet:tests/A.Tests/A.Tests.csproj");
    }

    #[test]
    fn javascript_runners_from_dependencies_and_configs() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(
            root.join("package.json"),
            r#"{ "name": "web", "scripts": { "test": "vitest" },
                 "devDependencies": { "vitest": "^3.0.0", "@playwright/test": "^1.50.0" } }"#,
        )
        .unwrap();
        std::fs::create_dir_all(root.join("ng")).unwrap();
        std::fs::write(
            root.join("ng/package.json"),
            r#"{ "name": "shop-web", "scripts": { "test": "ng test" } }"#,
        )
        .unwrap();
        std::fs::write(
            root.join("ng/angular.json"),
            r#"{ "projects": { "a": { "architect": { "test": { "builder": "@angular-devkit/build-angular:karma" } } } } }"#,
        )
        .unwrap();
        std::fs::create_dir_all(root.join("api")).unwrap();
        std::fs::write(
            root.join("api/package.json"),
            r#"{ "name": "api", "scripts": { "test": "jest" } }"#,
        )
        .unwrap();
        std::fs::write(root.join("api/jest.config.ts"), "export default {};").unwrap();
        let projects = js_projects(root).unwrap();
        let found: Vec<_> = projects
            .iter()
            .map(|p| (p.id.as_str(), p.framework))
            .collect();
        assert_eq!(
            found,
            [
                ("vitest:package.json", TestFramework::Vitest),
                ("playwright:package.json", TestFramework::Playwright),
                ("jest:api/package.json", TestFramework::Jest),
                ("karma:ng/package.json", TestFramework::Karma),
            ]
        );
        assert_eq!(projects[1].name, "web (Playwright)");
    }
}
