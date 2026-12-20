# 0019. Boards of the Arduino ecosystem: sketches, serial, USB, debugging

- Status: **accepted** (2026-11-04, author)
- Specification: §1 (amended), §7, §9, §12 (part 3)
- Plan: [embedded-plan.md](../embedded-plan.md); covers decisions **E1 to E9** of its
  section 9
- Milestones: E-M1 to E-M4 (plan, section 7)

## Context

The author asked for Arduino development in Baku, for boards like it, with serial and USB
communication. Baku is "a fast, local-first IDE for .NET and web development" (§1): embedded
boards are a new domain, but the needs are the ones Baku already serves: a tool downloaded on
first use (ADR 0003), supervised processes with decoded output (#21, #59), language servers
(ADR 0003) and debug adapters over DAP (#42, #43), panels per main tab (ADR 0009). The webview
cannot open a serial port (no Web Serial outside Chromium), so ports live in the Rust core, as the
terminal's PTYs do.

Arduino IDE 2 is three processes Baku can host: arduino-cli (compile, upload, boards, libraries,
detection), arduino-language-server (clangd behind an `.ino` mapping) and the cores' tool
chains, installed by arduino-cli. Two of them are copyleft (GPL-3.0, AGPL-3.0).

## Decision

### arduino-cli, as a process (E1)

**arduino-cli** 1.5.1 is downloaded on first use (`tools.json`, SHA-256, offline bundle) and
driven as a process with `--format json`: `board listall`, `board list --watch`, `compile`,
`upload`, `core`, `lib`, `sketch`, `debug --info`. Baku never links it and copies none of its
code. Its gRPC daemon is not used: the first stream Baku really needs decides, together with
decision 14 of the part 2 plan, whether tonic enters Baku. PlatformIO is not the engine; it may
be "used if installed" later for `platformio.ini` projects.

### Copyleft tools driven as processes (E2)

GPL-3.0 (arduino-cli) and AGPL-3.0 (arduino-language-server) components are **run as separate
processes only**, downloaded from their official releases, never linked, modified or
redistributed, and no code is read or copied from them (the rule `licenses.md` already states
for dnSpy). Specification §9 allows them: they are free to use and redistribute, and tied to no
vendor's products. The compilers and upload tools of the cores (avr-gcc, avrdude, openocd,
esptool…) are the user's, installed by arduino-cli in its data folder, like the .NET SDK
(ADR 0007); Baku never ships them.

### The standard Arduino data folder (E3)

Baku's `arduino-cli.yaml` points `directories.data` at the **standard Arduino15 folder** of the
machine, so the cores and libraries are shared with Arduino IDE 2 and the user's own CLI, with a
setting for a Baku-private folder. Indexes are updated on first use and on demand, never on the
start-up path (ADR 0008).

### Serial in Baku's core (E4)

The Serial Monitor and Plotter open the port **themselves**, with the `serialport` crate
(MPL-2.0, used unmodified as a dependency): enumeration with USB identity, every setting, DTR
and RTS, raw and text modes. Sessions are owned by a main tab, batched like the terminal
(`terminal.rs`: reader, emitter every 16 ms or 32 KB, writer channel), released before an
upload and reopened on the port arduino-cli reports after it. The port's lines can be fed to the
log engine as a log source. arduino-cli's pluggable monitors are not used in v1 (non-serial
protocols may use them later).

### USB: enumerate and watch (E5)

The Devices view lists USB devices with their descriptors and hotplug events through `nusb`
(MIT / Apache-2.0). **Raw transfers are not in v1**: they need WinUSB on Windows and udev rules on
Linux, and no board family of the plan needs them; a plugin contribution may add them later.

### Language intelligence: arduino-language-server and clangd (E6)

Downloaded on first use: **arduino-language-server** 0.7.7 (AGPL-3.0, process only, E2) and
**clangd** 23.1.0 with clang-format (Apache-2.0 WITH LLVM-exception). One server per sketch and
board, through the LSP manager's stdio transport, restarted when the board changes. A spike
verifies first that the server (built with arduino-cli 1.0.3 bindings) drives arduino-cli 1.5.1;
otherwise the server gets its own pinned arduino-cli.

_Amended 2026-12-20 by the E-M3 spike ([spikes/arduino-language-server.md](../spikes/arduino-language-server.md)):_
the server drives arduino-cli 1.5.1; clangd is **Arduino's 14.0.0 build** (as Arduino IDE 2),
because the server panics on the symbol tags of clangd 21 and later; formatting is clangd's
with the server's Arduino style, without clang-format; every source of a sketch is opened in its
server, and only the methods it implements are sent. clangd alone, on the
`compile_commands.json` of `compile --only-compilation-database`, is the fallback for `.cpp` /
`.h` files and not a replacement: the `.ino` preprocessing and mapping are the server's job and
are not rewritten.

