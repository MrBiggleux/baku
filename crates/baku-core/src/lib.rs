//! Baku engine, independent of Tauri so that it can be tested and benchmarked alone.
//!
//! Language-agnostic and performance-sensitive work lives here (workspace, solution parsing,
//! search, tasks, shell detection); the Tauri layer (`src-tauri`) only exposes it as commands.

// Boards of the Arduino ecosystem: sketches, arduino-cli, serial ports, Verify / Upload (ADR 0019).
pub mod additions;
pub mod arduino;
pub mod assemblies;
pub mod browsers;
pub mod cargo;
pub mod cmake;
pub mod dap;
// Project dependency diagram: project files read without MSBuild (issue #54).
pub mod diagnostics;
pub mod diagrams;
pub mod dotnet;
// Entity Framework manager: contexts, model probe, EDMX, migrations (ADR 0018).
pub mod ef;
pub mod error;
// Exclusions and formatters chosen by the user (issue #72).
pub mod exclusions;
pub mod file_index;
pub mod files;
pub mod formatters;
pub mod fuzzy;
// Git state for the editor: status, gutter, blame, branch; Gitsune hand-off (issue #75).
pub mod git;
pub mod gpu;
pub mod hashing;
pub mod js_profile;
// Windows Jump List: recent workspaces on the taskbar button (argument quoting, entries shown).
pub mod jump_list;
// Settings of the other IDEs of the machine (VS Code, Rider, Visual Studio), for the import.
pub mod ide_import;
// Structured logs: Output channels and log files read by the kit (issue #57).
// Paths of the command line and of the system's "open with" (`baku .`, a double-clicked .sln).
pub mod launch_args;
// Local history of the files: a version kept at each save, outside the workspace.
pub mod local_history;
pub mod logs;
pub mod logs_dotnet;
pub mod logs_ingest;
pub mod logs_view;
// Loginu, the log viewer of the suite, when installed ("Open in Loginu", issue #57).
pub mod loginu;
pub mod lsp;
// File nesting of the explorer: `DependentUpon` and `.filenesting.json` (issue #61).
pub mod native;
pub mod nesting;
pub mod node;
// Notes: untitled texts kept by Baku, a scratchpad (Notepad++'s "new 1").
pub mod notes;
pub mod npm;
pub mod otel_requests;
// Paths handed to other programs: no `\\?\` prefix on Windows.
pub mod paths;
// Plugins: manifests, permissions, registry, native sides, services (ADR 0010, issue #53).
pub mod plugins;
pub mod prerequisites;
pub mod process;
// Memory and start time of processes (the profiler's picker).
pub mod process_details;
pub mod profiler_processes;
pub mod replace;
pub mod scratch;
pub mod search;
pub mod serial;
pub mod usb;
// Environment of the login shell for an app started from the Finder / Dock (macOS, Linux).
pub mod shell_env;
// "Open in Baku" in the file manager's context menu (Settings › General).
pub mod shell_integration;
pub mod shells;
// Original sources of decompiled documents, downloaded by SourceLink (issue #78).
pub mod sourcelink;
pub mod symbols;
pub mod tasks;
// Unit tests of the workspace: discovery, run commands, reports (issue #45).
pub mod testing;
pub mod tools;
// Workspace trust: which folders may run their code (ADR 0023).
pub mod trust;
pub mod watch;
// Windows Workflow Foundation 3 migration assistant: the workflow model (ADR 0020).
pub mod wf3;
pub mod workspace;

pub use error::{Error, ErrorCode};

/// Version of the engine, the same as the application.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
