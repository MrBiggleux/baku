//! Which projects are test projects, with which framework and platform.
//!
//! An Angular workspace (`angular.json`, or Nx `project.json` files) is read for the builder
//! of each project's `test` target (issue #48): `@angular/build:unit-test` runs Vitest (or
//! Karma with `runner: "karma"`) and the `:karma` builders run Karma, each through `ng test
//! <project>`; a workspace without one of them falls back to the dependencies and config files
//! (an Analog `vitest.config.ts` runs as plain Vitest).

use std::path::{Path, PathBuf};

use serde_json::Value;

use super::{
    AngularBuilder, AngularTarget, DotnetProjectHint, TestFramework, TestPlatform, TestProject,
};
use crate::dap::launch::strip_comments;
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
    /// `<TestingExtensionsProfile>None</TestingExtensionsProfile>` (MSTest.Sdk without its
    /// extensions, Microsoft's coverage among them).
    pub no_extensions: bool,
    /// The test project type of Visual Studio's legacy projects in `ProjectTypeGuids`.
    pub test_type_guid: bool,
    /// Not SDK-style (`<Project ToolsVersion=…>` with `<Reference>` items and
    /// `packages.config`): a .NET Framework project, run from its built assembly.
    pub legacy: bool,
}

/// Project type GUID of Visual Studio's (legacy) test projects.
const TEST_PROJECT_GUID: &str = "3ac096d0-a1c2-e12c-1390-a8335801fdab";

/// The package a legacy project's `<Reference Include="nunit.framework, Version=…">` stands
/// for (its `packages.config` may be gone, or the assembly copied into a `lib` folder).
fn package_of_reference(include: &str) -> Option<&'static str> {
    let name = include.split(',').next()?.trim().to_ascii_lowercase();
    Some(match name.as_str() {
        "nunit.framework" => "NUnit",
        "nunitlite" => "NUnitLite",
        "xunit" | "xunit.core" | "xunit.assert" => "xunit.core",
        // MSTest v1 (Visual Studio's QualityTools) and v2.
        "microsoft.visualstudio.qualitytools.unittestframework"
        | "microsoft.visualstudio.testplatform.testframework" => "MSTest.TestFramework",
        _ => return None,
    })
}

/// A project file that is not SDK-style (no `Sdk` attribute, `<Sdk>` or `<Import Sdk>`).
pub fn is_legacy(text: &str) -> bool {
    let Ok(document) = roxmltree::Document::parse(text) else {
        return false;
    };
    let root = document.root_element();
    root.attribute("Sdk").is_none()
        && !root.children().any(|n| {
            n.has_tag_name("Sdk") || (n.has_tag_name("Import") && n.attribute("Sdk").is_some())
        })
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
            "Reference" => {
                if let Some(package) = node.attribute("Include").and_then(package_of_reference) {
                    facts.packages.push(package.to_owned());
                }
            }
            "ProjectTypeGuids" => {
                facts.test_type_guid |= node
                    .text()
                    .is_some_and(|t| t.to_ascii_lowercase().contains(TEST_PROJECT_GUID));
            }
            "IsTestProject" => facts.is_test_project = Some(is_true()),
            "UseVSTest" => facts.use_vstest |= is_true(),
            "TestingExtensionsProfile" => {
                facts.no_extensions |= node
                    .text()
                    .is_some_and(|t| t.trim().eq_ignore_ascii_case("none"));
            }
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

/// Package ids of a `packages.config` file (none when it is missing or unreadable).
pub fn packages_config(path: &Path) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(document) = roxmltree::Document::parse(&text) else {
        return Vec::new();
    };
    document
        .descendants()
        .filter(|n| n.has_tag_name("package"))
        .filter_map(|n| n.attribute("id"))
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
        .collect()
}