### Debugging through probe-rs (E7)

Boards with a debug port (Cortex-M and RISC-V: RP2040 / RP2350, nRF52, STM32, Renesas RA4M1,
ESP32-C3 / C6 / S3 with their built-in USB-JTAG) are debugged with **probe-rs's DAP server**
(MIT / Apache-2.0, downloaded on first use) as a `Transport::Server` adapter like js-debug, with
the ELF of the sketch's build and a chip mapped from the board's FQBN. `arduino-cli debug` (GDB
over OpenOCD) is offered in an integrated terminal as the fallback; **no GDB/MI-to-DAP bridge
is written**. AVR boards are not debuggable and Baku says so.

### Built-in, with the plugins for extras (E8)

Serial ports, USB, LSP and DAP sessions, the title bar and the Error List are core services: the
feature is built-in (part 2 plan, section 3.4). Board-family extras (a custom upload, a device
view with raw transfers) can come as plugins through the existing API.

### Specification (E9)

§1 is amended ("and, from part 3, boards of the Arduino ecosystem"), §12 gets a part 3 with
milestones E-M1 to E-M4, §9 gets the rows of section 5 of the plan. Baku does not become an
embedded IDE for every tool chain: PlatformIO, ESP-IDF and Zephyr stay out.

## Alternatives rejected

- **arduino-cli's gRPC daemon from the start**: tonic and prost in Baku, pinned protobuf
  definitions and a daemon per Baku, for streams the CLI's JSON output already gives E-M1.
- **PlatformIO as the engine**: needs Python, a different project model, and is not what Arduino
  users have; kept as a later "used if installed".
- **An own tool chain manager** (boards.txt, platform.txt, discoveries, upload recipes): months
  of work to reproduce arduino-cli.
- **arduino-cli's pluggable monitor for the Serial Monitor**: a subprocess connecting back over
  TCP, settings limited to enums, no DTR / RTS; Baku's own port is simpler and richer.
- **Web Serial in the webview**: Chromium only; not available in WebKitGTK and WKWebView.
- **A GDB/MI-to-DAP bridge** over `arduino-cli debug`: a large, fragile piece that probe-rs makes
  unnecessary for the boards that matter.
- **Rewriting the `.ino` preprocessing for clangd alone**: arduino-language-server's core job,
  about 10 000 lines of Go, for no gain beyond avoiding an AGPL process.
- **A plugin**: cannot own serial ports, LSP or DAP sessions (ADR 0010).

## Consequences

- New core modules: `serial` (sessions, enumeration, DTR / RTS), `usb` (nusb), `arduino`
  (arduino-cli command lines and JSON, sketch detection, `sketch.yaml`, boards and ports model),
  LSP server `arduino`, DAP adapter `probe-rs`; Tauri commands and events `baku://serial`,
  `baku://usb`, `baku://boards`.
- UI: board and port selectors in the title bar, Verify / Upload / Debug, the Serial Monitor and
  Plotter, the Devices view, the Boards and Library managers, `.ino` language on the `cpp`
  grammar, file icons, `sketch.yaml` schema, "New sketch" template, F1 help in three languages,
  screenshots.
- Kit: a **gcc diagnostics profile** in `bestiaire-logparse` (file:line:col, `.ino.cpp` mapped
  back to the `.ino`).
- `tools.rs`: an `xz` reader if probe-rs's release archives stay `tar.xz`.
- Linux `serialport` built without `libudev` (sysfs enumeration), so no new system dependency
  for the build or at run time.
- First-use downloads: arduino-cli (about 20 MB), clangd (about 20 MB), arduino-language-server
  (about 10 MB), probe-rs (about 15 MB); nothing in the installer.

## Licences

Read on 2026-11-04 (plan, section 5), to be re-checked at the exact pinned versions when each
milestone starts: arduino-cli 1.5.1 GPL-3.0 and arduino-language-server 0.7.7 AGPL-3.0 (process
only, E2); clangd 23.1.0 Apache-2.0 WITH LLVM-exception; probe-rs 0.32.0 MIT / Apache-2.0;
serialport 4.10.1 MPL-2.0; nusb 0.2.9 MIT / Apache-2.0; `cpp` and `c` grammars MIT. Arduino IDE
2 (AGPL-3.0), vscode-arduino (MIT) and PlatformIO IDE (Apache-2.0) are references for behaviour
only: no code is read or copied.
