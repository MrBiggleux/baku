//! Command lines of the test runs and listings.
//!
//! - **VSTest**: `dotnet test <project> --logger trx --results-directory <dir> [--filter …]`;
//!   debugging sets `VSTEST_HOST_DEBUG=1`: the test host prints `Process Id: <pid>` and waits
//!   for a debugger.
//! - **Microsoft.Testing.Platform**: the test application through `dotnet run` (or `dotnet
//!   test` when the project opts into it), with `--report-trx` (`--report-xunit-trx` for
//!   xUnit.net v3) and its own filters; debugging sets `TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER=1`
//!   (same `Process Id: <pid>` line).
//! - **Vitest**, **Jest**: the package's own binary (`node_modules/.bin`), JSON reporter to a
//!   file, `-t` with the full names of the selected tests; debugging (the command then runs
//!   under js-debug, issue #47) runs the files one after the other in a single worker
//!   (`--no-file-parallelism`, `--runInBand`) without test timeouts, so that a test paused at a
//!   breakpoint does not fail.
//! - **Playwright Test**: `playwright test <file>:<line>…`, `list` and `json` reporters.
//! - **Karma**: `ng test --watch=false` (single run), its output read afterwards.
//! - **Angular's builders** (issue #48): `ng test <project>` (`nx test` for an Nx project),
//!   single run. Vitest under `@angular/build:unit-test` (Angular 21+): the `json` reporter
//!   through the builder's `--reporters` and `--output-file`, `--include` (relative to the
//!   project's source root) and `--filter` for a selection; a plain `vitest run` would miss the
//!   builder's compilation and globals. Debugging hands the builder a runner config of its own
//!   (`--runner-config`, over the project's one: one worker, no timeouts). Karma: debugging
//!   starts no browser (`--no-browsers`) and gives Karma a config without inactivity timeouts
//!   (`--karma-config`); js-debug opens Karma's page (see [`debug_page`]).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::{
    detect, AngularBuilder, AngularTarget, TestCase, TestFramework, TestPlatform, TestProject,
};
use crate::process::ProcessSpec;
use crate::tasks::{task_dir, PackageManager};
use crate::{Error, ErrorCode};

/// Longest `--filter` (or `-t` pattern): beyond, the whole project runs (Windows command
/// lines stop at 32 767 characters).
const MAX_FILTER: usize = 12_000;

/// A run of one project.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    pub project: TestProject,
    /// Tests to run; empty: all of the project.
    #[serde(default)]
    pub tests: Vec<TestCase>,
    /// Solution configuration (`Debug|Any CPU`) or configuration name.
    #[serde(default)]
    pub configuration: Option<String>,
    /// Target framework, for `dotnet run` of a multi-targeted test application.
    #[serde(default)]
    pub target_framework: Option<String>,
    /// The project was just built by Baku (`--no-build`).
    #[serde(default)]
    pub no_build: bool,
    /// Wait for a debugger (test host or test application).
    #[serde(default)]
    pub debug: bool,
    /// Collect coverage (issue #77): the command is [`super::coverage::run_spec`]'s, which
    /// builds on this one.
    #[serde(default)]
    pub coverage: bool,
    /// Built assembly of a legacy .NET Framework project ([`netfx_assembly`], set by the
    /// caller): what `dotnet test` runs.
    #[serde(skip)]
    pub assembly: Option<PathBuf>,
}

fn env(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect()
}

/// Environment of every `dotnet` command: English messages, no logo, no terminal logger.
fn dotnet_env() -> BTreeMap<String, String> {
    env(&[
        ("DOTNET_CLI_UI_LANGUAGE", "en"),
        ("DOTNET_NOLOGO", "1"),
        ("DOTNET_CLI_TELEMETRY_OPTOUT", "1"),
        ("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1"),
        ("MSBUILDTERMINALLOGGER", "off"),
    ])
}

/// `-c <name>` of a configuration (`Debug|Any CPU` → `Debug`).
fn configuration_args(configuration: Option<&str>) -> Vec<String> {
    configuration
        .map(|c| c.split('|').next().unwrap_or(c).trim())
        .filter(|c| !c.is_empty())
        .map(|c| vec!["-c".to_owned(), c.to_owned()])
        .unwrap_or_default()
}

/// Escapes a value of a VSTest filter (`\(`, `\)`, `\|`, `\&`, `\=`, `\!`, `\~`, `\\`).
fn escape_filter(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        if matches!(c, '\\' | '(' | ')' | '&' | '|' | '=' | '!' | '~') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// VSTest filter of a selection: `FullyQualifiedName=<id>` per test (NUnit names a
/// parameterised test with its arguments: `~<id>` there, which may also run a test whose name
/// starts the same way).
pub fn vstest_filter(framework: TestFramework, tests: &[TestCase]) -> Option<String> {
    if tests.is_empty() {
        return None;
    }
    let operator = if framework == TestFramework::Nunit {
        "~"
    } else {
        "="
    };
    let filter = tests
        .iter()
        .map(|t| format!("FullyQualifiedName{operator}{}", escape_filter(&t.id)))
        .collect::<Vec<_>>()
        .join("|");
    (filter.len() <= MAX_FILTER).then_some(filter)
}

/// How a Microsoft.Testing.Platform project is started.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MtpLaunch {
    /// .NET 10 `dotnet test` in its testing platform mode (`global.json`): options as they are.
    DotnetTest,
    /// `dotnet test` of the VSTest mode, through `TestingPlatformDotnetTestSupport`: the
    /// application's options after `--`.
    DotnetTestBridge,
    /// `dotnet run --project …`: the application's options after `--`.
    DotnetRun,
}

pub fn mtp_launch(root: &Path, project_file: &Path) -> MtpLaunch {
    if detect::global_json_mtp(root) {
        return MtpLaunch::DotnetTest;
    }
    let text = std::fs::read_to_string(project_file).unwrap_or_default();
    let bridge = text
        .split("<TestingPlatformDotnetTestSupport>")
        .nth(1)
        .is_some_and(|rest| rest.trim_start().to_ascii_lowercase().starts_with("true"));
    if bridge {
        MtpLaunch::DotnetTestBridge
    } else {
        MtpLaunch::DotnetRun
    }
}

