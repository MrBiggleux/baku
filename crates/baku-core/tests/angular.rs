//! Integration test of the Angular server (`@angular/language-server` with Baku's pinned
//! language service and TypeScript, issue #51) through the LSP manager, on an app made by the
//! Angular CLI (`npx @angular/cli new --minimal`, or the same files written by hand when the
//! CLI cannot be fetched) with its runtime packages installed (`npm install`, without the
//! build tools): a component with an external template, and the CLI's own with an inline one.
//!
//! Ignored by default: it needs the network (npm), the system Node.js the manifest asks for,
//! and the three tools in `BAKU_TOOLS_DIR` (a Baku tools folder: `<name>/<version>/`;
//! downloaded there first, with the checks of the manifest, when `BAKU_TOOLS_DOWNLOAD=1`).
//! Timings are printed (`-- --nocapture`) and recorded in docs/performance.md:
//!
//! ```text
//! BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
//!   cargo test -p baku-core --test angular -- --ignored --nocapture
//! ```

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use baku_core::lsp::{angular, typescript, EventSink, LspEvent, LspManager, Starter};
use baku_core::tools::{Manifest, ToolStore};
use serde_json::{json, Value};

/// A component with an external template (added to the CLI's app).
const GREETING_TS: &str = "import { Component } from '@angular/core';

@Component({
  selector: 'app-greeting',
  templateUrl: './greeting.html',
})
export class Greeting {
  name = 'Ada';
  count = 3;
}
";
/// Line 0: `name` (completion and definition); line 1: an unknown property (diagnostic).
const GREETING_HTML: &str = "<p>Hello, {{ name }}!</p>
<p>{{ missing }}</p>
";

/// The CLI's files that matter here (`ng new --minimal`, 22.2), when it cannot be fetched.
const FALLBACK: &[(&str, &str)] = &[
    (
        "angular.json",
        r#"{ "version": 1, "projects": { "demo": { "projectType": "application", "root": "", "sourceRoot": "src" } } }"#,
    ),
    (
        "package.json",
        r#"{
  "name": "demo",
  "private": true,
  "dependencies": {
    "@angular/common": "^22.2.0",
    "@angular/compiler": "^22.2.0",
    "@angular/core": "^22.2.0",
    "@angular/platform-browser": "^22.2.0",
    "rxjs": "~7.8.0",
    "tslib": "^2.3.0"
  },
  "devDependencies": { "typescript": "~6.0.2" }
}"#,
    ),
    (
        "tsconfig.json",
        r#"{
  "compilerOptions": { "experimentalDecorators": true, "importHelpers": true, "target": "ES2022", "module": "preserve" },
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }]
}"#,
    ),
    (
        "tsconfig.app.json",
        r#"{ "extends": "./tsconfig.json", "compilerOptions": { "types": [] }, "include": ["src/**/*.ts"] }"#,
    ),
    (
        "src/main.ts",
        "import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';

bootstrapApplication(App).catch((err) => console.error(err));
",
    ),
    (
        "src/app/app.ts",
        "import { Component, signal } from '@angular/core';

@Component({
  imports: [],
  selector: 'app-root',
  styles: [],
  template: ` <h1>Hello, {{ title() }}</h1> `,
})
export class App {
  protected readonly title = signal('demo');
}
",
    ),
];

fn npm() -> Command {
    Command::new(if cfg!(windows) { "npm.cmd" } else { "npm" })
}

