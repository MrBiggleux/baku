//! What a debug session of a sketch needs (E-M4, ADR 0019 decision E7; spike:
//! docs/spikes/probe-rs.md): the ELF of its last build and the probe-rs name of its board's
//! chip, both from the core's own debug description (`arduino-cli debug --info`).
//!
//! The cores describe their boards for OpenOCD, not probe-rs, but the names they use are
//! close: the SVD file (`R7FA4M1AB.svd`, `rp2040.svd`) and the last OpenOCD script
//! (`…/debugger/R7FA4M1AB.cfg`, `target/rp2040-core0.cfg`). A short table covers the boards
//! whose names are not enough (`STM32H747_CM7.svd` names a family, not a chip). Candidates are
//! checked with `probe-rs chip info`, so a guess never reaches a probe; a `chip` in the launch
//! configuration wins over all of them.

use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::Value;

use super::cli::Cli;
use crate::{Error, ErrorCode};

/// The probe-rs chips of boards whose debug description is not enough, by FQBN (vendor,
/// architecture and board; `*` for every board of a core). Checked by `probe-rs chip info`
/// like the other candidates.
const BOARD_CHIPS: &[(&str, &str)] = &[
    ("arduino:mbed_portenta:envie_m7", "STM32H747XI"),
    ("arduino:mbed_giga:giga", "STM32H747XI"),
    ("arduino:mbed_opta:opta", "STM32H747XI"),
    ("arduino:mbed_nicla:nicla_vision", "STM32H747AI"),
    ("arduino:mbed_nicla:nicla_sense", "nRF52832_xxAA"),
    ("arduino:mbed_nano:nano33ble", "nRF52840_xxAA"),
    ("arduino:mbed_nano:nanorp2040connect", "RP2040"),
    ("arduino:mbed_rp2040:*", "RP2040"),
    ("arduino:renesas_portenta:portenta_c33", "R7FA6M5BH"),
    ("arduino:renesas_uno:*", "R7FA4M1AB"),
    ("rp2040:rp2040:rpipico2", "RP235x"),
    ("rp2040:rp2040:*", "RP2040"),
];

/// What `arduino-cli debug --info` says about a sketch and its board.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DebugInfo {
    /// The ELF of the sketch's last build (absolute).
    pub executable: String,
    /// The board's SVD file, for peripheral registers.
    pub svd_file: Option<String>,
    /// Chip names to try with probe-rs, most likely first.
    pub chips: Vec<String>,
}

/// The board part of a FQBN (`arduino:renesas_uno:minima`, without its options).
fn board_of(fqbn: &str) -> String {
    fqbn.split(':').take(3).collect::<Vec<_>>().join(":")
}

/// The table's chip of a board, if any.
pub fn board_chip(fqbn: &str) -> Option<&'static str> {
    let board = board_of(fqbn);
    let core = board.rsplit_once(':').map(|(core, _)| core).unwrap_or("");
    BOARD_CHIPS
        .iter()
        .find(|(key, _)| *key == board)
        .or_else(|| {
            BOARD_CHIPS
                .iter()
                .find(|(key, _)| key.strip_suffix(":*") == Some(core))
        })
        .map(|(_, chip)| *chip)
}

/// The name of a file without its folder and extension (`…/svd/R7FA4M1AB.svd` → `R7FA4M1AB`).
fn stem(path: &str) -> Option<&str> {
    let name = path.rsplit(['/', '\\']).next()?;
    let stem = name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name);
    (!stem.is_empty()).then_some(stem)
}

/// `rp2040-core0` → `rp2040`: OpenOCD scripts of one core of a chip.
fn without_core(name: &str) -> &str {
    for separator in ["-core", "_core"] {
        if let Some((chip, core)) = name.rsplit_once(separator) {
            if !core.is_empty() && core.chars().all(|c| c.is_ascii_digit()) {
                return chip;
            }
        }
    }
    name
}

