//! Code coverage of the test runs (issue #77, ADR 0014).
//!
//! **Collector policy** (decisions 8 and 9): Baku drives the collector the project already
//! has, and never adds a package to it.
//!
//! - VSTest: `coverlet.collector` → `--collect "XPlat Code Coverage"` (Cobertura by default);
//!   else Microsoft.CodeCoverage (pulled by `Microsoft.NET.Test.Sdk`) →
//!   `--collect "Code Coverage;Format=cobertura"`.
//! - Microsoft.Testing.Platform: `coverlet.MTP` 10.1.0 → `--coverlet --coverlet-output-format
//!   cobertura` (its report goes to `--results-directory`);
//!   Microsoft.Testing.Extensions.CodeCoverage 18.12.0, **only when the project references
//!   it** (MSTest.Sdk's default profile does) → `--coverage --coverage-output-format cobertura
//!   --coverage-output coverage.cobertura.xml`. The UI shows a note on its terms once.
//! - None of them: **coverlet.console** 10.1.0, downloaded on first use (ADR 0003, `tools.json`),
//!   wraps the run: `dotnet exec --roll-forward Major coverlet.console.dll <test dll> --target
//!   dotnet --targetargs "<the run, --no-build>" --format cobertura --output <report>`. It
//!   instruments the built assembly, so the run never builds.
//! - Vitest with `@vitest/coverage-v8` or `-istanbul` installed → `--coverage.enabled
//!   --coverage.reporter=json --coverage.reportOnFailure --coverage.reportsDirectory=<dir>`
//!   (`--coverage.provider=istanbul` when only that one is there); without one of them the
//!   project has no coverage and the UI says what to install. Jest → `--coverage
//!   --coverageReporters=json --coverageDirectory=<dir>`.
//! - Karma, Playwright Test and Angular's builders: no coverage yet.
//!
//! Debugging and coverage are exclusive (instrumentation, and a test host waiting for a
//! debugger). The reports are read with the kit's `bestiaire-coverage` ([`read`]).

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use bestiaire_coverage::CoverageReport;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::command::{self, RunRequest};
use super::{TestFramework, TestPlatform, TestProject};
use crate::process::ProcessSpec;
use crate::tasks::task_dir;
use crate::{Error, ErrorCode};

/// Name of coverlet.console in `tools.json`.
pub const COVERLET_CONSOLE: &str = "coverlet-console";

/// Packages a Vitest project needs for coverage (either one).
pub const VITEST_PROVIDERS: [&str; 2] = ["@vitest/coverage-v8", "@vitest/coverage-istanbul"];

/// Folder of the coverage reports in a run's report folder.
const COVERAGE_DIR: &str = "coverage";

/// The collector of a test project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CoverageCollector {
    /// `coverlet.collector` (VSTest data collector, MIT).
    CoverletCollector,
    /// Microsoft.CodeCoverage, pulled by `Microsoft.NET.Test.Sdk` (VSTest).
    MicrosoftCodeCoverage,
    /// `coverlet.MTP` (Microsoft.Testing.Platform extension, MIT).
    CoverletMtp,
    /// Microsoft.Testing.Extensions.CodeCoverage (Microsoft's terms, referenced by the project).
    MtpCodeCoverage,
    /// No collector in the project: coverlet.console, downloaded by Baku.
    CoverletConsole,
    /// Vitest with `@vitest/coverage-v8`.
    VitestV8,
    /// Vitest with `@vitest/coverage-istanbul` only.
    VitestIstanbul,
    /// Vitest without a coverage provider: nothing to run with (the UI says what to install).
    VitestMissing,
    /// Jest's own coverage (`babel-plugin-istanbul`, bundled with Jest).
    Jest,
}

impl CoverageCollector {
    /// A run with coverage is possible.
    pub fn usable(self) -> bool {
        self != Self::VitestMissing
    }
}

fn has_package(packages: &[String], name: &str) -> bool {
    packages.iter().any(|p| p.eq_ignore_ascii_case(name))
}