/// The app in `base/demo`: made by the CLI, or by hand; its runtime packages installed.
fn scaffold(base: &Path) -> Option<(PathBuf, &'static str)> {
    let start = Instant::now();
    let root = base.join("demo");
    let cli = Command::new(if cfg!(windows) { "npx.cmd" } else { "npx" })
        .args([
            "--yes",
            "@angular/cli@22.2.4",
            "new",
            "demo",
            "--minimal",
            "--skip-install",
            "--skip-git",
            "--defaults",
            "--ssr=false",
            "--style=css",
            "--routing=false",
        ])
        .current_dir(base)
        .output()
        .is_ok_and(|o| o.status.success() && root.join("src/app/app.ts").is_file());
    let how = if cli {
        // The runtime packages and TypeScript only: the build tools are not needed.
        let path = root.join("package.json");
        let mut package: Value =
            serde_json::from_str(&std::fs::read_to_string(&path).ok()?).ok()?;
        let typescript = package["devDependencies"]["typescript"].clone();
        package["devDependencies"] = json!({ "typescript": typescript });
        std::fs::write(&path, package.to_string()).ok()?;
        "Angular CLI 22.2.4"
    } else {
        for (path, text) in FALLBACK {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent()?).ok()?;
            std::fs::write(path, text).ok()?;
        }
        "hand-written (CLI unavailable)"
    };
    let installed = npm()
        .args(["install", "--ignore-scripts", "--no-audit", "--no-fund"])
        .current_dir(&root)
        .output()
        .is_ok_and(|o| o.status.success());
    if !installed {
        return None;
    }
    std::fs::write(root.join("src/app/greeting.ts"), GREETING_TS).ok()?;
    std::fs::write(root.join("src/app/greeting.html"), GREETING_HTML).ok()?;
    eprintln!(
        "app {how}, packages installed in {:.1} s",
        start.elapsed().as_secs_f64()
    );
    Some((root, how))
}

/// Entry points of the three pinned tools in `BAKU_TOOLS_DIR`, downloaded first if asked.
fn tools() -> Option<(PathBuf, PathBuf, PathBuf, Option<String>)> {
    let dir = PathBuf::from(std::env::var_os("BAKU_TOOLS_DIR")?);
    let manifest = Manifest::parse(include_str!("../../../src-tauri/tools.json")).ok()?;
    let specs = [
        manifest.get(angular::SERVER_TOOL)?,
        manifest.get(angular::SERVICE_TOOL)?,
        manifest.get(typescript::TYPESCRIPT_TOOL)?,
    ];
    let store = ToolStore::new(&dir);
    if std::env::var_os("BAKU_TOOLS_DOWNLOAD").is_some() {
        for spec in specs {
            let start = Instant::now();
            if store.installed(spec).is_none() {
                store
                    .ensure(spec, &mut |_| {}, &AtomicBool::new(false))
                    .expect("download");
                eprintln!(
                    "{} {} downloaded and unpacked in {:.2} s",
                    spec.name,
                    spec.version,
                    start.elapsed().as_secs_f64()
                );
            }
        }
    }
    Some((
        store.installed(specs[0])?,
        store.installed(specs[1])?,
        store.installed(specs[2])?,
        specs[0].node_runtime.clone(),
    ))
}

/// 0-based position of `needle` in `text`, `offset` characters into it.
fn position(text: &str, needle: &str, offset: usize) -> Value {
    let at = text.find(needle).expect(needle) + offset;
    let line = text[..at].matches('\n').count();
    let character = at - text[..at].rfind('\n').map_or(0, |i| i + 1);
    json!({ "line": line, "character": character })
}

fn labels(answer: &Value) -> Vec<String> {
    let items = answer.get("items").unwrap_or(answer);
    items
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|i| i["label"].as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// Events of the servers, with the time they arrived.
struct Events(Mutex<Vec<(Instant, LspEvent)>>);

impl Events {
    /// Arrival of the first event that matches, waiting for it at most `timeout`.
    fn wait(&self, timeout: Duration, found: impl Fn(&LspEvent) -> bool) -> Option<Instant> {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            let events = self.0.lock().unwrap();
            if let Some((at, _)) = events.iter().find(|(_, e)| found(e)) {
                return Some(*at);
            }
            drop(events);
            std::thread::sleep(Duration::from_millis(20));
        }
        None
    }
}

