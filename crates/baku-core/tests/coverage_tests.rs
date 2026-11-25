//! Real runs with coverage through `baku_core::testing::coverage` (issue #77, ADR 0014):
//!
//! - an xUnit project with `coverlet.collector` (the `dotnet new` template's collector), and
//!   one without coverlet whose `Microsoft.NET.Test.Sdk` brings Microsoft.CodeCoverage;
//! - an xUnit.net v3 project on Microsoft.Testing.Platform without any collector: Baku's
//!   fallback, coverlet.console, downloaded from nuget.org and checked against its pinned
//!   SHA-256 (`src-tauri/tools.json`) by `ToolStore`, as the app does;
//! - a Vitest package with `@vitest/coverage-v8`.
//!
//! Each one is discovered, run with the command line Baku builds, and its coverage read back
//! with the kit's `bestiaire-coverage`. They need a .NET SDK (8 or newer), Node.js and the
//! network: ignored by default, to run by hand on each system:
//! `cargo test -p baku-core --test coverage_tests -- --ignored --nocapture`.

use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use baku_core::dotnet::locate;
use baku_core::process::{ExitInfo, ProcessEvent, ProcessSpec, Processes};
use baku_core::testing::command::RunRequest;
use baku_core::testing::coverage::{self, CoverageCollector, COVERLET_CONSOLE};
use baku_core::testing::report;
use baku_core::testing::{
    discover, DiscoverRequest, DiscoveryCache, DotnetProjectHint, TestFramework, TestProject,
};
use baku_core::tools::{Manifest, ToolStore};
use bestiaire_coverage::{LineStatus, Totals};

/// Runs a command to its end through `Processes` (as the app does); its exit and output.
fn run(spec: ProcessSpec) -> (ExitInfo, String) {
    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let id = processes.start("tab", spec).unwrap();
    let mut text = String::new();
    loop {
        match rx.recv_timeout(Duration::from_secs(600)).expect("event") {
            ProcessEvent::Output { id: from, entries } if from == id => {
                for entry in entries {
                    text.push_str(&entry.text);
                    text.push('\n');
                }
            }
            ProcessEvent::Exit { id: from, exit } if from == id => return (exit, text),
            _ => {}
        }
    }
}

fn shell(program: &Path, args: &[&str], cwd: &Path) {
    let status = std::process::Command::new(program)
        .args(args)
        .current_dir(cwd)
        .env("DOTNET_CLI_UI_LANGUAGE", "en")
        .env("DOTNET_NOLOGO", "1")
        .status()
        .unwrap();
    assert!(status.success(), "{} {args:?}", program.display());
}

fn write(root: &Path, path: &str, text: &str) {
    let file = root.join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text).unwrap();
}

/// The code under test: three methods run by the tests (one condition half taken, one with a
/// branch never taken), one never called.
const CALCULATOR: &str = r#"namespace Calc;

public static class Calculator
{
    public static int Add(int a, int b) => a + b;

    public static int Divide(int a, int b)
    {
        if (b == 0)
        {
            throw new System.DivideByZeroException();
        }
        return a / b;
    }

    public static string Sign(int value)
    {
        if (value > 0 && value < 1000)
        {
            return "small positive";
        }
        return value < 0 ? "negative" : "other";
    }

    public static int Unused(int x)
    {
        var y = x * 2;
        return y + 1;
    }
}
"#;

const CALC_CSPROJ: &str = r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
  </PropertyGroup>
</Project>
"#;

const TESTS: &str = r#"using Calc;
using Xunit;

namespace NS;

public class CalculatorTests
{
    [Fact]
    public void Adds() => Assert.Equal(3, Calculator.Add(1, 2));

    [Fact]
    public void Divides() => Assert.Equal(2, Calculator.Divide(4, 2));

    [Fact]
    public void SignOfSmall() => Assert.Equal("small positive", Calculator.Sign(5));
}
"#;

/// The Calc library and a test project `name` with `packages` (`Include`, `Version`).
fn solution(root: &Path, name: &str, packages: &[(&str, &str)], extra: &str) {
    write(root, "src/Calc/Calc.csproj", CALC_CSPROJ);
    write(root, "src/Calc/Calculator.cs", CALCULATOR);
    let references: String = packages
        .iter()
        .map(|(id, version)| {
            format!("    <PackageReference Include=\"{id}\" Version=\"{version}\" />\n")
        })
        .collect();
    write(
        root,
        &format!("tests/{name}/{name}.csproj"),
        &format!(
            r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <IsPackable>false</IsPackable>
{extra}  </PropertyGroup>
  <ItemGroup>
{references}  </ItemGroup>
  <ItemGroup>
    <ProjectReference Include="../../src/Calc/Calc.csproj" />
  </ItemGroup>
</Project>
"#
        ),
    );
    write(
        root,
        &format!("tests/{name}/CalculatorTests.cs"),
        &TESTS.replace("NS", name),
    );
}