/// Options of the test application (Microsoft.Testing.Platform): TRX report and filter.
fn mtp_options(framework: TestFramework, tests: &[TestCase], results_dir: &Path) -> Vec<String> {
    let mut args = Vec::new();
    if framework == TestFramework::XunitV3 {
        args.extend([
            "--report-xunit-trx".into(),
            "--report-xunit-trx-filename".into(),
        ]);
    } else {
        args.extend(["--report-trx".into(), "--report-trx-filename".into()]);
    }
    args.extend([
        "results.trx".into(),
        "--results-directory".into(),
        results_dir.to_string_lossy().into_owned(),
    ]);
    if framework == TestFramework::XunitV3 {
        let total: usize = tests.iter().map(|t| t.id.len() + 16).sum();
        if total <= MAX_FILTER {
            for test in tests {
                args.extend(["--filter-method".into(), test.id.clone()]);
            }
        }
    } else if let Some(filter) = vstest_filter(framework, tests) {
        args.extend(["--filter".into(), filter]);
    }
    args
}

/// Program of a JavaScript runner: the package's own binary, in its folder or a parent one
/// up to the root (monorepo), else through the package manager.
fn js_program(
    root: &Path,
    dir: &Path,
    bin: &str,
    manager: PackageManager,
) -> (String, Vec<String>) {
    let name = if cfg!(windows) {
        format!("{bin}.cmd")
    } else {
        bin.to_owned()
    };
    let mut current = Some(dir);
    while let Some(folder) = current {
        let candidate = folder.join("node_modules").join(".bin").join(&name);
        if candidate.is_file() {
            return (candidate.to_string_lossy().into_owned(), Vec::new());
        }
        if folder == root {
            break;
        }
        current = folder.parent().filter(|p| p.starts_with(root));
    }
    match manager {
        PackageManager::Npm => ("npx".into(), vec!["--no-install".into(), bin.into()]),
        PackageManager::Pnpm => ("pnpm".into(), vec!["exec".into(), bin.into()]),
        PackageManager::Yarn => ("yarn".into(), vec![bin.into()]),
    }
}

/// Escapes a text for a JavaScript regular expression.
fn escape_regex(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if "\\^$.|?*+()[]{}/".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// `-t` pattern of Vitest and Jest (`--filter` of Angular's unit-test builder): the full
/// names, suites and title joined by a space (Jest, Vitest up to 4) or by ` > ` (Vitest 5).
pub fn name_pattern(tests: &[TestCase]) -> Option<String> {
    if tests.is_empty() {
        return None;
    }
    let names: Vec<String> = tests
        .iter()
        .map(|t| {
            let mut parts: Vec<&str> = t.suite.iter().skip(1).map(String::as_str).collect();
            parts.push(&t.name);
            parts
                .iter()
                .map(|part| escape_regex(part))
                .collect::<Vec<_>>()
                .join("(?: > | )")
        })
        .collect();
    let pattern = format!("^(?:{})$", names.join("|"));
    (pattern.len() <= MAX_FILTER).then_some(pattern)
}

/// Test files of a selection, relative to the package folder, each once, in order.
fn files_of(project: &TestProject, tests: &[TestCase]) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for test in tests {
        let inside = test
            .file
            .strip_prefix(&project.dir)
            .map(|f| f.trim_start_matches('/'))
            .filter(|_| !project.dir.is_empty())
            .unwrap_or(&test.file)
            .to_owned();
        if !inside.is_empty() && !files.contains(&inside) {
            files.push(inside);
        }
    }
    files
}

/// `ng test <project>` (`nx test <project>`): the program and its first arguments.
fn angular_program(
    root: &Path,
    cwd: &Path,
    target: &AngularTarget,
    manager: PackageManager,
) -> (String, Vec<String>) {
    let (program, mut args) = js_program(root, cwd, if target.nx { "nx" } else { "ng" }, manager);
    args.extend(["test".into(), target.project.clone()]);
    (program, args)
}

/// Test files of a selection as the builders' `--include` wants them: relative to the
/// project's source root.
fn angular_includes(
    project: &TestProject,
    target: &AngularTarget,
    tests: &[TestCase],
) -> Vec<String> {
    let prefix = format!("{}/", target.source_root.trim_matches('/'));
    files_of(project, tests)
        .into_iter()
        .map(|file| match file.strip_prefix(&prefix) {
            Some(inside) if prefix != "/" => inside.to_owned(),
            _ => file,
        })
        .collect()
}

/// A path as a JavaScript string literal (JSON quoting), `/` separators.
fn js_string(path: &Path) -> String {
    serde_json::to_string(&path.to_string_lossy().replace('\\', "/")).unwrap_or_default()
}

/// Runner config of a debugged `ng test` (Vitest under `@angular/build:unit-test`), given to
/// the builder with `--runner-config`: the test files one after the other in a single worker,
/// no test or hook timeout (a test paused at a breakpoint must not fail), on top of the
/// project's own config (`own`, absolute) when it has one. Vite bundles the file, the project's
/// config with it (its own imports resolved from its folder).
pub fn vitest_debug_config(own: Option<&Path>) -> String {
    let (import, base) = match own {
        Some(path) => (format!("import own from {};\n", js_string(path)), "own"),
        None => (String::new(), "{}"),
    };
    format!(
        "// Debug run of `ng test` by Baku: one worker, no timeouts, over the project's config.\n\
         {import}const base = {base};\n\
         export default async (env) => {{\n\
         \x20 const config = (typeof base === 'function' ? await base(env) : await base) ?? {{}};\n\
         \x20 return {{\n\
         \x20   ...config,\n\
         \x20   test: {{ ...config?.test, fileParallelism: false, testTimeout: 0, hookTimeout: 0 }},\n\
         \x20 }};\n\
         }};\n"
    )
}

