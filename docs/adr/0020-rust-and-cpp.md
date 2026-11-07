# 0020. Rust and C/C++ projects

- Status: **accepted** (2026-11-07, asked by the author), amended the same day by what the first
  implementation found (see "Amendments" below); R1 and C1 started
- Specification: §2 (languages), §6 (build, run, debug, tests), §12 (roadmap)
- Related: [ADR 0003](0003-language-servers-on-demand.md) (tools downloaded on first use),
  [ADR 0007](0007-external-runtimes.md) (runtimes of the machine), [ADR 0019](0019-embedded-boards.md)
  (clangd for the sketches)

## Context

Baku is a .NET and web IDE. Its users also keep Rust tools (Baku's own core is Rust: Tauri) and
C/C++ code (native libraries called through P/Invoke, Arduino sketches, CMake projects next to
a .NET solution). Before this ADR Baku highlighted C and C++ only (Rust had no grammar);
ADR 0019 planned clangd for the sketches.

## Decision

The same shape as the .NET and web support, one milestone per language, Rust first.

### Workspaces and projects

- **Rust**: a folder with `Cargo.toml` (a workspace's members listed from `[workspace]`, read
  by `cargo metadata --format-version 1 --no-deps`, in the explorer's Solution view as
  projects, `target/` hidden). Crates' dependencies under a Dependencies node, as NuGet's.
- **C/C++**: a CMake project (`CMakeLists.txt`, the targets read through the **CMake file API**
  `.cmake/api/v1/query`, no parsing of CMake), `CMakePresets.json` as the configurations of
  the title bar; a bare folder with a `compile_commands.json` (Make, Meson, Bazel) for the
  language server only. MSBuild `.vcxproj` stays out (Visual Studio's own toolchain).

### Language intelligence (ADR 0003: downloaded on first use, pinned)

- **rust-analyzer** (MIT / Apache-2.0), the release binary per platform; inlay hints, code
  lenses Run / Debug of `main` and tests, `cargo check` diagnostics in the Error List.
- **clangd** (Apache-2.0 WITH LLVM-exception), the one of ADR 0019, given the
  `compile_commands.json` of the CMake build folder (`CMAKE_EXPORT_COMPILE_COMMANDS`).

### Build, run, tests

- Rust: `cargo build / run / test / clippy` as tasks of the Output panel (the kit's log engine
  gets a `cargo` profile: `error[E0308]` with `--> src/main.rs:12:5` locations, JSON messages
  `--message-format=json-diagnostic-rendered-ansi` for the Error List). Tests: `cargo test --
--format json -Z unstable-options` is nightly-only, so the Tests panel lists tests from
  rust-analyzer's runnables and reads the libtest text output (`test x::y ... ok`).
- C/C++: `cmake --preset` / `cmake --build`, `ctest --output-junit` for the Tests panel (JUnit
  is already read for other runners), GCC / Clang / MSVC diagnostics in the Error List (the kit
  has the MSVC and GCC formats).

### Debugging

- **CodeLLDB** (MIT; LLDB inside) for Rust and C/C++ on Windows, Linux and macOS: a DAP adapter
  downloaded on first use like netcoredbg. Rust pretty printers come with it.
- **Excluded**: Microsoft's `cpptools` / `vsdbg` (licence restricted to Microsoft products,
  CLAUDE.md), so no MSVC debugger: on Windows CodeLLDB debugs MSVC-built programs through PDBs
  (LLDB's support is good enough for stepping and locals; natvis is not read).

### Prerequisites (groundwork, done now)

Settings › Prerequisites detects `cargo` (with `rustup`), CMake and a C/C++ compiler (`clang`,
`gcc`, or MSVC's `cl` through `vswhere`) under "Planned support: Rust and C/C++", with their
install commands (rustup, winget, Homebrew, apt), so the machine is ready when the milestones
land.

## Amendments (2026-11-07, first implementation)

- **The machine's servers, not pinned downloads.** GitHub's release downloads cannot be checked
  from the build environment, and both servers are better taken from the machine anyway:
  rustup installs rust-analyzer **matched to the toolchain** (`rustup component add
rust-analyzer`, found with `rustup which rust-analyzer`, since rustup's proxy exists even when
  the component is missing), and clangd comes with LLVM (winget `LLVM.LLVM`, Homebrew `llvm`,
  apt `clangd`, Xcode's `xcrun --find clangd`, Visual Studio's "C++ Clang tools"). ADR 0007
  applies as for the SDKs; Settings › Prerequisites installs them. A pinned download stays
  possible later for machines without them.
- **cargo's JSON messages are decoded by Baku**, not by a kit profile: the `cargo` output
  profile of `baku_core::process` shows rustc's rendered text (colours kept) and gives the Error
  List the exact primary span of each diagnostic (`crate::cargo::decode_message`); cargo's own
  stderr is read with the kit's `gcc` profile.
- **Explorer**: the Cargo packages and their dependencies in the Solution view come after the
  tasks (R1 continues); `cargo metadata` is already read (`native_projects`, with `--offline`
  and `--no-deps`: nothing of the project runs).
- **Workspace trust**: rust-analyzer runs build scripts and proc macros, like every Rust
  editor; this falls under the workspace trust decision that the security review of
  2026-11-07 asks for (opening a repository runs its code for TypeScript and MSBuild too).

## Milestones

| Milestone | Content                                                                                  |
| --------- | ---------------------------------------------------------------------------------------- |
| R1        | Cargo workspaces in the explorer, rust-analyzer ✅, cargo tasks and Error List ✅        |
| R2        | Tests panel for Rust, CodeLLDB (Run / Debug lenses, breakpoints)                         |
| C1        | CMake file API, presets ✅, clangd with compile_commands.json ✅, cmake / ctest tasks ✅ |
| C2        | CodeLLDB for C/C++, ctest in the Tests panel, a C++ library debugged from a .NET program |

## Alternatives rejected

- **cpptools / vsdbg**: Microsoft-only licence.
- **Parsing `CMakeLists.txt`**: the file API gives the real targets after configuration.
- **Bundling the Rust and C++ toolchains**: ADR 0007 applies (the machine's runtimes).
- **GDB through its MI interface**: LLDB through CodeLLDB covers the three systems with one
  adapter and DAP.

## Licences (listed in docs/licenses.md)

- rust-analyzer (MIT OR Apache-2.0), the machine's (rustup component).
- clangd (Apache-2.0 WITH LLVM-exception), the machine's.
- TextMate grammars of Rust (microsoft/vscode, MIT) and CMake (twxs/vs.language.cmake, MIT).
- CodeLLDB (MIT; LLVM's LLDB, Apache-2.0 WITH LLVM-exception), downloaded on first use.
