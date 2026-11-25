//! Unit tests (issue #45): discovery of the test projects and their tests, the command lines of
//! the runs (started by the UI as processes of `baku_core::process`, output in the Output panel
//! like a task), reports read after the run, `--list-tests` after a build. The logic is `baku_core::testing`'s.
//!
//! Coverage (issue #77, ADR 0014): a run with coverage takes the project's collector
//! (`testing::coverage`); coverlet.console, the fallback, is downloaded on first use like a
//! language server (progress on `baku://tests`); its reports are read with the test results,
//! and the lines changed on the branch come from `git::branch` (diff coverage).

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use baku_core::git::branch::{self, BranchChanges};
use baku_core::process::ProcessSpec;
use baku_core::testing::coverage::{self, CoverageCollector};
use baku_core::testing::{
    self, command, listing, report, DiscoverRequest, DiscoveryCache, TestCase, TestProject,
};
use baku_core::tools::InstallProgress;
use baku_core::{Error, ErrorCode};
use bestiaire_coverage::CoverageReport;
use serde::Serialize;
use tauri::{Emitter, Manager, State};

use crate::dotnet_host::DotnetHosts;
use crate::lsp::LanguageServers;

/// Events of the test runs: the download of coverlet.console.
pub const EVENT: &str = "baku://tests";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum TestsEvent {
    /// coverlet.console being downloaded for a tab (`progress`: `None` at the start).
    #[serde(rename_all = "camelCase")]
    Download {
        tab_id: String,
        tool: String,
        progress: Option<InstallProgress>,
    },
}

/// Longest `--list-tests` (it starts the test host once).
const LIST_TIMEOUT: Duration = Duration::from_secs(120);

/// Caches of the scanned sources and of the listings (Tauri state).
#[derive(Default)]
pub struct Tests {
    discovery: DiscoveryCache,
    listings: listing::ListingCache,
}

/// Command of a run, and the folder its report goes to.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestCommand {
    pub spec: ProcessSpec,
    pub results_dir: String,
    /// A debugged Karma run: the page js-debug opens once Karma prints its address.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<command::DebugPage>,
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

fn dotnet(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.state::<DotnetHosts>()
        .install()
        .filter(|i| !i.sdks.is_empty())
        .map(|i| i.executable.clone())
}

/// `coverlet.console.dll`, downloaded first if needed (ADR 0003: pinned, SHA-256 checked),
/// with its progress for the tab that asked.
fn coverlet_console(app: &tauri::AppHandle, tab_id: &str) -> Result<PathBuf, Error> {
    let lsp = app.state::<LanguageServers>();
    let spec = lsp.spec(coverage::COVERLET_CONSOLE)?;
    if let (Some(runtime), Some(install)) =
        (&spec.dotnet_runtime, app.state::<DotnetHosts>().install())
    {
        if !install.runs(runtime) {
            return Err(Error::new(ErrorCode::DotnetRuntimeMissing)
                .subject(runtime)
                .detail(install.runtimes().join(", ")));
        }
    }
    let store = lsp.store(app);
    if let Some(entry) = store.installed(&spec) {
        return Ok(entry);
    }
    let emit = |progress: Option<InstallProgress>| {
        let _ = app.emit(
            EVENT,
            TestsEvent::Download {
                tab_id: tab_id.to_owned(),
                tool: spec.display_name.clone(),
                progress,
            },
        );
    };
    emit(None);
    // At most one event every 150 ms, and the phase changes.
    let mut last: Option<(Instant, InstallProgress)> = None;
    store.ensure(
        &spec,
        &mut |progress| {
            let due = last
                .as_ref()
                .is_none_or(|(t, p)| t.elapsed().as_millis() >= 150 || p.phase != progress.phase);
            if due {
                emit(Some(progress.clone()));
                last = Some((Instant::now(), progress));
            }
        },
        &AtomicBool::new(false),
    )
}

/// Test projects of a root (the workspace or an attached folder) and their tests.
#[tauri::command]
pub async fn tests_discover(
    tests: State<'_, Tests>,
    root: String,
    request: DiscoverRequest,
) -> Result<Vec<TestProject>, Error> {
    let cache = tests.discovery.clone();
    blocking(move || testing::discover(Path::new(&root), &request, &cache)).await
}