/// Collector of a .NET test project from its package references (evaluated by MSBuild, or
/// read from its files). `mstest_sdk_extensions`: an MSTest.Sdk project whose extensions
/// profile is not `None` (its default profile references Microsoft's coverage extension).
pub fn dotnet_collector(
    packages: &[String],
    platform: TestPlatform,
    mstest_sdk: bool,
    mstest_sdk_extensions: bool,
) -> CoverageCollector {
    let has = |name: &str| has_package(packages, name);
    match platform {
        TestPlatform::Mtp if has("coverlet.MTP") => CoverageCollector::CoverletMtp,
        TestPlatform::Mtp
            if has("Microsoft.Testing.Extensions.CodeCoverage")
                || (mstest_sdk && mstest_sdk_extensions) =>
        {
            CoverageCollector::MtpCodeCoverage
        }
        TestPlatform::Vstest if has("coverlet.collector") => CoverageCollector::CoverletCollector,
        // MSTest.Sdk on VSTest references Microsoft.NET.Test.Sdk itself.
        TestPlatform::Vstest
            if has("Microsoft.NET.Test.Sdk") || has("Microsoft.CodeCoverage") || mstest_sdk =>
        {
            CoverageCollector::MicrosoftCodeCoverage
        }
        _ => CoverageCollector::CoverletConsole,
    }
}

/// An npm package installed for a folder (`node_modules`, up to the root) or declared in its
/// `package.json`.
fn has_npm_package(root: &Path, dir: &Path, package: &Value, name: &str) -> bool {
    let declared = ["dependencies", "devDependencies"]
        .iter()
        .any(|field| package.get(field).and_then(|d| d.get(name)).is_some());
    if declared {
        return true;
    }
    let mut current = Some(dir);
    while let Some(folder) = current {
        if folder
            .join("node_modules")
            .join(name)
            .join("package.json")
            .is_file()
        {
            return true;
        }
        if folder == root {
            break;
        }
        current = folder.parent().filter(|p| p.starts_with(root));
    }
    false
}

/// Collector of a JavaScript test project; `None` when Baku cannot cover its runs (Karma,
/// Playwright Test, Angular's builders).
pub fn js_collector(
    root: &Path,
    dir: &Path,
    package: &Value,
    framework: TestFramework,
    angular: bool,
) -> Option<CoverageCollector> {
    match framework {
        _ if angular => None,
        TestFramework::Vitest => Some(
            if has_npm_package(root, dir, package, VITEST_PROVIDERS[0]) {
                CoverageCollector::VitestV8
            } else if has_npm_package(root, dir, package, VITEST_PROVIDERS[1]) {
                CoverageCollector::VitestIstanbul
            } else {
                CoverageCollector::VitestMissing
            },
        ),
        TestFramework::Jest => Some(CoverageCollector::Jest),
        _ => None,
    }
}

/// Options of a run that the collector adds (all but coverlet.console, which wraps the run).
pub fn collector_args(collector: CoverageCollector, results_dir: &Path) -> Vec<String> {
    let reports = results_dir
        .join(COVERAGE_DIR)
        .to_string_lossy()
        .into_owned();
    let args: &[&str] = match collector {
        CoverageCollector::CoverletCollector => &["--collect", "XPlat Code Coverage"],
        CoverageCollector::MicrosoftCodeCoverage => {
            &["--collect", "Code Coverage;Format=cobertura"]
        }
        CoverageCollector::CoverletMtp => &["--coverlet", "--coverlet-output-format", "cobertura"],
        CoverageCollector::MtpCodeCoverage => &[
            "--coverage",
            "--coverage-output-format",
            "cobertura",
            "--coverage-output",
            "coverage.cobertura.xml",
        ],
        CoverageCollector::VitestV8 | CoverageCollector::VitestIstanbul => {
            let mut args = vec![
                "--coverage.enabled".to_owned(),
                "--coverage.reporter=json".to_owned(),
                "--coverage.reportOnFailure".to_owned(),
                format!("--coverage.reportsDirectory={reports}"),
            ];
            if collector == CoverageCollector::VitestIstanbul {
                args.push("--coverage.provider=istanbul".to_owned());
            }
            return args;
        }
        CoverageCollector::Jest => {
            return vec![
                "--coverage".to_owned(),
                "--coverageReporters=json".to_owned(),
                format!("--coverageDirectory={reports}"),
            ];
        }
        CoverageCollector::CoverletConsole | CoverageCollector::VitestMissing => &[],
    };
    args.iter().map(|a| (*a).to_owned()).collect()
}

