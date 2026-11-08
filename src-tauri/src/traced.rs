//! Requests of applications traced by OpenTelemetry's automatic instrumentation (ADR 0012, the
//! profiler's "Requests" view for .NET Framework applications): the environment of a traced run
//! (the instrumentation downloaded on first use, Baku's loopback OTLP reception), then the
//! requests assembled from what the run exports (`baku_core::otel_requests`), read by `seq` as
//! the diagnostics host's requests are.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

use baku_core::logs_ingest::Ingest;
use baku_core::otel_requests::{instrumentation_env, Requests, TOOL};
use baku_core::{Error, ErrorCode};
use serde_json::{json, Value};
use tauri::Manager;

use crate::lsp::LanguageServers;

/// Requests kept per traced run (the oldest dropped beyond).
const MAX_REQUESTS: usize = 1000;

struct Traced {
    requests: Requests,
    kept: VecDeque<Value>,
}

/// The traced runs followed, by id (Tauri state).
#[derive(Default)]
pub struct TracedRuns {
    runs: Mutex<HashMap<String, Traced>>,
    next: Mutex<u64>,
}

fn internal(e: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(e)
}

/// The environment of a run traced as `service` (the instrumentation downloaded first, pinned
/// and checked: about 20 MB once).
#[tauri::command]
pub async fn traced_env(
    app: tauri::AppHandle,
    service: String,
) -> Result<HashMap<String, String>, Error> {
    tauri::async_runtime::spawn_blocking(move || {
        let lsp = app.state::<LanguageServers>();
        let spec = lsp.spec(TOOL)?;
        let entry = lsp
            .store(&app)
            .ensure(&spec, &mut |_| {}, &AtomicBool::new(false))?;
        let home = entry
            .parent()
            .ok_or_else(|| internal("no instrumentation folder"))?
            .to_path_buf();
        let port = app.state::<Ingest>().trace_port()?;
        let logs = app
            .path()
            .app_cache_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("baku"))
            .join("otel-logs");
        Ok(instrumentation_env(&home, port, &service, &logs)
            .into_iter()
            .collect())
    })
    .await
    .map_err(internal)?
}

/// Starts following the requests a traced run exports as `service`; answers `{ id }`.
#[tauri::command]
pub fn traced_start(state: tauri::State<'_, TracedRuns>, service: String) -> Value {
    let mut next = state.next.lock().unwrap_or_else(|e| e.into_inner());
    *next += 1;
    let id = format!("t{next}");
    state.runs.lock().unwrap_or_else(|e| e.into_inner()).insert(
        id.clone(),
        Traced {
            requests: Requests::new(&service),
            kept: VecDeque::new(),
        },
    );
    json!({ "id": id })
}

/// The requests finished since `since` (their `seq`), 200 at most.
#[tauri::command]
pub fn traced_read(
    state: tauri::State<'_, TracedRuns>,
    id: String,
    since: u64,
) -> Result<Value, Error> {
    let mut runs = state.runs.lock().unwrap_or_else(|e| e.into_inner());
    let run = runs
        .get_mut(&id)
        .ok_or_else(|| Error::new(ErrorCode::NotFound).subject(&id))?;
    run.kept.extend(run.requests.poll());
    while run.kept.len() > MAX_REQUESTS {
        run.kept.pop_front();
    }
    let requests: Vec<&Value> = run
        .kept
        .iter()
        .filter(|r| r["seq"].as_u64().unwrap_or(0) > since)
        .take(200)
        .collect();
    Ok(json!({ "requests": requests, "ended": false, "error": null }))
}

#[tauri::command]
pub fn traced_stop(state: tauri::State<'_, TracedRuns>, id: String) {
    state
        .runs
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
}
