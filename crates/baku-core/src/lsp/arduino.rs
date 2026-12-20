//! Arduino sketches (ADR 0019, E-M3): arduino-language-server, one per sketch folder and board
//! (server keys `arduino@<sketch folder>`), in front of Arduino's own clangd build.
//!
//! arduino-language-server (AGPL-3.0) is **driven as a separate process only**, as arduino-cli:
//! downloaded on first use (`tools.json`), never linked, none of its code read or copied. It
//! preprocesses the sketch with arduino-cli (`compile --only-compilation-database`), maps the
//! `.ino` files onto the generated `.ino.cpp` and back, and forwards everything else to clangd,
//! so Baku's editor sees ordinary LSP positions in the `.ino`, `.cpp` and `.h` files.
//!
//! Findings of the E-M3 spike (docs/spikes/arduino-language-server.md), which shape this
//! module and the editor bridge:
//!
//! - clangd 23 adds symbol tags to every document symbol, and arduino-language-server 0.7.7
//!   panics on any tag (outline lost, server gone): Arduino's clangd 14 build is pinned, as
//!   Arduino IDE 2 does;
//! - a location in a file of the sketch the client has not opened makes the server fail and
//!   exit: the editor opens every source file of the sketch first;
//! - it needs a configuration file of arduino-cli even when Baku shares the user's own: the
//!   effective configuration (`config dump`) is written to Baku's folder then (JSON is YAML);
//! - formatting is clangd's, with arduino-language-server's built-in Arduino style unless the
//!   sketch has its own `.clang-format`.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::server::{Limits, ServerConfig};

/// Base server key (`arduino@<sketch folder>` for each sketch).
pub const ARDUINO: &str = "arduino";
/// Names of the tools in `tools.json`.
pub const SERVER_TOOL: &str = "arduino-language-server";
pub const CLANGD_TOOL: &str = "arduino-clangd";

/// Files of a sketch folder the server must have open (`.ino`, `.pde`, C and C++ sources and
/// headers), the editor's list in `src/editor/arduino.ts`.
pub const SOURCE_EXTENSIONS: &[&str] = &[
    "ino", "pde", "c", "cpp", "cc", "cxx", "h", "hpp", "hh", "hxx", "s",
];

/// What arduino-language-server 0.7.7 implements (`ls/lsp_server_ide.go`): any other request
/// (`completionItem/resolve`, references, semantic tokens, code lenses, workspace symbols, a
/// command) makes it panic and exit. The client capabilities it forwards to clangd make clangd
/// ask for refreshes it does not implement either: left out.
pub const LIMITS: Limits = Limits {
    methods: &[
        "textDocument/completion",
        "textDocument/hover",
        "textDocument/signatureHelp",
        "textDocument/definition",
        "textDocument/typeDefinition",
        "textDocument/implementation",
        "textDocument/documentHighlight",
        "textDocument/documentSymbol",
        "textDocument/codeAction",
        "textDocument/formatting",
        "textDocument/rangeFormatting",
        "textDocument/rename",
    ],
    without_capabilities: &[
        "/workspace/semanticTokens",
        "/workspace/inlayHint",
        "/workspace/codeLens",
        "/workspace/diagnostics",
        "/workspace/applyEdit",
        "/workspace/executeCommand",
        "/workspace/workspaceFolders",
        "/workspace/configuration",
        "/textDocument/semanticTokens",
        "/textDocument/inlayHint",
        "/textDocument/codeLens",
        "/textDocument/diagnostic",
        "/textDocument/typeHierarchy",
        "/textDocument/callHierarchy",
        "/textDocument/rename/prepareSupport",
    ],
};

/// Every document goes to clangd as C++ (the `.ino` files become one `.ino.cpp`).
fn language_id(path: &str) -> &'static str {
    if path.to_ascii_lowercase().ends_with(".c") {
        "c"
    } else {
        "cpp"
    }
}