fn discover_one(root: &Path, request: &DiscoverRequest) -> TestProject {
    let started = Instant::now();
    let mut projects = discover(root, request, &DiscoveryCache::default()).unwrap();
    eprintln!("discovery {:?}", started.elapsed());
    assert_eq!(projects.len(), 1, "{projects:?}");
    projects.remove(0)
}

fn request(project: &TestProject) -> RunRequest {
    RunRequest {
        project: TestProject {
            tests: Vec::new(),
            ..project.clone()
        },
        tests: Vec::new(),
        configuration: Some("Debug|Any CPU".into()),
        target_framework: None,
        no_build: true,
        debug: false,
        coverage: true,
        assembly: None,
    }
}

/// Runs a project with coverage; its test report and coverage of `Calculator.cs`.
fn run_with_coverage(
    dotnet: Option<&Path>,
    root: &Path,
    project: &TestProject,
    tool: Option<&Path>,
    label: &str,
) -> (report::TestRunReport, bestiaire_coverage::CoverageReport) {
    let results = tempfile::tempdir().unwrap();
    let spec = coverage::run_spec(dotnet, root, &request(project), results.path(), tool).unwrap();
    eprintln!("{label}: {} {}", spec.program, spec.args.join(" "));
    let started = Instant::now();
    let (exit, output) = run(spec);
    let elapsed = started.elapsed();
    let found = report::read(root, project, results.path(), None);
    let covered = coverage::read(root, project, results.path())
        .unwrap()
        .unwrap_or_else(|| panic!("{label}: no coverage report\n{output}"));
    eprintln!(
        "{label}: run with coverage {elapsed:?}, exit {:?}, {} result(s), {} covered file(s)",
        exit.code,
        found.results.len(),
        covered.files.len()
    );
    assert!(found.found, "{output}");
    (found, covered)
}

/// Same lines and branches as coverlet's own summary of this code.
fn assert_calculator(report: &bestiaire_coverage::CoverageReport, label: &str) {
    let calc = report
        .files
        .iter()
        .find(|f| f.path.ends_with("/src/Calc/Calculator.cs"))
        .unwrap_or_else(|| panic!("{label}: Calculator.cs in {:?}", report.files));
    assert_eq!(
        calc.totals(),
        Totals {
            lines: 17,
            covered_lines: 10,
            branches: 8,
            covered_branches: 3
        },
        "{label}"
    );
    assert_eq!(
        calc.line(9).unwrap().status(),
        LineStatus::Partial,
        "{label}"
    );
    assert_eq!(
        calc.line(27).unwrap().status(),
        LineStatus::Uncovered,
        "{label}"
    );
    // The tests themselves are not counted.
    assert!(
        report.files.iter().all(|f| !f.path.contains("/tests/")),
        "{label}: {:?}",
        report.files
    );
}

#[test]
#[ignore = "needs a .NET SDK and the network; run by hand"]
fn vstest_projects_with_their_own_collector() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dotnet = dotnet.executable;
    // `coverlet.collector`, as `dotnet new xunit` adds it; then a project without coverlet,
    // whose Microsoft.NET.Test.Sdk brings Microsoft.CodeCoverage (17.6: the data collector of
    // 18.x needs the test platform of the .NET 10 SDK).
    for (name, test_sdk, coverlet, expected) in [
        (
            "Calc.Tests",
            "18.11.0",
            true,
            CoverageCollector::CoverletCollector,
        ),
        (
            "Calc.MsTests",
            "17.6.0",
            false,
            CoverageCollector::MicrosoftCodeCoverage,
        ),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let mut packages = vec![
            ("Microsoft.NET.Test.Sdk", test_sdk),
            ("xunit", "2.9.3"),
            ("xunit.runner.visualstudio", "3.1.5"),
        ];
        if coverlet {
            packages.push(("coverlet.collector", "10.1.0"));
        }
        solution(root, name, &packages, "");
        let started = Instant::now();
        shell(
            &dotnet,
            &["build", &format!("tests/{name}"), "-nologo", "-v", "q"],
            root,
        );
        eprintln!("{name}: restore and build {:?}", started.elapsed());
        let project = discover_one(
            root,
            &DiscoverRequest {
                dotnet: vec![DotnetProjectHint {
                    path: format!("tests/{name}/{name}.csproj"),
                    packages: Vec::new(),
                }],
                js: false,
            },
        );
        assert_eq!(project.coverage, Some(expected), "{name}");
        let (found, report) = run_with_coverage(Some(&dotnet), root, &project, None, name);
        assert_eq!(found.results.len(), 3, "{name}");
        assert_calculator(&report, name);
    }
}

