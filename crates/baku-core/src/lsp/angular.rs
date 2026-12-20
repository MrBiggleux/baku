//! Angular server (issue #51): `@angular/language-server` (MIT, npm), run with the system
//! Node.js (ADR 0007) next to the TypeScript server, for the templates (`.html`, inline
//! templates) and the component decorators. Pinned in `src-tauri/tools.json` and downloaded on
//! first use (ADR 0003), with the two libraries it loads:
//!
//! - `@angular/language-service` (the compiler and the template type-checker), installed under
//!   `node_modules/@angular/language-service` of its tool folder so that Node.js resolves it
//!   from there (`--ngProbeLocations`);
//! - TypeScript (`typescript/lib/tsserverlibrary`), Baku's own being the same pinned tool as
//!   the TypeScript server's (`--tsdk`).
//!
//! The workspace's own `node_modules/@angular/language-service` is preferred (VS Code's
//! "use the workspace version"), **with the workspace's TypeScript**: the language service
//! embeds the Angular compiler, which refuses any TypeScript outside its range (22.x:
//! `>=6.0.0 <6.1.0`), so the two always come from the same place. A workspace without its own
//! language service (the default of `ng new`) gets Baku's pair, 22.2.4 with TypeScript 6.0.3,
//! as `@angular/language-server` declares them.
//!
//! One server per main tab and root (the main root, `angular`, or an attached folder,
//! `angular@<id>`): the UI attaches the documents of an Angular project only (src/editor/
//! angular.ts), and the server finds the `tsconfig.json` of each file itself. An Angular app
//! deeper in the root (the `ClientApp` of an ASP.NET solution) is found by `project_dirs`, so
//! that its `node_modules` is probed too.
//!
//! Behaviour found with 22.2.4 (docs/ARCHITECTURE.md, "Angular"):
//! - the server is a tsserver plugin in `angularOnly` mode: on a `.ts` file it answers only
//!   for Angular (inline templates, decorators, template usages), never TypeScript's own
//!   results, except rename and references, which are a superset (TypeScript's locations and
//!   the templates'). The UI merges the two servers on `.ts` files and removes duplicates;
//! - diagnostics are **published** (after a short delay), never pulled;
//! - no semantic tokens (`semanticTokensProvider` is absent): templates keep their TextMate
//!   colours (`--syn-*`), which the bridge replaces if a later version offers them.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};

use super::server::ServerConfig;

/// Name of the server in the manifest.
pub const SERVER_TOOL: &str = "angular-language-server";
/// Name of `@angular/language-service` in the manifest (when the workspace has none).
pub const SERVICE_TOOL: &str = "angular-language-service";
/// Oldest language service of a workspace the server loads (its `MIN_NG_VERSION`).
const MIN_WORKSPACE_SERVICE: [u32; 3] = [15, 0, 0];
/// Oldest TypeScript the server loads (its `MIN_TS_VERSION`).
const MIN_WORKSPACE_TYPESCRIPT: [u32; 3] = [5, 0, 0];
/// Depth of the search for Angular projects below a root (`src/Web/ClientApp`).
const SCAN_DEPTH: usize = 4;
/// Folders never searched for an Angular project.
const SKIPPED: &[&str] = &[
    "node_modules",
    "bin",
    "obj",
    "dist",
    "out",
    "target",
    "packages",
];
/// Text of a `project.json` (Nx) whose project uses Angular: its builders and executors.
pub const NX_MARKERS: &[&str] = &["@angular", "@nx/angular", "@nrwl/angular"];

/// LSP `languageId` of a document, as the server expects it (`html` for templates).
pub fn language_id(path: &str) -> &'static str {
    let extension = path
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "html" | "htm" => "html",
        _ => "typescript",
    }
}

/// The folder is the root of an Angular project: an `angular.json`, or an Nx `project.json`
/// that builds with Angular. Same rule as `isAngularProject` (src/editor/angular.ts).
pub fn is_project_dir(dir: &Path) -> bool {
    dir.join("angular.json").is_file()
        || std::fs::read_to_string(dir.join("project.json"))
            .is_ok_and(|text| NX_MARKERS.iter().any(|m| text.contains(m)))
}

