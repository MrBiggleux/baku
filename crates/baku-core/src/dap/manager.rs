//! The debug sessions of every main tab (ADR 0009: a tab owns its sessions, stopped with it).
//! A tab may run several at once (a compound session: an API, a dev server, a browser), and
//! js-debug's child sessions register themselves here, so that the UI reaches them by id.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use super::session::{AdapterCommand, DebugSession, Hooks, Registry};
use super::{DebugConfig, DebugSink, OutputSink, Runtime};
use crate::{Error, ErrorCode};

/// Running sessions by id; their events go to the two sinks.
pub struct DebugSessions {
    sessions: Registry,
    debug: DebugSink,
    output: OutputSink,
}

impl DebugSessions {
    pub fn new(debug: DebugSink, output: OutputSink) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            debug,
            output,
        }
    }

    fn sessions(&self) -> MutexGuard<'_, HashMap<String, Arc<DebugSession>>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Starts a session for a tab under the id the UI chose (blocking: until the program runs);
    /// returns that id, also the id of its program output (`ProcessEvent`s). `debug-failed`
    /// when a running session already has it.
    pub fn start(
        &self,
        tab_id: &str,
        id: &str,
        adapter: &AdapterCommand,
        config: &DebugConfig,
        runtime: &Runtime,
    ) -> Result<String, Error> {
        if id.is_empty() || self.sessions().contains_key(id) {
            return Err(Error::new(ErrorCode::DebugFailed)
                .subject(id)
                .detail("session id already used"));
        }
        let sessions = self.sessions.clone();
        let forget = id.to_owned();
        let session = DebugSession::start(
            id,
            tab_id,
            adapter,
            config,
            runtime,
            Hooks {
                debug: self.debug.clone(),
                output: self.output.clone(),
                registry: Some(self.sessions.clone()),
            },
            Box::new(move || {
                sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&forget);
            }),
        )?;
        self.sessions().insert(id.to_owned(), session.clone());
        // Ended already (a program that exits at once): nothing to keep.
        if session.is_ended() {
            self.sessions().remove(id);
        } else {
            session.run();
        }
        Ok(id.to_owned())
    }

    /// A running session (a child of js-debug too); `debug-failed` when it has ended.
    pub fn get(&self, id: &str) -> Result<Arc<DebugSession>, Error> {
        self.sessions().get(id).cloned().ok_or_else(|| {
            Error::new(ErrorCode::DebugFailed)
                .subject(id)
                .detail("session ended")
        })
    }

    /// Stops a session and its children; nothing happens when it has ended.
    pub fn stop(&self, id: &str) {
        let session = self.sessions().get(id).cloned();
        if let Some(session) = session {
            session.stop();
        }
    }

    /// Stops the sessions of a closed tab (the roots: their children go with them).
    pub fn stop_tab(&self, tab_id: &str) {
        let mut sessions: Vec<_> = self
            .sessions()
            .values()
            .filter(|s| s.tab_id == tab_id)
            .cloned()
            .collect();
        sessions.sort_by_key(|s| s.parent_id.is_some());
        for session in sessions {
            session.stop();
        }
    }

    /// Stops every session (Baku exits).
    pub fn stop_all(&self) {
        let mut sessions: Vec<_> = self.sessions().values().cloned().collect();
        sessions.sort_by_key(|s| s.parent_id.is_some());
        for session in sessions {
            session.stop();
        }
    }

    /// Ids of the running sessions of a tab (child sessions included).
    pub fn of_tab(&self, tab_id: &str) -> Vec<String> {
        self.sessions()
            .values()
            .filter(|s| s.tab_id == tab_id)
            .map(|s| s.id.clone())
            .collect()
    }
}