/// Karma config of a debugged run (`--karma-config`, or `--runner-config` for the unit-test
/// builder's Karma runner): the project's own config (`own`, absolute) or the builder's
/// built-in one (its plugins loaded from the workspace `dir`; webpack's framework and plugin
/// for `@angular-devkit/build-angular` in its webpack mode), then no browser of Karma's own
/// (js-debug opens the page Karma serves) and no inactivity, ping or Jasmine timeout while a
/// spec is paused at a breakpoint.
pub fn karma_debug_config(dir: &Path, own: Option<&Path>, webpack: bool) -> String {
    let own = own.map_or_else(|| "null".to_owned(), js_string);
    let workspace = js_string(dir);
    let frameworks = if webpack {
        "['jasmine', '@angular-devkit/build-angular']"
    } else {
        "['jasmine']"
    };
    let plugin = if webpack {
        ", '@angular-devkit/build-angular/plugins/karma'"
    } else {
        ""
    };
    format!(
        "// Debug run of Karma by Baku: no browser of Karma's own (js-debug opens its page), no\n\
         // timeout while a spec is paused at a breakpoint.\n\
         const {{ createRequire }} = require('node:module');\n\
         const path = require('node:path');\n\
         const own = {own};\n\
         const load = createRequire(path.join({workspace}, 'package.json'));\n\
         module.exports = function (config) {{\n\
         \x20 if (own) {{\n\
         \x20   const base = require(own);\n\
         \x20   (typeof base === 'function' ? base : base.default)(config);\n\
         \x20 }} else {{\n\
         \x20   const plugins = [];\n\
         \x20   for (const name of ['karma-jasmine', 'karma-chrome-launcher', 'karma-jasmine-html-reporter', 'karma-coverage'{plugin}]) {{\n\
         \x20     try {{\n\
         \x20       plugins.push(load(name));\n\
         \x20     }} catch {{}}\n\
         \x20   }}\n\
         \x20   config.set({{\n\
         \x20     basePath: '',\n\
         \x20     frameworks: {frameworks},\n\
         \x20     plugins,\n\
         \x20     jasmineHtmlReporter: {{ suppressAll: true }},\n\
         \x20     reporters: ['progress', 'kjhtml'],\n\
         \x20   }});\n\
         \x20 }}\n\
         \x20 const day = 24 * 60 * 60 * 1000;\n\
         \x20 config.set({{\n\
         \x20   browsers: [],\n\
         \x20   browserNoActivityTimeout: day,\n\
         \x20   pingTimeout: day,\n\
         \x20   client: {{ jasmine: {{ timeoutInterval: day }} }},\n\
         \x20 }});\n\
         }};\n"
    )
}

/// What js-debug needs to open the page of a debugged Karma run: the workspace folder, and
/// where Karma serves the bundles from (`/base/`: the esbuild builders' output folder, whose
/// source maps name the sources relative to the workspace; `/_karma_webpack_/`: webpack's).
/// The page's address is printed by Karma when it starts (`server started at …`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugPage {
    pub web_root: String,
    pub path_mapping: BTreeMap<String, String>,
}

/// The page of a debugged Karma run (`None` for any other run).
pub fn debug_page(root: &Path, request: &RunRequest) -> Option<DebugPage> {
    let project = &request.project;
    if !request.debug || project.framework != TestFramework::Karma || project.angular.is_none() {
        return None;
    }
    let dir = task_dir(root, &project.dir);
    let folder = format!(
        "{}/",
        dir.to_string_lossy()
            .replace('\\', "/")
            .trim_end_matches('/')
    );
    let mut path_mapping = BTreeMap::new();
    path_mapping.insert("/base/".to_owned(), folder.clone());
    path_mapping.insert("/_karma_webpack_/".to_owned(), folder);
    Some(DebugPage {
        web_root: dir.to_string_lossy().into_owned(),
        path_mapping,
    })
}

/// `@angular-devkit/build-angular:karma` builds with webpack: its `builderMode` is `browser`
/// (the default up to Angular 21 at least), or `detect` with a build target that is not the
/// application builder.
fn devkit_uses_webpack(dir: &Path, target: &AngularTarget) -> bool {
    if target.builder != AngularBuilder::DevkitKarma {
        return false;
    }
    let Some(workspace) = std::fs::read_to_string(dir.join("angular.json"))
        .ok()
        .and_then(|t| {
            serde_json::from_str::<serde_json::Value>(&crate::dap::launch::strip_comments(&t)).ok()
        })
    else {
        return true;
    };
    let architect = &workspace["projects"][&target.project]["architect"];
    match architect["test"]["options"]["builderMode"].as_str() {
        Some("application") => false,
        Some("detect") => !architect["build"]["builder"]
            .as_str()
            .is_some_and(|b| b.ends_with(":application")),
        _ => true,
    }
}

/// Writes a debug runner config in the run's report folder; its path.
fn write_config(results_dir: &Path, name: &str, text: &str) -> Result<String, Error> {
    let file = results_dir.join(name);
    std::fs::write(&file, text).map_err(|e| Error::from(e).subject(file.to_string_lossy()))?;
    Ok(file.to_string_lossy().into_owned())
}

