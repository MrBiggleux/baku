# Spike: probe-rs 0.32.0 as the debug adapter of sketches

Embedded plan, section 4.4; ADR 0019, decision E7. Done on 2026-12-21 on Linux (x64), with
arduino-cli 1.5.1, the `arduino:renesas_uno` 1.6.0 (UNO R4) and `arduino:mbed_rp2040` 4.6.0
(Raspberry Pi Pico) cores installed in a private data folder. **No probe and no board**: the
container has no USB, so everything after "find the probe" is untested here.

## Questions

1. Which archives does probe-rs publish, and can `tools.rs` read them?
2. How does Baku talk to `probe-rs dap-server`: TCP (`Transport::Server`, as js-debug) or stdio?
3. What does a `launch` look like, and how does it fail without a probe?
4. Where does the chip come from: can the core's own debug description (`arduino-cli debug
--info`) name the probe-rs chip?
5. How does RTT output reach a DAP client that is not VS Code?

## Results

| Check                                        | Result                                                                                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Latest release                               | 0.32.0 (2026-07-22); no 0.32.1 or 0.33 yet                                                                                                     |
| Archives                                     | `tar.xz` for Linux x64 (22.5 MB), Linux arm64 (21.4 MB) and macOS arm64 (7.0 MB), `zip` for Windows x64 (11.5 MB); a `.sha256` next to each    |
| Archive layout                               | `probe-rs-tools-<target>/probe-rs` (the zip: `probe-rs.exe` at its root), with `cargo-embed`, `cargo-flash`, licences, README, CHANGELOG       |
| `dap-server` without `--port`                | ✅ DAP on stdin / stdout, one session, then exits: Baku's `Transport::Stdio`, as netcoredbg                                                    |
| `initialize`                                 | ✅ breakpoints, instruction breakpoints, stepping granularity, disassemble, read / write memory, set variable, completions, restart, terminate |
| `launch` with a missing ELF                  | ❌ as expected: `Invalid program binary file specified '…'`                                                                                    |
| `launch` with an ELF, no probe               | ❌ as expected: `No connected probes were found.` (an `output` event, then the failed response); the server exits                              |
| Error responses                              | `message: "cancelled"`, the text in `body.error` as `format: "{response_message}"` with `variables.response_message`                           |
| `debug --info -b arduino:renesas_uno:minima` | ELF of the build, OpenOCD script `…/debugger/R7FA4M1AB.cfg`, SVD `…/svd/R7FA4M1AB.svd`; probe-rs knows `R7FA4M1AB`                             |
| `debug --info -b arduino:mbed_rp2040:pico`   | OpenOCD script `target/rp2040-core0.cfg`, SVD `…/svd/rp2040.svd`; probe-rs knows `rp2040`                                                      |
| `debug --info -b arduino:avr:uno`            | `Debugging not supported for board arduino:avr:uno`                                                                                            |
| `probe-rs chip info <name>`                  | 40 ms; exit 0 for a known chip; names are matched without case and by prefix of a variant (`nrf52840` → `nRF52840_xxAA`, `rp2040`, `esp32c3`)  |

## Findings

- **Stdio, not TCP.** Without `--port`, `probe-rs dap-server` speaks DAP on stdin / stdout and
  serves one session (`--single-session` is implied). Baku starts it as netcoredbg, with no
  port to choose or parse. The plan's `Transport::Server` is not needed.
- **`tar.xz`.** `tools.rs` needs an `xz` reader for three platforms out of four.
- **The chip.** The cores do not name the probe-rs chip, but their debug description does,
  closely enough: the SVD file name (`R7FA4M1AB.svd`, `rp2040.svd`) and the last OpenOCD
  script (`R7FA4M1AB.cfg`, `target/rp2040-core0.cfg` → `rp2040`) are chip names probe-rs
  accepts. Baku tries these candidates with `probe-rs chip info` and keeps the first it knows;
  a `chip` in the launch configuration wins, for the boards where that guess fails.
- **The ELF.** `debug --info` gives the ELF of the sketch's last build **whatever board that
  build was for**: compiling for the Pico then asking for the UNO R4 returned the Pico's ELF.
  So Debug always compiles first, for the same board, with `--optimize-for-debug`.
- **AVR.** arduino-cli answers `Debugging not supported` for boards without a debug recipe:
  Baku turns it into its own error, and the title bar says it before trying.
- **Flashing.** `flashingConfig.flashingEnabled` makes the session write the ELF through the
  probe before it starts (`haltAfterReset` to stop at the reset vector): a debug session also
  uploads, without arduino-cli's upload tool.
- **RTT.** The strings of the binary confirm the custom protocol of the nvim-dap and Dape
  examples: the event `probe-rs-rtt-channel-config` (`channelNumber`, `channelName`,
  `dataFormat`), then no data until the client sends the request `rttWindowOpened` with the
  object `{ channelNumber, windowIsOpen: true }`, then events `probe-rs-rtt-data`
  (`channelNumber`, `data`). Messages for the user come as `probe-rs-show-message`
  (`severity`, `message`).
- **Launch arguments** (`SessionConfig` of probe-rs, checked against the binary): `chip`,
  `probe` (`VID:PID[:serial]`), `speed` (kHz), `connectUnderReset`, `wireProtocol`, `cwd`,
  `consoleLogLevel`, `flashingConfig` (`flashingEnabled`, `haltAfterReset`, `fullChipErase`,
  `restoreUnwrittenBytes`, `verifyBeforeFlashing`, `verifyAfterFlashing`, `formatOptions`),
  `coreConfigs` (`coreIndex`, `programBinary`, `svdFile`, `rttEnabled`, `rttChannelFormats`),
  `catchReset`, `catchHardfault`.

## Decision

- probe-rs 0.32.0 in `tools.json` (MIT / Apache-2.0), `tar.xz` read in pure Rust.
- `probe-rs dap-server` on stdio, adapter type `arduino`.
- Debug: compile with `--optimize-for-debug`, `arduino-cli debug --info` for the ELF and the
  chip candidates, the chip checked with `probe-rs chip info`, then `launch` with flashing.
- RTT channels opened as they are announced, their text in the Debug Console.
- `arduino-cli debug` (GDB over OpenOCD) in a terminal for a board whose chip probe-rs does not
  know; no GDB/MI bridge.
- Still to try on hardware: a Raspberry Pi Pico with a Debug Probe (CMSIS-DAP) and an ESP32-C3
  (built-in USB-JTAG). The issue keeps that open.
