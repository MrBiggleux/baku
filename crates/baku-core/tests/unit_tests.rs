//! Real test runs through `baku_core::testing` (issue #45): xUnit, NUnit and MSTest projects
//! made by `dotnet new` (VSTest), and a Vitest package, each with a failing test: discovery
//! from the sources, `--list-tests`, a run through `baku_core::process` with the command line
//! Baku builds, and the report read back. They need a .NET SDK, Node.js and the network
//! (package restore): ignored by default, to run by hand on each system:
//! `cargo test -p baku-core --test unit_tests -- --ignored --nocapture`.

use std::path::Path;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use baku_core::dotnet::locate;
use baku_core::process::{ExitInfo, ProcessEvent, ProcessSpec, Processes};
use baku_core::testing::command::{list_spec, run_spec, RunRequest};
use baku_core::testing::listing::{capture, extra_tests, parse_list_output};
use baku_core::testing::report::{read, TestOutcome};
use baku_core::testing::{
    discover, DiscoverRequest, DiscoveryCache, DotnetProjectHint, TestFramework, TestPlatform,
    TestProject,
};

/// Runs a command to its end through `Processes` (as the app does); its exit.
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

const XUNIT: &str = r#"namespace XTests;

public class UnitTest1
{
    [Fact]
    public void Passes() => Assert.True(true);

    [Fact]
    public void Fails() => Assert.Equal(2, 1 + 2);

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public void Even(int x) => Assert.True(x % 2 == 0);
}
"#;

const NUNIT: &str = r#"namespace NTests
{
    public class Tests
    {
        [Test]
        public void Passes() => Assert.Pass();

        [Test]
        public void Fails() => Assert.That(1 + 2, Is.EqualTo(2));

        [TestCase(1)]
        [TestCase(2)]
        public void Even(int x) => Assert.That(x % 2, Is.EqualTo(0));
    }
}
"#;

const MSTEST: &str = r#"namespace MTests;

[TestClass]
public class UnitTest1
{
    [TestMethod]
    public void Passes() { }

    [TestMethod]
    public void Fails() => Assert.AreEqual(2, 3);

    [DataTestMethod]
    [DataRow(1)]
    [DataRow(2)]
    public void Even(int x) => Assert.AreEqual(0, x % 2);
}
"#;

#[test]
#[ignore = "needs a .NET SDK and the network; run by hand"]
fn dotnet_test_projects_end_to_end() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dotnet = dotnet.executable;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for (template, name, file, source, framework) in [
        (
            "xunit",
            "XTests",
            "UnitTest1.cs",
            XUNIT,
            TestFramework::Xunit,
        ),
        (
            "nunit",
            "NTests",
            "UnitTest1.cs",
            NUNIT,
            TestFramework::Nunit,
        ),
        (
            "mstest",
            "MTests",
            "UnitTest1.cs",
            MSTEST,
            TestFramework::Mstest,
        ),
    ] {
        let started = Instant::now();
        shell(&dotnet, &["new", template, "-n", name, "-o", name], root);
        std::fs::write(root.join(name).join(file), source).unwrap();
        eprintln!("{name}: dotnet new {:?}", started.elapsed());

        let started = Instant::now();
        let request = DiscoverRequest {
            dotnet: vec![DotnetProjectHint {
                path: format!("{name}/{name}.csproj"),
                packages: Vec::new(),
            }],
            js: false,
        };
        let projects = discover(root, &request, &DiscoveryCache::default()).unwrap();
        eprintln!("{name}: discovery {:?}", started.elapsed());
        let project: TestProject = projects.into_iter().next().expect("a test project");
        assert_eq!(project.framework, framework);
        let mut ids: Vec<&str> = project.tests.iter().map(|t| t.id.as_str()).collect();
        ids.sort();
        let class = if name == "NTests" {
            "Tests"
        } else {
            "UnitTest1"
        };
        assert_eq!(
            ids,
            [
                format!("{name}.{class}.Even"),
                format!("{name}.{class}.Fails"),
                format!("{name}.{class}.Passes"),
            ]
        );

        let started = Instant::now();
        shell(&dotnet, &["build", name, "-nologo", "-v", "q"], root);
        eprintln!("{name}: build {:?}", started.elapsed());

        let started = Instant::now();
        let listed = parse_list_output(
            &capture(
                &list_spec(&dotnet, root, &project, Some("Debug")),
                Duration::from_secs(120),
            )
            .unwrap(),
        );
        eprintln!("{name}: --list-tests {:?} ({listed:?})", started.elapsed());
        assert!(listed.len() >= 4, "{listed:?}");
        assert!(extra_tests(&project.tests, &listed).is_empty());

        // All the tests, then the theory alone (filter).
        for selection in [Vec::new(), vec![project.tests[2].clone()]] {
            let results_dir = tempfile::tempdir().unwrap();
            let request = RunRequest {
                project: TestProject {
                    tests: Vec::new(),
                    ..project.clone()
                },
                tests: selection.clone(),
                configuration: Some("Debug|Any CPU".into()),
                target_framework: None,
                no_build: true,
                debug: false,
                coverage: false,
                assembly: None,
            };
            let spec = run_spec(Some(&dotnet), root, &request, results_dir.path()).unwrap();
            let started = Instant::now();
            let (exit, output) = run(spec);
            let report = read(root, &project, results_dir.path(), None);
            eprintln!(
                "{name}: run of {} test(s) {:?}, exit {:?}",
                if selection.is_empty() {
                    "all".into()
                } else {
                    selection[0].name.clone()
                },
                started.elapsed(),
                exit.code
            );
            assert!(report.found, "{output}");
            let count = |outcome| {
                report
                    .results
                    .iter()
                    .filter(|r| r.outcome == outcome)
                    .count()
            };
            if selection.is_empty() {
                assert_eq!(
                    (count(TestOutcome::Passed), count(TestOutcome::Failed)),
                    (2, 2)
                );
                let fails = report.results.iter().find(|r| r.name == "Fails").unwrap();
                assert!(fails.message.is_some() && fails.stack.is_some());
                assert!(fails.line.is_some());
            } else {
                assert_eq!(report.results.len(), 2, "{:?}", report.results);
                assert!(report.results.iter().all(|r| r.id.ends_with(".Even")));
            }
        }
    }
}