/// Folders to probe for the workspace's libraries: the root, then the Angular projects below
/// it (breadth first, at most `SCAN_DEPTH` levels, without `node_modules`, build outputs and
/// hidden folders).
pub fn project_dirs(root: &Path) -> Vec<PathBuf> {
    let mut found = vec![root.to_owned()];
    let mut level = vec![root.to_owned()];
    for _ in 0..SCAN_DEPTH {
        let mut next = Vec::new();
        for dir in &level {
            let Ok(entries) = std::fs::read_dir(dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.')
                    || SKIPPED.contains(&name.as_str())
                    || !entry.file_type().is_ok_and(|t| t.is_dir())
                {
                    continue;
                }
                let path = entry.path();
                if is_project_dir(&path) {
                    found.push(path.clone());
                }
                next.push(path);
            }
        }
        level = next;
    }
    found
}

/// Version of the package `name` that Node.js resolves from `dir` (its `node_modules`, or a
/// parent's), and its folder.
fn resolved_package(dir: &Path, name: &str) -> Option<(PathBuf, [u32; 3])> {
    dir.ancestors().find_map(|parent| {
        let package = parent.join("node_modules").join(name);
        let text = std::fs::read_to_string(package.join("package.json")).ok()?;
        let json: Value = serde_json::from_str(&text).ok()?;
        let version = crate::node::version_key(json.get("version")?.as_str()?);
        Some((package, version))
    })
}

/// Where the server loads `@angular/language-service` and TypeScript from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Probes {
    /// `--ngProbeLocations`: folders from which Node.js resolves the language service.
    pub service: Vec<PathBuf>,
    /// `--tsProbeLocations`: the same for `typescript`.
    pub typescript: Vec<PathBuf>,
    /// `--tsdk`: Baku's TypeScript (its `lib` folder), which wins over the probes.
    pub tsdk: Option<PathBuf>,
}

impl Probes {
    /// The workspace's own libraries, if one of `dirs` resolves both a language service and a
    /// TypeScript the server accepts (the compiler then runs with the TypeScript of the
    /// project); `None`: Baku's pair.
    pub fn workspace(dirs: &[PathBuf]) -> Option<Self> {
        let usable: Vec<PathBuf> = dirs
            .iter()
            .filter(|dir| {
                resolved_package(dir, "@angular/language-service")
                    .is_some_and(|(_, v)| v >= MIN_WORKSPACE_SERVICE)
                    && resolved_package(dir, "typescript").is_some_and(|(package, v)| {
                        v >= MIN_WORKSPACE_TYPESCRIPT
                            && package.join("lib").join("tsserverlibrary.js").is_file()
                    })
            })
            .cloned()
            .collect();
        (!usable.is_empty()).then(|| Self {
            service: usable.clone(),
            typescript: usable,
            tsdk: None,
        })
    }

    /// Baku's pinned pair: the entry point of the `angular-language-service` tool (in
    /// `<tool>/node_modules/@angular/language-service`) and the `tsserver.js` of the
    /// `typescript` tool.
    pub fn bundled(service_entry: &Path, tsserver: &Path) -> Self {
        let tool = service_entry
            .ancestors()
            .find(|a| a.file_name().is_some_and(|n| n == "node_modules"))
            .and_then(Path::parent)
            .unwrap_or(service_entry)
            .to_owned();
        let lib = tsserver.parent().unwrap_or(tsserver).to_owned();
        Self {
            service: vec![tool],
            typescript: vec![lib.clone()],
            tsdk: Some(lib),
        }
    }
}