/// Facts of a project: its file, then the nearest `Directory.Build.props` up to the root.
pub fn read_facts(root: &Path, project_file: &Path) -> ProjectFacts {
    let mut facts = ProjectFacts::default();
    if let Ok(text) = std::fs::read_to_string(project_file) {
        project_facts(&text, &mut facts);
        facts.legacy = is_legacy(&text);
    }
    // The packages of a legacy project.
    if let Some(dir) = project_file.parent() {
        facts
            .packages
            .extend(packages_config(&dir.join("packages.config")));
    }
    if facts.test_type_guid {
        facts.is_test_project = facts.is_test_project.or(Some(true));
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
            facts.no_extensions |= shared.no_extensions;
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
            angular: None,
            // A .NET Framework assembly: no collector Baku drives (coverlet needs .NET).
            coverage: (!facts.legacy).then(|| {
                super::coverage::dotnet_collector(
                    &facts.packages,
                    platform,
                    facts.mstest_sdk,
                    !facts.no_extensions,
                )
            }),
            legacy: facts.legacy,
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
pub fn js_runners(dir: &Path, package: &Value) -> Vec<TestFramework> {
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

/// Angular's test builders that Baku runs through `ng test`.
fn angular_builder(name: &str) -> Option<AngularBuilder> {
    match name.trim() {
        "@angular/build:unit-test" => Some(AngularBuilder::UnitTest),
        "@angular/build:karma" => Some(AngularBuilder::Karma),
        "@angular-devkit/build-angular:karma" => Some(AngularBuilder::DevkitKarma),
        _ => None,
    }
}

/// JSON of a file, comments accepted (`angular.json` may have some).
fn read_json(path: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&strip_comments(&text)).ok()
}

/// `a/b` as a relative path, empty parts left out.
fn join_relative(a: &str, b: &str) -> String {
    let (a, b) = (a.trim_matches('/'), b.trim_matches('/'));
    match (a.is_empty(), b.is_empty()) {
        (true, _) => b.to_owned(),
        (_, true) => a.to_owned(),
        _ => format!("{a}/{b}"),
    }
}

/// Version of an npm package for a folder: the installed one (`node_modules`, up to the root),
/// else the range of `package.json` without its operator (`^21.0.0` → `21.0.0`).
pub fn package_version(root: &Path, dir: &Path, package: &Value, name: &str) -> Option<String> {
    let mut current = Some(dir);
    while let Some(folder) = current {
        let file = folder.join("node_modules").join(name).join("package.json");
        if let Some(version) = read_json(&file)
            .as_ref()
            .and_then(|json| json["version"].as_str())
        {
            return Some(version.to_owned());
        }
        if folder == root {
            break;
        }
        current = folder.parent().filter(|p| p.starts_with(root));
    }
    ["devDependencies", "dependencies"]
        .iter()
        .find_map(|field| {
            let range = package.get(field)?.get(name)?.as_str()?;
            let version = range.trim_start_matches(|c: char| !c.is_ascii_digit());
            (!version.is_empty()).then(|| version.to_owned())
        })
}

/// The runner's own configuration file of a test target, relative to the workspace folder:
/// Vitest's base config (`runnerConfig`: a path, or `true` for `vitest-base.config.*` in the
/// project's root then the workspace's) or Karma's (`karmaConfig`; `runnerConfig`, `true`
/// meaning the project's `karma.conf.js`).
fn runner_config(
    dir: &Path,
    project_root: &str,
    builder: AngularBuilder,
    karma: bool,
    options: &Value,
) -> Option<String> {
    let option = match builder {
        AngularBuilder::UnitTest => &options["runnerConfig"],
        _ => &options["karmaConfig"],
    };
    if let Some(path) = option.as_str().filter(|p| !p.trim().is_empty()) {
        return Some(path.trim().trim_start_matches("./").to_owned());
    }
    if option.as_bool() != Some(true) {
        return None;
    }
    let candidates: &[&str] = if karma {
        &["karma.conf.js"]
    } else {
        &[
            "vitest-base.config.ts",
            "vitest-base.config.mts",
            "vitest-base.config.cts",
            "vitest-base.config.js",
            "vitest-base.config.mjs",
            "vitest-base.config.cjs",
        ]
    };
    let folders: &[&str] = if karma {
        &[project_root]
    } else {
        &[project_root, ""]
    };
    folders.iter().find_map(|folder| {
        candidates
            .iter()
            .map(|name| join_relative(folder, name))
            .find(|file| dir.join(file).is_file())
    })
}

/// Test target of an Angular project (`architect.test` of `angular.json`, `targets.test` of an
/// Nx `project.json`): its runner and the target, when its builder is one of Angular's.
fn angular_target(
    root: &Path,
    dir: &Path,
    package: &Value,
    name: &str,
    project: &Value,
    nx: bool,
) -> Option<(TestFramework, AngularTarget)> {
    let target = project
        .get("architect")
        .or_else(|| project.get("targets"))?
        .get("test")?;
    let builder = target
        .get("builder")
        .or_else(|| target.get("executor"))?
        .as_str()
        .and_then(angular_builder)?;
    let options = target.get("options").cloned().unwrap_or(Value::Null);
    let project_root = project["root"].as_str().unwrap_or("").trim_matches('/');
    let source_root = project["sourceRoot"]
        .as_str()
        .map(|s| s.trim_matches('/').to_owned())
        .unwrap_or_else(|| join_relative(project_root, "src"));
    let karma = match builder {
        AngularBuilder::UnitTest => options["runner"].as_str() == Some("karma"),
        _ => true,
    };
    let package_name = match builder {
        AngularBuilder::DevkitKarma => "@angular-devkit/build-angular",
        _ => "@angular/build",
    };
    let framework = if karma {
        TestFramework::Karma
    } else {
        TestFramework::Vitest
    };
    Some((
        framework,
        AngularTarget {
            project: name.to_owned(),
            builder,
            source_root,
            version: package_version(root, dir, package, package_name),
            config: runner_config(dir, project_root, builder, karma, &options),
            nx,
        },
    ))
}

/// `project.json` files of an Nx workspace: the folder's own and those one or two levels
/// below it (`apps/web`, `libs/ui`), `node_modules`, `dist` and hidden folders left out.
fn nx_project_files(dir: &Path) -> Vec<PathBuf> {
    fn children(dir: &Path) -> Vec<PathBuf> {
        let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .filter(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                !name.starts_with('.') && !matches!(name.as_str(), "node_modules" | "dist")
            })
            .map(|e| e.path())
            .collect();
        found.sort();
        found
    }
    let mut files = vec![dir.join("project.json")];
    for first in children(dir) {
        files.push(first.join("project.json"));
        files.extend(children(&first).iter().map(|f| f.join("project.json")));
    }
    files.retain(|f| f.is_file());
    files
}

/// The Angular projects of a package folder whose `test` target uses one of Angular's test
/// builders: `angular.json`, else the `project.json` files of an Nx workspace (`nx.json`).
pub fn angular_targets(
    root: &Path,
    dir: &Path,
    package: &Value,
) -> Vec<(TestFramework, AngularTarget)> {
    if let Some(workspace) = read_json(&dir.join("angular.json")) {
        let mut found: Vec<_> = workspace["projects"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(name, project)| angular_target(root, dir, package, name, project, false))
            .collect();
        // By name, whatever order the JSON map keeps.
        found.sort_by(|a, b| a.1.project.cmp(&b.1.project));
        return found;
    }
    if !dir.join("nx.json").is_file() {
        return Vec::new();
    }
    nx_project_files(dir)
        .iter()
        .filter_map(|file| {
            let mut project = read_json(file)?;
            let folder = file.parent()?;
            let name = project["name"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| folder.file_name().map(|n| n.to_string_lossy().into_owned()))?;
            // Nx paths (`root`, `sourceRoot`) are relative to the workspace.
            if project["root"].as_str().is_none() {
                let relative = folder
                    .strip_prefix(dir)
                    .map(|r| r.to_string_lossy().replace('\\', "/"))
                    .unwrap_or_default();
                project["root"] = Value::String(relative);
            }
            angular_target(root, dir, package, &name, &project, true)
        })
        .collect()
}

/// JavaScript test projects of a root: one per runner of each `package.json` that the Tasks
/// panel lists (`tasks::discover_npm`: `.gitignore` honoured, `node_modules` skipped). An
/// Angular workspace gives one per project whose test target uses Angular's builders (the
/// package's name when there is one, `<package> › <project>` for several).
pub fn js_projects(root: &Path) -> Result<Vec<TestProject>, Error> {
    let mut projects = Vec::new();
    for package in discover_npm(root)? {
        let dir = task_dir(root, &package.dir);
        let Some(json) = std::fs::read_to_string(root.join(&package.path))
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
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
        let angular = angular_targets(root, &dir, &json);
        let several = angular.len() > 1;
        let mut runners: Vec<(TestFramework, Option<AngularTarget>)> = Vec::new();
        let others = js_runners(&dir, &json);
        if angular.is_empty() {
            runners.extend(others.into_iter().map(|framework| (framework, None)));
        } else {
            // The builders decide the unit runners; Playwright Test comes from the package.
            runners.extend(
                angular
                    .into_iter()
                    .map(|(framework, target)| (framework, Some(target))),
            );
            if others.contains(&TestFramework::Playwright) {
                runners.push((TestFramework::Playwright, None));
            }
        }
        for (framework, angular) in runners {
            let base = format!("{}:{}", runner_id(framework), package.path);
            let (id, name) = match &angular {
                Some(target) if several => (
                    format!("{base}#{}", target.project),
                    format!("{label} › {}", target.project),
                ),
                _ if framework == TestFramework::Playwright => {
                    (base, format!("{label} (Playwright)"))
                }
                _ => (base, label.clone()),
            };
            projects.push(TestProject {
                id,
                name,
                framework,
                platform: TestPlatform::Node,
                path: package.path.clone(),
                dir: package.dir.clone(),
                manager: Some(package.manager),
                coverage: super::coverage::js_collector(
                    root,
                    &dir,
                    &json,
                    framework,
                    angular.is_some(),
                ),
                angular,
                legacy: false,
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
    fn legacy_net_framework_test_projects() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let project = |name: &str, text: &str, packages: Option<&str>| {
            std::fs::create_dir_all(root.join(name)).unwrap();
            std::fs::write(root.join(format!("{name}/{name}.csproj")), text).unwrap();
            if let Some(packages) = packages {
                std::fs::write(root.join(format!("{name}/packages.config")), packages).unwrap();
            }
            dotnet_project(
                root,
                &DotnetProjectHint {
                    path: format!("{name}/{name}.csproj"),
                    packages: Vec::new(),
                },
            )
        };
        // Visual Studio 2015's NUnit project: a `<Reference>` and `packages.config`.
        let nunit = project(
            "Shop.Tests",
            r#"<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup><TargetFrameworkVersion>v4.6</TargetFrameworkVersion></PropertyGroup>
  <ItemGroup>
    <Reference Include="nunit.framework, Version=3.13.3.0, Culture=neutral, PublicKeyToken=2638cd05610744eb, processorArchitecture=MSIL">
      <HintPath>..\packages\NUnit.3.13.3\lib\net45\nunit.framework.dll</HintPath>
    </Reference>
  </ItemGroup>
</Project>"#,
            Some(r#"<packages><package id="NUnit" version="3.13.3" targetFramework="net46" /></packages>"#),
        )
        .unwrap();
        assert_eq!(nunit.framework, TestFramework::Nunit);
        assert_eq!(nunit.platform, TestPlatform::Vstest);
        assert!(nunit.legacy);
        assert_eq!(nunit.coverage, None, "no collector for the .NET Framework");
        // `packages.config` alone (the reference lost its version).
        let xunit = project(
            "Xunit.Tests",
            r#"<Project ToolsVersion="4.0"><ItemGroup><Reference Include="System" /></ItemGroup></Project>"#,
            Some(r#"<packages><package id="xunit.core" version="2.4.1" /></packages>"#),
        )
        .unwrap();
        assert_eq!(xunit.framework, TestFramework::Xunit);
        // MSTest v1: Visual Studio's QualityTools and the test project type.
        let mstest = project(
            "Old.Tests",
            r#"<Project ToolsVersion="4.0">
  <PropertyGroup><ProjectTypeGuids>{3AC096D0-A1C2-E12C-1390-A8335801FDAB};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids></PropertyGroup>
  <ItemGroup><Reference Include="Microsoft.VisualStudio.QualityTools.UnitTestFramework, Version=10.1.0.0" /></ItemGroup>
</Project>"#,
            None,
        )
        .unwrap();
        assert_eq!(mstest.framework, TestFramework::Mstest);
        // The test project type alone.
        let typed = project(
            "Typed.Tests",
            r#"<Project ToolsVersion="4.0"><PropertyGroup><ProjectTypeGuids>{3AC096D0-A1C2-E12C-1390-A8335801FDAB}</ProjectTypeGuids></PropertyGroup></Project>"#,
            None,
        )
        .unwrap();
        assert_eq!(typed.framework, TestFramework::Dotnet);
        // A legacy library is not a test project; an SDK-style one is not legacy.
        assert!(project(
            "Core",
            r#"<Project ToolsVersion="15.0"><ItemGroup><Reference Include="System" /></ItemGroup></Project>"#,
            Some(r#"<packages><package id="Newtonsoft.Json" version="13.0.3" /></packages>"#),
        )
        .is_none());
        let sdk = project(
            "Sdk.Tests",
            r#"<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="NUnit" Version="4.0.0" /></ItemGroup></Project>"#,
            None,
        )
        .unwrap();
        assert!(!sdk.legacy);
        assert!(sdk.coverage.is_some());
        assert!(!is_legacy(
            r#"<Project><Sdk Name="Microsoft.NET.Sdk" /></Project>"#
        ));
        assert!(!is_legacy(
            r#"<Project><Import Project="Sdk.props" Sdk="Microsoft.NET.Sdk" /></Project>"#
        ));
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
        // The Karma builder of `angular.json` gives the target `ng test` runs.
        let karma = projects[3].angular.as_ref().unwrap();
        assert_eq!(karma.project, "a");
        assert_eq!(karma.builder, AngularBuilder::DevkitKarma);
        assert_eq!(karma.source_root, "src");
    }

    #[test]
    fn angular_unit_test_builder_runs_vitest_through_ng_test() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        // Angular 21's `ng new`: Vitest in the dependencies, run by the builder.
        std::fs::write(
            root.join("package.json"),
            r#"{ "name": "shop", "scripts": { "test": "ng test" },
                 "devDependencies": { "@angular/build": "^21.0.1", "vitest": "^4.0.8",
                                      "@playwright/test": "^1.50.0" } }"#,
        )
        .unwrap();
        std::fs::write(
            root.join("angular.json"),
            r#"{
              // Comments are accepted.
              "projects": {
                "shop": { "root": "", "sourceRoot": "src",
                  "architect": { "test": { "builder": "@angular/build:unit-test",
                                           "options": { "runnerConfig": true } } } }
              }
            }"#,
        )
        .unwrap();
        std::fs::write(root.join("vitest-base.config.ts"), "export default {};").unwrap();
        let projects = js_projects(root).unwrap();
        let found: Vec<_> = projects
            .iter()
            .map(|p| (p.id.as_str(), p.name.as_str(), p.framework))
            .collect();
        assert_eq!(
            found,
            [
                ("vitest:package.json", "shop", TestFramework::Vitest),
                (
                    "playwright:package.json",
                    "shop (Playwright)",
                    TestFramework::Playwright
                ),
            ]
        );
        let target = projects[0].angular.as_ref().unwrap();
        assert_eq!(target.builder, AngularBuilder::UnitTest);
        assert_eq!(target.version.as_deref(), Some("21.0.1"));
        assert_eq!(target.major(), Some(21));
        assert_eq!(target.config.as_deref(), Some("vitest-base.config.ts"));
        assert!(!target.nx);
        assert!(projects[1].angular.is_none());

        // The installed builder's version wins over the range.
        std::fs::create_dir_all(root.join("node_modules/@angular/build")).unwrap();
        std::fs::write(
            root.join("node_modules/@angular/build/package.json"),
            r#"{ "version": "21.2.3" }"#,
        )
        .unwrap();
        let projects = js_projects(root).unwrap();
        assert_eq!(
            projects[0].angular.as_ref().unwrap().version.as_deref(),
            Some("21.2.3")
        );
    }

    #[test]
    fn several_angular_projects_and_the_karma_runner_of_the_unit_test_builder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(
            root.join("package.json"),
            r#"{ "name": "suite", "scripts": { "test": "ng test" } }"#,
        )
        .unwrap();
        std::fs::write(
            root.join("angular.json"),
            r#"{ "projects": {
                "web": { "root": "", "sourceRoot": "src",
                  "architect": { "test": { "builder": "@angular/build:unit-test" } } },
                "ui-kit": { "root": "projects/ui-kit",
                  "architect": { "test": { "builder": "@angular/build:unit-test",
                    "options": { "runner": "karma", "runnerConfig": "projects/ui-kit/karma.conf.js" } } } },
                "docs": { "root": "projects/docs",
                  "architect": { "test": { "builder": "@angular-builders/jest:run" } } }
            } }"#,
        )
        .unwrap();
        let projects = js_projects(root).unwrap();
        let found: Vec<_> = projects
            .iter()
            .map(|p| (p.id.as_str(), p.name.as_str(), p.framework))
            .collect();
        // One per project with Angular's builders (sorted by name); others are not run.
        assert_eq!(
            found,
            [
                (
                    "karma:package.json#ui-kit",
                    "suite › ui-kit",
                    TestFramework::Karma
                ),
                (
                    "vitest:package.json#web",
                    "suite › web",
                    TestFramework::Vitest
                ),
            ]
        );
        let kit = projects[0].angular.as_ref().unwrap();
        assert_eq!(kit.source_root, "projects/ui-kit/src");
        assert_eq!(kit.config.as_deref(), Some("projects/ui-kit/karma.conf.js"));
        assert_eq!(kit.version, None);
    }

    #[test]
    fn nx_project_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(
            root.join("package.json"),
            r#"{ "name": "org", "scripts": { "test": "nx test" } }"#,
        )
        .unwrap();
        std::fs::write(root.join("nx.json"), "{}").unwrap();
        std::fs::create_dir_all(root.join("apps/store")).unwrap();
        std::fs::write(
            root.join("apps/store/project.json"),
            r#"{ "name": "store", "sourceRoot": "apps/store/src",
                 "targets": { "test": { "executor": "@angular/build:unit-test" } } }"#,
        )
        .unwrap();
        let projects = js_projects(root).unwrap();
        assert_eq!(projects.len(), 1);
        let target = projects[0].angular.as_ref().unwrap();
        assert!(target.nx);
        assert_eq!(target.project, "store");
        assert_eq!(target.source_root, "apps/store/src");
        assert_eq!(projects[0].id, "vitest:package.json");
    }
}
