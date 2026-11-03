//! Roslyn Language Server, the C# server of VS Code's C# extension (MIT, `roslyn-language-server`
//! on nuget.org, pinned in `src-tauri/tools.json`). It is not a standalone server (spec review
//! §1.4): it loads nothing until the client sends `solution/open` or `project/open`, and says
//! when the projects are loaded with `workspace/projectInitializationComplete`. Pinned and
//! covered by an integration test, since this protocol is undocumented and changes.
//!
//! Quirks found with 5.13.0-1.26514.10 (docs/performance.md):
//! - the package targets `net10.0` (`rollForward: Major`): it needs a .NET 10 runtime or newer,
//!   while the projects may use an older SDK (its MSBuild runs in a separate build host);
//! - diagnostics are **pulled** (`textDocument/diagnostic`), never published;
//! - it restores the projects itself after loading them (a `Restore` progress), then reloads
//!   them and sends `workspace/projectInitializationComplete` again;
//! - completion answers `null` when it is the first request about a document after the
//!   projects are loaded: it then runs on frozen partial semantics (the compilation is not
//!   complete yet), and Roslyn keeps answering `null` there until a top-level edit changes the
//!   document's syntax tree, while hover, definition and diagnostics resolve everything. Seen
//!   with types of implicit global usings (`Console.` with `<ImplicitUsings>`) and of other
//!   files. A diagnostic pull or a hover first builds the full compilation and completion then
//!   works: Baku pulls the diagnostics of a document and waits for them before its first
//!   completion (`ServerConfig::completion_warm_up`, again after each
//!   `workspace/projectInitializationComplete` and each reopening). The issue is the ordering,
//!   not implicit usings;
//! - it also answers `null` when the member access is followed by a keyword on the next line
//!   (`Console.` then `int x…`).

use std::path::Path;
use std::sync::Arc;

use serde_json::{json, Value};

use super::path_to_uri;
use super::server::ServerConfig;
use crate::dotnet::DotnetInstall;

/// Name of the tool in the manifest.
pub const TOOL: &str = "roslyn";

/// What a workspace asks Roslyn to load.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    Solution(String),
    Projects(Vec<String>),
    /// A folder: the server finds the projects itself (`--autoLoadProjects`).
    Folder,
}

/// Target of a workspace: a `.sln` / `.slnx`, a project file, or a folder.
pub fn target(workspace: &Path) -> Target {
    let extension = workspace
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "sln" | "slnx" => Target::Solution(path_to_uri(workspace)),
        "csproj" | "vbproj" | "fsproj" | "proj" => Target::Projects(vec![path_to_uri(workspace)]),
        _ => Target::Folder,
    }
}

/// Answers of `workspace/configuration`: the server's defaults, except what an IDE without
/// these features yet should not do (code lens, inlay hints, decompiled sources).
pub fn configuration(section: &str) -> Value {
    // `csharp|completion.dotnet_…` and `visual_basic|…`: the same answers.
    let name = section.rsplit('|').next().unwrap_or(section);
    match name {
        "completion.dotnet_show_completion_items_from_unimported_namespaces"
        | "completion.dotnet_show_name_completion_suggestions"
        | "completion.dotnet_provide_regex_completions"
        | "symbol_search.dotnet_search_reference_assemblies" => json!(true),
        "code_lens.dotnet_enable_references_code_lens"
        | "code_lens.dotnet_enable_tests_code_lens"
        | "navigation.dotnet_navigate_to_decompiled_sources"
        | "formatting.dotnet_organize_imports_on_format" => json!(false),
        "background_analysis.dotnet_analyzer_diagnostics_scope"
        | "background_analysis.dotnet_compiler_diagnostics_scope" => json!("openFiles"),
        n if n.starts_with("inlay_hints.") => json!(false),
        _ => Value::Null,
    }
}

