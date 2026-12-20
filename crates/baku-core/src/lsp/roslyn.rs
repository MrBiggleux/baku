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
//!   (`Console.` then `int x…`);
//! - go to definition, implementation and type definition of a symbol of an assembly
//!   (framework, NuGet package) answer a `file:` location in its `MetadataAsSource` folder of the
//!   temporary directory (`decompiled.rs`): C# decompiled by its bundled ICSharpCode.Decompiler
//!   when `navigation.dotnet_navigate_to_decompiled_sources` is on, the signatures only
//!   (metadata) when it is off, and the original file when the PDB embeds it
//!   (`navigation.dotnet_navigate_to_source_link_and_embedded_sources`). Its SourceLink
//!   downloads go through C# Dev Kit's debugger services, absent here: the server never
//!   downloads anything itself (Baku does, `sourcelink.rs`). The document then opens like any
//!   other (`didOpen` of that `file:` URI): Roslyn adds it to its metadata workspace, and hover,
//!   definition, references and symbols work inside it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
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

/// Options of the C# servers that follow the settings (Settings › Languages), read each time a
/// server asks for its configuration: a change reaches the running servers with
/// `workspace/didChangeConfiguration` (`LspManager::notify_all`).
#[derive(Debug, Clone)]
pub struct Options {
    decompiled_sources: Arc<AtomicBool>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            decompiled_sources: Arc::new(AtomicBool::new(true)),
        }
    }
}

impl Options {
    /// Go to definition into an assembly shows decompiled C# (on by default; off: the
    /// signatures only, as metadata).
    pub fn decompiled_sources(&self) -> bool {
        self.decompiled_sources.load(Ordering::Relaxed)
    }

    pub fn set_decompiled_sources(&self, on: bool) {
        self.decompiled_sources.store(on, Ordering::Relaxed);
    }
}

/// Answers of `workspace/configuration`: the server's defaults, except the code lens of the
/// tests (Baku has its own), the inlay hints Baku shows (parameter names of
/// literals and object creations, `var` and lambda types; whether they are shown at all is the
/// editor's setting), and the decompiled sources of the settings (`Options`, issue #78).
pub fn configuration(section: &str, options: &Options) -> Value {
    // `csharp|completion.dotnet_…` and `visual_basic|…`: the same answers.
    let name = section.rsplit('|').next().unwrap_or(section);
    match name {
        "navigation.dotnet_navigate_to_decompiled_sources" => json!(options.decompiled_sources()),
        // Sources embedded in a PDB, or on disk where the PDB says: local only (no SourceLink
        // download without C# Dev Kit, see above), the original code rather than decompiled.
        "navigation.dotnet_navigate_to_source_link_and_embedded_sources"
        | "completion.dotnet_show_completion_items_from_unimported_namespaces"
        | "completion.dotnet_show_name_completion_suggestions"
        | "completion.dotnet_provide_regex_completions"
        | "symbol_search.dotnet_search_reference_assemblies" => json!(true),
        // "N references" above types and members (editor/lsp.ts shows them); the tests have
        // Baku's own lenses (editor/tests.ts), with its Tests panel.
        "code_lens.dotnet_enable_references_code_lens" => json!(true),
        "code_lens.dotnet_enable_tests_code_lens"
        | "formatting.dotnet_organize_imports_on_format" => json!(false),
        "background_analysis.dotnet_analyzer_diagnostics_scope"
        | "background_analysis.dotnet_compiler_diagnostics_scope" => json!("openFiles"),
        // Inlay hints, as Rider shows them: the name of a parameter given any argument that
        // does not already say it, the type of a `var` or of a lambda parameter, nothing when the
        // argument already says it (same name, a suffix, the method's intent).
        "inlay_hints.dotnet_enable_inlay_hints_for_parameters"
        // Every argument whose text does not already say the parameter (as Rider): without
        // it, only literals get a name, and most calls show nothing.
        | "inlay_hints.dotnet_enable_inlay_hints_for_other_parameters"
        | "inlay_hints.dotnet_enable_inlay_hints_for_literal_parameters"
        | "inlay_hints.dotnet_enable_inlay_hints_for_indexer_parameters"
        | "inlay_hints.dotnet_enable_inlay_hints_for_object_creation_parameters"
        | "inlay_hints.dotnet_suppress_inlay_hints_for_parameters_that_differ_only_by_suffix"
        | "inlay_hints.dotnet_suppress_inlay_hints_for_parameters_that_match_method_intent"
        | "inlay_hints.dotnet_suppress_inlay_hints_for_parameters_that_match_argument_name"
        | "inlay_hints.csharp_enable_inlay_hints_for_types"
        | "inlay_hints.csharp_enable_inlay_hints_for_implicit_variable_types"
        | "inlay_hints.csharp_enable_inlay_hints_for_lambda_parameter_types" => json!(true),
        n if n.starts_with("inlay_hints.") => json!(false),
        _ => Value::Null,
    }
}