#[test]
#[ignore = "needs Node.js and the network; run by hand"]
fn vitest_package_end_to_end() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::write(
        root.join("package.json"),
        r#"{ "name": "web", "private": true, "scripts": { "test": "vitest" } }"#,
    )
    .unwrap();
    let started = Instant::now();
    let npm = if cfg!(windows) { "npm.cmd" } else { "npm" };
    shell(
        Path::new(npm),
        &["install", "--no-audit", "--no-fund", "-D", "vitest@3"],
        root,
    );
    eprintln!("vitest: npm install {:?}", started.elapsed());
    std::fs::create_dir_all(root.join("src")).unwrap();
    std::fs::write(
        root.join("src/math.test.ts"),
        "import { describe, expect, it } from 'vitest';\n\ndescribe('math', () => {\n  it('adds', () => expect(1 + 1).toBe(2));\n  it('fails', () => expect(1 + 2).toBe(2));\n  it.skip('later', () => {});\n});\n",
    )
    .unwrap();

    let started = Instant::now();
    let request = DiscoverRequest {
        dotnet: Vec::new(),
        js: true,
    };
    let project = discover(root, &request, &DiscoveryCache::default())
        .unwrap()
        .into_iter()
        .next()
        .expect("a Vitest project");
    eprintln!("vitest: discovery {:?}", started.elapsed());
    assert_eq!(project.framework, TestFramework::Vitest);
    assert_eq!(project.tests.len(), 3);

    for selection in [Vec::new(), vec![project.tests[1].clone()]] {
        let results_dir = tempfile::tempdir().unwrap();
        let request = RunRequest {
            project: project.clone(),
            tests: selection.clone(),
            configuration: None,
            target_framework: None,
            no_build: false,
            debug: false,
            coverage: false,
            assembly: None,
        };
        let spec = run_spec(None, root, &request, results_dir.path()).unwrap();
        let started = Instant::now();
        let (exit, output) = run(spec);
        let report = read(root, &project, results_dir.path(), None);
        eprintln!(
            "vitest: run of {} test(s) {:?}, exit {:?}",
            selection.len(),
            started.elapsed(),
            exit.code
        );
        assert!(report.found, "{output}");
        let outcome = |id: &str| {
            report
                .results
                .iter()
                .find(|r| r.id == id)
                .map(|r| r.outcome)
        };
        let ids: Vec<&str> = project.tests.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(outcome(ids[1]), Some(TestOutcome::Failed));
        if selection.is_empty() {
            assert_eq!(outcome(ids[0]), Some(TestOutcome::Passed));
            assert_eq!(outcome(ids[2]), Some(TestOutcome::Skipped));
        } else {
            // Left out by the `-t` pattern: reported as skipped.
            assert_eq!(outcome(ids[0]), Some(TestOutcome::Skipped));
        }
    }
}