/// Command of a run. `dotnet`: the `dotnet` executable found by Baku (`dotnet-sdk-missing`
/// without one, for a .NET project); `results_dir`: where the report goes (created by the
/// caller).
pub fn run_spec(
    dotnet: Option<&Path>,
    root: &Path,
    request: &RunRequest,
    results_dir: &Path,
) -> Result<ProcessSpec, Error> {
    let project = &request.project;
    let cwd = task_dir(root, &project.dir);
    let tests = &request.tests;
    if project.framework.is_dotnet() {
        let dotnet = dotnet.ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let project_file = root.join(&project.path);
        let mut env = dotnet_env();
        let mut args: Vec<String> = Vec::new();
        let configuration = configuration_args(request.configuration.as_deref());
        let no_build = request.no_build.then(|| "--no-build".to_owned());
        if project.legacy {
            return netfx_run_spec(dotnet, root, request, results_dir);
        }
        if project.platform == TestPlatform::Mtp {
            if request.debug {
                env.insert("TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER".into(), "1".into());
            }
            let options = mtp_options(project.framework, tests, results_dir);
            let file = project_file.to_string_lossy().into_owned();
            match mtp_launch(root, &project_file) {
                MtpLaunch::DotnetTest => {
                    args.extend(["test".into(), "--project".into(), file]);
                    args.extend(configuration);
                    args.extend(no_build);
                    args.extend(options);
                }
                MtpLaunch::DotnetTestBridge => {
                    args.extend(["test".into(), file]);
                    args.extend(configuration);
                    args.extend(no_build);
                    args.push("--".into());
                    args.extend(options);
                }
                MtpLaunch::DotnetRun => {
                    args.extend(["run".into(), "--project".into(), file]);
                    args.extend(configuration);
                    args.extend(no_build);
                    if let Some(tfm) = &request.target_framework {
                        args.extend(["--framework".into(), tfm.clone()]);
                    }
                    args.push("--".into());
                    args.extend(options);
                }
            }
        } else {
            if request.debug {
                env.insert("VSTEST_HOST_DEBUG".into(), "1".into());
            }
            args.extend(["test".into(), project_file.to_string_lossy().into_owned()]);
            args.extend(configuration);
            args.extend(no_build);
            args.extend([
                "--nologo".into(),
                "--logger".into(),
                "trx".into(),
                "--results-directory".into(),
                results_dir.to_string_lossy().into_owned(),
            ]);
            if let Some(filter) = vstest_filter(project.framework, tests) {
                args.extend(["--filter".into(), filter]);
            }
        }
        return Ok(ProcessSpec {
            program: dotnet.to_string_lossy().into_owned(),
            args,
            cwd: cwd.to_string_lossy().into_owned(),
            env,
            profile: Some("dotnet-build".into()),
        });
    }
    let manager = project.manager.unwrap_or(PackageManager::Npm);
    let report = |name: &str| results_dir.join(name).to_string_lossy().into_owned();
    let mut env = env(&[("FORCE_COLOR", "1"), ("CI", "1")]);
    let (program, mut args) = match (project.framework, &project.angular) {
        (TestFramework::Vitest, Some(target)) => {
            let (program, mut args) = angular_program(root, &cwd, target, manager);
            args.extend(["--watch=false".into(), "--no-progress".into()]);
            // Angular 20's experimental builder has neither `--output-file` nor `--filter`
            // nor `--runner-config`: the whole project runs, its results in the output only.
            if target.major().is_none_or(|major| major >= 21) {
                args.extend([
                    "--reporters=default".into(),
                    "--reporters=json".into(),
                    format!("--output-file={}", report("vitest.json")),
                ]);
                for file in angular_includes(project, target, tests) {
                    args.extend(["--include".into(), file]);
                }
                if let Some(pattern) = name_pattern(tests) {
                    args.extend(["--filter".into(), pattern]);
                }
                if request.debug {
                    let own = target.config.as_ref().map(|c| cwd.join(c));
                    let config = write_config(
                        results_dir,
                        "baku-vitest.config.mjs",
                        &vitest_debug_config(own.as_deref()),
                    )?;
                    args.push(format!("--runner-config={config}"));
                }
            }
            (program, args)
        }
        (TestFramework::Karma, Some(target)) => {
            let (program, mut args) = angular_program(root, &cwd, target, manager);
            args.extend(["--watch=false".into(), "--no-progress".into()]);
            for file in angular_includes(project, target, tests) {
                args.extend(["--include".into(), file]);
            }
            if request.debug {
                let own = target.config.as_ref().map(|c| cwd.join(c));
                let text =
                    karma_debug_config(&cwd, own.as_deref(), devkit_uses_webpack(&cwd, target));
                let config = write_config(results_dir, "baku-karma.conf.cjs", &text)?;
                if target.builder == AngularBuilder::UnitTest {
                    // Its browsers come from the config (`--browsers` takes names only).
                    args.push(format!("--runner-config={config}"));
                } else {
                    args.extend(["--no-browsers".into(), format!("--karma-config={config}")]);
                }
            }
            (program, args)
        }
        (TestFramework::Vitest, None) => {
            let (program, mut args) = js_program(root, &cwd, "vitest", manager);
            args.push("run".into());
            args.extend(files_of(project, tests));
            if let Some(pattern) = name_pattern(tests) {
                args.extend(["-t".into(), pattern]);
            }
            args.extend([
                "--reporter=default".into(),
                "--reporter=json".into(),
                format!("--outputFile.json={}", report("vitest.json")),
            ]);
            if request.debug {
                // 0: no timeout at all (Vitest's own meaning).
                args.extend([
                    "--no-file-parallelism".into(),
                    "--testTimeout=0".into(),
                    "--hookTimeout=0".into(),
                ]);
            }
            (program, args)
        }
        (TestFramework::Jest, _) => {
            let (program, mut args) = js_program(root, &cwd, "jest", manager);
            args.extend([
                "--ci".into(),
                "--json".into(),
                format!("--outputFile={}", report("jest.json")),
                "--testLocationInResults".into(),
            ]);
            if request.debug {
                // Jest has no "no timeout": a day (`setTimeout` stops at 2^31 - 1 ms).
                args.extend(["--runInBand".into(), "--testTimeout=86400000".into()]);
            }
            if let Some(pattern) = name_pattern(tests) {
                args.extend(["-t".into(), pattern]);
            }
            args.extend(
                files_of(project, tests)
                    .into_iter()
                    .map(|f| escape_regex(&f)),
            );
            (program, args)
        }
        (TestFramework::Playwright, _) => {
            let (program, mut args) = js_program(root, &cwd, "playwright", manager);
            args.push("test".into());
            args.extend(tests.iter().map(|t| {
                let file = files_of(project, std::slice::from_ref(t))
                    .pop()
                    .unwrap_or_default();
                if t.line > 0 {
                    format!("{file}:{}", t.line)
                } else {
                    file
                }
            }));
            args.push("--reporter=list,json".into());
            env.insert(
                "PLAYWRIGHT_JSON_OUTPUT_NAME".into(),
                report("playwright.json"),
            );
            env.insert("PLAYWRIGHT_FORCE_TTY".into(), "0".into());
            (program, args)
        }
        (TestFramework::Karma, None) => {
            let (program, mut args) = js_program(root, &cwd, "ng", manager);
            args.extend([
                "test".into(),
                "--watch=false".into(),
                "--no-progress".into(),
            ]);
            for file in files_of(project, tests) {
                args.extend(["--include".into(), file]);
            }
            (program, args)
        }
        _ => return Err(Error::new(ErrorCode::Internal).detail("not a JavaScript runner")),
    };
    args.retain(|a| !a.is_empty());
    Ok(ProcessSpec {
        program,
        args,
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        profile: Some("npm".into()),
    })
}

/* ── Legacy .NET Framework projects ───────────────────────────────────── */

/// `dotnet test <assembly>` of a legacy .NET Framework test project: `dotnet test` cannot run
/// the project itself (no `VSTest` target without `Microsoft.NET.Test.Sdk`), but VSTest runs a
/// built assembly with the .NET Framework test host of Microsoft's SDK (`TestHostNetFramework`,
/// Windows only), with the adapters next to it or in the solution's `packages` folder.
fn netfx_run_spec(
    dotnet: &Path,
    root: &Path,
    request: &RunRequest,
    results_dir: &Path,
) -> Result<ProcessSpec, Error> {
    let project = &request.project;
    let refuse = |detail: &str| {
        Error::new(ErrorCode::TestsNetfx)
            .subject(project.name.clone())
            .detail(detail)
    };
    if request.debug {
        return Err(refuse("debug"));
    }
    if !cfg!(windows) {
        return Err(refuse("windows"));
    }
    let assembly = request
        .assembly
        .as_ref()
        .ok_or_else(|| refuse("not-built"))?;
    let adapters = netfx_adapters(&root.join(&project.path));
    Ok(ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args: netfx_args(
            assembly,
            &adapters,
            project.framework,
            &request.tests,
            results_dir,
        ),
        cwd: task_dir(root, &project.dir).to_string_lossy().into_owned(),
        env: dotnet_env(),
        profile: Some("dotnet-build".into()),
    })
}