/// A project load problem in a line of Roslyn LS's log: `[solution/open] [LanguageServerProjectSystem]
/// Warning while loading <project>: <message>` (or `Error while loading`), with the project's
/// absolute path; `None` for another line. Roslyn says it in a toast only once per session,
/// and never which project or why: Baku shows these lines instead.
pub fn load_problem(line: &str) -> Option<(PathBuf, bool, String)> {
    let (error, rest) = [
        ("Error while loading ", true),
        ("Warning while loading ", false),
    ]
    .into_iter()
    .find_map(|(marker, error)| line.split_once(marker).map(|(_, rest)| (error, rest)))?;
    // The path ends with the project's extension (a Windows path has a `:` after its drive).
    let end = [".csproj: ", ".vbproj: ", ".fsproj: ", ".proj: "]
        .iter()
        .filter_map(|ext| rest.find(ext).map(|at| at + ext.len() - 2))
        .min()?;
    let message = rest[end + 2..].trim();
    (!message.is_empty()).then(|| (PathBuf::from(&rest[..end]), error, message.to_owned()))
}

/// Configuration of the server for a workspace: `dotnet <dll> --stdio …` in its root.
pub fn config(
    dotnet: &DotnetInstall,
    dll: &Path,
    root: &Path,
    workspace: &Path,
    log_dir: &Path,
    options: &Options,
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
        configuration: {
            let options = options.clone();
            Arc::new(move |section| configuration(section, &options))
        },
        after_initialized,
        ready_notification,
        // Before the first completion of a document: see the quirks above.
        completion_warm_up: Some("textDocument/diagnostic".into()),
        requests: None,
        limits: None,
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
    fn reads_the_load_problems_of_its_log() {
        let line = "[solution/open] [LanguageServerProjectSystem] Warning while loading /w/Tests/Tests.csproj: The reference assemblies for .NETFramework,Version=v4.6 were not found.";
        assert_eq!(
            load_problem(line),
            Some((
                PathBuf::from("/w/Tests/Tests.csproj"),
                false,
                "The reference assemblies for .NETFramework,Version=v4.6 were not found.".into()
            ))
        );
        let windows = r"Error while loading C:\w\Web\Web.vbproj: The imported project C:\x.targets was not found.";
        assert_eq!(
            load_problem(windows),
            Some((
                PathBuf::from(r"C:\w\Web\Web.vbproj"),
                true,
                r"The imported project C:\x.targets was not found.".into()
            ))
        );
        assert_eq!(
            load_problem("Successfully completed load of /w/A.csproj"),
            None
        );
        assert_eq!(load_problem("Warning while loading /w/A.csproj: "), None);
    }

    #[test]
    fn answers_the_configuration() {
        let options = Options::default();
        let answer = |section: &str| configuration(section, &options);
        assert_eq!(
            answer("csharp|code_lens.dotnet_enable_references_code_lens"),
            json!(true)
        );
        assert_eq!(
            answer("csharp|code_lens.dotnet_enable_tests_code_lens"),
            json!(false)
        );
        assert_eq!(
            answer("csharp|inlay_hints.dotnet_enable_inlay_hints_for_other_parameters"),
            json!(true)
        );
        assert_eq!(
            answer("csharp|background_analysis.dotnet_compiler_diagnostics_scope"),
            json!("openFiles")
        );
        assert_eq!(
            answer("visual_basic|inlay_hints.dotnet_enable_inlay_hints_for_parameters"),
            json!(true)
        );
        assert_eq!(
            answer("csharp|inlay_hints.csharp_enable_inlay_hints_for_implicit_object_creation"),
            json!(false)
        );
        assert_eq!(answer("projects.dotnet_binary_log_path"), Value::Null);
        // Decompiled sources follow the setting; embedded sources are always local.
        let decompiled = "csharp|navigation.dotnet_navigate_to_decompiled_sources";
        assert_eq!(answer(decompiled), json!(true));
        options.set_decompiled_sources(false);
        assert_eq!(answer(decompiled), json!(false));
        assert_eq!(
            answer("csharp|navigation.dotnet_navigate_to_source_link_and_embedded_sources"),
            json!(true)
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
            &Options::default(),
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
