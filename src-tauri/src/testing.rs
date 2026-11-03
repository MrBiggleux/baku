//! Unit tests (issue #45): discovery of the test projects and their tests, the command lines of
//! the runs (started by the UI as processes of `baku_core::process`, output in the Output panel
//! like a task), reports read after the run, `--list-tests` after a build. The logic is `baku_core::testing`'s.

use std::path::{Path, PathBuf};
use std::time::Duration;

use baku_core::process::ProcessSpec;
use baku_core::testing::{
    self, command, listing, report, DiscoverRequest, DiscoveryCache, TestCase, TestProject,
};
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::{Manager, State};

use crate::dotnet_host::DotnetHosts;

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
/// is read by `tests_results` once it has ended.
#[tauri::command]
pub async fn tests_command(
    app: tauri::AppHandle,
    root: String,
    request: command::RunRequest,
) -> Result<TestCommand, Error> {
    blocking(move || {
        let dotnet = dotnet(&app);
        let results_dir = command::results_dir()?;
        let root = Path::new(&root);
        let spec = command::run_spec(dotnet.as_deref(), root, &request, &results_dir)?;
        Ok(TestCommand {
            spec,
            results_dir: results_dir.to_string_lossy().into_owned(),
            page: command::debug_page(root, &request),
        })
    })
    .await
}

/// Results of an ended run (`output`: its text, for Karma); the report folder is removed.
#[tauri::command]
pub async fn tests_results(
    root: String,
    project: TestProject,
    results_dir: String,
    output: Option<String>,
) -> Result<report::TestRunReport, Error> {
    blocking(move || {
        let dir = PathBuf::from(&results_dir);
        // Only a folder made by `tests_run` is read and removed.
        let ours = dir.starts_with(std::env::temp_dir().join("baku-tests"));
        if !ours {
            return Err(Error::new(ErrorCode::OutsideWorkspace).subject(results_dir));
        }
        let found = report::read(Path::new(&root), &project, &dir, output.as_deref());
        let _ = std::fs::remove_dir_all(&dir);
        Ok(found)
    })
    .await
}