/// Arguments of [`netfx_run_spec`] (pure).
fn netfx_args(
    assembly: &Path,
    adapters: &[PathBuf],
    framework: TestFramework,
    tests: &[TestCase],
    results_dir: &Path,
) -> Vec<String> {
    let mut args = vec![
        "test".to_owned(),
        assembly.to_string_lossy().into_owned(),
        "--logger".into(),
        "trx".into(),
        "--results-directory".into(),
        results_dir.to_string_lossy().into_owned(),
    ];
    if let Some(filter) = vstest_filter(framework, tests) {
        args.extend(["--filter".into(), filter]);
    }
    for adapter in adapters {
        args.extend([
            "--test-adapter-path".into(),
            adapter.to_string_lossy().into_owned(),
        ]);
    }
    args
}

/// Folders of the test adapters a legacy project's `packages.config` brings
/// (`NUnit3TestAdapter`, `xunit.runner.visualstudio`, `MSTest.TestAdapter`), in the solution's
/// `packages` folder: the one for the .NET Framework when a package has several.
pub fn netfx_adapters(project_file: &Path) -> Vec<PathBuf> {
    let Some(dir) = project_file.parent() else {
        return Vec::new();
    };
    let config = dir.join("packages.config");
    let Ok(text) = std::fs::read_to_string(&config) else {
        return Vec::new();
    };
    let Ok(document) = roxmltree::Document::parse(&text) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for package in document.descendants().filter(|n| n.has_tag_name("package")) {
        let (Some(id), Some(version)) = (package.attribute("id"), package.attribute("version"))
        else {
            continue;
        };
        let lower = id.to_ascii_lowercase();
        if !(lower.contains("testadapter") || lower == "xunit.runner.visualstudio") {
            continue;
        }
        // `$(SolutionDir)packages`: the nearest `packages/<id>.<version>` above the project.
        let Some(folder) = dir
            .ancestors()
            .map(|a| a.join("packages").join(format!("{id}.{version}")))
            .find(|f| f.is_dir())
        else {
            continue;
        };
        let mut dlls = Vec::new();
        adapter_dlls(&folder, 0, &mut dlls);
        // .NET Framework builds first (`net462`, `net45`, `net35`), then any.
        let netfx = |p: &Path| {
            p.components().any(|c| {
                let c = c.as_os_str().to_string_lossy().to_ascii_lowercase();
                c.starts_with("net") && c[3..].chars().next().is_some_and(|d| d.is_ascii_digit())
            })
        };
        let chosen = dlls
            .iter()
            .filter(|p| netfx(p.strip_prefix(&folder).unwrap_or(p)))
            .max()
            .or_else(|| dlls.iter().max());
        if let Some(parent) = chosen.and_then(|p| p.parent()) {
            if !found.iter().any(|f: &PathBuf| f == parent) {
                found.push(parent.to_owned());
            }
        }
    }
    found
}

/// `*TestAdapter.dll` files below a package folder (a few levels).
fn adapter_dlls(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if depth < 4 {
                adapter_dlls(&path, depth + 1, out);
            }
        } else if path
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase())
            .is_some_and(|n| n.ends_with("testadapter.dll"))
        {
            out.push(path);
        }
    }
}

/// The built assembly of a legacy test project for a configuration: in the folders its project
/// file names (`OutputPath` of that configuration, else `bin/<configuration>/`), or in the
/// compile check's outputs (`<cache>/<target>/bin/<project>/<configuration>/`, issue #37) when
/// the .NET SDK built it; the newest one.
pub fn netfx_assembly(
    root: &Path,
    project: &TestProject,
    configuration: Option<&str>,
    netfx_cache: Option<&Path>,
) -> Option<PathBuf> {
    let file = root.join(&project.path);
    let dir = file.parent()?;
    let stem = file.file_stem()?.to_string_lossy().into_owned();
    let text = std::fs::read_to_string(&file).ok()?;
    let document = roxmltree::Document::parse(&text).ok()?;
    let configuration = configuration
        .map(|c| c.split('|').next().unwrap_or(c).trim())
        .filter(|c| !c.is_empty())
        .unwrap_or("Debug");
    let property = |name: &str| {
        document
            .descendants()
            .find(|n| n.has_tag_name(name))
            .and_then(|n| n.text())
            .map(|t| t.trim().to_owned())
            .filter(|t| !t.is_empty() && !t.contains("$("))
    };
    let name = property("AssemblyName").unwrap_or_else(|| stem.clone());
    let extension = match property("OutputType")
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "exe" | "winexe" => "exe",
        _ => "dll",
    };
    let assembly = format!("{name}.{extension}");
    let mut folders: Vec<PathBuf> = document
        .descendants()
        .filter(|n| n.has_tag_name("OutputPath"))
        .filter(|n| {
            // The OutputPath of this configuration (its group's condition names it).
            let condition = n
                .parent()
                .and_then(|g| g.attribute("Condition"))
                .or(n.attribute("Condition"))
                .unwrap_or_default()
                .to_ascii_lowercase();
            condition.contains(&format!("'{}|", configuration.to_ascii_lowercase()))
                || condition.contains(&format!("'{}'", configuration.to_ascii_lowercase()))
        })
        .filter_map(|n| n.text())
        .map(|t| {
            dir.join(
                t.trim()
                    .replace("$(Configuration)", configuration)
                    .replace('\\', "/"),
            )
        })
        .collect();
    folders.push(dir.join("bin").join(configuration));
    let mut candidates: Vec<PathBuf> = folders.iter().map(|f| f.join(&assembly)).collect();
    if let Some(Ok(targets)) = netfx_cache.map(std::fs::read_dir) {
        for target in targets.flatten() {
            candidates.push(
                target
                    .path()
                    .join("bin")
                    .join(&stem)
                    .join(configuration)
                    .join(&assembly),
            );
        }
    }
    candidates
        .into_iter()
        .filter_map(|p| Some((std::fs::metadata(&p).ok()?.modified().ok()?, p)))
        .max_by_key(|(time, _)| *time)
        .map(|(_, p)| p)
}

/// Command of `--list-tests` for a built .NET project (`--no-build`).
pub fn list_spec(
    dotnet: &Path,
    root: &Path,
    project: &TestProject,
    configuration: Option<&str>,
) -> ProcessSpec {
    let project_file = root.join(&project.path);
    let file = project_file.to_string_lossy().into_owned();
    let mut args: Vec<String> = Vec::new();
    let configuration = configuration_args(configuration);
    match (project.platform, mtp_launch(root, &project_file)) {
        (TestPlatform::Mtp, MtpLaunch::DotnetTest) => {
            args.extend(["test".into(), "--project".into(), file]);
            args.extend(configuration);
            args.extend(["--no-build".into(), "--list-tests".into()]);
        }
        (TestPlatform::Mtp, MtpLaunch::DotnetTestBridge) | (TestPlatform::Vstest, _) => {
            args.extend(["test".into(), file]);
            args.extend(configuration);
            args.extend(["--no-build".into(), "--list-tests".into()]);
        }
        (_, _) => {
            args.extend(["run".into(), "--project".into(), file]);
            args.extend(configuration);
            args.extend(["--no-build".into(), "--".into(), "--list-tests".into()]);
        }
    }
    ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args,
        cwd: task_dir(root, &project.dir).to_string_lossy().into_owned(),
        env: dotnet_env(),
        profile: None,
    }
}