/// Quotes an argument for a command line that .NET splits itself (`--targetargs`): Windows
/// rules, which `ProcessStartInfo.Arguments` follows on every OS.
pub fn quote_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '"']) {
        return arg.to_owned();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
    out
}

/// `<AssemblyName>` of a project file, when it is a plain name.
fn assembly_name(project_file: &Path) -> String {
    let stem = project_file
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    std::fs::read_to_string(project_file)
        .ok()
        .and_then(|text| {
            let value = text
                .split("<AssemblyName>")
                .nth(1)?
                .split('<')
                .next()?
                .trim();
            (!value.is_empty() && !value.contains("$(")).then(|| value.to_owned())
        })
        .unwrap_or(stem)
}

fn newest(found: &mut Vec<(SystemTime, PathBuf)>, dir: &Path, file: &str, depth: usize) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() && depth > 0 {
            newest(found, &path, file, depth - 1);
        } else if entry
            .file_name()
            .to_string_lossy()
            .eq_ignore_ascii_case(file)
        {
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            found.push((modified, path));
        }
    }
}

/// The built test assembly of a .NET project, for coverlet.console: `<AssemblyName>.dll` under
/// `bin/<configuration>/` (target framework and runtime folders) or the artifacts layout
/// (`artifacts/bin/<project>/<configuration>[_<tfm>]`), the newest one.
pub fn test_assembly(
    root: &Path,
    project: &TestProject,
    configuration: Option<&str>,
    target_framework: Option<&str>,
) -> Result<PathBuf, Error> {
    let file = root.join(&project.path);
    let dir = file.parent().unwrap_or(root);
    let name = format!("{}.dll", assembly_name(&file));
    let configuration = configuration
        .map(|c| c.split('|').next().unwrap_or(c).trim())
        .filter(|c| !c.is_empty())
        .unwrap_or("Debug");
    let stem = file
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut found = Vec::new();
    let bin = dir.join("bin").join(configuration);
    newest(&mut found, &bin, &name, 2);
    let artifacts = root.join("artifacts").join("bin").join(&stem);
    for entry in std::fs::read_dir(&artifacts)
        .into_iter()
        .flatten()
        .flatten()
    {
        let folder = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if folder.starts_with(&configuration.to_ascii_lowercase()) {
            newest(&mut found, &entry.path(), &name, 1);
        }
    }
    if let Some(tfm) = target_framework {
        let matching: Vec<_> = found
            .iter()
            .filter(|(_, p)| p.to_string_lossy().contains(tfm))
            .cloned()
            .collect();
        if !matching.is_empty() {
            found = matching;
        }
    }
    found
        .into_iter()
        .max_by_key(|(modified, _)| *modified)
        .map(|(_, path)| path)
        .ok_or_else(|| {
            Error::new(ErrorCode::CoverageTargetMissing)
                .subject(&project.name)
                .detail(bin.join(&name).to_string_lossy())
        })
}

/// The collector of a run with coverage, or why it cannot have one.
pub fn collector_of(request: &RunRequest) -> Result<CoverageCollector, Error> {
    let project = &request.project;
    let unavailable = |detail: &str| {
        Error::new(ErrorCode::CoverageUnavailable)
            .subject(&project.name)
            .detail(detail)
    };
    if request.debug {
        return Err(unavailable("debug"));
    }
    match project.coverage {
        Some(CoverageCollector::VitestMissing) => Err(unavailable(VITEST_PROVIDERS[0])),
        Some(collector) => Ok(collector),
        None => Err(unavailable("")),
    }
}

