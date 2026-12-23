//! .NET workspace host (sidecar, `dotnet/Baku.WorkspaceHost`): the second, slower stage of the
//! explorer (ADR 0008). MSBuild evaluates the projects (conditions, imports,
//! `Directory.Build.props`, central package management) in a separate process, started on
//! demand per main tab (ADR 0009) and spoken to in JSON-RPC over stdio (`rpc`); results are
//! cached on disk (`cache`). Nothing here is on the start-up path.
//!
//! The messages mirror `dotnet/Baku.WorkspaceHost/Model.cs` (camelCase): keep both aligned.

mod cache;
pub mod dev_certs;
mod host;
pub(crate) mod locate;
pub mod netfx;
pub mod nuget;
pub mod retarget;
pub mod rpc;
pub mod templates;
// Fast up-to-date check of a project before a start.
pub mod uptodate;
pub mod wf3;

use serde::{Deserialize, Serialize};

pub use cache::{EvaluationCache, EvaluationKey};
pub use dev_certs::DevCertificate;
pub use host::{HostProcess, HOST_DLL};
pub use locate::{candidates, locate, parse_sdk_list, DotnetInstall, EXECUTABLE};
pub(crate) use locate::{quiet, version_key};

/// MSBuild found by the host in the installed .NET SDK.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MsbuildInfo {
    /// `17.8.43`.
    pub version: String,
    /// `8.0.133`.
    pub sdk_version: String,
    /// Directory of MSBuild (the SDK directory).
    pub path: String,
}

/// Answer of `initialize`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeResult {
    pub host_version: String,
    pub runtime_version: String,
    pub msbuild: Option<MsbuildInfo>,
    pub msbuild_error: Option<String>,
}

/// A package reference after evaluation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluatedPackage {
    pub name: String,
    /// `VersionOverride`, `Version`, or the central `PackageVersion`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Version from central package management (`Directory.Packages.props`).
    #[serde(default)]
    pub central: bool,
    /// Added by the SDK (`NETStandard.Library`…).
    #[serde(default)]
    pub implicit: bool,
}

/// An assembly or COM reference of a project (`Reference`, `COMReference` items), issue #65.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluatedAssembly {
    /// As written (`System.Web`, `Newtonsoft.Json, Version=…`): what removes it.
    pub include: String,
    /// Relative to the project directory, `/` separators.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint_path: Option<String>,
    /// A COM reference (legacy projects).
    #[serde(default)]
    pub com: bool,
    /// Written in the project file, not in an import.
    #[serde(default)]
    pub in_project: bool,
}

/// Counts of the main item types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemCounts {
    pub compile: u32,
    pub none: u32,
    pub content: u32,
}

/// A project evaluated by MSBuild (`project/evaluateMany`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluatedProject {
    /// Path as requested (relative to the solution directory, `/` separators, in Baku).
    pub path: String,
    /// Why the evaluation failed; the other fields are then empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sdk: Option<String>,
    /// Evaluated framework (inner evaluation, or a single-target project).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_framework: Option<String>,
    #[serde(default)]
    pub target_frameworks: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_type: Option<String>,
    /// `ProjectTypeGuids` of a legacy project (an ASP.NET web application among the startup
    /// projects, issue #67).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_type_guids: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assembly_name: Option<String>,
    /// Absolute path of the output assembly (`TargetPath`: what the debugger launches); absent
    /// for the outer evaluation of a multi-targeted project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root_namespace: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nullable: Option<String>,
    #[serde(default)]
    pub package_references: Vec<EvaluatedPackage>,
    /// Relative to the project directory, `/` separators.
    #[serde(default)]
    pub project_references: Vec<String>,
    /// Assembly and COM references written in the workspace (issue #65).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub assembly_references: Vec<EvaluatedAssembly>,
    /// Absent for the outer evaluation of a multi-targeted project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<ItemCounts>,
    /// Imported files outside the SDK and the NuGet cache, absolute paths.
    #[serde(default)]
    pub imports: Vec<String>,
    #[serde(default)]
    pub duration_ms: u64,
    /// Files and their `DependentUpon` parent after evaluation (file nesting, issue #61),
    /// relative to the solution directory.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dependent_upon: Vec<crate::nesting::DependentFile>,
    /// Served from the disk cache (set by Baku, not by the host).
    #[serde(default)]
    pub cached: bool,
}

/// One project of an `evaluateMany` request.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluateRequest {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub configuration: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_framework: Option<String>,
}

/// Answer of `project/evaluateMany`, in the order of the request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvaluateManyResult {
    pub projects: Vec<EvaluatedProject>,
    pub duration_ms: u64,
}

/// Solution model (`solution/load`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedSolution {
    pub path: String,
    /// `sln` or `slnx`.
    pub format: String,
    pub folders: Vec<LoadedFolder>,
    pub projects: Vec<LoadedProject>,
    pub build_types: Vec<String>,
    pub platforms: Vec<String>,
    pub configurations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedFolder {
    /// `/src/Shared/`.
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub parent: Option<String>,
    #[serde(default)]
    pub files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedProject {
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub type_id: Option<String>,
    #[serde(default)]
    pub parent: Option<String>,
    /// Projects it is built after, set in the solution (Visual Studio's "Project Dependencies"),
    /// relative to the solution directory; project references are not listed.
    #[serde(default)]
    pub dependencies: Vec<String>,
}