#[test]
#[ignore = "needs a .NET SDK and the network; run by hand"]
fn testing_platform_project_end_to_end() {
    let Some(dotnet) = locate().filter(|d| !d.sdks.is_empty()) else {
        eprintln!("no .NET SDK: skipped");
        return;
    };
    let dotnet = dotnet.executable;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::create_dir_all(root.join("X3Tests")).unwrap();
    // xUnit.net v3 on Microsoft.Testing.Platform (the test project is an application).
    std::fs::write(
        root.join("X3Tests/X3Tests.csproj"),
        r#"<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <OutputType>Exe</OutputType>
    <UseMicrosoftTestingPlatformRunner>true</UseMicrosoftTestingPlatformRunner>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="xunit.v3" Version="3.2.0" />
    <Using Include="Xunit" />
  </ItemGroup>
</Project>
"#,
    )
    .unwrap();
    std::fs::write(
        root.join("X3Tests/UnitTest1.cs"),
        XUNIT.replace("namespace XTests;", "namespace X3Tests;"),
    )
    .unwrap();
    let started = Instant::now();
    shell(&dotnet, &["build", "X3Tests", "-nologo", "-v", "q"], root);
    eprintln!("X3Tests: restore and build {:?}", started.elapsed());
    let request = DiscoverRequest {
        dotnet: vec![DotnetProjectHint {
            path: "X3Tests/X3Tests.csproj".into(),
            packages: Vec::new(),
        }],
        js: false,
    };
    let project = discover(root, &request, &DiscoveryCache::default())
        .unwrap()
        .into_iter()
        .next()
        .expect("a test project");
    assert_eq!(project.framework, TestFramework::XunitV3);
    assert_eq!(project.platform, TestPlatform::Mtp);

    let started = Instant::now();
    let listed = parse_list_output(
        &capture(
            &list_spec(&dotnet, root, &project, None),
            Duration::from_secs(120),
        )
        .unwrap(),
    );
    eprintln!("X3Tests: --list-tests {:?} ({listed:?})", started.elapsed());
    assert_eq!(listed.len(), 4);

    for selection in [Vec::new(), vec![project.tests[2].clone()]] {
        let results_dir = tempfile::tempdir().unwrap();
        let request = RunRequest {
            project: project.clone(),
            tests: selection.clone(),
            configuration: Some("Debug|Any CPU".into()),
            target_framework: None,
            no_build: true,
            debug: false,
            coverage: false,
            assembly: None,
        };
        let spec = run_spec(Some(&dotnet), root, &request, results_dir.path()).unwrap();
        let started = Instant::now();
        let (exit, output) = run(spec);
        let report = read(root, &project, results_dir.path(), None);
        eprintln!(
            "X3Tests: run of {} test(s) {:?}, exit {:?}",
            selection.len(),
            started.elapsed(),
            exit.code
        );
        assert!(report.found, "{output}");
        let failed = report
            .results
            .iter()
            .filter(|r| r.outcome == TestOutcome::Failed)
            .count();
        if selection.is_empty() {
            assert_eq!((report.results.len(), failed), (4, 2));
        } else {
            assert_eq!((report.results.len(), failed), (2, 1));
        }
    }

    // Debugging: the application waits for a debugger and prints its process id; stopping
    // the run kills it.
    let request = RunRequest {
        project: project.clone(),
        tests: Vec::new(),
        configuration: None,
        target_framework: None,
        no_build: true,
        debug: true,
        coverage: false,
        assembly: None,
    };
    let results_dir = tempfile::tempdir().unwrap();
    let spec = run_spec(Some(&dotnet), root, &request, results_dir.path()).unwrap();
    let (tx, rx) = mpsc::channel();
    let tx = Mutex::new(tx);
    let processes = Processes::new(move |event| {
        let _ = tx.lock().unwrap().send(event);
    });
    let id = processes.start("tab", spec).unwrap();
    let started = Instant::now();
    loop {
        match rx.recv_timeout(Duration::from_secs(120)).expect("event") {
            ProcessEvent::Output { entries, .. } => {
                if entries.iter().any(|e| e.text.contains("Process Id: ")) {
                    break;
                }
            }
            ProcessEvent::Exit { .. } => panic!("ended without waiting for a debugger"),
        }
    }
    eprintln!(
        "X3Tests: waiting for a debugger after {:?}",
        started.elapsed()
    );
    processes.stop(&id);
    loop {
        if let ProcessEvent::Exit { exit, .. } =
            rx.recv_timeout(Duration::from_secs(30)).expect("exit")
        {
            assert!(exit.killed);
            break;
        }
    }
}