/// Command of a run with coverage (`request.coverage`): the run of [`command::run_spec`] with
/// the collector's options, or wrapped by coverlet.console (`coverlet_console`: its
/// `coverlet.console.dll`, `None` when it could not be had).
pub fn run_spec(
    dotnet: Option<&Path>,
    root: &Path,
    request: &RunRequest,
    results_dir: &Path,
    coverlet_console: Option<&Path>,
) -> Result<ProcessSpec, Error> {
    let collector = collector_of(request)?;
    let mut plain = request.clone();
    plain.coverage = false;
    if collector != CoverageCollector::CoverletConsole {
        let mut spec = command::run_spec(dotnet, root, &plain, results_dir)?;
        spec.args.extend(collector_args(collector, results_dir));
        return Ok(spec);
    }
    let tool = coverlet_console
        .ok_or_else(|| Error::new(ErrorCode::ToolUnavailable).subject(COVERLET_CONSOLE))?;
    let dotnet = dotnet.ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
    let assembly = test_assembly(
        root,
        &request.project,
        request.configuration.as_deref(),
        request.target_framework.as_deref(),
    )?;
    // The instrumented assembly must not be rebuilt under coverlet.
    plain.no_build = true;
    let inner = command::run_spec(Some(dotnet), root, &plain, results_dir)?;
    let report = results_dir
        .join(COVERAGE_DIR)
        .join("coverage.cobertura.xml");
    let target_args = inner
        .args
        .iter()
        .map(|a| quote_arg(a))
        .collect::<Vec<_>>()
        .join(" ");
    let args = vec![
        "exec".to_owned(),
        // coverlet.console targets .NET 8: any newer runtime runs it.
        "--roll-forward".to_owned(),
        "Major".to_owned(),
        tool.to_string_lossy().into_owned(),
        assembly.to_string_lossy().into_owned(),
        "--target".to_owned(),
        inner.program.clone(),
        "--targetargs".to_owned(),
        target_args,
        "--format".to_owned(),
        "cobertura".to_owned(),
        "--output".to_owned(),
        report.to_string_lossy().into_owned(),
    ];
    std::fs::create_dir_all(results_dir.join(COVERAGE_DIR))
        .map_err(|e| Error::from(e).subject(results_dir.to_string_lossy()))?;
    Ok(ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args,
        ..inner
    })
}

