//! Serial Monitor (ADR 0019, E-M2): the sessions of `baku_core::serial`, owned by main tabs and
//! closed with them and with Baku. What a port sends goes to the UI on `baku://serial`, already
//! coalesced (one event per frame at most), as base64 so the hex view sees every byte.

use baku_core::serial::{CloseReason, Serial, SerialEvent, SerialSettings, SessionInfo};
use baku_core::{Error, ErrorCode};
use base64::Engine;
use serde::Serialize;
use tauri::{Emitter, State};

/// Event channel of the serial sessions (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://serial";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Payload {
    /// Bytes read from the port, base64.
    Data { id: String, data: String },
    /// The session ended (closed, or the device was lost).
    Closed {
        id: String,
        reason: CloseReason,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}

impl From<SerialEvent> for Payload {
    fn from(event: SerialEvent) -> Self {
        match event {
            SerialEvent::Data { id, bytes } => Payload::Data {
                id,
                data: base64::engine::general_purpose::STANDARD.encode(bytes),
            },
            SerialEvent::Closed { id, reason, error } => Payload::Closed { id, reason, error },
        }
    }
}

fn internal(error: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::Internal).detail(error)
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// Open sessions of every tab (the UI reloaded: it finds its sessions again).
#[tauri::command]
pub async fn serial_sessions(serial: State<'_, Serial>) -> Result<Vec<SessionInfo>, Error> {
    Ok(serial.list())
}

/// Opens a port for a main tab.
#[tauri::command]
pub async fn serial_open(
    app: tauri::AppHandle,
    serial: State<'_, Serial>,
    tab_id: String,
    port: String,
    settings: SerialSettings,
) -> Result<SessionInfo, Error> {
    let serial = serial.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        serial.open(&tab_id, &port, settings, move |event| {
            let _ = app.emit(EVENT, Payload::from(event));
        })
    })
    .await
    .map_err(internal)?
}

/// Sends bytes to the board.
#[tauri::command]
pub async fn serial_write(
    serial: State<'_, Serial>,
    id: String,
    data: Vec<u8>,
) -> Result<(), Error> {
    serial.write(&id, data)
}

/// Applies new settings to an open session.
#[tauri::command]
pub async fn serial_configure(
    serial: State<'_, Serial>,
    id: String,
    settings: SerialSettings,
) -> Result<SessionInfo, Error> {
    let serial = serial.inner().clone();
    tauri::async_runtime::spawn_blocking(move || serial.configure(&id, settings))
        .await
        .map_err(internal)?
}

/// Sets the DTR and RTS lines.
#[tauri::command]
pub async fn serial_set_signals(
    serial: State<'_, Serial>,
    id: String,
    dtr: bool,
    rts: bool,
) -> Result<(), Error> {
    let serial = serial.inner().clone();
    tauri::async_runtime::spawn_blocking(move || serial.set_signals(&id, dtr, rts))
        .await
        .map_err(internal)?
}

/// Closes a session; resolves once the port is free (an upload can follow).
#[tauri::command]
pub async fn serial_close(serial: State<'_, Serial>, id: String) -> Result<(), Error> {
    let serial = serial.inner().clone();
    tauri::async_runtime::spawn_blocking(move || serial.close(&id))
        .await
        .map_err(internal)
}

/// Closes the sessions of a closed main tab.
#[tauri::command]
pub async fn serial_close_tab(serial: State<'_, Serial>, tab_id: String) -> Result<(), Error> {
    let serial = serial.inner().clone();
    tauri::async_runtime::spawn_blocking(move || serial.close_tab(&tab_id))
        .await
        .map_err(internal)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_are_kebab_case_with_base64_data() {
        let data = serde_json::to_value(Payload::from(SerialEvent::Data {
            id: "s1".into(),
            bytes: vec![0, 255, b'A'],
        }))
        .unwrap();
        assert_eq!(
            data,
            serde_json::json!({ "kind": "data", "id": "s1", "data": "AP9B" })
        );
        let closed = serde_json::to_value(Payload::from(SerialEvent::Closed {
            id: "s1".into(),
            reason: CloseReason::Lost,
            error: None,
        }))
        .unwrap();
        assert_eq!(
            closed,
            serde_json::json!({ "kind": "closed", "id": "s1", "reason": "lost" })
        );
    }
}