/// Fresh folder for the report of a run, under the system's temporary folder.
pub fn results_dir() -> Result<PathBuf, Error> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let dir = std::env::temp_dir().join("baku-tests").join(format!(
        "{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| Error::from(e).subject(dir.to_string_lossy()))?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(framework: TestFramework, platform: TestPlatform) -> TestProject {
        TestProject {
            id: "p".into(),
            name: "P".into(),
            framework,
            platform,
            path: if framework.is_dotnet() {
                "tests/P/P.csproj".into()
            } else {
                "web/package.json".into()
            },
            dir: if framework.is_dotnet() {
                "tests/P".into()
            } else {
                "web".into()
            },
            manager: Some(PackageManager::Npm),
            angular: None,
            coverage: None,
            legacy: false,
            tests: Vec::new(),
        }
    }

    fn test(id: &str, name: &str, suite: &[&str], file: &str, line: u32) -> TestCase {
        TestCase {
            id: id.into(),
            name: name.into(),
            suite: suite.iter().map(|s| (*s).to_owned()).collect(),
            file: file.into(),
            line,
            skip: false,
        }
    }

    fn request(project: TestProject, tests: Vec<TestCase>) -> RunRequest {
        RunRequest {
            project,
            tests,
            configuration: Some("Debug|Any CPU".into()),
            target_framework: None,
            no_build: true,
            debug: false,
            coverage: false,
            assembly: None,
        }
    }

    #[test]
    fn legacy_projects_run_their_built_assembly() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let write = |path: &str, text: &str| {
            let full = root.join(path);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(full, text).unwrap();
        };
        write(
            "Shop.Tests/Shop.Tests.csproj",
            r#"<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup><AssemblyName>Shop.UnitTests</AssemblyName><OutputType>Library</OutputType></PropertyGroup>
  <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' "><OutputPath>bin\Debug\</OutputPath></PropertyGroup>
  <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Release|AnyCPU' "><OutputPath>..\out\Release\</OutputPath></PropertyGroup>
</Project>"#,
        );
        write(
            "Shop.Tests/packages.config",
            r#"<packages><package id="NUnit" version="3.13.3" /><package id="NUnit3TestAdapter" version="4.5.0" /></packages>"#,
        );
        write(
            "packages/NUnit3TestAdapter.4.5.0/build/net462/NUnit3.TestAdapter.dll",
            "",
        );
        write(
            "packages/NUnit3TestAdapter.4.5.0/build/netcoreapp3.1/NUnit3.TestAdapter.dll",
            "",
        );
        let mut project = project(TestFramework::Nunit, TestPlatform::Vstest);
        project.path = "Shop.Tests/Shop.Tests.csproj".into();
        project.dir = "Shop.Tests".into();
        project.name = "Shop.Tests".into();
        project.legacy = true;

        // Not built yet; then built by Visual Studio's MSBuild (the project's OutputPath).
        assert_eq!(
            netfx_assembly(root, &project, Some("Release|Any CPU"), None),
            None
        );
        write("out/Release/Shop.UnitTests.dll", "");
        assert_eq!(
            netfx_assembly(root, &project, Some("Release|Any CPU"), None),
            Some(root.join("Shop.Tests/../out/Release/Shop.UnitTests.dll"))
        );
        // Built by the compile check: its output in the cache.
        let cache = root.join("cache");
        write(
            "cache/Shop-0123/bin/Shop.Tests/Debug/Shop.UnitTests.dll",
            "",
        );
        assert_eq!(
            netfx_assembly(root, &project, None, Some(&cache)),
            Some(cache.join("Shop-0123/bin/Shop.Tests/Debug/Shop.UnitTests.dll"))
        );

        // The adapter of packages.config, for the .NET Framework.
        let adapters = netfx_adapters(&root.join(&project.path));
        assert_eq!(
            adapters,
            [root.join("packages/NUnit3TestAdapter.4.5.0/build/net462")]
        );
        let tests = vec![test("Shop.Tests.CartTests.Adds", "Adds", &[], "", 0)];
        assert_eq!(
            netfx_args(
                Path::new("/out/Shop.UnitTests.dll"),
                &adapters,
                TestFramework::Nunit,
                &tests,
                Path::new("/r"),
            ),
            [
                "test".to_owned(),
                "/out/Shop.UnitTests.dll".into(),
                "--logger".into(),
                "trx".into(),
                "--results-directory".into(),
                "/r".into(),
                "--filter".into(),
                "FullyQualifiedName~Shop.Tests.CartTests.Adds".into(),
                "--test-adapter-path".into(),
                adapters[0].to_string_lossy().into_owned(),
            ]
        );

        // Under the debugger, or (outside Windows) at all: refused with the reason.
        let mut debug = request(project.clone(), Vec::new());
        debug.debug = true;
        debug.assembly = Some(root.join("out/Release/Shop.UnitTests.dll"));
        let refused =
            run_spec(Some(Path::new("dotnet")), root, &debug, Path::new("/r")).unwrap_err();
        assert_eq!(refused.code, ErrorCode::TestsNetfx);
        assert_eq!(refused.detail.as_deref(), Some("debug"));
        let mut run = request(project, Vec::new());
        run.assembly = debug.assembly.clone();
        let spec = run_spec(Some(Path::new("dotnet")), root, &run, Path::new("/r"));
        if cfg!(windows) {
            assert_eq!(
                spec.unwrap().args[1],
                run.assembly.unwrap().to_string_lossy()
            );
        } else {
            assert_eq!(spec.unwrap_err().detail.as_deref(), Some("windows"));
        }
    }

    #[test]
    fn vstest_run_with_a_filter_and_the_host_waiting_for_a_debugger() {
        let dir = tempfile::tempdir().unwrap();
        let mut run = request(
            project(TestFramework::Xunit, TestPlatform::Vstest),
            vec![test("Ns.C.M", "M", &["Ns", "C"], "", 0)],
        );
        run.debug = true;
        let spec = run_spec(Some(Path::new("dotnet")), dir.path(), &run, Path::new("/r")).unwrap();
        let project_file = dir.path().join("tests/P/P.csproj");
        assert_eq!(
            spec.args,
            [
                "test",
                &project_file.to_string_lossy(),
                "-c",
                "Debug",
                "--no-build",
                "--nologo",
                "--logger",
                "trx",
                "--results-directory",
                "/r",
                "--filter",
                "FullyQualifiedName=Ns.C.M",
            ]
        );
        assert_eq!(spec.env["VSTEST_HOST_DEBUG"], "1");
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert!(spec.cwd.ends_with("P"));
        // No SDK: said before starting anything.
        let missing = run_spec(None, dir.path(), &run, Path::new("/r")).unwrap_err();
        assert_eq!(missing.code, ErrorCode::DotnetSdkMissing);
    }

    #[test]
    fn filters_are_escaped_and_nunit_matches_its_cases() {
        let tests = [
            test("Ns.C+Inner.M", "M", &[], "", 0),
            test("Ns.C.N", "N", &[], "", 0),
        ];
        assert_eq!(
            vstest_filter(TestFramework::Mstest, &tests).as_deref(),
            Some("FullyQualifiedName=Ns.C+Inner.M|FullyQualifiedName=Ns.C.N")
        );
        assert_eq!(
            vstest_filter(TestFramework::Nunit, &tests[1..]).as_deref(),
            Some("FullyQualifiedName~Ns.C.N")
        );
        assert_eq!(escape_filter("a(b)|c"), r"a\(b\)\|c");
        assert_eq!(vstest_filter(TestFramework::Xunit, &[]), None);
    }

    #[test]
    fn testing_platform_runs_through_dotnet_run_with_its_trx_report() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("tests/P")).unwrap();
        std::fs::write(dir.path().join("tests/P/P.csproj"), "<Project />").unwrap();
        let mut run = request(
            project(TestFramework::XunitV3, TestPlatform::Mtp),
            vec![test("Ns.C.M", "M", &[], "", 0)],
        );
        run.debug = true;
        let spec = run_spec(Some(Path::new("dotnet")), dir.path(), &run, Path::new("/r")).unwrap();
        let tail: Vec<&str> = spec.args.iter().map(String::as_str).skip(3).collect();
        assert_eq!(
            tail,
            [
                "-c",
                "Debug",
                "--no-build",
                "--",
                "--report-xunit-trx",
                "--report-xunit-trx-filename",
                "results.trx",
                "--results-directory",
                "/r",
                "--filter-method",
                "Ns.C.M",
            ]
        );
        assert_eq!(spec.args[0], "run");
        assert_eq!(spec.env["TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER"], "1");
        // MSTest on the platform: `--report-trx` and a VSTest-style filter, through `dotnet
        // test` when the project opts into it.
        std::fs::write(
            dir.path().join("tests/P/P.csproj"),
            "<Project><PropertyGroup><TestingPlatformDotnetTestSupport>true</TestingPlatformDotnetTestSupport></PropertyGroup></Project>",
        )
        .unwrap();
        run.project.framework = TestFramework::Mstest;
        let spec = run_spec(Some(Path::new("dotnet")), dir.path(), &run, Path::new("/r")).unwrap();
        assert_eq!(spec.args[0], "test");
        assert!(spec.args.contains(&"--report-trx".to_owned()));
        assert!(spec
            .args
            .ends_with(&["--filter".into(), "FullyQualifiedName=Ns.C.M".into()]));
    }

    #[test]
    fn vitest_and_jest_runs_with_name_patterns() {
        let dir = tempfile::tempdir().unwrap();
        let selected = vec![test(
            "web/src/a.test.ts::math > adds (x)",
            "adds (x)",
            &["src/a.test.ts", "math"],
            "web/src/a.test.ts",
            4,
        )];
        let spec = run_spec(
            None,
            dir.path(),
            &request(
                project(TestFramework::Vitest, TestPlatform::Node),
                selected.clone(),
            ),
            Path::new("/r"),
        )
        .unwrap();
        assert_eq!(spec.program, "npx");
        assert_eq!(
            spec.args,
            [
                "--no-install",
                "vitest",
                "run",
                "src/a.test.ts",
                "-t",
                r"^(?:math(?: > | )adds \(x\))$",
                "--reporter=default",
                "--reporter=json",
                &format!(
                    "--outputFile.json={}",
                    Path::new("/r").join("vitest.json").display()
                ),
            ]
        );
        assert_eq!(spec.profile.as_deref(), Some("npm"));
        // The package's own binary when installed.
        std::fs::create_dir_all(dir.path().join("node_modules/.bin")).unwrap();
        let bin = if cfg!(windows) { "jest.cmd" } else { "jest" };
        std::fs::write(dir.path().join("node_modules/.bin").join(bin), "").unwrap();
        let spec = run_spec(
            None,
            dir.path(),
            &request(project(TestFramework::Jest, TestPlatform::Node), selected),
            Path::new("/r"),
        )
        .unwrap();
        assert!(spec.program.ends_with(bin));
        assert!(spec.args.contains(&"--testLocationInResults".to_owned()));
        assert_eq!(spec.args.last().unwrap(), r"src\/a\.test\.ts");
        assert!(!spec.args.contains(&"--runInBand".to_owned()));
    }

    #[test]
    fn debugged_js_runs_use_one_worker_and_no_timeouts() {
        let dir = tempfile::tempdir().unwrap();
        let mut run = request(
            project(TestFramework::Vitest, TestPlatform::Node),
            Vec::new(),
        );
        run.debug = true;
        let spec = run_spec(None, dir.path(), &run, Path::new("/r")).unwrap();
        assert!(spec.args.ends_with(&[
            "--no-file-parallelism".into(),
            "--testTimeout=0".into(),
            "--hookTimeout=0".into(),
        ]));
        run.project = project(TestFramework::Jest, TestPlatform::Node);
        let spec = run_spec(None, dir.path(), &run, Path::new("/r")).unwrap();
        assert!(spec.args.contains(&"--runInBand".to_owned()));
        assert!(spec.args.contains(&"--testTimeout=86400000".to_owned()));
        // No debugger environment for the JavaScript runners: js-debug attaches by itself.
        assert!(!spec.env.contains_key("VSTEST_HOST_DEBUG"));
    }

    #[test]
    fn playwright_and_karma_runs() {
        let dir = tempfile::tempdir().unwrap();
        let selected = vec![test(
            "web/e2e/a.spec.ts::pays",
            "pays",
            &["e2e/a.spec.ts"],
            "web/e2e/a.spec.ts",
            12,
        )];
        let spec = run_spec(
            None,
            dir.path(),
            &request(
                project(TestFramework::Playwright, TestPlatform::Node),
                selected.clone(),
            ),
            Path::new("/r"),
        )
        .unwrap();
        assert_eq!(
            spec.args,
            [
                "--no-install",
                "playwright",
                "test",
                "e2e/a.spec.ts:12",
                "--reporter=list,json"
            ]
        );
        assert!(spec.env["PLAYWRIGHT_JSON_OUTPUT_NAME"].ends_with("playwright.json"));
        let spec = run_spec(
            None,
            dir.path(),
            &request(
                project(TestFramework::Karma, TestPlatform::Node),
                Vec::new(),
            ),
            Path::new("/r"),
        )
        .unwrap();
        assert_eq!(
            spec.args,
            [
                "--no-install",
                "ng",
                "test",
                "--watch=false",
                "--no-progress"
            ]
        );
    }

    #[test]
    fn listings_per_platform() {
        let dir = tempfile::tempdir().unwrap();
        let vstest = list_spec(
            Path::new("dotnet"),
            dir.path(),
            &project(TestFramework::Nunit, TestPlatform::Vstest),
            Some("Release"),
        );
        assert_eq!(vstest.args[0], "test");
        assert!(vstest
            .args
            .ends_with(&["--no-build".into(), "--list-tests".into()]));
        let mtp = list_spec(
            Path::new("dotnet"),
            dir.path(),
            &project(TestFramework::XunitV3, TestPlatform::Mtp),
            None,
        );
        assert_eq!(mtp.args[0], "run");
        assert!(mtp.args.ends_with(&["--".into(), "--list-tests".into()]));
    }

    fn angular(framework: TestFramework, builder: AngularBuilder, version: &str) -> TestProject {
        TestProject {
            angular: Some(AngularTarget {
                project: "shop".into(),
                builder,
                source_root: "src".into(),
                version: Some(version.into()),
                config: None,
                nx: false,
            }),
            ..project(framework, TestPlatform::Node)
        }
    }

    #[test]
    fn vitest_under_the_unit_test_builder_runs_through_ng_test() {
        let dir = tempfile::tempdir().unwrap();
        let results = tempfile::tempdir().unwrap();
        let selected = vec![test(
            "web/src/app/a.spec.ts::math > adds",
            "adds",
            &["src/app/a.spec.ts", "math"],
            "web/src/app/a.spec.ts",
            3,
        )];
        let project = angular(TestFramework::Vitest, AngularBuilder::UnitTest, "21.0.1");
        let mut run = request(project, selected);
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        assert_eq!(
            spec.args,
            [
                "--no-install",
                "ng",
                "test",
                "shop",
                "--watch=false",
                "--no-progress",
                "--reporters=default",
                "--reporters=json",
                &format!(
                    "--output-file={}",
                    results.path().join("vitest.json").display()
                ),
                "--include",
                "app/a.spec.ts",
                "--filter",
                "^(?:math(?: > | )adds)$",
            ]
        );
        // Debugged: a runner config of Baku's, written in the report folder.
        run.debug = true;
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        let config = results.path().join("baku-vitest.config.mjs");
        assert_eq!(
            spec.args.last().unwrap(),
            &format!("--runner-config={}", config.display())
        );
        let text = std::fs::read_to_string(&config).unwrap();
        assert!(text.contains("fileParallelism: false, testTimeout: 0, hookTimeout: 0"));
        assert!(!text.contains("import"));
        // On top of the project's own config.
        let own = vitest_debug_config(Some(Path::new("/w/vitest-base.config.ts")));
        assert!(own.starts_with("// "));
        assert!(own.contains("import own from \"/w/vitest-base.config.ts\";\nconst base = own;"));
        // Angular 20's experimental builder: no JSON report, no selection.
        run.project = angular(TestFramework::Vitest, AngularBuilder::UnitTest, "20.3.1");
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        assert!(spec
            .args
            .ends_with(&["--watch=false".into(), "--no-progress".into()]));
        // Nx: `nx test <project>`.
        let mut nx = angular(TestFramework::Vitest, AngularBuilder::UnitTest, "21.0.0");
        nx.angular.as_mut().unwrap().nx = true;
        let spec = run_spec(None, dir.path(), &request(nx, Vec::new()), results.path()).unwrap();
        assert_eq!(spec.args[..4], ["--no-install", "nx", "test", "shop"]);
        // No page to open for anything but Karma.
        assert_eq!(debug_page(dir.path(), &run), None);
    }

    #[test]
    fn debugged_karma_runs_without_a_browser_and_without_timeouts() {
        let dir = tempfile::tempdir().unwrap();
        let results = tempfile::tempdir().unwrap();
        let mut run = request(
            angular(TestFramework::Karma, AngularBuilder::Karma, "20.3.0"),
            Vec::new(),
        );
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        assert_eq!(
            spec.args,
            [
                "--no-install",
                "ng",
                "test",
                "shop",
                "--watch=false",
                "--no-progress"
            ]
        );
        assert_eq!(debug_page(dir.path(), &run), None);
        run.debug = true;
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        let config = results.path().join("baku-karma.conf.cjs");
        assert!(spec.args.ends_with(&[
            "--no-browsers".into(),
            format!("--karma-config={}", config.display())
        ]));
        let text = std::fs::read_to_string(&config).unwrap();
        assert!(text.contains("browsers: [],"));
        assert!(text.contains("browserNoActivityTimeout: day,"));
        assert!(text.contains("frameworks: ['jasmine'],"));
        assert!(text.contains("const own = null;"));
        // The page: Karma's served folders mapped to the workspace folder.
        let page = debug_page(dir.path(), &run).unwrap();
        let web = dir.path().join("web");
        assert_eq!(page.web_root, web.to_string_lossy());
        let folder = format!("{}/", web.to_string_lossy().replace('\\', "/"));
        assert_eq!(page.path_mapping["/base/"], folder);
        assert_eq!(page.path_mapping["/_karma_webpack_/"], folder);
        // The unit-test builder's Karma runner takes the config as its runner config.
        run.project = angular(TestFramework::Karma, AngularBuilder::UnitTest, "21.0.0");
        let spec = run_spec(None, dir.path(), &run, results.path()).unwrap();
        assert_eq!(
            spec.args.last().unwrap(),
            &format!("--runner-config={}", config.display())
        );
        assert!(!spec.args.contains(&"--no-browsers".to_owned()));
        // `@angular-devkit/build-angular` in its default webpack mode, with a project config.
        let own = karma_debug_config(Path::new("/w"), Some(Path::new("/w/karma.conf.js")), true);
        assert!(own.contains("const own = \"/w/karma.conf.js\";"));
        assert!(own.contains("'@angular-devkit/build-angular/plugins/karma'"));
    }
}