#[test]
#[ignore = "needs the network (npm), Node.js and the Angular tools (BAKU_TOOLS_DIR)"]
fn angular_completes_checks_and_navigates_templates() {
    let Some((server, service, tsserver, node_runtime)) = tools() else {
        eprintln!("skipped: Angular tools not installed (BAKU_TOOLS_DIR)");
        return;
    };
    let node = match baku_core::node::locate(node_runtime.as_deref().unwrap_or("0")) {
        Ok(node) => node,
        Err(e) => {
            eprintln!("skipped: {e}");
            return;
        }
    };
    let temp = tempfile::tempdir().unwrap();
    // Canonical: the server answers with resolved paths (/tmp may be a link).
    let base = temp.path().canonicalize().unwrap();
    let Some((root, _)) = scaffold(&base) else {
        eprintln!("skipped: npm install failed (network?)");
        return;
    };
    assert!(angular::is_project_dir(&root));

    let events = Arc::new(Events(Mutex::default()));
    let recorded = events.clone();
    let sink: EventSink =
        Arc::new(move |event| recorded.0.lock().unwrap().push((Instant::now(), event)));
    // As the app's starter: the workspace's pair if it has one, else Baku's.
    let chosen: Arc<Mutex<Vec<angular::Probes>>> = Arc::default();
    let record = chosen.clone();
    let starter: Starter = Arc::new(move |request, _sink| {
        let probes = angular::Probes::workspace(&angular::project_dirs(&request.root))
            .unwrap_or_else(|| angular::Probes::bundled(&service, &tsserver));
        record.lock().unwrap().push(probes.clone());
        Ok(angular::config(
            &node.executable,
            &server,
            &probes,
            &request.root,
        ))
    });
    let manager = LspManager::new(HashMap::from([("angular".to_owned(), starter)]), sink);
    let cancel = AtomicBool::new(false);
    let request = |file: &str, method: &str, params: Value| {
        manager
            .request(
                "tab",
                "angular",
                Some(file),
                Some(1),
                method,
                params,
                &cancel,
            )
            .unwrap()
    };

    let (component, template) = ("src/app/greeting.ts", "src/app/greeting.html");
    let start = Instant::now();
    manager
        .open("tab", "angular", &root, &root, component, 1, GREETING_TS)
        .expect("server started");
    let started = start.elapsed();
    // `ng new` installs no language service: Baku's pair.
    assert!(chosen.lock().unwrap()[0].tsdk.is_some());
    manager
        .open("tab", "angular", &root, &root, template, 1, GREETING_HTML)
        .unwrap();
    let opened = Instant::now();

    // Completion in the template: the members of the component (the first answer loads the
    // project and compiles it).
    let first = Instant::now();
    let answer = request(
        template,
        "textDocument/completion",
        json!({ "position": position(GREETING_HTML, "name", 1), "context": { "triggerKind": 1 } }),
    );
    let first_completion = first.elapsed();
    let items = labels(&answer);
    assert!(
        items.iter().any(|l| l == "name") && items.iter().any(|l| l == "count"),
        "completion: {items:?}"
    );
    let again = Instant::now();
    request(
        template,
        "textDocument/completion",
        json!({ "position": position(GREETING_HTML, "name", 1), "context": { "triggerKind": 1 } }),
    );
    let warm_completion = again.elapsed();

    // The unknown property of the template comes back as a published diagnostic.
    let diagnostic = |e: &LspEvent| match e {
        LspEvent::Diagnostics {
            path, diagnostics, ..
        } => path == template && diagnostics.to_string().contains("missing"),
        _ => false,
    };
    let diagnostics_time = events
        .wait(Duration::from_secs(60), diagnostic)
        .expect("no diagnostic for `missing`")
        .duration_since(opened);

    // Definition of a component property from the template.
    let definition_start = Instant::now();
    let definition = request(
        template,
        "textDocument/definition",
        json!({ "position": position(GREETING_HTML, "name", 1) }),
    );
    let definition_time = definition_start.elapsed();
    let location = &definition[0];
    assert_eq!(
        location
            .get("targetPath")
            .or_else(|| location.get("path"))
            .cloned(),
        Some(json!(component)),
        "{definition}"
    );
    let range = location
        .get("targetSelectionRange")
        .or_else(|| location.get("range"))
        .unwrap();
    assert_eq!(
        range["start"],
        position(GREETING_TS, "name =", 0),
        "{definition}"
    );

    let hover = request(
        template,
        "textDocument/hover",
        json!({ "position": position(GREETING_HTML, "name", 1) }),
    );
    assert!(hover.to_string().contains("name"), "hover: {hover}");
    // The shapes of the answers, for the demo engine (src/lib/backend/demoAngular.ts).
    if std::env::var_os("BAKU_LSP_DUMP").is_some() {
        let diagnostics: Vec<_> = events
            .0
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(_, e)| match e {
                LspEvent::Diagnostics { diagnostics, .. } => Some(diagnostics.to_string()),
                _ => None,
            })
            .collect();
        let completion: String = answer.to_string().chars().take(2000).collect();
        eprintln!("completion: {completion}\nhover: {hover}\ndiagnostics: {diagnostics:?}");
    }

    // On the `.ts` file, `angularOnly`: nothing outside the decorator (the TypeScript server
    // answers there), and references of a property include its template usages.
    let outside = request(
        component,
        "textDocument/completion",
        json!({ "position": position(GREETING_TS, "count = 3", 8), "context": { "triggerKind": 1 } }),
    );
    assert!(labels(&outside).is_empty(), "outside: {outside}");
    let references = request(
        component,
        "textDocument/references",
        json!({ "position": position(GREETING_TS, "name =", 1), "context": { "includeDeclaration": true } }),
    );
    let paths: Vec<_> = references
        .as_array()
        .map(|r| r.iter().filter_map(|l| l["path"].as_str()).collect())
        .unwrap_or_default();
    assert!(
        paths.contains(&template) && paths.contains(&component),
        "references: {references}"
    );

    // Rename from the template: the property and its usage (one `WorkspaceEdit`).
    let rename = request(
        template,
        "textDocument/rename",
        json!({ "position": position(GREETING_HTML, "name", 1), "newName": "person" }),
    );
    let renamed = rename.to_string();
    assert!(
        renamed.contains("greeting.ts") && renamed.contains("greeting.html"),
        "rename: {rename}"
    );

    // The CLI's component: completion in its inline template.
    let app = std::fs::read_to_string(root.join("src/app/app.ts")).unwrap();
    manager
        .open("tab", "angular", &root, &root, "src/app/app.ts", 1, &app)
        .unwrap();
    let inline_start = Instant::now();
    let inline = request(
        "src/app/app.ts",
        "textDocument/completion",
        json!({ "position": position(&app, "title()", 1), "context": { "triggerKind": 1 } }),
    );
    let inline_time = inline_start.elapsed();
    assert!(
        labels(&inline).iter().any(|l| l == "title"),
        "inline: {inline}"
    );

    // The workspace's own language service (and its TypeScript), once installed.
    let core: Value = serde_json::from_str(
        &std::fs::read_to_string(root.join("node_modules/@angular/core/package.json")).unwrap(),
    )
    .unwrap();
    let version = core["version"].as_str().unwrap();
    let installed = npm()
        .args([
            "install",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            "--save-dev",
        ])
        .arg(format!("@angular/language-service@{version}"))
        .current_dir(&root)
        .output()
        .is_ok_and(|o| o.status.success());
    assert!(installed, "npm install @angular/language-service");
    manager.restart("tab", "angular");
    let restart = Instant::now();
    manager
        .open("tab", "angular", &root, &root, template, 1, GREETING_HTML)
        .unwrap();
    let answer = request(
        template,
        "textDocument/completion",
        json!({ "position": position(GREETING_HTML, "name", 1), "context": { "triggerKind": 1 } }),
    );
    let workspace_time = restart.elapsed();
    assert!(labels(&answer).iter().any(|l| l == "count"), "{answer}");
    let probes = chosen.lock().unwrap().last().cloned().unwrap();
    assert_eq!(probes.tsdk, None, "{probes:?}");
    assert_eq!(probes.service, std::slice::from_ref(&root));

    eprintln!(
        "Angular server: started in {:.2} s; first completion in a template (project load and \
         compilation) {:.2} s, then {:.0} ms; template diagnostic {:.2} s after opening; \
         definition {:.0} ms; inline template completion {:.0} ms; with the workspace's \
         language service {version}: restart and first completion {:.2} s",
        started.as_secs_f64(),
        first_completion.as_secs_f64(),
        warm_completion.as_secs_f64() * 1000.0,
        diagnostics_time.as_secs_f64(),
        definition_time.as_secs_f64() * 1000.0,
        inline_time.as_secs_f64() * 1000.0,
        workspace_time.as_secs_f64(),
    );
    let stop = Instant::now();
    manager.stop_all();
    eprintln!("stopped in {:.2} s", stop.elapsed().as_secs_f64());
}
