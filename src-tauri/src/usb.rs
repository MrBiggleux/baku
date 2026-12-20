//! USB devices (ADR 0019, E-M2): the Devices view's list (`baku_core::usb`, nusb) and the
//! hotplug events on `baku://usb`, sent while the view is shown.

use baku_core::usb::{UsbDevice, UsbEvent, UsbWatch};
use baku_core::{Error, ErrorCode};
use serde::Serialize;
use tauri::{Emitter, State};

/// Event channel of the hotplug events (`src/lib/backend/tauri.ts`).
pub const EVENT: &str = "baku://usb";

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Payload {
    Added { device: Box<UsbDevice> },
    Removed { id: String },
}

impl From<UsbEvent> for Payload {
    fn from(event: UsbEvent) -> Self {
        match event {
            UsbEvent::Added(device) => Payload::Added { device },
            UsbEvent::Removed { id } => Payload::Removed { id },
        }
    }
}

/* ── Commands (mirrored in `src/lib/backend/{index,tauri,demo}.ts`) ──────── */

/// The USB devices plugged in, with their serial ports.
#[tauri::command]
pub async fn usb_devices() -> Result<Vec<UsbDevice>, Error> {
    tauri::async_runtime::spawn_blocking(baku_core::usb::list)
        .await
        .map_err(|e| Error::new(ErrorCode::Internal).detail(e))?
}

/// Starts (`true`) or stops sending the hotplug events.
#[tauri::command]
pub async fn usb_watch(
    app: tauri::AppHandle,
    watch: State<'_, UsbWatch>,
    on: bool,
) -> Result<(), Error> {
    if on {
        watch.start(move |event| {
            let _ = app.emit(EVENT, Payload::from(event));
        })
    } else {
        watch.stop();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_are_kebab_case() {
        let json =
            serde_json::to_value(Payload::from(UsbEvent::Removed { id: "7".into() })).unwrap();
        assert_eq!(json, serde_json::json!({ "kind": "removed", "id": "7" }));
    }
}
