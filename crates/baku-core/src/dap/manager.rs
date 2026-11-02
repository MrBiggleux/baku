//! The debug sessions of every main tab (ADR 0009: a tab owns its sessions, stopped with it).

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use super::session::{AdapterCommand, DebugSession};
use super::{DebugConfig, DebugSink, OutputSink};
use crate::{Error, ErrorCode};

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

type Sessions = Arc<Mutex<HashMap<String, Arc<DebugSession>>>>;

/// Running sessions by id; their events go to the two sinks.
pub struct DebugSessions {
    sessions: Sessions,
    debug: DebugSink,
    output: OutputSink,
}

impl DebugSessions {
    pub fn new(debug: DebugSink, output: OutputSink) -> Self {
        Self {
            sessions: Arc::default(),
            debug,
            output,
        }
    }

    fn sessions(&self) -> std::sync::MutexGuard<'_, HashMap<String, Arc<DebugSession>>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts a session for a tab (blocking: until the program runs); returns its id (`d<n>`),
    /// also the id of its program output (`ProcessEvent`s).
    pub fn start(
        &self,
        tab_id: &str,
        adapter: &AdapterCommand,
        config: &DebugConfig,
        dotnet: Option<&Path>,
    ) -> Result<String, Error> {
        let id = format!("d{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let sessions = self.sessions.clone();
        let forget = id.clone();
        let session = DebugSession::start(
            &id,
            tab_id,
            adapter,
            config,
            dotnet,
            self.debug.clone(),
            self.output.clone(),
            Box::new(move || {
                sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&forget);
            }),
        )?;
        self.sessions().insert(id.clone(), session.clone());
        // Ended already (a program that exits at once): nothing to keep.
        if session.is_ended() {
            self.sessions().remove(&id);
        }
        Ok(id)
    }

    /// A running session; `debug-failed` when it has ended.
    pub fn get(&self, id: &str) -> Result<Arc<DebugSession>, Error> {
        self.sessions().get(id).cloned().ok_or_else(|| {
            Error::new(ErrorCode::DebugFailed)
                .subject(id)
                .detail("session ended")
        })
    }

    /// Stops a session; nothing happens when it has ended.
    pub fn stop(&self, id: &str) {
        let session = self.sessions().get(id).cloned();
        if let Some(session) = session {
            session.stop();
        }
    }

    /// Stops the sessions of a closed tab.
    pub fn stop_tab(&self, tab_id: &str) {
        let sessions: Vec<_> = self
            .sessions()
            .values()
            .filter(|s| s.tab_id == tab_id)
            .cloned()
            .collect();
        for session in sessions {
            session.stop();
        }
    }

    /// Stops every session (Baku exits).
    pub fn stop_all(&self) {
        let sessions: Vec<_> = self.sessions().values().cloned().collect();
        for session in sessions {
            session.stop();
        }
    }

    /// Ids of the running sessions of a tab.
    pub fn of_tab(&self, tab_id: &str) -> Vec<String> {
        self.sessions()
            .values()
            .filter(|s| s.tab_id == tab_id)
            .map(|s| s.id.clone())
            .collect()
    }
}
