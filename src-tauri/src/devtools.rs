//! Developer toolbox (`src/components/devtools/`): the hashes of a file
//! (`baku_core::hashing`), read off the UI thread; a new request or `tools_hash_cancel` stops the
//! one running.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::sync::Mutex;

use baku_core::hashing::{self, FileHashes, HashAlgorithm};
use baku_core::{Error, ErrorCode};

/// The cancellation flag of the hash being computed.
static RUNNING: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

/// Hashes of a file (absolute path) with the algorithms asked.
#[tauri::command]
pub async fn tools_hash_file(
    path: String,
    algorithms: Vec<HashAlgorithm>,
) -> Result<FileHashes, Error> {
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(previous) = RUNNING
        .lock()
        .map_err(|_| Error::new(ErrorCode::Internal))?
        .replace(cancel.clone())
    {
        previous.store(true, Ordering::Relaxed);
    }
    let path = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || {
        hashing::hash_file(&path, &algorithms, Some(&cancel))
    })
    .await
    .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Stops the hash being computed (the toolbox closed, another file chosen).
#[tauri::command]
pub fn tools_hash_cancel() {
    if let Some(cancel) = RUNNING.lock().ok().and_then(|mut running| running.take()) {
        cancel.store(true, Ordering::Relaxed);
    }
}
