//! Unit tests of a workspace (issue #45): the test projects and their tests, the command lines
//! that run them, and the reports they write.
//!
//! - **Discovery** ([`discover`]): .NET test projects are found from their project file (and
//!   the package references the workspace host evaluated): `IsTestProject`,
//!   `Microsoft.NET.Test.Sdk`, `xunit*`, `NUnit*`, `MSTest*`. JavaScript / TypeScript packages
//!   from the `package.json` files the Tasks panel lists (Vitest, Jest, Karma for Angular,
//!   Playwright Test) and their config files; an Angular workspace's test builders
//!   (`angular.json`, Nx `project.json`) decide for its projects. Their tests come from a light scan of the
//!   sources ([`scan`]: test attributes in C# and F#, `describe` / `it` / `test` in JS / TS),
//!   cached per file ([`DiscoveryCache`]); after a build, `--list-tests` adds what the sources
//!   do not show ([`listing`]).
//! - **Runs** ([`command`]): `dotnet test` with the TRX logger (VSTest), the test application
//!   with its TRX report (Microsoft.Testing.Platform), the JSON reporters of Vitest, Jest and
//!   Playwright, `ng test` for Karma and for Angular's `@angular/build:unit-test` builder
//!   (Vitest under the builder, issue #48). The process itself is [`crate::process`]'s.
//! - **Results** ([`report`]): TRX, Jest-style JSON (Vitest, Jest), Playwright JSON, and the
//!   output of Karma's progress reporter.
//! - **Coverage** ([`coverage`], issue #77): the project's own collector (or coverlet.console),
//!   its reports read with the kit's `bestiaire-coverage`.

pub mod command;
pub mod coverage;
pub mod detect;
pub mod listing;
pub mod report;
pub mod scan;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use crate::tasks::PackageManager;
use crate::Error;

/// Test framework of a project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TestFramework {
    Xunit,
    XunitV3,
    Nunit,
    Mstest,
    /// A .NET test project without a known framework (`IsTestProject` only).
    Dotnet,
    Vitest,
    Jest,
    Karma,
    Playwright,
}

impl TestFramework {
    pub fn is_dotnet(self) -> bool {
        matches!(
            self,
            Self::Xunit | Self::XunitV3 | Self::Nunit | Self::Mstest | Self::Dotnet
        )
    }
}

/// How a .NET project runs its tests; `node` for JavaScript.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TestPlatform {
    /// `dotnet test` and its test host (`Microsoft.NET.Test.Sdk`).
    Vstest,
    /// Microsoft.Testing.Platform: the test project is an application.
    Mtp,
    Node,
}

/// One test (a method, an `it` / `test`); parameterised cases are its results.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestCase {
    /// .NET: the fully qualified method name (`Ns.Class.Method`, `Ns.Outer+Inner.Method`), as
    /// TRX names it; JavaScript: `<file>::<suite> > … > <title>`.
    pub id: String,
    /// Method name or test title.
    pub name: String,
    /// Groups between the project and the test: `[namespace, class]` (.NET), or the file
    /// then the `describe` titles (JavaScript).
    pub suite: Vec<String>,
    /// Relative to the root, `/` separators; empty when unknown.
    #[serde(default)]
    pub file: String,
    /// 1-based; 0 when unknown.
    #[serde(default)]
    pub line: u32,
    /// Skipped in the source (`xit`, `it.skip`, `[Fact(Skip = …)]`, `[Ignore]`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub skip: bool,
}

/// A test project (.NET) or a package with a test runner (JavaScript).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestProject {
    /// `<framework>:<path>`, unique in a root.
    pub id: String,
    pub name: String,
    pub framework: TestFramework,
    pub platform: TestPlatform,
    /// Project file or `package.json`, relative to the root.
    pub path: String,
    /// Folder the runner starts in, relative to the root (`''`: the root).
    pub dir: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manager: Option<PackageManager>,
    /// The Angular project whose `test` target runs the tests (issue #48): the run goes
    /// through `ng test <project>` (or `nx test`), with the builder's own options.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angular: Option<AngularTarget>,
    /// The coverage collector Baku drives for this project (issue #77); `None`: no coverage
    /// (Karma, Playwright Test, Angular's builders).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coverage: Option<coverage::CoverageCollector>,
    /// A legacy .NET Framework project (not SDK-style): `dotnet test` runs its built assembly
    /// ([`command::netfx_assembly`]), not the project.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub legacy: bool,
    #[serde(default)]
    pub tests: Vec<TestCase>,
}

/// Test builder of an Angular project's `test` target.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AngularBuilder {
    /// `@angular/build:unit-test` (Angular 20 experimental, 21+): Vitest by default, or Karma
    /// (`runner: "karma"`).
    UnitTest,
    /// `@angular/build:karma` (esbuild, Angular 19+ default from 20).
    Karma,
    /// `@angular-devkit/build-angular:karma` (webpack, or esbuild with `builderMode`).
    DevkitKarma,
}