/// `a,b`: the server splits its probe lists on commas; a folder with one in its path cannot be
/// probed (left out, logged).
fn probe_list(dirs: &[PathBuf]) -> String {
    dirs.iter()
        .map(|d| d.display().to_string())
        .filter(|d| {
            let ok = !d.contains(',');
            if !ok {
                log::warn!("Angular: {d} not probed (comma in the path)");
            }
            ok
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// Configuration of the server for a root: `node <index.js> --stdio` with the probes.
pub fn config(node: &Path, server: &Path, probes: &Probes, root: &Path) -> ServerConfig {
    let mut args = vec![
        server.display().to_string(),
        "--stdio".into(),
        "--ngProbeLocations".into(),
        probe_list(&probes.service),
        "--tsProbeLocations".into(),
        probe_list(&probes.typescript),
        "--includeCompletionsWithSnippetText".into(),
        "--includeAutomaticOptionalChainCompletions".into(),
    ];
    if let Some(tsdk) = &probes.tsdk {
        args.extend(["--tsdk".into(), tsdk.display().to_string()]);
    }
    if std::env::var_os("BAKU_LSP_TRACE").is_some() {
        let log = std::env::temp_dir().join("baku-angular.log");
        args.extend([
            "--logFile".into(),
            log.display().to_string(),
            "--logVerbosity".into(),
            "verbose".into(),
        ]);
    }
    ServerConfig {
        language: "angular".into(),
        key: "angular".into(),
        language_id,
        name: "Angular".into(),
        program: node.to_owned(),
        args,
        cwd: root.to_owned(),
        env: Vec::new(),
        root: root.to_owned(),
        initialization_options: json!({}),
        configuration: Arc::new(|_| Value::Null),
        after_initialized: Vec::new(),
        ready_notification: None,
        completion_warm_up: None,
        requests: None,
        limits: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn language_ids_of_the_documents() {
        assert_eq!(language_id("src/app/app.html"), "html");
        assert_eq!(language_id("@ui/src/app/list.component.HTML"), "html");
        assert_eq!(language_id("src/app/app.component.ts"), "typescript");
    }

    #[test]
    fn finds_the_angular_projects_of_a_root() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        write(&root.join("Shop.sln"), "");
        write(&root.join("src/Web/ClientApp/angular.json"), "{}");
        // Nx: a project that builds with Angular, and one that does not.
        write(
            &root.join("apps/admin/project.json"),
            r#"{ "targets": { "build": { "executor": "@nx/angular:application" } } }"#,
        );
        write(
            &root.join("apps/api/project.json"),
            r#"{ "targets": { "build": { "executor": "@nx/node:build" } } }"#,
        );
        // Never searched.
        write(&root.join("node_modules/x/angular.json"), "{}");
        write(&root.join(".git/angular.json"), "{}");
        let mut dirs = project_dirs(root);
        dirs.sort();
        assert_eq!(
            dirs,
            [
                root.to_owned(),
                root.join("apps/admin"),
                root.join("src/Web/ClientApp")
            ]
        );
        assert!(!is_project_dir(&root.join("apps/api")));
    }

    #[test]
    fn prefers_the_workspace_pair() {
        let temp = tempfile::tempdir().unwrap();
        let app = temp.path().join("ui");
        std::fs::create_dir_all(&app).unwrap();
        let dirs = vec![app.clone()];
        assert_eq!(Probes::workspace(&dirs), None);

        let modules = temp.path().join("node_modules");
        write(
            &modules.join("@angular/language-service/package.json"),
            r#"{ "version": "19.2.1" }"#,
        );
        // A language service without a TypeScript to run it: Baku's pair.
        assert_eq!(Probes::workspace(&dirs), None);
        write(
            &modules.join("typescript/package.json"),
            r#"{ "version": "5.7.3" }"#,
        );
        write(&modules.join("typescript/lib/tsserverlibrary.js"), "");
        let probes = Probes::workspace(&dirs).unwrap();
        assert_eq!(probes.service, dirs);
        assert_eq!(probes.typescript, dirs);
        assert_eq!(probes.tsdk, None);

        // Too old for the server.
        write(
            &modules.join("@angular/language-service/package.json"),
            r#"{ "version": "14.2.0" }"#,
        );
        assert_eq!(Probes::workspace(&dirs), None);
    }

    #[test]
    fn starts_with_baku_s_pair() {
        let probes = Probes::bundled(
            Path::new("/tools/ngls/22.2.4/node_modules/@angular/language-service/index.js"),
            Path::new("/tools/typescript/6.0.3/lib/tsserver.js"),
        );
        assert_eq!(probes.service, [PathBuf::from("/tools/ngls/22.2.4")]);
        assert_eq!(
            probes.tsdk,
            Some(PathBuf::from("/tools/typescript/6.0.3/lib"))
        );
        let config = config(
            Path::new("/usr/bin/node"),
            Path::new("/tools/ngserver/22.2.4/index.js"),
            &probes,
            Path::new("/w"),
        );
        let args = config.args.join(" ");
        assert!(args.starts_with("/tools/ngserver/22.2.4/index.js --stdio"));
        assert!(args.contains("--ngProbeLocations /tools/ngls/22.2.4 "));
        assert!(args.contains("--tsdk /tools/typescript/6.0.3/lib"));
        assert_eq!((config.language_id)("a.html"), "html");
        assert_eq!(config.name, "Angular");
        assert_eq!(
            probe_list(&[PathBuf::from("/a,b"), PathBuf::from("/c")]),
            "/c"
        );
    }
}