/// Tests that `--list-tests` adds to the ones of the sources (`project.tests`) for a built .NET
/// project (the names are cached while its build output does not change); none when it was
/// never built.
#[tauri::command]
pub async fn tests_list(
    app: tauri::AppHandle,
    root: String,
    project: TestProject,
    configuration: Option<String>,
) -> Result<Vec<TestCase>, Error> {
    blocking(move || {
        let root = Path::new(&root);
        let file = root.join(&project.path);
        // `dotnet test --list-tests` needs an SDK-style project: the sources say it all here.
        if project.legacy {
            return Ok(Vec::new());
        }
        let Some(stamp) = listing::build_stamp(&file) else {
            return Ok(Vec::new());
        };
        let cache = &app.state::<Tests>().listings;
        if let Some(names) = cache.get(&file, stamp) {
            return Ok(listing::extra_tests(&project.tests, &names));
        }
        let dotnet = dotnet(&app).ok_or_else(|| Error::new(ErrorCode::DotnetSdkMissing))?;
        let spec = command::list_spec(&dotnet, root, &project, configuration.as_deref());
        let names = listing::parse_list_output(&listing::capture(&spec, LIST_TIMEOUT)?);
        let extra = listing::extra_tests(&project.tests, &names);
        cache.put(&file, stamp, names);
        Ok(extra)
    })
    .await
}

/// Command of a run (with a fresh report folder): the UI starts it as a process of its tab
/// (`process_start`, stopped with its tree like a task), or hands it to a debugger; the report
/// is read by `tests_results` once it has ended. With coverage, coverlet.console may be
/// downloaded first (progress for `tab_id`).
#[tauri::command]
pub async fn tests_command(
    app: tauri::AppHandle,
    root: String,
    mut request: command::RunRequest,
    tab_id: Option<String>,
) -> Result<TestCommand, Error> {
    blocking(move || {
        let dotnet = dotnet(&app);
        let root = Path::new(&root);
        // A legacy .NET Framework project runs from its assembly, built by Visual Studio's
        // MSBuild (its own bin folder) or by the compile check (Baku's cache).
        if request.project.legacy {
            let cache = crate::process::netfx_cache(&app).ok();
            request.assembly = command::netfx_assembly(
                root,
                &request.project,
                request.configuration.as_deref(),
                cache.as_deref(),
            );
        }
        let spec_of = |results_dir: &Path| {
            if !request.coverage {
                return command::run_spec(dotnet.as_deref(), root, &request, results_dir);
            }
            let tool = match coverage::collector_of(&request)? {
                CoverageCollector::CoverletConsole => Some(coverlet_console(
                    &app,
                    tab_id.as_deref().unwrap_or_default(),
                )?),
                _ => None,
            };
            coverage::run_spec(
                dotnet.as_deref(),
                root,
                &request,
                results_dir,
                tool.as_deref(),
            )
        };
        let results_dir = command::results_dir()?;
        let spec = spec_of(&results_dir).inspect_err(|_| {
            let _ = std::fs::remove_dir_all(&results_dir);
        })?;
        Ok(TestCommand {
            spec,
            results_dir: results_dir.to_string_lossy().into_owned(),
            page: command::debug_page(root, &request),
        })
    })
    .await
}

/// Results of a run, with its coverage when it was asked for.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRunResults {
    #[serde(flatten)]
    pub report: report::TestRunReport,
    /// Coverage reports of the run, merged (paths absolute, `/` separators).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coverage: Option<CoverageReport>,
    /// A coverage report that could not be read (the test results are still there).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coverage_error: Option<Error>,
}

/// Results of an ended run (`output`: its text, for Karma; `coverage`: read its coverage
/// reports too); the report folder is removed.
#[tauri::command]
pub async fn tests_results(
    root: String,
    project: TestProject,
    results_dir: String,
    output: Option<String>,
    coverage: Option<bool>,
) -> Result<TestRunResults, Error> {
    blocking(move || {
        let dir = PathBuf::from(&results_dir);
        // Only a folder made by `tests_run` is read and removed.
        let ours = dir.starts_with(std::env::temp_dir().join("baku-tests"));
        if !ours {
            return Err(Error::new(ErrorCode::OutsideWorkspace).subject(results_dir));
        }
        let root = Path::new(&root);
        let found = report::read(root, &project, &dir, output.as_deref());
        let (coverage, coverage_error) = if coverage.unwrap_or(false) {
            match coverage::read(root, &project, &dir) {
                Ok(report) => (report, None),
                Err(error) => (None, Some(error)),
            }
        } else {
            (None, None)
        };
        let _ = std::fs::remove_dir_all(&dir);
        Ok(TestRunResults {
            report: found,
            coverage,
            coverage_error,
        })
    })
    .await
}

/// Lines changed on the branch of a root's repository (diff coverage); `None` outside a
/// repository.
#[tauri::command]
pub async fn coverage_branch_changes(root: String) -> Result<Option<BranchChanges>, Error> {
    blocking(move || branch::branch_changes(Path::new(&root))).await
}