/// Configuration of the server for a workspace: `dotnet <dll> --stdio …` in its root.
pub fn config(
    dotnet: &DotnetInstall,
    dll: &Path,
    root: &Path,
    workspace: &Path,
    log_dir: &Path,
) -> ServerConfig {
    let mut args = vec![
        dll.display().to_string(),
        "--logLevel".into(),
        // `BAKU_LSP_TRACE=1`: every request in the log (debugging).
        if std::env::var_os("BAKU_LSP_TRACE").is_some() {
            "Trace"
        } else {
            "Information"
        }
        .into(),
        "--extensionLogDirectory".into(),
        log_dir.display().to_string(),
        "--telemetryLevel".into(),
        "off".into(),
        // Ends with Baku even if Baku is killed.
        "--clientProcessId".into(),
        std::process::id().to_string(),
        "--stdio".into(),
    ];
    // Projects unloaded in the explorer (issue #73): the solution's other projects only.
    let target = match crate::workspace::loaded_projects(workspace) {
        Some(projects) => {
            let folder = workspace.parent().unwrap_or(root);
            Target::Projects(
                projects
                    .iter()
                    .map(|p| path_to_uri(&folder.join(p)))
                    .collect(),
            )
        }
        None => target(workspace),
    };
    let (after_initialized, ready_notification) = match target {
        Target::Solution(uri) => (
            vec![("solution/open".to_owned(), json!({ "solution": uri }))],
            Some("workspace/projectInitializationComplete".to_owned()),
        ),
        Target::Projects(uris) => (
            vec![("project/open".to_owned(), json!({ "projects": uris }))],
            Some("workspace/projectInitializationComplete".to_owned()),
        ),
        Target::Folder => {
            args.push("--autoLoadProjects".into());
            (Vec::new(), None)
        }
    };
    ServerConfig {
        language: "csharp".into(),
        key: "csharp".into(),
        language_id: |_| "csharp",
        name: "Roslyn".into(),
        program: dotnet.executable.clone(),
        args,
        cwd: root.to_owned(),
        env: vec![("DOTNET_ROOT".into(), dotnet.root.clone())],
        root: root.to_owned(),
        initialization_options: json!({}),
        configuration: Arc::new(configuration),
        after_initialized,
        ready_notification,
        // Before the first completion of a document: see the quirks above.
        completion_warm_up: Some("textDocument/diagnostic".into()),
        requests: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_of_the_workspaces() {
        assert!(matches!(
            target(Path::new("/w/Shop.slnx")),
            Target::Solution(uri) if uri == "file:///w/Shop.slnx"
        ));
        assert_eq!(
            target(Path::new("/w/Api/Api.csproj")),
            Target::Projects(vec!["file:///w/Api/Api.csproj".into()])
        );
        assert_eq!(target(Path::new("/w")), Target::Folder);
    }

    #[test]
    fn answers_the_configuration() {
        assert_eq!(
            configuration("csharp|code_lens.dotnet_enable_references_code_lens"),
            json!(false)
        );
        assert_eq!(
            configuration("csharp|background_analysis.dotnet_compiler_diagnostics_scope"),
            json!("openFiles")
        );
        assert_eq!(
            configuration("visual_basic|inlay_hints.dotnet_enable_inlay_hints_for_parameters"),
            json!(false)
        );
        assert_eq!(
            configuration("projects.dotnet_binary_log_path"),
            Value::Null
        );
    }

    #[test]
    fn starts_with_the_solution() {
        let dotnet = DotnetInstall {
            executable: "/usr/bin/dotnet".into(),
            root: "/usr/lib/dotnet".into(),
            sdks: vec!["10.0.100".into()],
        };
        let config = config(
            &dotnet,
            Path::new("/tools/roslyn/1/Microsoft.CodeAnalysis.LanguageServer.dll"),
            Path::new("/w"),
            Path::new("/w/Shop.sln"),
            Path::new("/logs"),
        );
        assert_eq!(config.args.last().map(String::as_str), Some("--stdio"));
        assert!(config
            .args
            .windows(2)
            .any(|a| a == ["--telemetryLevel", "off"]));
        assert_eq!(config.after_initialized[0].0, "solution/open");
        assert!(config.ready_notification.is_some());
        assert_eq!(
            config.completion_warm_up.as_deref(),
            Some("textDocument/diagnostic")
        );
    }
}
