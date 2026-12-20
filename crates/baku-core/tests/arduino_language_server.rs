//! Real test of the Arduino sketches' server (E-M3, ADR 0019): arduino-language-server 0.7.7 in
//! front of Arduino's clangd 14, driven by Baku's LSP manager with Baku's client capabilities,
//! as the editor drives it (every source of the sketch opened first): diagnostics of the `.ino`,
//! completion of `Serial.`, hover, definition into another file of the sketch and into the core,
//! document symbols (hierarchical, the outline) and formatting.
//!
//! Ignored by default (it needs the tools and an installed `arduino:avr` core). Set the paths,
//! then run it:
//!
//! ```sh
//! BAKU_ALS=…/arduino-language-server BAKU_ARDUINO_CLANGD=…/clangd \
//! BAKU_ARDUINO_CLI=…/arduino-cli BAKU_ARDUINO_CLI_CONFIG=…/arduino-cli.yaml \
//! cargo test -p baku-core --test arduino_language_server -- --ignored --nocapture
//! ```

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::{arduino, EventSink, LspEvent, LspManager, ServerState, Starter};
use serde_json::{json, Value};

const SKETCH: &str = "#include \"helper.h\"

int counter = 0;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  counter = blinkDelay(counter);
  Serial.undefinedThing++;
}
";
const HELPER_H: &str = "#pragma once\nint blinkDelay(int n);\n";
const HELPER_CPP: &str = "#include \"helper.h\"\nint blinkDelay(int n) {\nreturn n + 1;\n}\n";

fn env(name: &str) -> PathBuf {
    PathBuf::from(std::env::var_os(name).unwrap_or_else(|| panic!("{name} is not set")))
}

struct Events(Mutex<Vec<LspEvent>>);

impl Events {
    fn wait(&self, timeout: Duration, found: impl Fn(&LspEvent) -> bool) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if self.0.lock().unwrap().iter().any(&found) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }
}

fn position_of(text: &str, needle: &str) -> Value {
    let at = text.find(needle).unwrap_or_else(|| panic!("no {needle}"));
    let line = text[..at].matches('\n').count();
    let character = at - text[..at].rfind('\n').map_or(0, |i| i + 1);
    json!({ "line": line, "character": character })
}

#[test]
#[ignore = "real arduino-language-server, clangd and arduino-cli (see the module comment)"]
fn drives_the_server_of_a_sketch() {
    let (server, clangd, cli, cli_config) = (
        env("BAKU_ALS"),
        env("BAKU_ARDUINO_CLANGD"),
        env("BAKU_ARDUINO_CLI"),
        env("BAKU_ARDUINO_CLI_CONFIG"),
    );
    let temp = tempfile::tempdir().unwrap();
    let sketch = temp.path().canonicalize().unwrap().join("Blink");
    std::fs::create_dir_all(&sketch).unwrap();
    for (name, text) in [
        ("Blink.ino", SKETCH),
        ("helper.h", HELPER_H),
        ("helper.cpp", HELPER_CPP),
    ] {
        std::fs::write(sketch.join(name), text).unwrap();
    }

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink = Arc::new(move |event| recorded.0.lock().unwrap().push(event));
    let starter: Starter = Arc::new(move |request, _sink| {
        Ok(arduino::config(&arduino::Setup {
            server: &server,
            clangd: &clangd,
            cli: &cli,
            cli_config: &cli_config,
            fqbn: "arduino:avr:uno",
            sketch: &request.root,
        }))
    });
    let manager = LspManager::new(HashMap::from([("arduino".to_owned(), starter)]), sink);
    let key = "arduino@Blink";
    let start = Instant::now();
    // As the editor: the document, then the other sources of the sketch.
    for (path, text) in [
        ("Blink.ino", SKETCH),
        ("helper.h", HELPER_H),
        ("helper.cpp", HELPER_CPP),
    ] {
        manager
            .open("tab", key, &sketch, &sketch, path, 1, text)
            .expect("opened");
    }
    let ready = |e: &LspEvent| {
        matches!(
            e,
            LspEvent::State {
                state: ServerState::Ready,
                ..
            }
        )
    };
    assert!(events.wait(Duration::from_secs(60), ready), "not ready");
    let diagnosed = |e: &LspEvent| match e {
        LspEvent::Diagnostics {
            path, diagnostics, ..
        } => {
            path == "Blink.ino"
                && diagnostics.as_array().is_some_and(|d| {
                    d.iter().any(|d| {
                        d["message"]
                            .as_str()
                            .is_some_and(|m| m.contains("undefinedThing"))
                    })
                })
        }
        _ => false,
    };
    assert!(
        events.wait(Duration::from_secs(60), diagnosed),
        "no diagnostics: {:#?}",
        events.0.lock().unwrap()
    );
    eprintln!("diagnostics after {:?}", start.elapsed());

    let cancel = AtomicBool::new(false);
    let request = |method: &str, params: Value| {
        manager
            .request(
                "tab",
                key,
                Some("Blink.ino"),
                Some(1),
                method,
                params,
                &cancel,
            )
            .unwrap_or_else(|e| panic!("{method}: {e:?}"))
    };
    // Completion after `Serial.` (at `begin`).
    let position = position_of(SKETCH, "begin");
    let completion = request(
        "textDocument/completion",
        json!({ "position": position, "context": { "triggerKind": 1 } }),
    );
    let items = completion["items"].as_array().cloned().unwrap_or_default();
    assert!(
        items
            .iter()
            .any(|i| i["filterText"].as_str() == Some("println")),
        "{completion:#}"
    );

    let hover = request(
        "textDocument/hover",
        json!({ "position": position_of(SKETCH, "pinMode") }),
    );
    assert!(hover.to_string().contains("pinMode"), "{hover:#}");

    let definition = request(
        "textDocument/definition",
        json!({ "position": position_of(SKETCH, "blinkDelay") }),
    );
    assert_eq!(definition[0]["path"], "helper.cpp", "{definition:#}");
    let core = request(
        "textDocument/definition",
        json!({ "position": position_of(SKETCH, "pinMode") }),
    );
    assert!(
        core[0]["path"]
            .as_str()
            .is_some_and(|p| p.ends_with("Arduino.h")),
        "{core:#}"
    );

    let symbols = request("textDocument/documentSymbol", json!({}));
    let names: Vec<&str> = symbols
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|s| s["name"].as_str())
        .collect();
    assert_eq!(names, ["counter", "setup", "loop"], "{symbols:#}");

    // A formatting of helper.cpp (its body is not indented).
    let edits = manager
        .request(
            "tab",
            key,
            Some("helper.cpp"),
            Some(1),
            "textDocument/formatting",
            json!({ "options": { "tabSize": 2, "insertSpaces": true } }),
            &cancel,
        )
        .unwrap();
    assert!(edits.as_array().is_some_and(|e| !e.is_empty()), "{edits:#}");
    eprintln!("done in {:?}", start.elapsed());
    manager.stop_all();
}
