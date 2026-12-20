# Spike: arduino-language-server 0.7.7 with arduino-cli 1.5.1 and clangd

Embedded plan, section 4.3; ADR 0019, decision E6. Done on 2026-12-20 on Linux (x64), with the
`arduino:avr` 1.8.8 core installed by arduino-cli 1.5.1 in a private data folder.

## Question

Does arduino-language-server 0.7.7 (built with arduino-cli 1.0.3 bindings) drive arduino-cli
1.5.1, Baku's pinned version, with the clangd the plan pinned (23.1.0)? What does a client need
to do for it?

## Set-up

A sketch `Blink/` (`Blink.ino` with a global, `setup`, `loop`, a call into `helper.cpp`, an
incomplete `Serial.` line and an `undefinedThing` error; `helper.h`; `helper.cpp`), and a small
LSP client in Python, then Baku's own LSP manager (`crates/baku-core/tests/arduino_language_server.rs`):
`arduino-language-server -cli <arduino-cli> -cli-config <arduino-cli.yaml> -clangd <clangd>
-fqbn arduino:avr:uno`, then `initialize`, `didOpen`, completion, hover, signature help,
definition, rename, document symbols and formatting.

## Results

| Check                                 | clangd 23.1.0 (clangd/clangd)                | clangd 14.0.0 (Arduino build)                      |
| ------------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| Start with arduino-cli 1.5.1          | ✅ (no separate arduino-cli needed)          | ✅                                                 |
| Diagnostics of the `.ino`, mapped     | ✅ 0.8 s, line and column of the `.ino`      | ✅ 0.7 s (1.0 s through Baku's manager)            |
| Completion after `Serial.`            | ✅ 60 items                                  | ✅ 60 items                                        |
| Hover, signature help, rename         | ✅                                           | ✅                                                 |
| Definition (sketch file, core header) | ✅ `helper.cpp`, `cores/arduino/Arduino.h`   | ✅ same                                            |
| Document symbols (Outline)            | ❌ the server panics and exits (symbol tags) | ✅ `counter`, `setup`, `loop`                      |
| Formatting                            | ❌ (server gone)                             | ✅ clangd's, with the server's Arduino style       |
| Download                              | 118 MB zip (`clangd` and its licence only)   | 9 MB `tar.bz2` (`clangd` only); clang-format apart |

## Findings

1. **clangd 23 breaks the outline.** clangd 21 and later add symbol tags (LSP 3.18) to every
   document symbol; arduino-language-server 0.7.7 converts tags with `panic("not
implemented")` as soon as there is one, and the panic ends the process. A client capability
   cannot turn the tags off. Arduino IDE 2 ships Arduino's own clangd 14.0.0 build
   (`downloads.arduino.cc/tools/clangd_14.0.0_<platform>.tar.bz2`, from
   arduino/clang-static-binaries): **pinned instead**, ten times smaller. `tools.rs` gains a
   `tar.bz2` reader (`bzip2` 0.6, pure Rust).
2. **clang-format is not needed.** The clangd/clangd release has no clang-format; formatting
   goes through clangd, and arduino-language-server gives it its built-in Arduino style when the
   sketch has no `.clang-format`.
3. **Every source of the sketch must be open.** A location in a file of the sketch the client
   has not opened (definition of a function of `helper.cpp`) ends in "Document is not
   available", then the server exits. The editor opens every source of the sketch from the disk
   (`src/editor/arduino.ts`), and a source closed in the editor goes back to its text on disk
   instead of `didClose`.
4. **Unimplemented methods end the process.** `completionItem/resolve`, references, semantic
   tokens, code lenses, workspace symbols, commands, folding ranges… are `panic("unimplemented")`
   in `ls/lsp_server_ide.go`, and the client capabilities the server forwards to clangd make
   clangd send requests it does not implement either (`workspace/semanticTokens/refresh` was the
   first one met). Baku's manager now has per-server `Limits`: the methods sent (any other
   request is answered `null` by Baku) and the client capabilities left out of `initialize`.
5. **It needs an arduino-cli configuration file.** By default Baku shares the user's own
   arduino-cli configuration (decision E3) and passes none; the server refuses to start without
   one. Baku writes the effective configuration (`arduino-cli config dump --json`, its `config`
   object: JSON is valid YAML) to its own folder and passes that file.
6. **The hierarchical symbols must be declared.** Without `hierarchicalDocumentSymbolSupport`,
   clangd answers `SymbolInformation`, which the server also converts with a panic. Baku's
   client declares them.

## Decision

arduino-language-server 0.7.7 and arduino-cli 1.5.1 together, no second arduino-cli; Arduino's
clangd 14.0.0 build instead of clangd 23.1.0 (the clangd-only fallback of the plan, for `.cpp` /
`.h` files when the server is not installed, is not built: the server is downloaded on first use
like the others, and `compile --only-compilation-database` stays available if it is ever
needed). Checked again when either version changes: the real test above is ignored by default
and run by hand with the tools' paths.
