//! probe-rs as the debug adapter of sketches (E-M4, ADR 0019 decision E7; spike:
//! docs/spikes/probe-rs.md).
//!
//! `probe-rs dap-server` without `--port` speaks DAP on its stdin / stdout and serves one
//! session, so it starts as netcoredbg does ([`Transport::Stdio`](super::Transport)). A launch
//! writes the ELF through the probe first (`flashingConfig`): Debug also uploads, without the
//! core's upload tool; an attach debugs what the board runs. RTT is on for the first core: a
//! sketch that writes to it shows its channels in the Debug Console (the custom events are read
//! by the session).
//!
//! probe-rs's failures come as `body.error.format` with its `variables`
//! (`{response_message}` → "No connected probes were found."), which the client renders.

use serde_json::{json, Map, Value};

use super::{DebugConfig, DebugRequest};

/// Name of probe-rs in `tools.json`.
pub const PROBE_RS: &str = "probe-rs";

/// `adapterID` of `initialize`, and the `type` of the launch arguments.
pub const ADAPTER_ID: &str = "probe-rs-debug";

/// Arguments of probe-rs: its DAP server on stdio.
pub fn server_args() -> Vec<String> {
    vec!["dap-server".into()]
}

/// The custom event announcing an RTT channel (`channelNumber`, `channelName`, `dataFormat`):
/// no data comes before the client answers with [`RTT_WINDOW_OPENED`].
pub const RTT_CHANNEL_CONFIG: &str = "probe-rs-rtt-channel-config";
/// Text of an RTT channel (`channelNumber`, `data`).
pub const RTT_DATA: &str = "probe-rs-rtt-data";
/// A message for the user (`severity`: `information`, `warning`, `error`; `message`).
pub const SHOW_MESSAGE: &str = "probe-rs-show-message";
/// The request that lets a channel's data flow (`channelNumber`, `windowIsOpen`).
pub const RTT_WINDOW_OPENED: &str = "rttWindowOpened";

/// Arguments of `launch` / `attach` (probe-rs's `SessionConfig`): the chip, the probe, the
/// ELF of the first core with its SVD, RTT, and for a launch the flashing.
pub fn launch_arguments(config: &DebugConfig) -> Value {
    let launch = config.request == DebugRequest::Launch;
    let mut core = Map::new();
    core.insert("coreIndex".into(), json!(0));
    core.insert("programBinary".into(), json!(config.program));
    if let Some(svd) = config.svd_file.as_deref().filter(|s| !s.is_empty()) {
        core.insert("svdFile".into(), json!(svd));
    }
    core.insert("rttEnabled".into(), json!(true));
    let mut arguments = json!({
        "type": ADAPTER_ID,
        "request": if launch { "launch" } else { "attach" },
        "name": config.name,
        "cwd": config.cwd,
        "chip": config.chip.clone().unwrap_or_default(),
        "connectUnderReset": config.connect_under_reset,
        "consoleLogLevel": "Console",
        "coreConfigs": [Value::Object(core)],
    });
    let object = arguments.as_object_mut().expect("an object");
    if let Some(probe) = config.probe.as_deref().filter(|p| !p.is_empty()) {
        object.insert("probe".into(), json!(probe));
    }
    if let Some(speed) = config.speed {
        object.insert("speed".into(), json!(speed));
    }
    if launch {
        object.insert(
            "flashingConfig".into(),
            json!({
                "flashingEnabled": true,
                "haltAfterReset": config.stop_at_entry,
            }),
        );
    }
    if !config.env.is_empty() {
        object.insert("env".into(), json!(config.env));
    }
    arguments
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dap::AdapterKind;

    fn sketch() -> DebugConfig {
        DebugConfig {
            name: "Blink".into(),
            kind: AdapterKind::Arduino,
            program: "/cache/sketches/0F3A/Blink.ino.elf".into(),
            cwd: "/w/Blink".into(),
            chip: Some("RP2040".into()),
            svd_file: Some("/a15/svd/rp2040.svd".into()),
            ..Default::default()
        }
    }

    #[test]
    fn a_launch_flashes_the_elf_with_rtt_on() {
        let arguments = launch_arguments(&DebugConfig {
            stop_at_entry: true,
            speed: Some(4000),
            probe: Some("2e8a:000c".into()),
            ..sketch()
        });
        assert_eq!(
            arguments,
            json!({
                "type": "probe-rs-debug",
                "request": "launch",
                "name": "Blink",
                "cwd": "/w/Blink",
                "chip": "RP2040",
                "probe": "2e8a:000c",
                "speed": 4000,
                "connectUnderReset": false,
                "consoleLogLevel": "Console",
                "flashingConfig": { "flashingEnabled": true, "haltAfterReset": true },
                "coreConfigs": [{
                    "coreIndex": 0,
                    "programBinary": "/cache/sketches/0F3A/Blink.ino.elf",
                    "svdFile": "/a15/svd/rp2040.svd",
                    "rttEnabled": true,
                }],
            })
        );
    }

    #[test]
    fn an_attach_leaves_the_board_as_it_is() {
        let arguments = launch_arguments(&DebugConfig {
            request: DebugRequest::Attach,
            svd_file: None,
            connect_under_reset: true,
            ..sketch()
        });
        assert_eq!(arguments["request"], "attach");
        assert!(arguments.get("flashingConfig").is_none());
        assert!(arguments.get("probe").is_none());
        assert_eq!(arguments["connectUnderReset"], true);
        assert!(arguments["coreConfigs"][0].get("svdFile").is_none());
    }
}