/// Chip names to try for a board: the table's, then the SVD file's, then the OpenOCD target
/// script's (interface scripts and unexpanded `{programmer.*}` ones skipped). No duplicates,
/// case aside.
pub fn chip_candidates(fqbn: &str, info: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |name: &str| {
        let name = name.trim();
        if !name.is_empty() && !out.iter().any(|n| n.eq_ignore_ascii_case(name)) {
            out.push(name.to_owned());
        }
    };
    if let Some(chip) = board_chip(fqbn) {
        push(chip);
    }
    if let Some(svd) = info.get("svd_file").and_then(Value::as_str).and_then(stem) {
        push(svd);
        // `STM32H747_CM7`: the chip before its core.
        if let Some((chip, _)) = svd.split_once('_') {
            push(chip);
        }
    }
    let scripts = info
        .pointer("/server_configuration/scripts")
        .and_then(Value::as_array)
        .map(|s| s.iter().filter_map(Value::as_str).collect::<Vec<_>>())
        .unwrap_or_default();
    for script in scripts.iter().rev() {
        let script = script.replace('\\', "/");
        if script.contains('{')
            || script.starts_with("interface/")
            || script.contains("/interface/")
        {
            continue;
        }
        if let Some(name) = stem(&script) {
            push(without_core(name));
        }
    }
    out
}

/// Reads the answer of `arduino-cli debug --info --json` for a board.
pub fn parse_debug_info(fqbn: &str, info: &Value) -> Result<DebugInfo, Error> {
    let executable = info
        .get("executable")
        .and_then(Value::as_str)
        .filter(|e| !e.is_empty())
        .ok_or_else(|| {
            Error::new(ErrorCode::ArduinoCliFailed)
                .subject("debug --info")
                .detail("no executable")
        })?;
    Ok(DebugInfo {
        executable: executable.to_owned(),
        svd_file: info
            .get("svd_file")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned),
        chips: chip_candidates(fqbn, info),
    })
}

impl Cli {
    /// `debug --info` of a compiled sketch for a board. A board whose core has no debug recipe
    /// (AVR) is [`ErrorCode::BoardNotDebuggable`].
    pub fn debug_info(&self, sketch_dir: &Path, fqbn: &str) -> Result<DebugInfo, Error> {
        let sketch = sketch_dir.to_string_lossy();
        let value = self
            .run_json(&["debug", "--info", "-b", fqbn, &sketch])
            .map_err(|e| {
                if e.detail
                    .as_deref()
                    .is_some_and(|d| d.contains("not supported"))
                {
                    Error::new(ErrorCode::BoardNotDebuggable).subject(fqbn)
                } else {
                    e
                }
            })?;
        parse_debug_info(fqbn, &value)
    }
}

impl Cli {
    /// `debug` of a compiled sketch for a board, as typed in a terminal: GDB over the core's
    /// OpenOCD, the fallback for a board whose chip probe-rs does not know (E-M4).
    pub fn debug_command_spec(&self, sketch_dir: &Path, fqbn: &str) -> crate::process::ProcessSpec {
        let sketch = sketch_dir.to_string_lossy();
        self.spec(sketch_dir, &["debug", "-b", fqbn, &sketch])
    }
}

