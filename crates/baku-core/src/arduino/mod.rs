//! Boards of the Arduino ecosystem (ADR 0019, milestone E-M1): sketches of a workspace and
//! their `sketch.yaml`, the boards and ports arduino-cli detects, serial ports of the machine,
//! and the Verify / Upload runs.
//!
//! arduino-cli (GPL-3.0) is **driven as a separate process only** (decisions E1 and E2): Baku
//! downloads its pinned release on first use (`tools.json`, ADR 0003), never links it, and
//! copies none of its code. Every command is run with `--json`, so this module only builds
//! command lines ([`cli`]) and reads JSON ([`cli`], [`runs`]). The cores, their compilers and
//! upload tools are installed by arduino-cli in the user's Arduino15 folder (decision E3),
//! never by Baku.
//!
//! - [`sketch`]: a sketch folder (`Blink/Blink.ino`) and the `default_*` keys of its
//!   `sketch.yaml`, read and written without a YAML library;
//! - [`cli`]: command lines of arduino-cli and the JSON of its answers (`board listall`,
//!   `board list`, `board list --watch`, `compile`, `upload`, `core list`);
//! - [`ports`]: serial ports of the machine (`serialport`, MPL-2.0, used as is), merged with
//!   the ports arduino-cli detects so that unknown devices still show;
//! - [`runs`]: a Verify or Upload as a supervised run whose JSON result becomes Output
//!   entries (compiler output, diagnostics for the Error List, memory use) and a structured
//!   result for the UI;
//! - [`debug`]: what a debug session of a sketch needs (E-M4): its ELF and the probe-rs name
//!   of its board's chip, from `arduino-cli debug --info`.

pub mod cli;
pub mod debug;
pub mod ports;
pub mod runs;
pub mod sketch;

/// Name of the arduino-cli tool in `tools.json`.
pub const TOOL: &str = "arduino-cli";
