# Baku and embedded boards: plan

- Status: **accepted** (2026-11-04, author): the nine decisions of section 9 are recorded in
  [ADR 0019](adr/0019-embedded-boards.md); the milestones are part 3 of the roadmap
  (specification §12).
- Request of the author: develop for **Arduino and similar boards** in Baku, with **serial and
  USB communication**.
- Scope: sketches of the Arduino ecosystem (every board with an Arduino core: AVR, SAMD, Mbed,
  Renesas UNO R4, ESP32 / ESP8266, RP2040, STM32, Teensy…), a serial monitor and plotter, a USB
  device view, language intelligence for `.ino` / `.cpp`, and debugging where the board allows
  it. PlatformIO projects, MicroPython and ESP-IDF are discussed in section 8.
- Method: inventory of Baku, reading of the arduino-cli 1.5 documentation (gRPC reference,
  pluggable monitors, `sketch.yaml`), versions and licences read from GitHub, crates.io, PyPI
  and the projects' licence files on 2026-11-04. Every component still goes through
  [licenses.md](licenses.md) before it is used.

Size scale (as the [part 2 plan](part2-plan.md)): **S** = one issue; **M** = two to four issues;
**L** = an epic of five to eight issues; **XL** = several epics.

## 1. Summary

| Area                  | MVP (first milestone)                                                                                                                                                                         | Full                                                                                                     | Size  | Reuse first                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------- |
| Sketches and boards   | A sketch folder opened as a workspace, board and port selectors in the title bar, **Verify** and **Upload**, compiler errors in the Error List, the core the sketch needs installed on demand | Boards manager (cores), library manager, examples, `sketch.yaml` profiles, burn bootloader, programmers  | M → L | `tools.rs` (ADR 0003), `process` (supervised runs, decoded output), title bar selectors (#73)             |
| Serial and USB        | Serial Monitor panel (open, send, line endings, baud rate and settings, DTR / RTS, timestamps, hex), port released for uploads and reopened after, USB device list with hotplug               | Serial Plotter, serial stream into the Logs panel (structured lines), log to file, several ports at once | M     | Terminal's batching (`terminal.rs`), Output channels, the log engine (`bestiaire-logparse`), P2-M3 charts |
| Language intelligence | Completion, diagnostics, definition and hover in `.ino` and `.cpp` through arduino-language-server + clangd, C / C++ grammars                                                                 | Rename, formatting (`clang-format`), include quick fixes, library documentation                          | M     | LSP manager (`crates/baku-core/src/lsp/`), downloaded tools                                               |
| Debugging             | Debug a Cortex-M / RISC-V board with a probe through probe-rs's DAP server (breakpoints, stepping, variables, memory)                                                                         | Peripheral registers (SVD), RTT console, `arduino-cli debug` fallback (GDB in a terminal)                | L     | DAP sessions with `Transport::Server` (as js-debug), launch configurations                                |

Accepted order (section 7): **E-M1** sketches and boards, **E-M2** serial and USB, **E-M3**
language intelligence, **E-M4** debugging.

## 2. What exists today

### 2.1 Baku

| Piece                                                                                                                        | Where                                                   | Used for                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Tools downloaded on first use (ADR 0003): pinned version, SHA-256, zip / nupkg / tar.gz, offline bundle, status bar progress | `src-tauri/tools.json`, `crates/baku-core/src/tools.rs` | arduino-cli, arduino-language-server, clangd, probe-rs                                          |
| Processes (#21, #59): supervised process trees, output decoded by the log engine, kill tree, login shell environment         | `crates/baku-core/src/process/`, `shell_env.rs`         | Verify, Upload, core and library installs; the user's `PATH` on macOS                           |
| Output channels per main tab, Error List from decoded diagnostics                                                            | `src/store/output.ts`, `src/lib/errorList.ts`           | Compiler output; a **gcc profile** is missing in the kit (section 4.1)                          |
| Integrated terminal: three threads per PTY, output coalesced every 16 ms or 32 KB, never one event per byte                  | `src-tauri/src/terminal.rs`                             | The pattern of the serial monitor's reader and emitter                                          |
| LSP client: one server per main tab and language, lazy start, restart with backoff, `Transport` over stdio                   | `crates/baku-core/src/lsp/`, `src/editor/lsp.ts`        | arduino-language-server                                                                         |
| DAP client: `Transport::Stdio` (netcoredbg) and `Transport::Server` (js-debug's TCP server), launch configurations           | `crates/baku-core/src/dap/`, `src/store/debug.ts`       | probe-rs's DAP server                                                                           |
| Title bar: startup project and profile selector, Build, Run, Debug (#73)                                                     | `src/components/shell/`                                 | Board and port selectors, Verify, Upload                                                        |
| Structured logs (#57, #60): the log engine's filters, JSON lines, multi-source views                                         | `logs_view.rs`, `src/components/logs/`                  | Serial output as a log source (E-M2)                                                            |
| SVG sparklines with a value table (ADR 0012, P2-M3; uPlot if not enough)                                                     | planned                                                 | Serial Plotter                                                                                  |
| TextMate grammars from `tm-grammars`, one lazy chunk each                                                                    | `src/editor/grammars.ts`, `src/editor/languages.ts`     | **No C or C++ grammar is bundled today**: `cpp` and `c` (microsoft/vscode, MIT) are to be added |
| Plugins (ADR 0010): workers, processes with named programs, services                                                         | `packages/plugin-api`, `crates/baku-core/src/plugins/`  | Not the vehicle: serial ports, LSP and DAP are core services (part 2 plan, section 3.4)         |

### 2.2 What the webview cannot do

The **Web Serial** and **WebUSB** APIs exist in Chromium only. Tauri's webview is WebKitGTK on
Linux and WKWebView on macOS (WebView2 on Windows), so the UI never touches a port: **serial and
USB live in the Rust core**, like the terminal's PTYs, and reach the UI as batched events.

### 2.3 The Arduino tool chain, as Arduino IDE 2 uses it

Arduino IDE 2 is Theia plus three processes, which is exactly what Baku can host:

- **arduino-cli** (Go, GPL-3.0): cores and libraries (`core`, `lib`), board detection by USB
  VID / PID through pluggable discoveries (`board list`, `--watch`), `compile`, `upload`,
  `monitor` (pluggable monitors), `debug`. Every command has `--format json`; a `daemon` mode
  exposes the same as gRPC (`ArduinoCoreService`: `BoardListWatch`, `Compile`, `Upload`,
  `Monitor`, `GetDebugConfig`…). Cores, their compilers and upload tools (avr-gcc, avrdude,
  arm-none-eabi-gcc, bossac, openocd, esptool, picotool…) are downloaded by arduino-cli into its
  data folder (`~/.arduino15`, `%LOCALAPPDATA%\Arduino15`, `~/Library/Arduino15`).
- **arduino-language-server** (Go, AGPL-3.0): wraps **clangd** (Apache-2.0 with LLVM exception)
  and maps `.ino` positions to the preprocessed sketch; started with `-clangd`, `-cli`,
  `-cli-config` and `-fqbn`, one per sketch, restarted when the board changes.
- **sketch.yaml** (project file): `default_fqbn`, `default_port`, `default_protocol`,
  `default_programmer`, `default_port_config`, and **profiles** (board, platforms with versions,
  libraries) for reproducible builds.

## 3. Cross-cutting architecture

### 3.1 A built-in feature, not a plugin

Serial ports, USB enumeration, the LSP and DAP sessions, the title bar and the Error List are
core services and views: by the criteria of the part 2 plan (section 3.4) this is a built-in
feature, like the test explorer. A plugin may later contribute a board family's extras (a custom
upload step, a device view) through the existing API.

### 3.2 arduino-cli as the engine, driven as a process

| Option                                                                                | For                                                                                                                                                                           | Against                                                                                                                                                               |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. arduino-cli, downloaded on first use (ADR 0003), commands with `--format json`** | What Arduino IDE 2 runs; every core and board of the ecosystem; cores and tools installed by it, never by Baku; one pinned version checked by SHA-256; no Go, no gRPC in Baku | GPL-3.0: driven as a separate process only, never linked, no code copied (the dnSpy rule of `licenses.md`); arduino-cli's own data folder on the user's machine       |
| B. arduino-cli `daemon` over gRPC                                                     | Streams (`BoardListWatch`, `Monitor`, `Compile` progress) without re-spawning; the protocol Arduino IDE 2 uses                                                                | tonic / prost in Baku (part 2, decision 14: "when asked"), a long-lived daemon per Baku, protobuf definitions to pin with the version; nothing the CLI lacks for E-M1 |
| C. PlatformIO Core (Python, Apache-2.0)                                               | Many frameworks (Arduino, ESP-IDF, Zephyr, Mbed), unified debugging                                                                                                           | Needs Python; a different project model (`platformio.ini`); not what Arduino users have; its debugging drives GDB through its own scripts                             |
| D. Own tool chain management                                                          | —                                                                                                                                                                             | Rewriting cores, boards.txt / platform.txt parsing, discoveries and upload recipes: months of work for nothing new                                                    |

Recommended: **A**, with `board list --watch --format json` as the long-lived process of board
detection. **B** stays open: the first long stream Baku really needs (a compile with progress,
or a non-serial monitor) decides whether tonic enters Baku, with decision 14 of the part 2 plan.
**C** later, as "used if installed" for `platformio.ini` projects (section 8).

### 3.3 Serial in Baku's own core, USB enumeration next to it

The serial monitor does not go through arduino-cli's pluggable monitor (a subprocess that opens
a TCP connection back to the client, settings limited to enums): Baku opens the port itself.

- **serialport** (Rust, MPL-2.0, 4.10.1): enumeration with USB information (VID, PID, serial
  number, manufacturer, product), open with baud rate, data bits, parity, stop bits, flow
  control, **DTR and RTS** control (needed to reset a board, to hold an ESP32 in bootloader
  mode, or to avoid resetting an UNO when the monitor opens), timeouts, Windows `COM` ports and
  Unix TTYs. Linux: `default-features = false` so enumeration reads sysfs and no `libudev`
  is linked (one less build and runtime dependency).
- **nusb** (Rust, MIT / Apache-2.0, 0.2.9): the USB device list (descriptors, strings, bus and
  address) and **hotplug events** on Windows, Linux and macOS. Raw transfers (bulk, interrupt,
  control) are possible but need WinUSB on Windows and udev rules on Linux: **not in v1**;
  the device view only enumerates and watches.
- The monitor reader and emitter follow `terminal.rs`: a reader thread, output coalesced every
  16 ms or 32 KB, a writer fed by a channel, `baku://serial` events, UTF-8 sequences never cut,
  a raw (hex) mode that bypasses decoding.
- **Uploads and the monitor**: a board with a native USB port disappears during the upload
  (1200 bps touch, bootloader) and may come back on another port. Baku closes its monitor before
  the upload, reads `updated_upload_port` from arduino-cli's JSON result, and reopens the
  monitor on it, with the same settings.
- **Serial as a log source** (E-M2): the lines of a port are fed to the log engine like a
  process's output, so the Logs panel's filters, levels, JSON lines and multi-source views work
  on a board's output without any new UI.

### 3.4 The sketch as a workspace

A sketch is a folder whose `.ino` has the folder's name (`Blink/Blink.ino`), with optional
`.cpp` / `.h` files, a `data/` folder and a `sketch.yaml`. Baku opens it as a **folder**
workspace (ADR 0009) and detects it (as it detects `package.json` roots): the title bar then
shows the **board** (FQBN, from `sketch.yaml` or chosen in a Combobox fed by
`board listall`), the **port** (from the detected boards, with the board's name when the VID /
PID is known), **Verify** (compile), **Upload** (compile then upload, then reopen the monitor)
and **Debug** (E-M4). The choices are written back to `sketch.yaml` (`default_fqbn`,
`default_port`, `default_protocol`), the file Arduino IDE 2 and arduino-cli read too.

A workspace with several sketches (a repository of examples) lists them; the active one is the
one of the editor, as the startup project today.

### 3.5 Specification changes

- §1 names ".NET and web development". Accepting this plan amends it: "and, from part 3,
  boards of the Arduino ecosystem", without widening the vision (Baku is not an embedded IDE
  for every tool chain: PlatformIO, ESP-IDF and Zephyr stay out, section 8).
- §12: a **part 3** entry with the four milestones of section 7.
- §9 licensing: a row for the Arduino tool chain (used if installed by arduino-cli, never
  redistributed) and for the copyleft tools driven as processes.

## 4. Areas

### 4.1 Sketches and boards (E-M1)

#### What it is

Open a sketch, pick a board and a port, Verify, Upload, read the compiler's errors in the Error
List and the memory use (flash, RAM) at the end of the build; install the core a sketch needs
when it is missing.

#### How to build it

- `tools.json`: **arduino-cli** 1.5.1 for `linux-x64`, `win-x64` and `osx-arm64` (archives of
  downloads.arduino.cc or of the GitHub release), entry `arduino-cli`. Baku runs it with
  `--config-file` pointing at its own `arduino-cli.yaml` in the app data folder, whose
  `directories.data` is the **standard Arduino15 folder** by default (decision E3: the cores
  and libraries are shared with Arduino IDE 2 and the user's own CLI, no double download), with
  a setting to use a Baku-private folder.
- First use: `core update-index`, then `board listall`. A sketch whose FQBN needs an absent core
  gets a notification with "Install `arduino:avr`" (`core install`, progress in the status bar
  through a supervised process; the Boards manager panel comes in the same milestone, minimal:
  search, install, update, remove).
- Detection: `board list --watch --format json` as one long-lived process per Baku (owned by the
  first main tab that needs it, like a language server), its `add` / `remove` events merged with
  `serialport::available_ports()` so unknown devices still show as ports. Hotplug of USB devices
  without a serial port (bootloaders, HID) comes from nusb's `watch_devices` (E-M2).
- Verify: `compile --fqbn <fqbn> --format json --warnings default [--profile <p>]` as a
  supervised run with an Output channel of kind `build`; the compiler's diagnostics decoded by a
  **gcc profile** added to `bestiaire-logparse` (`file:line:col: error|warning|note: message`,
  with the `.ino.cpp` path mapped back to the `.ino`), shown in the Error List and as editor
  markers. The JSON result gives the sizes (`executable_sections_size`) shown in the channel's
  summary and in the status bar.
- Upload: `upload --fqbn <fqbn> --port <port> --protocol serial --format json [--verify]`
  after a successful compile, the monitor closed before (section 3.3), the same Output channel.
  "Upload using programmer" and "Burn bootloader" in the command palette with the programmer
  list of `board details`.
- Editor: `cpp` and `c` grammars from `tm-grammars` (one lazy chunk each), language `arduino`
  for `.ino` / `.pde` on the C++ grammar, file icons, `sketch.yaml` schema in Baku's JSON
  schemas, "New sketch" in the file templates (`sketch new`).
- Help topic (three languages), demo engine (a simulated UNO and a simulated ESP32 on two ports,
  a compile output with an error), screenshots `boards-upload`, `boards-manager`.

#### Third-party components

| Component                                                                                                          | Version (date)                                                   | Licence                                                | Mode                                                                    | Status                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| arduino-cli                                                                                                        | 1.5.1 (2026-06-05; GitHub release, Debian 1.5.1-1 on 2026-07-05) | GPL-3.0                                                | Downloaded on first use, driven as a process                            | ⚠️ copyleft: never linked, no code read or copied (as dnSpy in `licenses.md`); the standard way every IDE uses it |
| Arduino cores and their tools (avr-gcc, avrdude, arm-none-eabi-gcc, openocd, bossac, esptool, picotool, dfu-util…) | The versions each core index pins                                | LGPL-2.1 (cores) and GPL-2.0 / GPL-3.0 / BSD-3 (tools) | Installed by arduino-cli in the user's data folder, never redistributed | ✅ the user's, like the .NET SDK (ADR 0007)                                                                       |
| `cpp`, `c` grammars (tm-grammars 1.32.22, microsoft/vscode)                                                        | already pinned                                                   | MIT                                                    | Bundled, lazy chunks                                                    | ✅                                                                                                                |

#### Platform limits

| Point               | Windows                                                  | Linux                                                                                                   | macOS (Apple Silicon) |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------- |
| Serial port access  | Drivers of the clones (CH340, CP210x) from their vendors | The user in `dialout` (Debian) or `uucp` (Arch), or a udev rule; ModemManager and brltty may grab ports | None                  |
| arduino-cli archive | `Windows_64bit.zip`                                      | `Linux_64bit.tar.gz`                                                                                    | `macOS_ARM64.tar.gz`  |
| Cores               | All                                                      | All (some tools are x86-64 only: no Linux ARM64 here, as the installers)                                | All                   |

Baku says what is missing with the command to run (the group, the driver), as it does for the
.NET SDK.

#### Size and dependencies

**M** (three issues: tools and detection, Verify / Upload and the gcc profile, Boards manager
and editor). Kit: the gcc profile in `bestiaire-logparse` (one PR there, then a bump).

### 4.2 Serial and USB (E-M2)

#### What it is

A **Serial Monitor** panel per main tab (several ports at once, one tab each): open and close,
baud rate and the other settings, DTR / RTS toggles, a send field with line endings (none, LF,
CR, CRLF) and history, auto-scroll with a pause, timestamps, hex view, search, clear, save to a
file. A **Serial Plotter** on numeric lines (the Arduino format: values separated by commas,
tabs or spaces, optional `label:value`). A **Devices** view: the USB devices with their
descriptors and the ports they expose, updated on hotplug.

#### How to build it

- Core: `serial_ports`, `serial_open { port, settings }`, `serial_write`, `serial_configure`,
  `serial_close`, `serial_set_dtr_rts`; events `baku://serial` (`data`, `opened`, `closed`,
  `error`), batched as the terminal's; `usb_devices` and `baku://usb` hotplug events (nusb).
  Sessions are owned by a main tab (ADR 0009) and closed with it and with Baku.
- UI: a virtualised list of lines (as the Output panel; 50 000 lines kept), a `memo` row with
  stable props, the hex view as a second rendering of the same buffer; the plotter on the P2-M3
  sparklines (SVG, themed, with the value table as the keyboard and screen reader alternative),
  or uPlot if the sample rate asks for it. Colours as `--serial-*` theme variables.
- The port as a log source: a "Send to Logs" toggle feeds the lines to the log engine (JSON
  lines are structured, levels are detected), the Logs panel then filters and correlates them
  with the application's logs.
- The port is released for an upload and reopened after it (section 3.3); an unplugged board
  closes the session with a notification and a "Reconnect" action when it comes back
  (serial number or port name).

#### Third-party components

| Component  | Version (date)      | Licence          | Mode                 | Status                                                                                               |
| ---------- | ------------------- | ---------------- | -------------------- | ---------------------------------------------------------------------------------------------------- |
| serialport | 4.10.1 (2026-09-08) | MPL-2.0          | Bundled (Rust crate) | ⚠️ file-level copyleft, used unmodified as a dependency (DOMPurify's MPL option is already accepted) |
| nusb       | 0.2.9 (2026-10-24)  | MIT / Apache-2.0 | Bundled (Rust crate) | ✅                                                                                                   |

#### Platform limits

Raw USB transfers need WinUSB (Zadig) on Windows and udev rules on Linux; macOS blocks devices
that have a kernel driver. The Devices view therefore **enumerates and watches only**; raw
transfers are a later decision (a board family that needs them, through a plugin). Nine data bits
are not supported by the OS drivers. High baud rates (2 Mbps) are limited by the UI's batching,
not by the port: the reader thread never drops bytes, the UI keeps the last 50 000 lines.

#### Size and dependencies

**M** (three issues: core sessions and the Monitor, Plotter and Logs source, Devices view and
hotplug). No kit change.

### 4.3 Language intelligence (E-M3)

#### What it is

Completion, diagnostics as you type, go to definition into libraries and the core, hover with
documentation, signature help, document symbols (Outline), rename and formatting, for `.ino`,
`.cpp` and `.h` files of a sketch and of its libraries.

#### How to build it

- `tools.json`: **arduino-language-server** 0.7.7 and **clangd** for the four platforms,
  downloaded on first use. The E-M3 spike ([spikes/arduino-language-server.md](spikes/arduino-language-server.md))
  replaced clangd 23.1.0 by Arduino's clangd 14.0.0 build, as Arduino IDE 2 ships it: the
  server panics on the symbol tags of clangd 21 and later. One server per sketch and board (key `arduino@<sketch>`),
  started with `-clangd`, `-cli`, `-cli-config` and `-fqbn`, restarted when the board changes;
  the sketch's core must be installed first (E-M1's notification).
- The LSP manager's `Transport::Stdio` as the other servers; the server's own `.ino` mapping
  means Baku's editor sees ordinary LSP positions. Diagnostics of the preprocessed `.ino.cpp`
  are already mapped by the server.
- Formatting through clangd, with the server's built-in Arduino style unless the sketch has its
  own `.clang-format` (no separate clang-format: the spike found none in clangd's release).
  `compile_commands.json` is written by `compile --only-compilation-database` for the
  clangd-only fallback below (not built in E-M3: see the spike).
- Library manager panel (`lib search`, `lib list`, `lib install`, `lib upgrade`,
  `lib uninstall`; the examples come from the `examples` of `lib list`, so `lib examples` is not
  needed), examples copied into the workspace as new sketches, "Include library" inserting
  `#include` lines (built: issue #108).

#### Alternative: clangd alone

`compile --only-compilation-database` writes a `compile_commands.json` that clangd reads
directly, with no AGPL server. But `.ino` files need the Arduino preprocessing (prototypes
inserted, `Arduino.h` included, several `.ino` concatenated) and a position mapping: that is
arduino-language-server's job (its core, about 10 000 lines of Go). Rewriting it is out of
proportion; clangd alone stays the fallback for `.cpp` / `.h` when the server is not installed.

#### Third-party components

| Component               | Version (date)                      | Licence                        | Mode                                         | Status                                                                                                                                                                                 |
| ----------------------- | ----------------------------------- | ------------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arduino-language-server | 0.7.7 (2025-03-19)                  | AGPL-3.0                       | Downloaded on first use, driven as a process | ⚠️ copyleft: process only, never linked, no code read or copied. **Spike** done: works with arduino-cli 1.5.1 ([spikes/arduino-language-server.md](spikes/arduino-language-server.md)) |
| clangd (Arduino build)  | 14.0.0 (downloads.arduino.cc/tools) | Apache-2.0 WITH LLVM-exception | Downloaded on first use                      | ✅ replaces clangd 23.1.0 after the spike (symbol tags make the server panic)                                                                                                          |

#### Size and dependencies

**M** (two to three issues: servers and tools, library manager, formatting). No kit change.

### 4.4 Debugging (E-M4)

#### What it is

Breakpoints, stepping, variables, call stack, memory and registers on boards that have a debug
port: Raspberry Pi Pico (RP2040 / RP2350 with a Debug Probe or a second Pico), Nano 33 BLE,
Portenta, GIGA, UNO R4 (Renesas RA4M1, with an external CMSIS-DAP probe), ESP32-C3 / C6 / S3
(built-in USB-JTAG), STM32, nRF52. **AVR boards (UNO, Nano, Mega) cannot be debugged**: there is
no open debug server for their ICE; Baku says so.

#### How to build it

- **probe-rs's DAP server**, downloaded on first use. The E-M4 spike
  ([spikes/probe-rs.md](spikes/probe-rs.md)) chose `probe-rs dap-server` **on stdio** (no
  port to pick), so it is a `Transport::Stdio` adapter (`AdapterKind::Arduino`, adapter id
  `probe-rs-debug`). The chip comes from a table of the official boards, else from
  `arduino-cli debug --info` (the SVD file's name, then the OpenOCD target scripts), each
  candidate checked with `probe-rs chip info`; a `chip` in the configuration wins. The ELF is the
  executable of `debug --info`, after a compile with `--optimize-for-debug` for the same board;
  `flashingConfig` makes a launch upload too, an attach leaves the board as it is. Supports
  CMSIS-DAP, ST-Link, J-Link, FTDI and the ESP32 built-in USB-JTAG (built: issue #113).
- Launch configuration `arduino` in `.baku/launch.json` (sketch, board, chip, probe, speed,
  connect under reset); "Debug" in the title bar compiles then starts the session; AVR boards
  are refused with a message.
- RTT: every channel probe-rs announces is opened (`rttWindowOpened`), its text goes to the
  session's Output as the program's; `probe-rs-show-message` goes to the debug console.
- Fallback: `arduino-cli debug` (GDB over OpenOCD) typed in an integrated terminal, offered on
  the `chip-unknown` failure and in the palette; no DAP bridge over GDB/MI is written (a large,
  fragile piece) (built: issue #114).
- Hardware: built and tested against probe-rs 0.32.0 without a board; sessions on real boards
  and probes stay to check (issue #86).
- Later: SVD peripheral registers (the `svd_file` of `debug --info` is already passed to
  probe-rs), RTT output in the Serial Monitor, semihosting.

#### Third-party components

| Component                          | Version (date)      | Licence           | Mode                     | Status                                                                                             |
| ---------------------------------- | ------------------- | ----------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| probe-rs (`probe-rs-tools` binary) | 0.32.0 (2026-07-22) | MIT / Apache-2.0  | Downloaded on first use  | ✅ Release archives per platform: `tar.xz` on Linux and macOS, read by lzma-rs (MIT) in `tools.rs` |
| OpenOCD, GDB of the cores          | The cores' versions | GPL-2.0 / GPL-3.0 | The user's (arduino-cli) | ✅ only run in a terminal by the fallback                                                          |

#### Size and dependencies

**L** (chip mapping and spike, DAP adapter and session, launch configurations and title bar,
flashing, RTT, help and screenshots). No kit change.

## 5. Third-party components (consolidated)

| Component                                     | Version (date)      | Licence                        | Mode                                                                |
| --------------------------------------------- | ------------------- | ------------------------------ | ------------------------------------------------------------------- |
| arduino-cli                                   | 1.5.1 (2026-06-05)  | GPL-3.0                        | Downloaded, process                                                 |
| arduino-language-server                       | 0.7.7 (2025-03-19)  | AGPL-3.0                       | Downloaded, process                                                 |
| clangd, clang-format                          | 23.1.0 (2026-09-02) | Apache-2.0 WITH LLVM-exception | Downloaded, process                                                 |
| probe-rs tools                                | 0.32.0 (2026-07-22) | MIT / Apache-2.0               | Downloaded, process                                                 |
| serialport (crate)                            | 4.10.1 (2026-09-08) | MPL-2.0                        | Bundled                                                             |
| nusb (crate)                                  | 0.2.9 (2026-10-24)  | MIT / Apache-2.0               | Bundled                                                             |
| `cpp`, `c` grammars (tm-grammars)             | 1.32.22             | MIT                            | Bundled                                                             |
| Arduino cores and tools                       | per core index      | LGPL-2.1, GPL-2.0 / 3.0, BSD-3 | The user's, through arduino-cli                                     |
| PlatformIO Core (section 8)                   | 6.2.0 (PyPI)        | Apache-2.0                     | Used if installed, later                                            |
| Arduino IDE 2, vscode-arduino, PlatformIO IDE | —                   | AGPL-3.0, MIT, Apache-2.0      | **Excluded**: no code read or copied; references for behaviour only |

## 6. Platform matrix

| Feature                      | Windows                         | Linux                          | macOS (Apple Silicon) |
| ---------------------------- | ------------------------------- | ------------------------------ | --------------------- |
| Verify, Upload (arduino-cli) | Yes                             | Yes (x64)                      | Yes                   |
| Serial monitor, plotter      | Yes (vendor drivers for clones) | Yes (`dialout` / udev)         | Yes                   |
| USB device list, hotplug     | Yes                             | Yes                            | Yes                   |
| Raw USB transfers            | Later (WinUSB)                  | Later (udev)                   | Later                 |
| Language intelligence        | Yes                             | Yes                            | Yes                   |
| Debugging (probe-rs)         | Yes (WinUSB for some probes)    | Yes (udev rules for the probe) | Yes                   |
| Debugging of AVR boards      | No                              | No                             | No                    |

## 7. Milestones

| Milestone | Content                                                                                                       | Size | Why this order                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------- |
| **E-M1**  | Sketches and boards: arduino-cli, detection, selectors, Verify, Upload, Error List, cores on demand, grammars | M    | The daily loop; everything else sits on it                       |
| **E-M2**  | Serial and USB: Monitor, Plotter, Logs source, Devices view, hotplug, port handed over around uploads         | M    | The author's explicit request; needs E-M1's board and port model |
| **E-M3**  | Language intelligence: arduino-language-server, clangd, library manager, examples, formatting                 | M    | After the spike on arduino-cli 1.5 compatibility                 |
| **E-M4**  | Debugging: probe-rs DAP server, launch configurations, flashing, RTT; `arduino-cli debug` fallback            | L    | Needs a probe to test; the smallest audience                     |

## 8. Out of scope, or later

- **PlatformIO projects** (`platformio.ini`): later, as "used if installed" (`pio run`,
  `pio device monitor` replaced by Baku's monitor, `pio debug` through its GDB). Not in the
  first four milestones.
- **MicroPython / CircuitPython boards**: the Serial Monitor already gives the REPL; file
  transfer (`mpremote`) and a Python language server are another plan.
- **ESP-IDF, Zephyr, Mbed CLI, STM32CubeIDE projects**: out of scope (section 3.5).
- **Raw USB transfers, custom USB classes**: a plugin contribution when a board family needs
  them.
- **Arduino Cloud, OTA uploads over the network**: not planned (the `network` protocol of
  arduino-cli could be exposed in the port selector later at low cost).

## 9. Open decisions

| #   | Decision                           | Options                                                              | Recommendation                                                                       | Status                                            |
| --- | ---------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------- |
| E1  | Engine                             | arduino-cli as a process; arduino-cli daemon (gRPC); PlatformIO; own | arduino-cli as a process, `--format json`; gRPC reconsidered with part 2 decision 14 | Accepted: [ADR 0019](adr/0019-embedded-boards.md) |
| E2  | Copyleft tools (GPL-3.0, AGPL-3.0) | Drive as processes, never link or copy; refuse                       | Drive as processes (the rule `licenses.md` already applies to dnSpy's code)          | Accepted: ADR 0019                                |
| E3  | arduino-cli data folder            | The standard Arduino15 folder; a Baku-private folder                 | Standard folder by default (shared cores and libraries), a setting for a private one | Accepted: ADR 0019                                |
| E4  | Serial monitor                     | Baku's own (serialport crate); arduino-cli pluggable monitor         | Baku's own; the pluggable monitor only for non-serial protocols, later               | Accepted: ADR 0019                                |
| E5  | USB                                | Enumerate and watch (nusb); raw transfers too                        | Enumerate and watch in v1                                                            | Accepted: ADR 0019                                |
| E6  | Language intelligence              | arduino-language-server + clangd; clangd alone; none                 | arduino-language-server + clangd, after a compatibility spike                        | Accepted: ADR 0019                                |
| E7  | Debugging                          | probe-rs DAP; GDB/MI bridge; `arduino-cli debug` in a terminal only  | probe-rs DAP, terminal fallback; no GDB/MI bridge                                    | Accepted: ADR 0019                                |
| E8  | Built-in or plugin                 | Built-in; plugin                                                     | Built-in (core services), plugins for board-family extras later                      | Accepted: ADR 0019                                |
| E9  | Specification §1 and §12           | Amend (part 3: Arduino ecosystem boards); keep                       | Amend                                                                                | Accepted: ADR 0019                                |

## 10. Risks

| Risk                                                                                              | Mitigation                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arduino-language-server 0.7.7 (arduino-cli 1.0.3 bindings) does not work with arduino-cli 1.5.1   | Spike done (2026-12-20): it works with arduino-cli 1.5.1; clangd pinned to Arduino's 14.0.0 build, every sketch source opened, unimplemented methods filtered ([spike](spikes/arduino-language-server.md)) |
| Serial port permissions and drivers vary per machine                                              | Precise messages with the fix (group, udev rule, vendor driver); a "Diagnose port" action that lists what Baku sees                                                                                        |
| A board changes port during the upload                                                            | `updated_upload_port`, serial number matching, reconnect notification                                                                                                                                      |
| Compiler diagnostics point into the preprocessed `.ino.cpp`                                       | Path and line mapping in the gcc profile, checked by tests with real arduino-cli output                                                                                                                    |
| probe-rs chip names differ from the cores' OpenOCD targets                                        | A mapping table per core, tested with real boards; the terminal fallback for the rest                                                                                                                      |
| `tar.xz` archives (probe-rs) not read by `tools.rs`                                               | Add an `xz` reader (the `xz2` or `liblzma` crate, MIT), or repackage is not an option (no redistribution): the reader it is                                                                                |
| Serial output at 2 Mbps floods the UI                                                             | Batching as the terminal, a bounded buffer, the plotter sampling at the frame rate                                                                                                                         |
| Installer and first-use downloads grow (clangd is about 20 MB, arduino-cli 20 MB, probe-rs 15 MB) | All downloaded on first use of the feature, none in the installer                                                                                                                                          |