/// The Angular project (`angular.json`, or an Nx `project.json`) whose `test` target runs the
/// tests of a [`TestProject`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AngularTarget {
    /// Name of the Angular project (`ng test <project>`).
    pub project: String,
    pub builder: AngularBuilder,
    /// Its `sourceRoot`, relative to the package folder (the builders' `include` is relative to
    /// it; the tests are looked for under it); `''`: the package folder.
    #[serde(default)]
    pub source_root: String,
    /// Version of the builder's package (`@angular/build` or `@angular-devkit/build-angular`):
    /// the installed one, else the range of `package.json` (`^21.0.0` → `21.0.0`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// The runner's own configuration file (Vitest's `runnerConfig`, Karma's `karmaConfig`),
    /// relative to the package folder: a debug run builds its configuration on top of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config: Option<String>,
    /// Run by Nx (`nx test <project>`, a `project.json` target) rather than the Angular CLI.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub nx: bool,
}

impl AngularTarget {
    /// Major version of the builder (`None` when unknown).
    pub fn major(&self) -> Option<u32> {
        self.version.as_deref()?.split('.').next()?.parse().ok()
    }
}

/// A .NET project of the workspace, with what the workspace host knows of it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DotnetProjectHint {
    /// Relative to the root.
    pub path: String,
    /// Package references evaluated by MSBuild (central versions, `Directory.Build.props`).
    #[serde(default)]
    pub packages: Vec<String>,
}

/// What [`discover`] looks at in one root.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverRequest {
    #[serde(default)]
    pub dotnet: Vec<DotnetProjectHint>,
    /// Look for JavaScript test runners in the `package.json` files.
    #[serde(default)]
    pub js: bool,
}

/// What the scan found in one source file.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Scanned {
    pub tests: Vec<TestCase>,
    /// A Playwright Test file (it imports `@playwright/test`).
    pub playwright: bool,
}

impl Scanned {
    pub fn tests(tests: Vec<TestCase>) -> Self {
        Self {
            tests,
            playwright: false,
        }
    }
}

/// A scanned file, kept while it keeps its size and modification time.
type CachedFile = (SystemTime, u64, Arc<Scanned>);

/// Cache of the scanned sources, by absolute path: a refresh after a build or a change on disk
/// only reads the files that changed.
#[derive(Clone, Default)]
pub struct DiscoveryCache {
    files: Arc<Mutex<HashMap<PathBuf, CachedFile>>>,
}

/// Source files scanned in one project at most (a generated folder must not stall discovery).
const MAX_FILES: usize = 5_000;

impl DiscoveryCache {
    /// Tests of a source file (relative path `relative`, for the ids), from the cache when the
    /// file did not change.
    pub fn scan_file(
        &self,
        path: &Path,
        relative: &str,
        scan: fn(&str, &str) -> Scanned,
    ) -> Arc<Scanned> {
        let stamp = std::fs::metadata(path)
            .ok()
            .map(|m| (m.modified().unwrap_or(SystemTime::UNIX_EPOCH), m.len()));
        let mut files = self.files.lock().unwrap_or_else(|e| e.into_inner());
        if let (Some((modified, len)), Some((m, l, tests))) = (stamp, files.get(path)) {
            if *m == modified && *l == len {
                return tests.clone();
            }
        }
        drop(files);
        let tests = Arc::new(
            std::fs::read_to_string(path)
                .map(|text| scan(&text, relative))
                .unwrap_or_default(),
        );
        if let Some((modified, len)) = stamp {
            files = self.files.lock().unwrap_or_else(|e| e.into_inner());
            files.insert(path.to_owned(), (modified, len, tests.clone()));
        }
        tests
    }
}

/// Test projects of a root (the workspace root or an attached folder), with their tests from
/// the sources. Projects without a test are kept (a new test project shows up at once).
pub fn discover(
    root: &Path,
    request: &DiscoverRequest,
    cache: &DiscoveryCache,
) -> Result<Vec<TestProject>, Error> {
    let mut projects = Vec::new();
    for hint in &request.dotnet {
        if let Some(mut project) = detect::dotnet_project(root, hint) {
            project.tests = scan::dotnet_project_tests(root, &project, cache, MAX_FILES);
            projects.push(project);
        }
    }
    if request.js {
        let found = detect::js_projects(root)?;
        for mut project in found.clone() {
            // A package with a unit runner and Playwright Test: the files are shared out.
            let both = found
                .iter()
                .filter(|other| other.path == project.path)
                .count()
                > 1;
            project.tests = scan::js_project_tests(root, &project, both, cache, MAX_FILES);
            projects.push(project);
        }
    }
    Ok(projects)
}

/// Relative path of `path` under `root`, `/` separators (`None` outside it).
pub(crate) fn relative_to(root: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(root)
        .ok()
        .map(|r| r.to_string_lossy().replace('\\', "/"))
}