#[test]
#[ignore = "needs a .NET SDK and the network (nuget.org); run by hand"]
fn coverlet_console_covers_a_project_without_collector() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dotnet = dotnet.executable;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    // xUnit.net v3 on Microsoft.Testing.Platform, no coverlet, no Microsoft extension.
    solution(
        root,
        "Calc.V3Tests",
        &[("xunit.v3", "3.2.0")],
        "    <OutputType>Exe</OutputType>\n    <UseMicrosoftTestingPlatformRunner>true</UseMicrosoftTestingPlatformRunner>\n",
    );
    let started = Instant::now();
    shell(
        &dotnet,
        &["build", "tests/Calc.V3Tests", "-nologo", "-v", "q"],
        root,
    );
    eprintln!("Calc.V3Tests: restore and build {:?}", started.elapsed());
    let project = discover_one(
        root,
        &DiscoverRequest {
            dotnet: vec![DotnetProjectHint {
                path: "tests/Calc.V3Tests/Calc.V3Tests.csproj".into(),
                packages: Vec::new(),
            }],
            js: false,
        },
    );
    assert_eq!(project.framework, TestFramework::XunitV3);
    assert_eq!(project.coverage, Some(CoverageCollector::CoverletConsole));

    // The download of the app: pinned version, size and SHA-256 checked, then unpacked.
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).unwrap();
    let spec = manifest
        .get(COVERLET_CONSOLE)
        .expect("coverlet-console in tools.json");
    let tools = tempfile::tempdir().unwrap();
    let store = ToolStore::new(tools.path());
    let started = Instant::now();
    let entry = store
        .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
        .expect("coverlet.console downloaded and checked");
    eprintln!(
        "coverlet.console {}: download + check + unpack {:?}",
        spec.version,
        started.elapsed()
    );
    assert!(
        entry.ends_with("coverlet.console.dll"),
        "{}",
        entry.display()
    );

    let (found, report) = run_with_coverage(
        Some(&dotnet),
        root,
        &project,
        Some(&entry),
        "coverlet.console",
    );
    assert_eq!(found.results.len(), 3);
    assert_calculator(&report, "coverlet.console");
    // The assembly coverlet instrumented is restored afterwards: a second run works the same.
    let (_, again) = run_with_coverage(Some(&dotnet), root, &project, Some(&entry), "again");
    assert_eq!(again.totals(), report.totals());
}

#[test]
#[ignore = "needs Node.js and the network (npm); run by hand"]
fn vitest_with_coverage_v8() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    write(
        root,
        "package.json",
        r#"{ "name": "web", "private": true, "type": "module", "scripts": { "test": "vitest" } }"#,
    );
    let npm = if cfg!(windows) { "npm.cmd" } else { "npm" };
    // Without a provider first: Baku says what to install.
    let started = Instant::now();
    shell(
        Path::new(npm),
        &["install", "--no-audit", "--no-fund", "-D", "vitest@5.1.0"],
        root,
    );
    let request = DiscoverRequest {
        dotnet: Vec::new(),
        js: true,
    };
    let project = discover_one(root, &request);
    assert_eq!(project.coverage, Some(CoverageCollector::VitestMissing));
    let error = coverage::run_spec(None, root, &request_of(&project), root, None).unwrap_err();
    assert_eq!(error.detail.as_deref(), Some("@vitest/coverage-v8"));
    shell(
        Path::new(npm),
        &[
            "install",
            "--no-audit",
            "--no-fund",
            "-D",
            "@vitest/coverage-v8@5.1.0",
        ],
        root,
    );
    eprintln!("vitest: npm install {:?}", started.elapsed());
    write(
        root,
        "src/math.ts",
        "export function clamp(value: number, min: number, max: number): number {\n  if (value < min) {\n    return min;\n  }\n  if (value > max) {\n    return max;\n  }\n  return value;\n}\n\nexport function unused(text: string): string {\n  return text.trim();\n}\n",
    );
    write(
        root,
        "src/math.test.ts",
        "import { expect, it } from 'vitest';\nimport { clamp } from './math';\n\nit('clamps below', () => expect(clamp(-5, 0, 10)).toBe(0));\nit('fails', () => expect(clamp(5, 0, 10)).toBe(4));\n",
    );
    let project = discover_one(root, &request);
    assert_eq!(project.coverage, Some(CoverageCollector::VitestV8));
    let (found, report) = run_with_coverage(None, root, &project, None, "vitest");
    // The failing test does not lose the coverage (`--coverage.reportOnFailure`).
    assert_eq!(found.results.len(), 2);
    let math = report
        .files
        .iter()
        .find(|f| f.path.ends_with("/src/math.ts"))
        .unwrap_or_else(|| panic!("math.ts in {:?}", report.files));
    // `value < min` both ways; `value > max` never true; `unused` never called.
    assert_eq!(math.line(2).unwrap().status(), LineStatus::Covered);
    assert_eq!(math.line(5).unwrap().status(), LineStatus::Partial);
    assert_eq!(math.line(6).unwrap().status(), LineStatus::Uncovered);
    assert_eq!(math.line(12).unwrap().status(), LineStatus::Uncovered);
    // The test file is not a covered source.
    assert!(report.files.iter().all(|f| !f.path.ends_with(".test.ts")));
}

fn request_of(project: &TestProject) -> RunRequest {
    RunRequest {
        no_build: false,
        ..request(project)
    }
}