/// Coverage reports of an ended run (`None`: no report), merged, paths absolute with `/`
/// separators. A .NET test project's own sources are left out (coverlet leaves them out;
/// Microsoft.CodeCoverage keeps them).
pub fn read(
    root: &Path,
    project: &TestProject,
    results_dir: &Path,
) -> Result<Option<CoverageReport>, Error> {
    let base = task_dir(root, &project.dir);
    let Some(mut report) = bestiaire_coverage::read_dir(results_dir, Some(&base))? else {
        return Ok(None);
    };
    if project.framework.is_dotnet() {
        let own = format!(
            "{}/",
            bestiaire_coverage::normalize_path(&base.to_string_lossy())
        );
        let windows = cfg!(windows);
        report.files.retain(|file| {
            if windows {
                !file
                    .path
                    .to_ascii_lowercase()
                    .starts_with(&own.to_ascii_lowercase())
            } else {
                !file.path.starts_with(&own)
            }
        });
    }
    Ok(Some(report))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tasks::PackageManager;
    use serde_json::json;

    fn packages(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| (*n).to_owned()).collect()
    }

    #[test]
    fn dotnet_collector_policy() {
        use CoverageCollector::*;
        let vstest = TestPlatform::Vstest;
        let mtp = TestPlatform::Mtp;
        let xunit = packages(&["Microsoft.NET.Test.Sdk", "xunit", "coverlet.collector"]);
        assert_eq!(
            dotnet_collector(&xunit, vstest, false, false),
            CoverletCollector
        );
        // coverlet.collector is a VSTest data collector: nothing for an MTP run.
        assert_eq!(dotnet_collector(&xunit, mtp, false, false), CoverletConsole);
        let nunit = packages(&["microsoft.net.test.sdk", "NUnit"]);
        assert_eq!(
            dotnet_collector(&nunit, vstest, false, false),
            MicrosoftCodeCoverage
        );
        assert_eq!(
            dotnet_collector(&[], vstest, true, true),
            MicrosoftCodeCoverage
        );
        assert_eq!(
            dotnet_collector(&packages(&["xunit"]), vstest, false, false),
            CoverletConsole
        );
        let v3 = packages(&["xunit.v3", "coverlet.MTP"]);
        assert_eq!(dotnet_collector(&v3, mtp, false, false), CoverletMtp);
        let ms = packages(&["MSTest", "Microsoft.Testing.Extensions.CodeCoverage"]);
        assert_eq!(dotnet_collector(&ms, mtp, false, false), MtpCodeCoverage);
        // MSTest.Sdk: its default profile references the extension, `None` does not.
        assert_eq!(dotnet_collector(&[], mtp, true, true), MtpCodeCoverage);
        assert_eq!(dotnet_collector(&[], mtp, true, false), CoverletConsole);
        assert_eq!(
            dotnet_collector(&packages(&["xunit.v3"]), mtp, false, false),
            CoverletConsole
        );
    }

    #[test]
    fn javascript_collectors() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let web = root.join("web");
        std::fs::create_dir_all(web.join("node_modules/@vitest/coverage-istanbul")).unwrap();
        std::fs::write(
            web.join("node_modules/@vitest/coverage-istanbul/package.json"),
            "{}",
        )
        .unwrap();
        let declared =
            json!({ "devDependencies": { "vitest": "5.1.0", "@vitest/coverage-v8": "5.1.0" } });
        let plain = json!({ "devDependencies": { "vitest": "5.1.0" } });
        assert_eq!(
            js_collector(root, &web, &declared, TestFramework::Vitest, false),
            Some(CoverageCollector::VitestV8)
        );
        assert_eq!(
            js_collector(root, &web, &plain, TestFramework::Vitest, false),
            Some(CoverageCollector::VitestIstanbul)
        );
        assert_eq!(
            js_collector(root, root, &plain, TestFramework::Vitest, false),
            Some(CoverageCollector::VitestMissing)
        );
        assert_eq!(
            js_collector(root, &web, &plain, TestFramework::Jest, false),
            Some(CoverageCollector::Jest)
        );
        assert_eq!(
            js_collector(root, &web, &declared, TestFramework::Vitest, true),
            None
        );
        assert_eq!(
            js_collector(root, &web, &plain, TestFramework::Karma, false),
            None
        );
        assert_eq!(
            js_collector(root, &web, &plain, TestFramework::Playwright, false),
            None
        );
    }

    #[test]
    fn quoting_for_targetargs() {
        assert_eq!(quote_arg("test"), "test");
        assert_eq!(
            quote_arg("FullyQualifiedName=A\\(1\\)"),
            "FullyQualifiedName=A\\(1\\)"
        );
        assert_eq!(
            quote_arg("C:\\My Projects\\a.csproj"),
            "\"C:\\My Projects\\a.csproj\""
        );
        assert_eq!(
            quote_arg("C:\\dir with space\\"),
            "\"C:\\dir with space\\\\\""
        );
        assert_eq!(quote_arg("say \"hi\""), "\"say \\\"hi\\\"\"");
        assert_eq!(quote_arg(""), "\"\"");
    }

    fn project(
        framework: TestFramework,
        platform: TestPlatform,
        coverage: CoverageCollector,
    ) -> TestProject {
        TestProject {
            id: "p".into(),
            name: "Calc.Tests".into(),
            framework,
            platform,
            path: if framework.is_dotnet() {
                "tests/Calc.Tests/Calc.Tests.csproj".into()
            } else {
                "web/package.json".into()
            },
            dir: if framework.is_dotnet() {
                "tests/Calc.Tests".into()
            } else {
                "web".into()
            },
            manager: Some(PackageManager::Npm),
            angular: None,
            coverage: Some(coverage),
            legacy: false,
            tests: Vec::new(),
        }
    }

    fn request(project: TestProject) -> RunRequest {
        RunRequest {
            project,
            tests: Vec::new(),
            configuration: Some("Debug|Any CPU".into()),
            target_framework: None,
            no_build: false,
            debug: false,
            coverage: true,
            assembly: None,
        }
    }

    #[test]
    fn command_lines_of_the_collectors() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let results = root.join("results");
        let dotnet = Path::new("/usr/bin/dotnet");
        let args = |project: TestProject| {
            run_spec(Some(dotnet), root, &request(project), &results, None)
                .unwrap()
                .args
        };
        let vstest = args(project(
            TestFramework::Xunit,
            TestPlatform::Vstest,
            CoverageCollector::CoverletCollector,
        ));
        assert!(
            vstest.ends_with(&["--collect".into(), "XPlat Code Coverage".into()]),
            "{vstest:?}"
        );
        assert!(vstest.contains(&"trx".to_owned()));
        let microsoft = args(project(
            TestFramework::Nunit,
            TestPlatform::Vstest,
            CoverageCollector::MicrosoftCodeCoverage,
        ));
        assert!(microsoft.ends_with(&["--collect".into(), "Code Coverage;Format=cobertura".into()]));
        // MTP through `dotnet run`: the application's options after `--`.
        let mtp = args(project(
            TestFramework::XunitV3,
            TestPlatform::Mtp,
            CoverageCollector::CoverletMtp,
        ));
        let dashes = mtp.iter().position(|a| a == "--").unwrap();
        let coverlet = mtp.iter().position(|a| a == "--coverlet").unwrap();
        assert!(coverlet > dashes, "{mtp:?}");
        let ms = args(project(
            TestFramework::Mstest,
            TestPlatform::Mtp,
            CoverageCollector::MtpCodeCoverage,
        ));
        assert!(ms.ends_with(&[
            "--coverage".into(),
            "--coverage-output-format".into(),
            "cobertura".into(),
            "--coverage-output".into(),
            "coverage.cobertura.xml".into()
        ]));
        let vitest = args(project(
            TestFramework::Vitest,
            TestPlatform::Node,
            CoverageCollector::VitestIstanbul,
        ));
        let reports = results.join("coverage").to_string_lossy().into_owned();
        assert!(vitest.contains(&"--coverage.enabled".to_owned()));
        assert!(vitest.contains(&format!("--coverage.reportsDirectory={reports}")));
        assert!(vitest.contains(&"--coverage.provider=istanbul".to_owned()));
        let jest = args(project(
            TestFramework::Jest,
            TestPlatform::Node,
            CoverageCollector::Jest,
        ));
        assert!(jest.contains(&format!("--coverageDirectory={reports}")));
    }

    #[test]
    fn coverage_is_refused_with_debugging_and_without_a_provider() {
        let root = Path::new("/w");
        let results = Path::new("/r");
        let mut debug = request(project(
            TestFramework::Xunit,
            TestPlatform::Vstest,
            CoverageCollector::CoverletCollector,
        ));
        debug.debug = true;
        let error = run_spec(Some(Path::new("dotnet")), root, &debug, results, None).unwrap_err();
        assert_eq!(error.code, ErrorCode::CoverageUnavailable);
        assert_eq!(error.detail.as_deref(), Some("debug"));
        let missing = request(project(
            TestFramework::Vitest,
            TestPlatform::Node,
            CoverageCollector::VitestMissing,
        ));
        let error = run_spec(None, root, &missing, results, None).unwrap_err();
        assert_eq!(error.detail.as_deref(), Some("@vitest/coverage-v8"));
        let mut karma = missing.clone();
        karma.project.framework = TestFramework::Karma;
        karma.project.coverage = None;
        let error = run_spec(None, root, &karma, results, None).unwrap_err();
        assert_eq!(error.code, ErrorCode::CoverageUnavailable);
    }

    #[test]
    fn coverlet_console_wraps_a_run_without_build() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let results = root.join("results");
        let project = project(
            TestFramework::Xunit,
            TestPlatform::Vstest,
            CoverageCollector::CoverletConsole,
        );
        let request = request(project);
        let dotnet = Path::new("/usr/bin/dotnet");
        let tool = Path::new("/tools/coverlet-console/10.1.0/coverlet.console.dll");
        // Not built: where Baku looked.
        let error = run_spec(Some(dotnet), root, &request, &results, Some(tool)).unwrap_err();
        assert_eq!(error.code, ErrorCode::CoverageTargetMissing);
        let error = run_spec(Some(dotnet), root, &request, &results, None).unwrap_err();
        assert_eq!(error.code, ErrorCode::ToolUnavailable);

        let bin = root.join("tests/Calc.Tests/bin/Debug/net8.0");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("Calc.Tests.dll"), "").unwrap();
        let spec = run_spec(Some(dotnet), root, &request, &results, Some(tool)).unwrap();
        assert_eq!(spec.program, "/usr/bin/dotnet");
        assert_eq!(
            &spec.args[..4],
            &["exec", "--roll-forward", "Major", &*tool.to_string_lossy()]
        );
        // Compared as paths: the separators differ under Windows.
        assert_eq!(Path::new(&spec.args[4]), bin.join("Calc.Tests.dll"));
        let target = spec.args.iter().position(|a| a == "--targetargs").unwrap();
        let inner = &spec.args[target + 1];
        assert!(inner.starts_with("test "), "{inner}");
        assert!(inner.contains(" --no-build "), "{inner}");
        let n = spec.args.len();
        assert_eq!(
            &spec.args[n - 4..n - 1],
            ["--format", "cobertura", "--output"]
        );
        assert_eq!(
            Path::new(&spec.args[n - 1]),
            results.join("coverage").join("coverage.cobertura.xml")
        );
    }

    #[test]
    fn test_assembly_of_the_artifacts_layout_and_assembly_name() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let project = project(
            TestFramework::Xunit,
            TestPlatform::Vstest,
            CoverageCollector::CoverletConsole,
        );
        std::fs::create_dir_all(root.join("tests/Calc.Tests")).unwrap();
        std::fs::write(
            root.join(&project.path),
            "<Project><PropertyGroup><AssemblyName>Calc.Specs</AssemblyName></PropertyGroup></Project>",
        )
        .unwrap();
        let out = root.join("artifacts/bin/Calc.Tests/release_net9.0");
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("Calc.Specs.dll"), "").unwrap();
        assert_eq!(
            test_assembly(root, &project, Some("Release|Any CPU"), Some("net9.0")).unwrap(),
            out.join("Calc.Specs.dll")
        );
        assert!(test_assembly(root, &project, Some("Debug"), None).is_err());
    }

    #[test]
    fn reads_the_reports_and_leaves_out_the_test_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let results = root.join("results/9a7f");
        std::fs::create_dir_all(&results).unwrap();
        let root_text = bestiaire_coverage::normalize_path(&root.to_string_lossy());
        let cobertura = format!(
            r#"<coverage><packages><package name="Calc"><classes>
              <class name="A" filename="{root_text}/src/Calc/A.cs"><lines><line number="3" hits="1" /></lines></class>
              <class name="T" filename="{root_text}/tests/Calc.Tests/ATests.cs"><lines><line number="5" hits="1" /></lines></class>
            </classes></package></packages></coverage>"#
        );
        std::fs::write(results.join("x.cobertura.xml"), cobertura).unwrap();
        let project = project(
            TestFramework::Xunit,
            TestPlatform::Vstest,
            CoverageCollector::MicrosoftCodeCoverage,
        );
        let report = read(root, &project, &root.join("results"))
            .unwrap()
            .unwrap();
        let paths: Vec<_> = report.files.iter().map(|f| f.path.clone()).collect();
        assert_eq!(paths, vec![format!("{root_text}/src/Calc/A.cs")]);
        assert_eq!(read(root, &project, &root.join("none")).unwrap(), None);
    }
}