/// What a sketch's server needs.
pub struct Setup<'a> {
    /// arduino-language-server.
    pub server: &'a Path,
    /// Arduino's clangd build.
    pub clangd: &'a Path,
    /// arduino-cli, and the configuration file it reads.
    pub cli: &'a Path,
    pub cli_config: &'a Path,
    /// Board of the sketch (`arduino:avr:uno`).
    pub fqbn: &'a str,
    /// The sketch folder.
    pub sketch: &'a Path,
}

pub fn args(setup: &Setup) -> Vec<String> {
    vec![
        "-cli".into(),
        setup.cli.to_string_lossy().into_owned(),
        "-cli-config".into(),
        setup.cli_config.to_string_lossy().into_owned(),
        "-clangd".into(),
        setup.clangd.to_string_lossy().into_owned(),
        "-fqbn".into(),
        setup.fqbn.into(),
    ]
}

/// The server of a sketch (the manager sets its key, `arduino@<folder>`).
pub fn config(setup: &Setup) -> ServerConfig {
    ServerConfig {
        language: ARDUINO.into(),
        key: ARDUINO.into(),
        language_id,
        name: "arduino-language-server".into(),
        program: setup.server.to_owned(),
        args: args(setup),
        cwd: setup.sketch.to_owned(),
        env: Vec::new(),
        root: setup.sketch.to_owned(),
        initialization_options: Value::Null,
        configuration: Arc::new(|_| Value::Null),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: Some(LIMITS),
    }
}

/// Platform of a board (`arduino:avr:uno` → `arduino:avr`), the core to install.
pub fn platform_of(fqbn: &str) -> String {
    fqbn.split(':').take(2).collect::<Vec<_>>().join(":")
}

/// The `config` object of `arduino-cli config dump --json`, as the text of a configuration
/// file (JSON is valid YAML), or `None` when the answer has none.
pub fn config_file_text(dump: &Value) -> Option<String> {
    dump.get("config")
        .filter(|c| c.is_object())
        .map(|c| json!(c).to_string())
}

/// Path of the generated configuration file in Baku's folder.
pub fn generated_config(dir: &Path) -> PathBuf {
    dir.join("language-server.yaml")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_the_command_line() {
        let setup = Setup {
            server: Path::new("/t/als"),
            clangd: Path::new("/t/clangd"),
            cli: Path::new("/t/arduino-cli"),
            cli_config: Path::new("/c/cli.yaml"),
            fqbn: "arduino:avr:uno",
            sketch: Path::new("/w/Blink"),
        };
        let config = config(&setup);
        assert_eq!(
            config.args,
            [
                "-cli",
                "/t/arduino-cli",
                "-cli-config",
                "/c/cli.yaml",
                "-clangd",
                "/t/clangd",
                "-fqbn",
                "arduino:avr:uno"
            ]
        );
        assert_eq!(config.root, Path::new("/w/Blink"));
        assert_eq!((config.language_id)("Blink.ino"), "cpp");
        assert_eq!((config.language_id)("util.c"), "c");
        let limits = config.limits.unwrap();
        assert!(limits.allows("textDocument/hover"));
        assert!(!limits.allows("completionItem/resolve"));
        let capabilities = limits.capabilities(json!({
            "workspace": { "semanticTokens": { "refreshSupport": true }, "symbol": {} },
            "textDocument": { "rename": { "prepareSupport": true }, "hover": {} },
        }));
        assert_eq!(
            capabilities,
            json!({ "workspace": { "symbol": {} }, "textDocument": { "rename": {}, "hover": {} } })
        );
    }

    #[test]
    fn reads_the_platform_and_the_configuration() {
        assert_eq!(platform_of("arduino:avr:uno"), "arduino:avr");
        assert_eq!(platform_of("esp32:esp32:esp32:PSRAM=on"), "esp32:esp32");
        let dump = json!({ "config": { "directories": { "data": "/a15" } } });
        assert_eq!(
            config_file_text(&dump).unwrap(),
            r#"{"directories":{"data":"/a15"}}"#
        );
        assert!(config_file_text(&json!({})).is_none());
    }
}