/// The first candidate probe-rs knows (`probe-rs chip info <name>` succeeds), in its own
/// spelling when probe-rs prints one.
pub fn known_chip(probe_rs: &Path, candidates: &[String]) -> Option<String> {
    candidates.iter().find_map(|candidate| {
        let mut command = Command::new(probe_rs);
        command
            .args(["chip", "info", candidate])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW: no console flashing.
            command.creation_flags(0x0800_0000);
        }
        let output = command.output().ok()?;
        if !output.status.success() {
            return None;
        }
        // The first line is the variant probe-rs chose (`rp2040`, `nRF52840_xxAA`).
        let named = String::from_utf8_lossy(&output.stdout)
            .lines()
            .next()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.contains(' '))
            .map(str::to_owned);
        Some(named.unwrap_or_else(|| candidate.clone()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// `arduino-cli debug --info -b arduino:renesas_uno:minima` (core 1.6.0), trimmed.
    fn uno_r4() -> Value {
        json!({
            "executable": "/home/u/.cache/arduino/sketches/0F3A/Blink.ino.elf",
            "toolchain": "gcc",
            "toolchain_prefix": "arm-none-eabi",
            "server": "openocd",
            "server_configuration": {
                "scripts": [
                    "interface/{programmer.protocol}.cfg",
                    "{programmer.transport_script}",
                    "/a15/packages/arduino/hardware/renesas_uno/1.6.0/debugger/R7FA4M1AB.cfg"
                ]
            },
            "svd_file": "/a15/packages/arduino/hardware/renesas_uno/1.6.0/svd/R7FA4M1AB.svd",
        })
    }

    #[test]
    fn reads_the_debug_info_of_a_board() {
        let info = parse_debug_info("arduino:renesas_uno:minima", &uno_r4()).unwrap();
        assert_eq!(
            info.executable,
            "/home/u/.cache/arduino/sketches/0F3A/Blink.ino.elf"
        );
        assert_eq!(
            info.svd_file.as_deref(),
            Some("/a15/packages/arduino/hardware/renesas_uno/1.6.0/svd/R7FA4M1AB.svd")
        );
        assert_eq!(info.chips, ["R7FA4M1AB"]);
        assert!(parse_debug_info("x:y:z", &json!({ "executable": "" })).is_err());
    }

    #[test]
    fn derives_chip_names_from_the_svd_and_the_target_script() {
        // arduino:mbed_rp2040:pico (core 4.6.0): the table first, then the script and SVD.
        let pico = json!({
            "server_configuration": { "scripts": [
                "interface/{programmer.protocol}.cfg",
                "{programmer.transport_script}",
                "target/rp2040-core0.cfg"
            ]},
            "svd_file": "C:\\a15\\packages\\arduino\\hardware\\mbed_rp2040\\4.6.0\\svd\\rp2040.svd",
        });
        assert_eq!(
            chip_candidates("arduino:mbed_rp2040:pico", &pico),
            ["RP2040"]
        );
        assert_eq!(chip_candidates("other:rp:pico", &pico), ["rp2040"]);
        // A family SVD: the table settles it; the family stays a candidate after it.
        let portenta = json!({
            "server_configuration": { "scripts": ["target/stm32h7x_dual_bank.cfg"] },
            "svd_file": "/svd/STM32H747_CM7.svd",
        });
        assert_eq!(
            chip_candidates("arduino:mbed_portenta:envie_m7:split=100_0", &portenta),
            [
                "STM32H747XI",
                "STM32H747_CM7",
                "STM32H747",
                "stm32h7x_dual_bank"
            ]
        );
        // Nothing to go by.
        assert!(chip_candidates("esp32:esp32:custom", &json!({})).is_empty());
    }

    #[test]
    fn finds_board_chips_by_board_then_by_core() {
        assert_eq!(board_chip("arduino:mbed_giga:giga"), Some("STM32H747XI"));
        assert_eq!(board_chip("rp2040:rp2040:rpipico2"), Some("RP235x"));
        assert_eq!(board_chip("rp2040:rp2040:rpipico"), Some("RP2040"));
        assert_eq!(board_chip("arduino:avr:uno"), None);
        assert_eq!(without_core("rp2040-core0"), "rp2040");
        assert_eq!(without_core("esp32c3"), "esp32c3");
        assert_eq!(without_core("chip_core"), "chip_core");
    }

    #[test]
    fn the_terminal_fallback_runs_arduino_cli_debug() {
        let mut cli = Cli::new("/tools/arduino-cli");
        cli.config_file = Some("/data/arduino-cli.yaml".into());
        let spec = cli.debug_command_spec(Path::new("/w/Blink"), "arduino:samd:mkr1000");
        assert_eq!(spec.program, "/tools/arduino-cli");
        assert_eq!(
            spec.args,
            [
                "--no-color",
                "--config-file",
                "/data/arduino-cli.yaml",
                "debug",
                "-b",
                "arduino:samd:mkr1000",
                "/w/Blink"
            ]
        );
        assert_eq!(spec.cwd, "/w/Blink");
    }
}
