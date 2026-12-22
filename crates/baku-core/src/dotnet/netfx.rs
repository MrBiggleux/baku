//! Compile check of .NET Framework projects (issue #37, design in
//! `docs/spikes/netfx-build-on-macos.md`): legacy projects (`TargetFrameworkVersion v4.x`, no
//! `Sdk`) and SDK-style `net4x` ones are compiled with the .NET SDK alone, into real
//! .NET Framework assemblies, with their errors in the Error List. Running, testing and
//! debugging still need Windows. On Windows, Visual Studio's MSBuild builds them when it is
//! installed (`msbuild`, issue #69); the compile check is the fallback.
//!
//! Nothing in the user's repository is written or changed: Baku generates MSBuild files in its
//! cache and passes them as global properties of `dotnet msbuild`:
//! - `netfx.props` (`DirectoryBuildPropsPath`): imports the solution's own
//!   `Directory.Build.props`, then redirects `obj/` into the cache;
//! - `netfx.before.targets` (`CustomBeforeMicrosoftCommonTargets`): redirects `bin/`;
//! - `netfx.after.targets` (`CustomAfterMicrosoftCommonTargets`): the workarounds A to E;
//! - `check.proj`: the entry point (restore of the reference assemblies, then of the solution;
//!   notes about the skipped projects; build of the solution, or of a solution filter without
//!   them);
//! - `VSToolsPath`: empty stand-ins for the targets of Visual Studio ([`VS_STUBS`]), shared by
//!   every target in `<cache>/vstools/v<VisualStudioVersion>/` (issue #69);
//! - `msbuild/`: empty stand-ins for `Workflow.Targets` of Windows Workflow Foundation 3
//!   ([`WORKFLOW_STUBS`], ADR 0020 W5), found through `MSBuildExtensionsPath` by the workflow
//!   projects only (workaround H of `netfx.after.targets`).
//!
//! The values the solution gives to `CustomBefore/AfterMicrosoftCommonTargets` (project files,
//! `Directory.Build.*`, environment) are imported by Baku's files: a global property would
//! otherwise hide them.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use roxmltree::{Document, Node};
use serde::Serialize;

use super::wf3::{self, Wf3Project, WorkflowImport, WorkflowTargets};
use super::DotnetInstall;
use crate::process::ProcessSpec;
use crate::tasks::BuildAction;
use crate::Error;

pub mod msbuild;

pub use msbuild::{Builder, NetfxSetting};

/// Version of `Microsoft.NETFramework.ReferenceAssemblies.<tfm>` (MIT, docs/licenses.md).
pub const REFERENCE_ASSEMBLIES_VERSION: &str = "1.0.3";

/// Frameworks published as `Microsoft.NETFramework.ReferenceAssemblies.<tfm>` 1.0.3.
const REFERENCE_ASSEMBLIES: [&str; 14] = [
    "net20", "net35", "net40", "net45", "net451", "net452", "net46", "net461", "net462", "net47",
    "net471", "net472", "net48", "net481",
];

/// Project type GUID of legacy WPF projects.
const WPF_TYPE_GUID: &str = "60dc8134-eba5-43b8-bcc9-bb4bc16c2548";

const PROPS: &str = include_str!("netfx/netfx.props");
const BEFORE: &str = include_str!("netfx/before.targets");
const AFTER: &str = include_str!("netfx/after.targets");
const CASE: &str = include_str!("netfx/case.targets");
const WINFX: &str = include_str!("netfx/winfx.targets");
const TEXT_TEMPLATING: &str = include_str!("netfx/texttemplating.targets");
const WORKFLOW: &str = include_str!("netfx/workflow.targets");

/// `VisualStudioVersion` given to the compile check, and the folder of its stand-ins
/// (`v17.0`): the version of Visual Studio 2022, which projects test in conditions.
pub const VS_VERSION: &str = "17.0";

/// Targets of Visual Studio imported from `$(VSToolsPath)` by legacy projects, often without a
/// condition (MSB4019 with the .NET SDK, issue #69). The compile check points `VSToolsPath` at
/// empty stand-ins of them: they only add design-time, packaging or publishing steps, nothing
/// to compilation. The T4 one says when a project asked for its templates to be transformed
/// (`BAKU006`). Paths as Visual Studio writes them (their case matters on Linux).
pub const VS_STUBS: [&str; 7] = [
    // T4 templates (`TransformOnBuild`): the generated files are checked in.
    "TextTemplating/Microsoft.TextTemplating.targets",
    // ASP.NET web applications and their publishing (Web Deploy).
    "WebApplications/Microsoft.WebApplication.targets",
    "Web/Microsoft.Web.Publishing.targets",
    // TypeScript compiled by Visual Studio (`.ts` files of a web application).
    "TypeScript/Microsoft.TypeScript.Default.props",
    "TypeScript/Microsoft.TypeScript.targets",
    // Legacy MSTest projects.
    "TeamTest/Microsoft.TestTools.targets",
    // Visual Studio extensions (VSIX packaging).
    "VSSDK/Microsoft.VsSDK.targets",
];

/// Imports of `Workflow.Targets` below `$(MSBuildExtensionsPath)` written by Visual Studio 2005
/// (WF 3.0 extensions) and 2008 (WF 3.5): their stand-ins are always generated with a workflow
/// project, with any other path such a project writes (its case kept: it matters on Linux).
pub const WORKFLOW_STUBS: [&str; 2] = [
    "Microsoft/Windows Workflow Foundation/v3.0/Workflow.Targets",
    "Microsoft/Windows Workflow Foundation/v3.5/Workflow.Targets",
];

/// Folder of the `Workflow.Targets` stand-ins in the folder of a target (its
/// `MSBuildExtensionsPath` for the workflow projects).
const WORKFLOW_DIR: &str = "msbuild";

/// The machine the check runs on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Host {
    /// Windows: Visual Studio's MSBuild may build these projects instead ([`msbuild::choose`]).
    pub windows: bool,
    /// The SDK has `Microsoft.NET.Sdk.WindowsDesktop` (WPF, Windows Forms): always with
    /// Microsoft's SDK, never with the source-built SDK of Linux distributions.
    pub windows_desktop: bool,
    /// Case-sensitive file system (Linux): workaround D.
    pub case_sensitive: bool,
}

impl Host {
    /// This machine, with the `dotnet` installation found (if any).
    pub fn detect(install: Option<&DotnetInstall>) -> Self {
        Host {
            windows: cfg!(windows),
            windows_desktop: install.is_some_and(has_windows_desktop),
            case_sensitive: cfg!(target_os = "linux"),
        }
    }
}

/// One of the installed SDKs has the Windows desktop targets (WPF, Windows Forms).
pub fn has_windows_desktop(install: &DotnetInstall) -> bool {
    install.sdks.iter().any(|version| {
        install
            .sdk_dir()
            .join(version)
            .join("Sdks/Microsoft.NET.Sdk.WindowsDesktop")
            .is_dir()
    })
}

/// Why a project is not compiled by the check (said in the output and the Error List).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SkipReason {
    /// Legacy SQL Server database project: Visual Studio's SSDT targets.
    Ssdt,
    /// C++ project: Visual Studio's C++ build tools.
    Cpp,
    /// WPF or Windows Forms with an SDK that has no Windows desktop support.
    WindowsDesktopMissing,
    /// Windows Workflow Foundation 3 project importing `Workflow.Targets` from
    /// `$(MSBuildToolsPath)` (Visual Studio 2010 and later), without a condition: that property is
    /// reserved, so no stand-in can replace the file, which only the .NET Framework has.
    WorkflowTargets,
}

impl SkipReason {
    /// Code of the note (translated by the UI), its MSBuild category and its English text.
    fn note(self) -> (&'static str, &'static str, &'static str) {
        match self {
            SkipReason::Ssdt => (
                "BAKU001",
                "info",
                "Skipped: SQL Server database project (SSDT), it needs the build targets of Visual Studio.",
            ),
            SkipReason::Cpp => (
                "BAKU002",
                "info",
                "Skipped: C++ project, it needs the C++ build tools of Visual Studio.",
            ),
            SkipReason::WindowsDesktopMissing => (
                "BAKU003",
                "warning",
                "Skipped: WPF or Windows Forms project, and this .NET SDK has no Windows desktop support (the source-built SDK of a Linux distribution). Install Microsoft's .NET SDK to compile it.",
            ),
            SkipReason::WorkflowTargets => (
                "BAKU008",
                "warning",
                "Skipped: Windows Workflow Foundation project importing Workflow.Targets from the .NET Framework folder ($(MSBuildToolsPath)), which the .NET SDK cannot replace. Build it with Visual Studio's MSBuild (Windows).",
            ),
        }
    }
}

/// A project of the target, as the check sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedProject {
    /// Absolute path of the project file.
    pub path: PathBuf,
    pub name: String,
    /// Not SDK-style.
    pub legacy: bool,
    /// .NET Framework target frameworks (`net48`); empty for another project.
    pub frameworks: Vec<String>,
    /// The project targets the .NET Framework (its version may be unknown: `$(…)`).
    pub netfx: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<SkipReason>,
    /// Windows Workflow Foundation 3 content (ADR 0020, [`wf3::detect`]); `None` for another
    /// project.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wf3: Option<Wf3Project>,
}

/// A value of `CustomBefore/AfterMicrosoftCommonTargets` found in the solution, imported by
/// Baku's file; `project`: only for that project (set in its own file).
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Chained {
    value: String,
    project: Option<PathBuf>,
}

/// What a compile check of a target (solution or project) builds and skips.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileCheck {
    /// The solution or project the user builds.
    pub target: PathBuf,
    /// Every project of the target (with its references for a project).
    pub projects: Vec<CheckedProject>,
    /// What builds it (issue #69): the compile check, or Visual Studio's MSBuild on Windows.
    pub builder: Builder,
    /// `MSBuild.exe` of Visual Studio when it builds the target (`None` with
    /// [`Builder::VisualStudio`]: chosen in the settings but not found).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub msbuild: Option<PathBuf>,
    #[serde(skip)]
    solution: Option<SolutionInfo>,
    #[serde(skip)]
    before: Vec<Chained>,
    #[serde(skip)]
    after: Vec<Chained>,
    /// Packages of the `packages.config` files of the checked projects.
    #[serde(skip)]
    packages_config: Vec<PackagesConfigPackage>,
    /// Their folder (`<solution>/packages`), where the projects' `HintPath`s point.
    #[serde(skip)]
    packages_config_dir: PathBuf,
    /// Workflow projects whose `Workflow.Targets` gets a stand-in, with the path of that
    /// import below `$(MSBuildExtensionsPath)` (workaround H).
    #[serde(skip)]
    workflow: Vec<(PathBuf, String)>,
}

/// A `<package id version>` of a `packages.config` file.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct PackagesConfigPackage {
    id: String,
    version: String,
}

/// The packages of a `packages.config` file (none when it is missing or unreadable).
fn read_packages_config(path: &Path) -> Vec<PackagesConfigPackage> {
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(document) = Document::parse(&text) else {
        return Vec::new();
    };
    document
        .descendants()
        .filter(|n| n.has_tag_name("package"))
        .filter_map(|n| {
            Some(PackagesConfigPackage {
                id: n.attribute("id")?.trim().to_owned(),
                version: n.attribute("version")?.trim().to_owned(),
            })
        })
        // A version a folder name can hold (`1.2.3`, `1.0.0-beta`), as NuGet writes it.
        .filter(|p| {
            !p.id.is_empty()
                && !p.version.is_empty()
                && (p.id.chars().chain(p.version.chars()))
                    .all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
        })
        .collect()
}

/// A version as NuGet names its folder: lower case, at least three parts, no fourth part `0`
/// (`4.5` → `4.5.0`, `1.2.3.0` → `1.2.3`, `1.0-Beta` → `1.0.0-beta`).
fn normalized_version(version: &str) -> String {
    let lower = version.to_ascii_lowercase();
    let (numbers, rest) = match lower.find(['-', '+']) {
        Some(at) => lower.split_at(at),
        None => (lower.as_str(), ""),
    };
    let mut parts: Vec<&str> = numbers.split('.').collect();
    while parts.len() < 3 {
        parts.push("0");
    }
    if parts.len() == 4 && parts[3].trim_start_matches('0').is_empty() {
        parts.pop();
    }
    // Leading zeros are dropped too (`1.01` → `1.1.0`).
    let parts: Vec<String> = parts
        .iter()
        .map(|p| {
            p.parse::<u64>()
                .map(|n| n.to_string())
                .unwrap_or_else(|_| (*p).to_owned())
        })
        .collect();
    // Build metadata is not part of the folder name.
    let rest = rest.split('+').next().unwrap_or_default();
    format!("{}{rest}", parts.join("."))
}

/// Paths of the solution's projects as written in it, for a solution filter.
#[derive(Debug, Clone, PartialEq, Eq)]
struct SolutionInfo {
    slnx: bool,
    /// A `.sln` older than Visual Studio 2010 (`Format Version` below 11.00, Visual Studio
    /// 2008 writes 10.00): the MSBuild of recent .NET SDKs no longer reads it (MSB4025), so its
    /// projects are built directly, with the `Solution*` properties a solution build gives them.
    old_format: bool,
    /// Relative to the solution directory, `/` separators, with the absolute path.
    projects: Vec<(String, PathBuf)>,
}

impl CompileCheck {
    /// Projects compiled by the check (not skipped).
    pub fn checked(&self) -> impl Iterator<Item = &CheckedProject> {
        self.projects.iter().filter(|p| p.skipped.is_none())
    }

    /// .NET Framework versions whose reference assemblies are needed (`net48`), sorted.
    pub fn reference_assemblies(&self) -> Vec<&'static str> {
        let mut found = BTreeSet::new();
        for project in self.checked() {
            for framework in &project.frameworks {
                if let Some(known) = REFERENCE_ASSEMBLIES.iter().find(|f| **f == framework) {
                    found.insert(*known);
                }
            }
        }
        // Sorted as published (net45 before net451), not alphabetically.
        REFERENCE_ASSEMBLIES
            .into_iter()
            .filter(|f| found.contains(f))
            .collect()
    }
}

/* ── Reading the projects ─────────────────────────────────────────────── */

/// What the check needs from a project file, as written (no evaluation).
#[derive(Debug, Default, PartialEq, Eq)]
struct Scan {
    sdk: Option<String>,
    target_frameworks: Vec<String>,
    /// `v4.8` of a legacy project.
    framework_version: Option<String>,
    type_guids: String,
    /// `UseWPF` or `UseWindowsForms` set to true.
    windows_desktop: bool,
    /// `ProjectReference` includes, as written.
    references: Vec<String>,
    before: Vec<String>,
    after: Vec<String>,
    /// Windows Workflow Foundation 3 content (read only for a project, not for
    /// `Directory.Build.*`).
    wf3: Option<Wf3Project>,
    workflow_import: Option<WorkflowImport>,
}

fn text_of(node: Node) -> Option<String> {
    node.text()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
}

/// Reads a project file (`project_dir`: its folder) or a `Directory.Build.*` file (`None`).
fn scan(text: &str, project_dir: Option<&Path>) -> Option<Scan> {
    let document = Document::parse(text).ok()?;
    let root = document.root_element();
    if root.tag_name().name() != "Project" {
        return None;
    }
    let mut scan = Scan {
        wf3: project_dir.and_then(|dir| wf3::detect(root, dir)),
        workflow_import: project_dir.and_then(|_| wf3::workflow_import(root)),
        sdk: root.attribute("Sdk").map(str::to_owned).or_else(|| {
            root.descendants()
                .find(|c| c.has_tag_name("Sdk") || c.has_tag_name("Import"))
                .and_then(|c| c.attribute(if c.has_tag_name("Sdk") { "Name" } else { "Sdk" }))
                .map(str::to_owned)
        }),
        ..Default::default()
    };
    for node in root.descendants().filter(Node::is_element) {
        let value = || text_of(node).unwrap_or_default();
        match node.tag_name().name() {
            "TargetFramework" | "TargetFrameworks" => {
                for framework in value().split(';').map(str::trim) {
                    if !framework.is_empty()
                        && !scan.target_frameworks.iter().any(|f| f == framework)
                    {
                        scan.target_frameworks.push(framework.to_owned());
                    }
                }
            }
            "TargetFrameworkVersion" => scan.framework_version = text_of(node),
            "ProjectTypeGuids" => scan.type_guids = value().to_ascii_lowercase(),
            "UseWPF" | "UseWindowsForms" => {
                scan.windows_desktop |= value().eq_ignore_ascii_case("true");
            }
            "ProjectReference" => {
                if let Some(include) = node.attribute("Include") {
                    scan.references.push(include.trim().to_owned());
                }
            }
            "CustomBeforeMicrosoftCommonTargets" => scan.before.extend(text_of(node)),
            "CustomAfterMicrosoftCommonTargets" => scan.after.extend(text_of(node)),
            _ => {}
        }
    }
    Some(scan)
}

/// `net48`, `net472`, `NET40` → the .NET Framework moniker in lower case; `None` for another
/// framework (`net8.0`, `netstandard2.0`, `net8.0-windows`, `$(Tfm)`).
fn netfx_moniker(framework: &str) -> Option<String> {
    let lower = framework.trim().to_ascii_lowercase();
    let digits = lower.strip_prefix("net")?;
    let first = digits.chars().next()?;
    (('1'..='4').contains(&first) && digits.chars().all(|c| c.is_ascii_digit())).then_some(lower)
}

/// `v4.7.2` → `net472`.
fn legacy_moniker(version: &str) -> Option<String> {
    let digits: String = version
        .trim()
        .trim_start_matches(['v', 'V'])
        .replace('.', "");
    netfx_moniker(&format!("net{digits}"))
}

/// `a/b/../c` → `a/c`, without touching the file system (projects may not exist).
fn lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// A path written in an MSBuild file (`..\Lib\Lib.csproj`), relative to `dir`.
fn resolve(dir: &Path, written: &str) -> PathBuf {
    lexical(&dir.join(written.replace('\\', "/")))
}

/// A chained value as it reads from Baku's file: the paths of the file it came from replace
/// `$(MSBuildThisFile…)`, which would otherwise point to Baku's file.
fn rebase(value: &str, file: &Path) -> String {
    let dir = file.parent().unwrap_or(Path::new(""));
    let dir = format!("{}/", dir.display());
    value
        .replace("$(MSBuildThisFileDirectory)", &dir)
        .replace("$(MSBuildThisFileFullPath)", &file.display().to_string())
        .replace(
            "$(MSBuildThisFile)",
            &file
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
        )
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn extension(path: &Path) -> String {
    path.extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

/// Major `Format Version` of a `.sln` (`Format Version 10.00` → 10), from its header.
fn sln_format_version(text: &str) -> Option<u32> {
    text.lines().take(5).find_map(|line| {
        let version = line.trim().split("Format Version ").nth(1)?;
        version.split('.').next()?.trim().parse().ok()
    })
}

/// What the check would build for `target` (a `.sln`, `.slnx` or project file) on `host`;
/// `None` when it does not apply: without any .NET Framework project to compile. Only reads
/// files, in milliseconds (no MSBuild evaluation).
pub fn plan(target: &Path, host: &Host) -> Result<Option<CompileCheck>, Error> {
    let kind = extension(target);
    let (paths, solution) = match kind.as_str() {
        "sln" | "slnx" => {
            let workspace = crate::workspace::open(target)?;
            let projects: Vec<(String, PathBuf)> = workspace
                .solution
                .projects()
                .into_iter()
                .filter_map(|node| match node {
                    crate::workspace::SolutionNode::Project { path, .. } => {
                        Some((path.clone(), lexical(&workspace.root.join(path))))
                    }
                    _ => None,
                })
                .collect();
            let paths = projects.iter().map(|(_, p)| p.clone()).collect();
            let old_format = kind == "sln"
                && std::fs::read_to_string(target)
                    .ok()
                    .and_then(|text| sln_format_version(&text))
                    .is_some_and(|major| major < 11);
            let info = SolutionInfo {
                slnx: kind == "slnx",
                old_format,
                projects,
            };
            (paths, Some(info))
        }
        _ => (vec![lexical(target)], None),
    };

    let mut check = CompileCheck {
        target: target.to_owned(),
        projects: Vec::new(),
        builder: Builder::CompileCheck,
        msbuild: None,
        solution,
        before: Vec::new(),
        after: Vec::new(),
        packages_config: Vec::new(),
        packages_config_dir: PathBuf::new(),
        workflow: Vec::new(),
    };
    let mut packages_config = BTreeSet::new();
    let mut queue: std::collections::VecDeque<PathBuf> = paths.into();
    let mut seen: BTreeSet<PathBuf> = queue.iter().cloned().collect();
    let mut directories = BTreeSet::new();
    let mut before = BTreeSet::new();
    let mut after = BTreeSet::new();
    while let Some(path) = queue.pop_front() {
        let ext = extension(&path);
        let dir = path.parent().map(Path::to_owned).unwrap_or_default();
        let scanned = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| scan(&t, Some(&dir)));
        let Some(scanned) = scanned else {
            check.projects.push(CheckedProject {
                name: file_stem(&path),
                path,
                legacy: false,
                frameworks: Vec::new(),
                netfx: false,
                skipped: None,
                wf3: None,
            });
            continue;
        };
        let dotnet_language = matches!(ext.as_str(), "csproj" | "vbproj" | "fsproj");
        let legacy = scanned.sdk.is_none();
        let (netfx, frameworks) = if !dotnet_language {
            (false, Vec::new())
        } else if legacy {
            // A legacy C#, VB or F# project is a .NET Framework project by definition.
            let framework = scanned
                .framework_version
                .as_deref()
                .and_then(legacy_moniker);
            (true, framework.into_iter().collect())
        } else {
            let frameworks: Vec<String> = scanned
                .target_frameworks
                .iter()
                .filter_map(|f| netfx_moniker(f))
                .collect();
            (!frameworks.is_empty(), frameworks)
        };
        let needs_desktop = if legacy {
            dotnet_language && scanned.type_guids.contains(WPF_TYPE_GUID)
        } else {
            scanned.windows_desktop
                || scanned
                    .sdk
                    .as_deref()
                    .is_some_and(|s| s.contains("WindowsDesktop"))
        };
        // Windows Workflow Foundation 3: `Workflow.Targets` below `$(MSBuildExtensionsPath)`
        // gets a stand-in; anywhere else, an unconditional import cannot load.
        let workflow = scanned
            .workflow_import
            .as_ref()
            .filter(|_| dotnet_language)
            .map(|import| (import.targets(), import.conditional));
        let skipped = match ext.as_str() {
            "sqlproj" if legacy => Some(SkipReason::Ssdt),
            "vcxproj" => Some(SkipReason::Cpp),
            _ if needs_desktop && !host.windows_desktop => Some(SkipReason::WindowsDesktopMissing),
            _ if matches!(workflow, Some((WorkflowTargets::Elsewhere, false))) => {
                Some(SkipReason::WorkflowTargets)
            }
            _ => None,
        };
        if let (Some((WorkflowTargets::Extensions(relative), _)), None) = (&workflow, skipped) {
            check.workflow.push((path.clone(), relative.clone()));
        }
        // A project opened alone: its references are built with it.
        if check.solution.is_none() {
            for reference in &scanned.references {
                let referenced = resolve(&dir, reference);
                if seen.insert(referenced.clone()) {
                    queue.push_back(referenced);
                }
            }
        }
        for value in &scanned.before {
            before.insert(Chained {
                value: rebase(value, &path),
                project: Some(path.clone()),
            });
        }
        for value in &scanned.after {
            after.insert(Chained {
                value: rebase(value, &path),
                project: Some(path.clone()),
            });
        }
        // `Directory.Build.props` / `.targets` of the project's folder and its parents.
        for folder in dir.ancestors() {
            if !directories.insert(folder.to_owned()) {
                break;
            }
            for name in ["Directory.Build.props", "Directory.Build.targets"] {
                let file = folder.join(name);
                let Some(found) = std::fs::read_to_string(&file)
                    .ok()
                    .and_then(|t| scan(&t, None))
                else {
                    continue;
                };
                for value in found.before {
                    before.insert(Chained {
                        value: rebase(&value, &file),
                        project: None,
                    });
                }
                for value in found.after {
                    after.insert(Chained {
                        value: rebase(&value, &file),
                        project: None,
                    });
                }
            }
        }
        if legacy && netfx && skipped.is_none() {
            packages_config.extend(read_packages_config(&dir.join("packages.config")));
        }
        check.projects.push(CheckedProject {
            name: file_stem(&path),
            path,
            legacy,
            frameworks,
            netfx,
            skipped,
            wf3: scanned.wf3,
        });
    }
    check.before = before.into_iter().collect();
    check.after = after.into_iter().collect();
    check.packages_config = packages_config.into_iter().collect();
    // `$(SolutionDir)packages`, as NuGet restores them for Visual Studio; for a project opened
    // alone, the folder of the nearest solution above it.
    let solution_dir = match &check.solution {
        Some(_) => target.parent().map(Path::to_owned),
        None => target.ancestors().skip(1).find_map(|dir| {
            let has_solution = std::fs::read_dir(dir)
                .ok()?
                .filter_map(Result::ok)
                .any(|e| matches!(extension(&e.path()).as_str(), "sln" | "slnx"));
            has_solution.then(|| dir.to_owned())
        }),
    };
    check.packages_config_dir = solution_dir
        .or_else(|| target.parent().and_then(Path::parent).map(Path::to_owned))
        .unwrap_or_default()
        .join("packages");
    let applies = check.checked().any(|p| p.netfx);
    Ok(applies.then_some(check))
}

/// How a build of `target` runs for `setting` (issue #69): the plan of its .NET Framework
/// projects with their builder, and Visual Studio's `msbuild` (found by
/// [`msbuild::locate`]) when it is the one; `None` for the usual `dotnet build` (no
/// .NET Framework project, or the setting says so).
pub fn plan_build(
    target: &Path,
    host: &Host,
    setting: NetfxSetting,
    msbuild: Option<PathBuf>,
) -> Result<Option<CompileCheck>, Error> {
    let Some(builder) = msbuild::choose(setting, host.windows, msbuild.is_some()) else {
        return Ok(None);
    };
    let Some(mut check) = plan(target, host)? else {
        return Ok(None);
    };
    check.builder = builder;
    check.msbuild = msbuild.filter(|_| builder == Builder::VisualStudio);
    Ok(Some(check))
}

/* ── Generated files ──────────────────────────────────────────────────── */

/// Text in an XML attribute or element.
fn xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// A literal (path, message) in an MSBuild file: its special characters escaped, then XML.
fn literal(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '%' => out.push_str("%25"),
            '$' => out.push_str("%24"),
            '@' => out.push_str("%40"),
            ';' => out.push_str("%3B"),
            '\'' => out.push_str("%27"),
            '*' => out.push_str("%2A"),
            '?' => out.push_str("%3F"),
            c => out.push(c),
        }
    }
    xml(&out)
}

/// `/` separators, which MSBuild accepts on every system.
fn slashes(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// Imports of the chained values, after the default `Custom.<file>` of MSBuild (its value
/// when the property is not set).
fn chain(default_file: &str, values: &[Chained], env: Option<&str>) -> String {
    let default = format!("$(MSBuildExtensionsPath)/v$(MSBuildToolsVersion)/{default_file}");
    let mut out = format!(
        "  <!-- Chained: what MSBuild would have imported without Baku's global property. -->\n  <Import Project=\"{default}\" Condition=\"Exists('{default}')\" />\n"
    );
    let env = env.map(|value| Chained {
        value: value.to_owned(),
        project: None,
    });
    for chained in env.iter().chain(values) {
        // A quote would end the condition: such a value cannot be chained.
        if chained.value.contains('\'') {
            continue;
        }
        // `/` separators like every other path of the generated files (MSBuild accepts them on
        // every system, and the tests compare the files that way).
        let value = xml(&slashes(Path::new(&chained.value)));
        let only = chained
            .project
            .as_deref()
            .map(|p| {
                format!(
                    " and '$(MSBuildProjectFullPath)' == '{}'",
                    literal(&slashes(p))
                )
            })
            .unwrap_or_default();
        out.push_str(&format!(
            "  <Import Project=\"{value}\" Condition=\"Exists('{value}'){only}\" />\n"
        ));
    }
    out
}

/// Files of a compile check, generated in one folder of Baku's cache.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeneratedFiles {
    /// The folder (also `BakuOut`: `bin/` and `obj/` go below it).
    pub dir: PathBuf,
    /// `VSToolsPath`: the stand-ins of Visual Studio's targets ([`vstools`]).
    pub vstools: PathBuf,
    /// `(file name relative to dir, content)`, written in this order.
    pub files: Vec<(String, String)>,
}

/// Environment values a global property of Baku would hide: chained by its files.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ChainedEnvironment {
    pub directory_build_props: Option<String>,
    pub before: Option<String>,
    pub after: Option<String>,
}

impl ChainedEnvironment {
    /// From the environment of Baku (MSBuild reads environment variables as properties).
    pub fn current() -> Self {
        let get = |name: &str| std::env::var(name).ok().filter(|v| !v.trim().is_empty());
        ChainedEnvironment {
            directory_build_props: get("DirectoryBuildPropsPath"),
            before: get("CustomBeforeMicrosoftCommonTargets"),
            after: get("CustomAfterMicrosoftCommonTargets"),
        }
    }
}

/// How a build of the check runs.
#[derive(Debug, Clone)]
pub struct CheckOptions<'a> {
    /// `<cache>/netfx`: one folder per target, and the reference assemblies in `packages/`.
    pub cache: &'a Path,
    /// `Debug|Any CPU`, `Release`…
    pub configuration: Option<&'a str>,
    pub host: Host,
    pub env: ChainedEnvironment,
}

/// FNV-1a, a stable folder name for a target (the standard hasher may change between Rust
/// versions).
fn fnv1a(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// Folder of a target in the cache: `<name>-<hash>`.
pub fn target_dir(cache: &Path, target: &Path) -> PathBuf {
    cache.join(format!(
        "{}-{:016x}",
        file_stem(target),
        fnv1a(&slashes(target))
    ))
}

/// Folder of the reference assemblies downloaded by the restore (shared by every target).
pub fn packages_dir(cache: &Path) -> PathBuf {
    cache.join("packages")
}

/// `VSToolsPath` of the compile check: `<cache>/vstools/v17.0` (shared by every target).
pub fn vstools_dir(cache: &Path) -> PathBuf {
    cache.join("vstools").join(format!("v{VS_VERSION}"))
}

/// The stand-ins of Visual Studio's targets ([`VS_STUBS`]): empty projects, but for T4 (pure).
pub fn vstools(cache: &Path) -> GeneratedFiles {
    let dir = vstools_dir(cache);
    let files = VS_STUBS
        .iter()
        .map(|name| {
            let text = match *name {
                "TextTemplating/Microsoft.TextTemplating.targets" => TEXT_TEMPLATING.to_owned(),
                _ => format!(
                    "<Project>\n  <!-- Generated by Baku (compile check, issue #69): empty stand-in for\n       $(VSToolsPath)/{name} of Visual Studio, which adds nothing to compilation. -->\n</Project>\n"
                ),
            };
            ((*name).to_owned(), text)
        })
        .collect();
    GeneratedFiles {
        vstools: dir.clone(),
        dir,
        files,
    }
}

/// Targets file of the reference assemblies of a framework in Baku's package folder.
fn reference_targets(packages: &Path, framework: &str) -> PathBuf {
    packages.join(format!(
        "microsoft.netframework.referenceassemblies.{framework}/{REFERENCE_ASSEMBLIES_VERSION}/build/Microsoft.NETFramework.ReferenceAssemblies.{framework}.targets"
    ))
}

/// Imports of the reference assemblies (workaround A), each for .NET Framework projects only.
fn reference_imports(frameworks: &[&str], packages: &Path) -> String {
    frameworks
        .iter()
        .map(|framework| {
            let file = literal(&slashes(&reference_targets(packages, framework)));
            format!(
                "  <Import Project=\"{file}\" Condition=\"'$(TargetFrameworkIdentifier)' == '.NETFramework' and Exists('{file}')\" />\n"
            )
        })
        .collect()
}

const ENTRY: &str = "check.proj";
const REFS: &str = "refs/BakuReferenceAssemblies.csproj";
const FILTER: &str = "check.slnf";

/// The generated files of a check (pure: tested without a .NET SDK).
pub fn generate(check: &CompileCheck, options: &CheckOptions) -> GeneratedFiles {
    let dir = target_dir(options.cache, &check.target);
    let vstools = vstools_dir(options.cache);
    let packages = packages_dir(options.cache);
    let mut files = Vec::new();

    // netfx.props: the solution's Directory.Build.props (or the environment's), then Baku's.
    let directory_build_props = options
        .env
        .directory_build_props
        .as_deref()
        .map(|v| {
            format!(
                "    <_BakuDirectoryBuildProps>{}</_BakuDirectoryBuildProps>\n",
                xml(v)
            )
        })
        .unwrap_or_default();
    files.push((
        "netfx.props".to_owned(),
        PROPS.replace(
            "<!-- baku:directory-build-props -->\n",
            &directory_build_props,
        ),
    ));
    files.push((
        "netfx.before.targets".to_owned(),
        BEFORE.replace(
            "<!-- baku:chain -->\n",
            &chain(
                "Custom.Before.Microsoft.Common.targets",
                &check.before,
                options.env.before.as_deref(),
            ),
        ),
    ));

    // netfx.after.targets: chain, reference assemblies, optional workarounds.
    let frameworks = check.reference_assemblies();
    let references = reference_imports(&frameworks, &packages);
    let mut optional = String::new();
    if options.host.case_sensitive {
        optional.push_str(CASE);
    }
    if options.host.windows_desktop {
        optional.push_str(WINFX);
    }
    let workflow_dir = dir.join(WORKFLOW_DIR);
    if check.projects.iter().any(|p| p.wf3.is_some()) {
        let projects: String = check
            .workflow
            .iter()
            .map(|(path, _)| {
                format!(
                    "    <_BakuWorkflowProject Condition=\"'$(MSBuildProjectFullPath)' == '$([MSBuild]::NormalizePath(`{}`))'\">true</_BakuWorkflowProject>\n",
                    literal(&slashes(path))
                )
            })
            .collect();
        optional.push_str(
            &WORKFLOW
                .replace("<!-- baku:workflow-projects -->\n", &projects)
                .replace(
                    "baku:workflow-dir",
                    &literal(&format!("{}/", slashes(&workflow_dir))),
                ),
        );
    }
    files.push((
        "netfx.after.targets".to_owned(),
        AFTER
            .replace(
                "<!-- baku:chain -->\n",
                &chain(
                    "Custom.After.Microsoft.Common.targets",
                    &check.after,
                    options.env.after.as_deref(),
                ),
            )
            .replace("<!-- baku:reference-assemblies -->\n", &references)
            .replace("<!-- baku:optional -->\n", &optional),
    ));

    // The reference assemblies and the packages of `packages.config` files, downloaded by
    // NuGet into Baku's folder (a project restored only, never built). The .NET SDK's NuGet
    // does not restore `packages.config`: Baku copies those packages into the solution's
    // `packages` folder afterwards, where the projects' `HintPath`s and imports point.
    let mut downloads: Vec<(String, String)> = frameworks
        .iter()
        .map(|f| {
            (
                format!("Microsoft.NETFramework.ReferenceAssemblies.{f}"),
                REFERENCE_ASSEMBLIES_VERSION.to_owned(),
            )
        })
        .collect();
    downloads.extend(
        check
            .packages_config
            .iter()
            .map(|p| (p.id.clone(), p.version.clone())),
    );
    if !downloads.is_empty() {
        let items: String = downloads
            .iter()
            .map(|(id, version)| {
                format!(
                    "    <PackageDownload Include=\"{}\" Version=\"[{}]\" />\n",
                    literal(id),
                    literal(version)
                )
            })
            .collect();
        // NuGet's configuration (feeds, credentials) is the solution's, not the cache's.
        let config_dir = check.target.parent().unwrap_or(Path::new(""));
        files.push((
            REFS.to_owned(),
            format!(
                r#"<Project Sdk="Microsoft.NET.Sdk">
  <!-- Generated by Baku: restored only, to download the .NET Framework reference assemblies
       (Microsoft.NETFramework.ReferenceAssemblies, MIT) and the packages of packages.config
       files into Baku's own folder. -->
  <PropertyGroup>
    <TargetFramework>net$(BundledNETCoreAppTargetFrameworkVersion)</TargetFramework>
    <RestorePackagesPath>{packages}/</RestorePackagesPath>
    <RestoreRootConfigDirectory>{config}</RestoreRootConfigDirectory>
  </PropertyGroup>
  <ItemGroup>
{items}  </ItemGroup>
</Project>
"#,
                packages = literal(&slashes(&packages)),
                config = literal(&slashes(config_dir)),
            ),
        ));
    }
    // Copies of the packages.config packages that are not in the solution's folder yet.
    let mut copies = String::new();
    for package in &check.packages_config {
        let source = slashes(
            &packages
                .join(package.id.to_lowercase())
                .join(normalized_version(&package.version)),
        );
        let destination = slashes(
            &check
                .packages_config_dir
                .join(format!("{}.{}", package.id, package.version)),
        );
        copies.push_str(&format!(
            "      <_BakuPackageFile Include=\"{source}/**\" Exclude=\"{source}/.nupkg.metadata;{source}/*.sha512\" Destination=\"{destination}/\" Condition=\"!Exists('{destination}')\" />\n",
            source = literal(&source),
            destination = literal(&destination),
        ));
    }

    // Stand-ins of `Workflow.Targets` (workaround H): the usual paths and those the projects
    // write.
    if !check.workflow.is_empty() {
        let mut stubs: BTreeSet<String> = WORKFLOW_STUBS.iter().map(|s| (*s).to_owned()).collect();
        stubs.extend(check.workflow.iter().map(|(_, relative)| relative.clone()));
        for stub in stubs {
            files.push((
                format!("{WORKFLOW_DIR}/{stub}"),
                format!(
                    "<Project>\n  <!-- Generated by Baku (compile check, ADR 0020 W5): empty stand-in for\n       $(MSBuildExtensionsPath)/{} of Windows Workflow Foundation 3, whose WF compiler\n       runs on the .NET Framework only: XOML workflows are not compiled (BAKU007). -->\n</Project>\n",
                    xml(&stub)
                ),
            ));
        }
    }

    // What MSBuild builds: the target, a solution filter without the skipped projects, or the
    // projects themselves (a `.slnx`, which older SDKs cannot filter, or a solution older than
    // Visual Studio 2010, which recent SDKs cannot read).
    let skipped: Vec<&CheckedProject> = check
        .projects
        .iter()
        .filter(|p| p.skipped.is_some())
        .collect();
    let mut entries: Vec<String> = Vec::new();
    match &check.solution {
        Some(solution) if !skipped.is_empty() && !solution.slnx && !solution.old_format => {
            let kept: Vec<serde_json::Value> = solution
                .projects
                .iter()
                .filter(|(_, path)| !skipped.iter().any(|s| &s.path == path))
                .map(|(relative, _)| serde_json::Value::from(relative.as_str()))
                .collect();
            let filter = serde_json::json!({
                "solution": { "path": slashes(&check.target), "projects": kept },
            });
            let text = serde_json::to_string_pretty(&filter).unwrap_or_default() + "\n";
            files.push((FILTER.to_owned(), text));
            entries.push(slashes(&dir.join(FILTER)));
        }
        Some(solution) if !skipped.is_empty() || solution.old_format => {
            entries.extend(
                solution
                    .projects
                    .iter()
                    .filter(|(_, path)| !skipped.iter().any(|s| &s.path == path))
                    .map(|(_, path)| slashes(path)),
            );
        }
        _ => entries.push(slashes(&check.target)),
    }

    // Properties of the builds: the solution configuration, or a project's.
    let (configuration, platform) = options
        .configuration
        .map(|c| c.split_once('|').unwrap_or((c, "")))
        .map(|(c, p)| (c.trim(), p.trim()))
        .filter(|(c, _)| !c.is_empty())
        .unwrap_or(("Debug", ""));
    let mut properties = format!("Configuration={}", literal(configuration));
    // A project's platform is `AnyCPU`: the solution's `Any CPU` is left to its default.
    let direct = check.solution.as_ref().map(|s| s.old_format);
    let platform = match direct {
        None | Some(true) if platform.eq_ignore_ascii_case("Any CPU") => "",
        _ => platform,
    };
    if !platform.is_empty() {
        properties.push_str(&format!(";Platform={}", literal(platform)));
    }
    // Projects of an old solution built directly: what a solution build would have set.
    if direct == Some(true) {
        let target = &check.target;
        let solution_dir = target.parent().unwrap_or(Path::new(""));
        let file_name = target
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        for (name, value) in [
            ("SolutionDir", format!("{}/", slashes(solution_dir))),
            ("SolutionPath", slashes(target)),
            ("SolutionName", file_stem(target)),
            ("SolutionFileName", file_name),
            ("SolutionExt", ".sln".to_owned()),
        ] {
            properties.push_str(&format!(";{name}={}", literal(&value)));
        }
    }

    let checked = check.checked().filter(|p| p.netfx).count();
    let mut notes = format!(
        "    <Message Importance=\"high\" Text=\"{}\" />\n",
        literal(&format!(
            "Baku compile check (.NET Framework): {checked} project(s) compiled with the .NET SDK alone into {}, not into their bin folders. Running, tests and debugging need a build with Visual Studio's MSBuild (Windows).",
            slashes(&dir.join("bin"))
        ))
    );
    for project in &skipped {
        let (code, category, text) = project.skipped.map(SkipReason::note).unwrap_or_default();
        notes.push_str(&format!(
            "    <Message Importance=\"high\" Text=\"{}\" />\n",
            literal(&format!(
                "{} : {category} {code}: {text}",
                slashes(&project.path)
            ))
        ));
    }
    let projects: String = entries
        .iter()
        .map(|e| format!("    <BakuProject Include=\"{}\" />\n", literal(e)))
        .collect();
    // The helper is restored alone (`EnableWindowsTargeting` would add the Windows desktop
    // targeting pack to it).
    let restore_packages = if downloads.is_empty() {
        String::new()
    } else {
        format!("    <MSBuild Projects=\"{REFS}\" Targets=\"Restore\" Properties=\"EnableWindowsTargeting=false\" />\n")
    };
    let copy_packages = if copies.is_empty() {
        String::new()
    } else {
        format!(
            "    <ItemGroup>\n{copies}    </ItemGroup>\n    <Copy SourceFiles=\"@(_BakuPackageFile)\" DestinationFiles=\"@(_BakuPackageFile->'%(Destination)%(RecursiveDir)%(Filename)%(Extension)')\" SkipUnchangedFiles=\"true\" />\n"
        )
    };
    let build = |name: &str| {
        format!(
            "  <Target Name=\"{name}\" DependsOnTargets=\"BakuNotes\">\n    <MSBuild Projects=\"@(BakuProject)\" Targets=\"{name}\" Properties=\"$(BakuProperties)\" BuildInParallel=\"true\" />\n  </Target>\n"
        )
    };
    files.push((
        ENTRY.to_owned(),
        format!(
            r#"<Project DefaultTargets="Build">
  <!-- Generated by Baku: entry point of the compile check of {target} (issue #37). -->
  <PropertyGroup>
    <BakuProperties>{properties}</BakuProperties>
  </PropertyGroup>
  <ItemGroup>
{projects}  </ItemGroup>
  <Target Name="BakuRestorePackages">
{restore_packages}  </Target>
  <Target Name="BakuPackagesConfig" DependsOnTargets="BakuRestorePackages">
{copy_packages}  </Target>
  <Target Name="Restore" DependsOnTargets="BakuPackagesConfig">
    <MSBuild Projects="@(BakuProject)" Targets="Restore" Properties="$(BakuProperties)" />
  </Target>
  <Target Name="BakuNotes">
{notes}  </Target>
{build}{rebuild}{clean}</Project>
"#,
            target = xml(&slashes(&check.target)),
            build = build("Build"),
            rebuild = build("Rebuild"),
            clean = build("Clean"),
        ),
    ));
    GeneratedFiles {
        dir,
        vstools,
        files,
    }
}

/// `dotnet msbuild` of a generated check, run in the folder of the target (`cwd`: its
/// `global.json` chooses the SDK). The console output is read by the kit's `dotnet-build`
/// profile, as for `dotnet build` (`tasks::dotnet_build_spec`).
pub fn command_line(
    dotnet: &Path,
    generated: &GeneratedFiles,
    action: BuildAction,
    cwd: &Path,
) -> ProcessSpec {
    let dir = &generated.dir;
    let file = |name: &str| slashes(&dir.join(name));
    let mut args = vec!["msbuild".to_owned(), file(ENTRY)];
    if action != BuildAction::Clean {
        args.push("-restore".into());
    }
    args.push(
        match action {
            BuildAction::Build => "-t:Build",
            BuildAction::Rebuild => "-t:Rebuild",
            BuildAction::Clean => "-t:Clean",
        }
        .into(),
    );
    args.extend(
        [
            "-m",
            "-nologo",
            "-v:m",
            "-clp:Summary",
            "-p:GenerateFullPaths=true",
        ]
        .map(str::to_owned),
    );
    args.push(format!("-p:BakuOut={}", slashes(dir)));
    // F. Targets of Visual Studio (T4, web applications…) replaced by empty stand-ins, also
    // when a project imports them without a condition (issue #69).
    args.push(format!("-p:VSToolsPath={}", slashes(&generated.vstools)));
    args.push(format!("-p:VisualStudioVersion={VS_VERSION}"));
    args.push(format!(
        "-p:DirectoryBuildPropsPath={}",
        file("netfx.props")
    ));
    args.push(format!(
        "-p:CustomBeforeMicrosoftCommonTargets={}",
        file("netfx.before.targets")
    ));
    args.push(format!(
        "-p:CustomAfterMicrosoftCommonTargets={}",
        file("netfx.after.targets")
    ));
    args.extend(
        [
            // G. `net*-windows` projects (WPF, Windows Forms) outside Windows.
            "-p:EnableWindowsTargeting=true",
            // For a NuGet that restores packages.config itself (the .NET SDK's does not yet:
            // Baku downloads those packages, `check.proj`).
            "-p:RestorePackagesConfig=true",
        ]
        .map(str::to_owned),
    );
    let env = [
        ("DOTNET_CLI_UI_LANGUAGE", "en"),
        ("DOTNET_NOLOGO", "1"),
        ("DOTNET_CLI_TELEMETRY_OPTOUT", "1"),
        ("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1"),
        ("MSBUILDTERMINALLOGGER", "off"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect();
    ProcessSpec {
        program: dotnet.to_string_lossy().into_owned(),
        args,
        cwd: cwd.to_string_lossy().into_owned(),
        env,
        profile: Some("dotnet-build".into()),
    }
}

/// Writes the files of a check into the cache (`io` errors name the file).
pub fn write(generated: &GeneratedFiles) -> Result<(), Error> {
    for (name, text) in &generated.files {
        let path = generated.dir.join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| Error::from(e).subject(parent.display().to_string()))?;
        }
        // Unchanged files keep their time: MSBuild's incremental build stays valid.
        if std::fs::read_to_string(&path).is_ok_and(|old| &old == text) {
            continue;
        }
        std::fs::write(&path, text)
            .map_err(|e| Error::from(e).subject(path.display().to_string()))?;
    }
    Ok(())
}

/// Plans, writes and returns the command of a compile check of `target`; `None` when the check
/// does not apply (then the usual `dotnet build` runs).
pub fn prepare(
    dotnet: &Path,
    target: &Path,
    action: BuildAction,
    options: &CheckOptions,
) -> Result<Option<ProcessSpec>, Error> {
    let Some(check) = plan(target, &options.host)? else {
        return Ok(None);
    };
    prepare_planned(dotnet, &check, action, options).map(Some)
}

/// Writes the files of a planned compile check (and the stand-ins of Visual Studio's targets)
/// and returns its command.
pub fn prepare_planned(
    dotnet: &Path,
    check: &CompileCheck,
    action: BuildAction,
    options: &CheckOptions,
) -> Result<ProcessSpec, Error> {
    write(&vstools(options.cache))?;
    let generated = generate(check, options);
    write(&generated)?;
    let cwd = check.target.parent().unwrap_or(Path::new("."));
    Ok(command_line(dotnet, &generated, action, cwd))
}

/* ── Language service ───────────────────────────────────────────────── */

/// File of the language server when Visual Studio's MSBuild loads the projects.
const LANGUAGE_SERVICE_AFTER: &str = "ls.after.targets";

/// What the C# language server needs to load the .NET Framework projects of a workspace.
///
/// Roslyn LS evaluates a legacy project with Visual Studio's MSBuild when it finds it, else with
/// the .NET SDK (Linux, macOS, Windows without Visual Studio): the reference assemblies of the
/// .NET Framework are then missing (and Visual Studio 2022 has none before 4.6.2), `mscorlib`
/// with them, and every type of the project is unknown; an unconditional import of Visual
/// Studio's targets (`$(VSToolsPath)`, web applications) fails the whole project. Baku gives
/// its build hosts the compile check's files through environment variables, which MSBuild reads
/// as properties (a project's own value wins).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LanguageService {
    pub env: Vec<(String, String)>,
    /// Downloads still missing (reference assemblies, `packages.config` packages): run before
    /// the server starts.
    pub restore: Option<ProcessSpec>,
}

/// Writes the files of the language service of a workspace's check and returns its
/// environment. `visual_studio`: Roslyn LS will use Visual Studio's MSBuild (Windows), which has
/// its own targets: only the reference assemblies are added.
pub fn language_service(
    dotnet: &Path,
    check: &CompileCheck,
    options: &CheckOptions,
    visual_studio: bool,
) -> Result<LanguageService, Error> {
    let generated = generate(check, options);
    write(&generated)?;
    let packages = packages_dir(options.cache);
    let frameworks = check.reference_assemblies();
    let after = if visual_studio {
        let text = format!(
            "<Project>\n  <!-- Generated by Baku: the .NET Framework reference assemblies for the C# language server,\n       imported through the environment variable CustomAfterMicrosoftCommonTargets. -->\n{}{}</Project>\n",
            chain(
                "Custom.After.Microsoft.Common.targets",
                &check.after,
                options.env.after.as_deref()
            ),
            reference_imports(&frameworks, &packages)
        );
        write(&GeneratedFiles {
            dir: generated.dir.clone(),
            vstools: generated.vstools.clone(),
            files: vec![(LANGUAGE_SERVICE_AFTER.to_owned(), text)],
        })?;
        LANGUAGE_SERVICE_AFTER
    } else {
        write(&vstools(options.cache))?;
        "netfx.after.targets"
    };
    let mut env = vec![(
        "CustomAfterMicrosoftCommonTargets".to_owned(),
        slashes(&generated.dir.join(after)),
    )];
    if !visual_studio {
        env.push(("VSToolsPath".to_owned(), slashes(&generated.vstools)));
    }
    let missing = frameworks
        .iter()
        .any(|f| !reference_targets(&packages, f).exists())
        || check.packages_config.iter().any(|p| {
            !check
                .packages_config_dir
                .join(format!("{}.{}", p.id, p.version))
                .exists()
        });
    let restore = missing.then(|| {
        let mut spec = downloads_spec(dotnet, check, &generated);
        spec.profile = None;
        spec
    });
    Ok(LanguageService { env, restore })
}

/* ── Diagnostic (Settings › Prerequisites) ─────────────────────────────── */

/// The reference assemblies of one .NET Framework version, on this machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameworkPack {
    /// `net46`.
    pub moniker: String,
    /// Folder of the Developer Pack (targeting pack) installed on Windows, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer_pack: Option<String>,
    /// Baku downloaded `Microsoft.NETFramework.ReferenceAssemblies.<moniker>` already.
    pub downloaded: bool,
}

/// A project the builds leave out, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedProject {
    pub name: String,
    pub reason: SkipReason,
}

/// What a workspace's .NET Framework projects need, and what this machine has of it: the
/// diagnostic of Settings › Prerequisites. The tools of Visual Studio (MSBuild, T4, IIS Express)
/// are added by the caller.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    /// .NET Framework projects built (skipped ones apart).
    pub projects: usize,
    /// Of which legacy (not SDK-style).
    pub legacy: usize,
    pub frameworks: Vec<FrameworkPack>,
    pub skipped: Vec<SkippedProject>,
    /// Packages of the `packages.config` files.
    pub packages: usize,
    /// Those missing from the solution's `packages` folder (`Id.Version`).
    pub missing_packages: Vec<String>,
    /// The solution's `packages` folder.
    pub packages_folder: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub msbuild: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_transform: Option<String>,
    /// Visual Studio's include folders of T4 (`EF.Utility.CS.ttinclude`…).
    pub t4_includes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub iis_express: Option<String>,
    /// The .NET SDK the builds give MSBuild for SDK-style projects (folder, newest version).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dotnet_sdk: Option<String>,
}

/// Folder of the Developer Pack of a moniker below `Reference Assemblies` (`net46` →
/// `Microsoft/Framework/.NETFramework/v4.6`), when it has `mscorlib.dll`.
fn developer_pack(reference_assemblies: &Path, moniker: &str) -> Option<PathBuf> {
    let digits = moniker.strip_prefix("net")?;
    let version = match digits.len() {
        2 => format!("v{}.{}", &digits[..1], &digits[1..]),
        3 => format!("v{}.{}.{}", &digits[..1], &digits[1..2], &digits[2..]),
        _ => return None,
    };
    let dir = reference_assemblies
        .join("Microsoft")
        .join("Framework")
        .join(".NETFramework")
        .join(version);
    dir.join("mscorlib.dll").is_file().then_some(dir)
}

/// The diagnostic of a planned check. `reference_assemblies`: `%ProgramFiles(x86)%\Reference
/// Assemblies` on Windows (`None` elsewhere).
pub fn diagnose(
    check: &CompileCheck,
    cache: &Path,
    reference_assemblies: Option<&Path>,
) -> Diagnosis {
    let packages = packages_dir(cache);
    let frameworks = check
        .reference_assemblies()
        .into_iter()
        .map(|moniker| FrameworkPack {
            moniker: moniker.to_owned(),
            developer_pack: reference_assemblies
                .and_then(|dir| developer_pack(dir, moniker))
                .map(|dir| dir.display().to_string()),
            downloaded: reference_targets(&packages, moniker).exists(),
        })
        .collect();
    let missing_packages = check
        .packages_config
        .iter()
        .map(|p| format!("{}.{}", p.id, p.version))
        .filter(|folder| !check.packages_config_dir.join(folder).is_dir())
        .collect();
    Diagnosis {
        projects: check.checked().filter(|p| p.netfx).count(),
        legacy: check.checked().filter(|p| p.netfx && p.legacy).count(),
        frameworks,
        skipped: check
            .projects
            .iter()
            .filter_map(|p| {
                p.skipped.map(|reason| SkippedProject {
                    name: p.name.clone(),
                    reason,
                })
            })
            .collect(),
        packages: check.packages_config.len(),
        missing_packages,
        packages_folder: check.packages_config_dir.display().to_string(),
        msbuild: None,
        text_transform: None,
        t4_includes: 0,
        iis_express: None,
        dotnet_sdk: None,
    }
}

/// The downloads of a check written in `generated`: `dotnet msbuild check.proj
/// -t:BakuPackagesConfig`, the reference assemblies and the `packages.config` packages (copied
/// into the solution's `packages` folder). `PackageReference`s are restored by the builds and the
/// language server, into the projects' own `obj` folders.
fn downloads_spec(dotnet: &Path, check: &CompileCheck, generated: &GeneratedFiles) -> ProcessSpec {
    let mut spec = command_line(dotnet, generated, BuildAction::Build, Path::new(""));
    spec.args = vec![
        "msbuild".to_owned(),
        slashes(&generated.dir.join(ENTRY)),
        "-t:BakuPackagesConfig".to_owned(),
        "-nologo".to_owned(),
        "-v:m".to_owned(),
        format!("-p:BakuOut={}", slashes(&generated.dir)),
    ];
    spec.cwd = check
        .target
        .parent()
        .unwrap_or(Path::new("."))
        .to_string_lossy()
        .into_owned();
    spec
}

/// The explicit restore of a planned check (Settings › Prerequisites, command palette): its files
/// written, then [`downloads_spec`], read as a build's output.
pub fn restore_spec(
    dotnet: &Path,
    check: &CompileCheck,
    options: &CheckOptions,
) -> Result<ProcessSpec, Error> {
    let generated = generate(check, options);
    write(&generated)?;
    Ok(downloads_spec(dotnet, check, &generated))
}

/// Runs the downloads of a [`LanguageService`] and waits for them (no window on Windows);
/// the error carries the end of MSBuild's output.
pub fn run_restore(spec: &ProcessSpec) -> Result<(), Error> {
    crate::trust::require(Path::new(&spec.cwd))?;
    let mut command = std::process::Command::new(&spec.program);
    command
        .args(&spec.args)
        .current_dir(&spec.cwd)
        .envs(&spec.env)
        .stdin(std::process::Stdio::null());
    let output = super::locate::quiet(&mut command)
        .output()
        .map_err(|e| Error::from(e).subject(spec.program.clone()))?;
    if output.status.success() {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let tail: Vec<&str> = text.lines().rev().take(12).collect();
    Err(Error::new(crate::ErrorCode::DotnetCommandFailed)
        .subject("dotnet msbuild")
        .detail(tail.into_iter().rev().collect::<Vec<_>>().join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAC: Host = Host {
        windows: false,
        windows_desktop: true,
        case_sensitive: false,
    };
    const LINUX_SOURCE_BUILT: Host = Host {
        windows: false,
        windows_desktop: false,
        case_sensitive: true,
    };

    fn write(root: &Path, path: &str, text: &str) {
        let full = root.join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, text).unwrap();
    }

    const LEGACY: &str = r#"<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup><TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion></PropertyGroup>
  <ItemGroup><ProjectReference Include="..\Core\Core.csproj" /></ItemGroup>
</Project>"#;
    const CORE: &str = r#"<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
    <CustomAfterMicrosoftCommonTargets>$(MSBuildThisFileDirectory)core.after.targets</CustomAfterMicrosoftCommonTargets>
  </PropertyGroup>
</Project>"#;
    const WPF: &str = r#"<Project xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <ProjectTypeGuids>{60DC8134-EBA5-43B8-BCC9-BB4BC16C2548};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
    <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
  </PropertyGroup>
</Project>"#;

    /// A solution: legacy web app → legacy core, SDK-style net48 and net8.0, legacy WPF,
    /// SSDT and SDK-style SQL projects, a C++ project.
    fn solution(root: &Path) -> PathBuf {
        write(root, "src/Web/Web.csproj", LEGACY);
        write(root, "src/Core/Core.csproj", CORE);
        write(
            root,
            "src/Core/packages.config",
            r#"<packages><package id="Newtonsoft.Json" version="13.0.3" targetFramework="net48" /><package id="Bad/Id" version="1" /></packages>"#,
        );
        write(
            root,
            "src/Modern/Modern.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFrameworks>net48;net8.0</TargetFrameworks></PropertyGroup></Project>"#,
        );
        write(
            root,
            "src/Api/Api.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>"#,
        );
        write(root, "src/Tool/Tool.csproj", WPF);
        write(
            root,
            "db/Db.sqlproj",
            r#"<Project DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003"><PropertyGroup><Name>Db</Name></PropertyGroup></Project>"#,
        );
        write(
            root,
            "db/Modern.Db.sqlproj",
            r#"<Project Sdk="Microsoft.Build.Sql/1.0.0"><PropertyGroup><Name>Db</Name></PropertyGroup></Project>"#,
        );
        write(
            root,
            "native/Native.vcxproj",
            r#"<Project DefaultTargets="Build"></Project>"#,
        );
        write(
            root,
            "Directory.Build.props",
            r#"<Project><PropertyGroup><CustomBeforeMicrosoftCommonTargets>$(MSBuildThisFileDirectory)build/before.targets</CustomBeforeMicrosoftCommonTargets></PropertyGroup></Project>"#,
        );
        let projects = [
            (
                "Web",
                "src\\Web\\Web.csproj",
                "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC",
            ),
            (
                "Core",
                "src\\Core\\Core.csproj",
                "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC",
            ),
            (
                "Modern",
                "src\\Modern\\Modern.csproj",
                "9A19103F-16F7-4668-BE54-9A1E7A4F7556",
            ),
            (
                "Api",
                "src\\Api\\Api.csproj",
                "9A19103F-16F7-4668-BE54-9A1E7A4F7556",
            ),
            (
                "Tool",
                "src\\Tool\\Tool.csproj",
                "FAE04EC0-301F-11D3-BF4B-00C04F79EFBC",
            ),
            (
                "Db",
                "db\\Db.sqlproj",
                "00D1A9C2-B5F0-4AF3-8072-F6C62B433612",
            ),
            (
                "Modern.Db",
                "db\\Modern.Db.sqlproj",
                "00D1A9C2-B5F0-4AF3-8072-F6C62B433612",
            ),
            (
                "Native",
                "native\\Native.vcxproj",
                "8BC9CEB8-8B4A-11D0-8D11-00A0C91BC942",
            ),
        ];
        let mut sln = String::from("Microsoft Visual Studio Solution File, Format Version 12.00\n");
        for (i, (name, path, kind)) in projects.iter().enumerate() {
            sln.push_str(&format!(
                "Project(\"{{{kind}}}\") = \"{name}\", \"{path}\", \"{{00000000-0000-0000-0000-00000000000{i}}}\"\nEndProject\n"
            ));
        }
        sln.push_str("Global\n\tGlobalSection(SolutionConfigurationPlatforms) = preSolution\n\t\tDebug|Any CPU = Debug|Any CPU\n\tEndGlobalSection\nEndGlobal\n");
        write(root, "Shop.sln", &sln);
        root.join("Shop.sln")
    }

    type Summary = (String, bool, Vec<String>, Option<SkipReason>);

    fn summary(check: &CompileCheck) -> Vec<Summary> {
        check
            .projects
            .iter()
            .map(|p| (p.name.clone(), p.netfx, p.frameworks.clone(), p.skipped))
            .collect()
    }

    fn file<'a>(generated: &'a GeneratedFiles, name: &str) -> &'a str {
        &generated
            .files
            .iter()
            .find(|(n, _)| n == name)
            .unwrap_or_else(|| panic!("{name} generated"))
            .1
    }

    fn strings(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| (*v).to_owned()).collect()
    }

    #[test]
    fn reads_monikers_and_versions() {
        assert_eq!(netfx_moniker("net48").as_deref(), Some("net48"));
        assert_eq!(netfx_moniker("NET472").as_deref(), Some("net472"));
        assert_eq!(netfx_moniker("net20").as_deref(), Some("net20"));
        for other in [
            "net8.0",
            "net5.0",
            "netstandard2.0",
            "net8.0-windows",
            "$(Tfm)",
            "net",
            "netcoreapp3.1",
        ] {
            assert_eq!(netfx_moniker(other), None, "{other}");
        }
        assert_eq!(legacy_moniker("v4.7.2").as_deref(), Some("net472"));
        assert_eq!(legacy_moniker("v3.5").as_deref(), Some("net35"));
        assert_eq!(legacy_moniker("$(Version)"), None);
        assert_eq!(normalized_version("4.5"), "4.5.0");
        assert_eq!(normalized_version("1.2.3.0"), "1.2.3");
        assert_eq!(normalized_version("1.2.3.4"), "1.2.3.4");
        assert_eq!(normalized_version("1.0-Beta+abc"), "1.0.0-beta");
        assert_eq!(normalized_version("13.0.3"), "13.0.3");
    }

    #[test]
    fn detects_the_net_framework_projects_of_a_solution() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let check = plan(&sln, &MAC).unwrap().expect("applies");
        assert_eq!(
            summary(&check),
            vec![
                ("Web".into(), true, strings(&["net472"]), None),
                ("Core".into(), true, strings(&["net48"]), None),
                ("Modern".into(), true, strings(&["net48"]), None),
                ("Api".into(), false, vec![], None),
                ("Tool".into(), true, strings(&["net48"]), None),
                ("Db".into(), false, vec![], Some(SkipReason::Ssdt)),
                // An SDK-style SQL project builds with the .NET SDK.
                ("Modern.Db".into(), false, vec![], None),
                ("Native".into(), false, vec![], Some(SkipReason::Cpp)),
            ]
        );
        assert!(check.projects[0].legacy && !check.projects[2].legacy);
        assert_eq!(check.reference_assemblies(), ["net472", "net48"]);
        assert_eq!(
            check.packages_config,
            [PackagesConfigPackage {
                id: "Newtonsoft.Json".into(),
                version: "13.0.3".into()
            }]
        );
        assert_eq!(check.packages_config_dir, dir.path().join("packages"));

        // A source-built SDK (Linux): the WPF project cannot be compiled, and says why.
        let linux = plan(&sln, &LINUX_SOURCE_BUILT).unwrap().unwrap();
        assert_eq!(
            linux.projects[4].skipped,
            Some(SkipReason::WindowsDesktopMissing)
        );
        // Windows: the same plan (the compile check is the fallback of Visual Studio's MSBuild).
        let windows = Host {
            windows: true,
            ..MAC
        };
        assert_eq!(plan(&sln, &windows).unwrap(), Some(check));
    }

    #[test]
    fn plans_the_builder_of_a_target() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let windows = Host {
            windows: true,
            ..MAC
        };
        let vs = PathBuf::from(r"C:\VS\MSBuild\Current\Bin\MSBuild.exe");
        let resolved = |host: &Host, setting, msbuild: Option<&PathBuf>| {
            plan_build(&sln, host, setting, msbuild.cloned())
                .unwrap()
                .map(|c| (c.builder, c.msbuild))
        };
        // Windows with Visual Studio: its MSBuild, unless the compile check is chosen.
        assert_eq!(
            resolved(&windows, NetfxSetting::Auto, Some(&vs)),
            Some((Builder::VisualStudio, Some(vs.clone())))
        );
        assert_eq!(
            resolved(&windows, NetfxSetting::CompileCheck, Some(&vs)),
            Some((Builder::CompileCheck, None))
        );
        // Without it: the compile check, or the missing MSBuild said when it was chosen.
        assert_eq!(
            resolved(&windows, NetfxSetting::Auto, None),
            Some((Builder::CompileCheck, None))
        );
        assert_eq!(
            resolved(&windows, NetfxSetting::VisualStudio, None),
            Some((Builder::VisualStudio, None))
        );
        assert_eq!(
            resolved(&MAC, NetfxSetting::Auto, None),
            Some((Builder::CompileCheck, None))
        );
        // The usual `dotnet build`: chosen, or nothing for .NET Framework.
        assert_eq!(resolved(&windows, NetfxSetting::Dotnet, Some(&vs)), None);
        let api = dir.path().join("src/Api/Api.csproj");
        assert_eq!(
            plan_build(&api, &windows, NetfxSetting::Auto, Some(vs)).unwrap(),
            None
        );
        // The UI reads the builder (kebab-case) and the path of MSBuild.
        let json = serde_json::to_value(
            plan_build(&sln, &windows, NetfxSetting::VisualStudio, None)
                .unwrap()
                .unwrap(),
        )
        .unwrap();
        assert_eq!(json["builder"], "visual-studio");
        assert!(json.get("msbuild").is_none());
    }

    #[test]
    fn generates_the_stand_ins_of_visual_studio_targets() {
        let cache = Path::new("/cache/netfx");
        let stubs = vstools(cache);
        assert_eq!(stubs.dir, Path::new("/cache/netfx/vstools/v17.0"));
        assert_eq!(stubs.vstools, stubs.dir);
        let names: Vec<&str> = stubs.files.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(names, VS_STUBS);
        assert!(names.contains(&"TextTemplating/Microsoft.TextTemplating.targets"));
        assert!(names.contains(&"WebApplications/Microsoft.WebApplication.targets"));
        for (name, text) in &stubs.files {
            let document = Document::parse(text).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(document.root_element().tag_name().name(), "Project");
            // Empty, but for the T4 note: no property, item or import.
            let elements: Vec<&str> = document
                .descendants()
                .filter(Node::is_element)
                .map(|n| n.tag_name().name())
                .collect();
            if name.starts_with("TextTemplating/") {
                assert_eq!(elements, ["Project", "Target", "Message"]);
                assert!(text.contains("Condition=\"'$(TransformOnBuild)' == 'true'\""));
                assert!(text.contains("$(MSBuildProjectFullPath) : info BAKU006: "));
            } else {
                assert_eq!(elements, ["Project"], "{name}");
            }
        }

        // Written with the check, passed as VSToolsPath with VisualStudioVersion.
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let spec = prepare(
            Path::new("dotnet"),
            &sln,
            BuildAction::Build,
            &options(&cache, MAC),
        )
        .unwrap()
        .unwrap();
        let vstools = vstools_dir(&cache);
        for name in VS_STUBS {
            assert!(vstools.join(name).is_file(), "{name}");
        }
        assert!(spec
            .args
            .contains(&format!("-p:VSToolsPath={}", slashes(&vstools))));
        assert!(spec
            .args
            .contains(&"-p:VisualStudioVersion=17.0".to_owned()));
    }

    #[test]
    fn does_not_apply_without_a_net_framework_project() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            "Api/Api.csproj",
            r#"<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>"#,
        );
        write(dir.path(), "Db/Db.sqlproj", "<Project />");
        write(
            dir.path(),
            "App.sln",
            "Microsoft Visual Studio Solution File, Format Version 12.00\nProject(\"{9A19103F-16F7-4668-BE54-9A1E7A4F7556}\") = \"Api\", \"Api\\Api.csproj\", \"{1}\"\nEndProject\nProject(\"{00D1A9C2-B5F0-4AF3-8072-F6C62B433612}\") = \"Db\", \"Db\\Db.sqlproj\", \"{2}\"\nEndProject\n",
        );
        assert_eq!(plan(&dir.path().join("App.sln"), &MAC).unwrap(), None);
        assert_eq!(
            plan(&dir.path().join("Api/Api.csproj"), &MAC).unwrap(),
            None
        );
        // Only a skipped .NET Framework project: nothing to check.
        write(dir.path(), "Tool/Tool.csproj", WPF);
        assert_eq!(
            plan(&dir.path().join("Tool/Tool.csproj"), &LINUX_SOURCE_BUILT).unwrap(),
            None
        );
    }

    #[test]
    fn a_project_alone_brings_its_references() {
        let dir = tempfile::tempdir().unwrap();
        solution(dir.path());
        let check = plan(&dir.path().join("src/Web/Web.csproj"), &MAC)
            .unwrap()
            .unwrap();
        let names: Vec<&str> = check.projects.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["Web", "Core"]);
        assert_eq!(
            check.projects[1].path,
            dir.path().join("src/Core/Core.csproj")
        );
        // The packages folder of the solution above it.
        assert_eq!(check.packages_config_dir, dir.path().join("packages"));
    }

    /// A Visual Studio 2008 solution (`Format Version 10.00`) of Windows Workflow Foundation 3
    /// projects: XOML and code-only workflows (v3.5 import), a host referencing
    /// `System.Workflow.Runtime`, a workflow project of Visual Studio 2010
    /// (`$(MSBuildToolsPath)\Workflow.Targets`) and one whose import has a condition.
    fn workflow_solution(root: &Path) -> PathBuf {
        let project = |guids: &str, items: &str, import: &str| {
            format!(
                r#"<Project ToolsVersion="3.5" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <ProjectTypeGuids>{guids}</ProjectTypeGuids>
    <TargetFrameworkVersion>v3.5</TargetFrameworkVersion>
  </PropertyGroup>
  <ItemGroup>{items}</ItemGroup>
  <Import Project="$(MSBuildBinPath)\Microsoft.CSharp.targets" />
  {import}
</Project>"#
            )
        };
        let wf = "{14822709-B5A1-4724-98CA-57A101D1B079};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}";
        let v35 = r#"<Import Project="$(MSBuildExtensionsPath)\Microsoft\Windows Workflow Foundation\v3.5\Workflow.Targets" />"#;
        write(
            root,
            "Flows/Flows.csproj",
            &project(
                wf,
                r#"<Compile Include="Order.cs" /><Compile Include="Order.designer.cs" /><EmbeddedResource Include="Order.rules" /><Compile Include="Ship.xoml.cs" /><Content Include="Ship.xoml" />"#,
                v35,
            ),
        );
        write(
            root,
            "Flows/Order.designer.cs",
            "partial class Order { void InitializeComponent() { this.CanModifyActivities = true; } }",
        );
        write(
            root,
            "Host/Host.csproj",
            &project(
                "",
                r#"<Reference Include="System.Workflow.Runtime" /><Compile Include="Program.cs" />"#,
                "",
            ),
        );
        write(
            root,
            "Wf2010/Wf2010.csproj",
            &project(
                wf,
                r#"<Content Include="Flow.xoml" />"#,
                r#"<Import Project="$(MSBuildToolsPath)\Workflow.Targets" />"#,
            ),
        );
        write(
            root,
            "Guarded/Guarded.csproj",
            &project(
                wf,
                "",
                r#"<Import Project="$(MSBuildToolsPath)\Workflow.Targets" Condition="Exists('$(MSBuildToolsPath)\Workflow.Targets')" />"#,
            ),
        );
        let mut sln = String::from("\u{feff}\r\nMicrosoft Visual Studio Solution File, Format Version 10.00\r\n# Visual Studio 2008\r\n");
        for (i, name) in ["Flows", "Host", "Wf2010", "Guarded"].iter().enumerate() {
            sln.push_str(&format!(
                "Project(\"{{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}}\") = \"{name}\", \"{name}\\{name}.csproj\", \"{{00000000-0000-0000-0000-00000000000{i}}}\"\r\nEndProject\r\n"
            ));
        }
        write(root, "Wf.sln", &sln);
        root.join("Wf.sln")
    }

    #[test]
    fn detects_workflow_projects_and_their_targets() {
        assert_eq!(
            sln_format_version(
                "\u{feff}\r\nMicrosoft Visual Studio Solution File, Format Version 10.00\r\n"
            ),
            Some(10)
        );
        assert_eq!(
            sln_format_version("Microsoft Visual Studio Solution File, Format Version 12.00\n"),
            Some(12)
        );
        assert_eq!(sln_format_version("<Solution />"), None);

        let dir = tempfile::tempdir().unwrap();
        let sln = workflow_solution(dir.path());
        let check = plan(&sln, &LINUX_SOURCE_BUILT).unwrap().unwrap();
        let found: Vec<(&str, Option<Wf3Project>, Option<SkipReason>)> = check
            .projects
            .iter()
            .map(|p| (p.name.as_str(), p.wf3.clone(), p.skipped))
            .collect();
        let counts = |xoml, code_only, rules| {
            Some(Wf3Project {
                xoml,
                code_only,
                rules,
            })
        };
        assert_eq!(
            found,
            [
                ("Flows", counts(1, 1, 1), None),
                ("Host", counts(0, 0, 0), None),
                ("Wf2010", counts(1, 0, 0), Some(SkipReason::WorkflowTargets)),
                ("Guarded", counts(0, 0, 0), None),
            ]
        );
        assert_eq!(check.reference_assemblies(), ["net35"]);
        assert_eq!(
            check.workflow,
            [(
                dir.path().join("Flows/Flows.csproj"),
                "Microsoft/Windows Workflow Foundation/v3.5/Workflow.Targets".to_owned()
            )]
        );
        assert!(check.solution.as_ref().unwrap().old_format);
        // Serialised for the UI (camelCase, absent for another project).
        let json = serde_json::to_value(&check).unwrap();
        assert_eq!(
            json["projects"][0]["wf3"],
            serde_json::json!({ "xoml": 1, "codeOnly": 1, "rules": 1 })
        );
        assert_eq!(json["projects"][2]["skipped"], "workflow-targets");
        let plain = plan(&solution(dir.path().join("plain").as_path()), &MAC)
            .unwrap()
            .unwrap();
        assert!(serde_json::to_value(&plain).unwrap()["projects"][0]
            .get("wf3")
            .is_none());
    }

    #[test]
    fn generates_the_stand_ins_of_workflow_targets() {
        let dir = tempfile::tempdir().unwrap();
        let root = slashes(dir.path());
        let sln = workflow_solution(dir.path());
        let cache = dir.path().join("cache");
        let check = plan(&sln, &LINUX_SOURCE_BUILT).unwrap().unwrap();
        let generated = generate(&check, &options(&cache, LINUX_SOURCE_BUILT));
        let out = slashes(&generated.dir);
        for stub in WORKFLOW_STUBS {
            let text = file(&generated, &format!("msbuild/{stub}"));
            let document = Document::parse(text).unwrap();
            let elements: Vec<&str> = document
                .descendants()
                .filter(Node::is_element)
                .map(|n| n.tag_name().name())
                .collect();
            assert_eq!(elements, ["Project"], "{stub}: empty");
        }
        // Workaround H: MSBuildExtensionsPath redirected for the v3.5 project only, after the
        // ImportAfter wildcards of the real folder; the XOML note for every project.
        let after = file(&generated, "netfx.after.targets");
        Document::parse(after).unwrap();
        assert!(after.contains(&format!(
            "<_BakuWorkflowProject Condition=\"'$(MSBuildProjectFullPath)' == '$([MSBuild]::NormalizePath(`{root}/Flows/Flows.csproj`))'\">true</_BakuWorkflowProject>"
        )));
        assert_eq!(after.matches("<_BakuWorkflowProject Condition").count(), 1);
        assert!(after.contains(&format!(
            "<MSBuildExtensionsPath>{out}/msbuild/</MSBuildExtensionsPath>"
        )));
        let import_after = after
            .find("Microsoft.Common.targets\\ImportAfter\\*")
            .unwrap();
        let redirect = after.find("<MSBuildExtensionsPath>").unwrap();
        assert!(import_after < redirect);
        assert!(after.contains(
            "Text=\"%(_BakuXoml.FullPath) : info BAKU007: XOML workflows not compiled: they need the WF compiler of .NET Framework.\""
        ));
        // A solution of Visual Studio 2008: its projects built directly (not the skipped one),
        // with the properties of a solution build.
        let entry = file(&generated, "check.proj");
        assert!(!names(&generated).contains(&"check.slnf"));
        for project in ["Flows", "Host", "Guarded"] {
            assert!(entry.contains(&format!(
                "<BakuProject Include=\"{root}/{project}/{project}.csproj\" />"
            )));
        }
        assert!(!entry.contains(&format!("<BakuProject Include=\"{root}/Wf2010")));
        assert!(!entry.contains("Wf.sln\" />"));
        assert!(entry.contains(&format!(
            "<BakuProperties>Configuration=Release;SolutionDir={root}/;SolutionPath={root}/Wf.sln;SolutionName=Wf;SolutionFileName=Wf.sln;SolutionExt=.sln</BakuProperties>"
        )), "{entry}");
        assert!(entry.contains(&format!(
            "{root}/Wf2010/Wf2010.csproj : warning BAKU008: Skipped: Windows Workflow Foundation project"
        )));

        // No workflow project: no stand-in, no workaround H.
        let plain = solution(&dir.path().join("plain"));
        let check = plan(&plain, &MAC).unwrap().unwrap();
        let generated = generate(&check, &options(&cache, MAC));
        assert!(!names(&generated).iter().any(|n| n.starts_with("msbuild/")));
        assert!(!file(&generated, "netfx.after.targets").contains("BAKU007"));
    }

    fn names(generated: &GeneratedFiles) -> Vec<&str> {
        generated.files.iter().map(|(n, _)| n.as_str()).collect()
    }

    fn options(cache: &Path, host: Host) -> CheckOptions<'_> {
        CheckOptions {
            cache,
            configuration: Some("Release|Any CPU"),
            host,
            env: ChainedEnvironment::default(),
        }
    }

    #[test]
    fn generates_the_injected_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = slashes(dir.path());
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let check = plan(&sln, &MAC).unwrap().unwrap();
        let generated = generate(&check, &options(&cache, MAC));
        assert_eq!(generated.dir, target_dir(&cache, &sln));
        assert!(generated
            .dir
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("Shop-"));
        let names: Vec<&str> = generated.files.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(
            names,
            [
                "netfx.props",
                "netfx.before.targets",
                "netfx.after.targets",
                "refs/BakuReferenceAssemblies.csproj",
                "check.slnf",
                "check.proj"
            ]
        );
        // Every file is well-formed XML (the filter is JSON), every marker replaced.
        for (name, text) in &generated.files {
            assert!(!text.contains("baku:"), "{name}: marker left");
            if name.ends_with(".slnf") {
                serde_json::from_str::<serde_json::Value>(text).unwrap();
            } else {
                Document::parse(text).unwrap_or_else(|e| panic!("{name}: {e}"));
            }
        }

        // netfx.props: the solution's own Directory.Build.props found as MSBuild does, then
        // obj/ redirected.
        let props = file(&generated, "netfx.props");
        assert!(props.contains(
            "GetPathOfFileAbove('$(_BakuDirectoryBuildPropsFile)', '$(MSBuildProjectDirectory)')"
        ));
        let import = props
            .find("<Import Project=\"$(_BakuDirectoryBuildProps)\"")
            .unwrap();
        assert!(
            import < props.find("<BaseIntermediateOutputPath>").unwrap(),
            "Baku's values win"
        );
        assert!(props.contains("<AutomaticallyUseReferenceAssemblyPackages>false"));

        // before.targets: the default location and the value of Directory.Build.props
        // chained, for every project, before bin/ is redirected.
        let before = file(&generated, "netfx.before.targets");
        assert!(before.contains("Custom.Before.Microsoft.Common.targets"));
        let value = format!("{root}/build/before.targets");
        assert!(
            before.contains(&format!(
                "<Import Project=\"{value}\" Condition=\"Exists('{value}')\" />"
            )),
            "{before}"
        );
        assert!(before.find(&value).unwrap() < before.find("<OutputPath>").unwrap());

        // after.targets: the project's own value, only for it; reference assemblies; B, C, E.
        let after = file(&generated, "netfx.after.targets");
        let core = format!("{root}/src/Core/");
        assert!(
            after.contains(&format!(
                "<Import Project=\"{core}core.after.targets\" Condition=\"Exists('{core}core.after.targets') and '$(MSBuildProjectFullPath)' == '{core}Core.csproj'\" />"
            )),
            "{after}"
        );
        let packages = slashes(&packages_dir(&cache));
        for framework in ["net472", "net48"] {
            assert!(after.contains(&format!(
                "{packages}/microsoft.netframework.referenceassemblies.{framework}/1.0.3/build/Microsoft.NETFramework.ReferenceAssemblies.{framework}.targets"
            )));
        }
        assert!(after.contains("<UsingTask TaskName=\"BakuPackageAssets\""));
        assert!(after.contains("BakuGenerateSatelliteAssemblies"));
        assert!(
            after.contains("Microsoft.WinFX.targets"),
            "E with Windows desktop"
        );
        assert!(
            !after.contains("BakuFixCase"),
            "D only on a case-sensitive system"
        );
        assert!(!after.contains("ResolvePackageAssets"), "no SDK internals");

        // The helper downloads the reference assemblies and the packages.config packages.
        let refs = file(&generated, "refs/BakuReferenceAssemblies.csproj");
        assert!(refs.contains("<PackageDownload Include=\"Microsoft.NETFramework.ReferenceAssemblies.net472\" Version=\"[1.0.3]\" />"));
        assert!(
            refs.contains("<PackageDownload Include=\"Newtonsoft.Json\" Version=\"[13.0.3]\" />")
        );
        assert!(refs.contains(&format!(
            "<RestorePackagesPath>{packages}/</RestorePackagesPath>"
        )));
        assert!(refs.contains(&format!(
            "<RestoreRootConfigDirectory>{root}</RestoreRootConfigDirectory>"
        )));

        // The filter keeps the solution's configurations, without the skipped projects.
        let filter: serde_json::Value =
            serde_json::from_str(file(&generated, "check.slnf")).unwrap();
        assert_eq!(filter["solution"]["path"], slashes(&sln));
        assert_eq!(
            filter["solution"]["projects"],
            serde_json::json!([
                "src/Web/Web.csproj",
                "src/Core/Core.csproj",
                "src/Modern/Modern.csproj",
                "src/Api/Api.csproj",
                "src/Tool/Tool.csproj",
                "db/Modern.Db.sqlproj"
            ])
        );
        let entry = file(&generated, "check.proj");
        assert!(entry
            .contains("<BakuProperties>Configuration=Release;Platform=Any CPU</BakuProperties>"));
        assert!(entry.contains(&format!(
            "<BakuProject Include=\"{}/check.slnf\" />",
            slashes(&generated.dir)
        )));
        assert!(entry.contains(&format!("{root}/db/Db.sqlproj : info BAKU001: Skipped")));
        assert!(entry.contains("Native.vcxproj : info BAKU002"));
        assert!(entry.contains(&format!(
            "Destination=\"{root}/packages/Newtonsoft.Json.13.0.3/\" Condition=\"!Exists('{root}/packages/Newtonsoft.Json.13.0.3')\""
        )));
        assert!(entry.contains("Properties=\"EnableWindowsTargeting=false\""));
    }

    #[test]
    fn chains_the_environment_and_adapts_to_the_host() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let check = plan(&sln, &LINUX_SOURCE_BUILT).unwrap().unwrap();
        let mut options = options(&cache, LINUX_SOURCE_BUILT);
        options.env = ChainedEnvironment {
            directory_build_props: Some("/ci/Directory.Build.props".into()),
            before: Some("/ci/before.targets".into()),
            after: Some("/ci/it's.targets".into()),
        };
        let generated = generate(&check, &options);
        let props = file(&generated, "netfx.props");
        assert!(props.contains(
            "<_BakuDirectoryBuildProps>/ci/Directory.Build.props</_BakuDirectoryBuildProps>"
        ));
        assert!(file(&generated, "netfx.before.targets").contains(
            "<Import Project=\"/ci/before.targets\" Condition=\"Exists('/ci/before.targets')\" />"
        ));
        let after = file(&generated, "netfx.after.targets");
        assert!(
            !after.contains("it&apos;s"),
            "a value with a quote cannot be chained"
        );
        assert!(after.contains("BakuFixCase"), "D on Linux");
        assert!(
            !after.contains("Microsoft.WinFX.targets"),
            "no E without Windows desktop"
        );
        let entry = file(&generated, "check.proj");
        assert!(entry.contains("Tool.csproj : warning BAKU003"));

        // Nothing skipped: the solution itself; a project alone: its own platform.
        write(dir.path(), "One/One.csproj", CORE);
        write(
            dir.path(),
            "One/One.sln",
            "Microsoft Visual Studio Solution File, Format Version 12.00\nProject(\"{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}\") = \"One\", \"One.csproj\", \"{1}\"\nEndProject\n",
        );
        let one = dir.path().join("One/One.sln");
        let generated = generate(&plan(&one, &MAC).unwrap().unwrap(), &options);
        assert!(!generated.files.iter().any(|(n, _)| n == "check.slnf"));
        assert!(file(&generated, "check.proj")
            .contains(&format!("<BakuProject Include=\"{}\" />", slashes(&one))));
        let project = dir.path().join("One/One.csproj");
        let generated = generate(&plan(&project, &MAC).unwrap().unwrap(), &options);
        assert!(file(&generated, "check.proj")
            .contains("<BakuProperties>Configuration=Release</BakuProperties>"));
        options.configuration = Some("Debug|x64");
        let generated = generate(&plan(&project, &MAC).unwrap().unwrap(), &options);
        assert!(file(&generated, "check.proj")
            .contains("<BakuProperties>Configuration=Debug;Platform=x64</BakuProperties>"));
    }

    #[test]
    fn escapes_paths_and_messages() {
        assert_eq!(
            literal("a;b%c$d@e'f*g?h&<"),
            "a%3Bb%25c%24d%40e%27f%2Ag%3Fh&amp;&lt;"
        );
        assert_eq!(xml("\"x\""), "&quot;x&quot;");
        let file = Path::new("/repo/build/Directory.Build.props");
        assert_eq!(
            rebase(
                "$(MSBuildThisFileDirectory)x.targets;$(MSBuildThisFile)",
                file
            ),
            "/repo/build/x.targets;Directory.Build.props"
        );
        assert_eq!(lexical(Path::new("/a/b/../c/./d")), PathBuf::from("/a/c/d"));
    }

    #[test]
    fn builds_the_command_line_and_writes_the_files() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let spec = prepare(
            Path::new("/usr/bin/dotnet"),
            &sln,
            BuildAction::Rebuild,
            &options(&cache, MAC),
        )
        .unwrap()
        .unwrap();
        let out = slashes(&target_dir(&cache, &sln));
        assert_eq!(spec.program, "/usr/bin/dotnet");
        assert_eq!(
            spec.args,
            [
                "msbuild".to_owned(),
                format!("{out}/check.proj"),
                "-restore".into(),
                "-t:Rebuild".into(),
                "-m".into(),
                "-nologo".into(),
                "-v:m".into(),
                "-clp:Summary".into(),
                "-p:GenerateFullPaths=true".into(),
                format!("-p:BakuOut={out}"),
                format!("-p:VSToolsPath={}", slashes(&vstools_dir(&cache))),
                "-p:VisualStudioVersion=17.0".into(),
                format!("-p:DirectoryBuildPropsPath={out}/netfx.props"),
                format!("-p:CustomBeforeMicrosoftCommonTargets={out}/netfx.before.targets"),
                format!("-p:CustomAfterMicrosoftCommonTargets={out}/netfx.after.targets"),
                "-p:EnableWindowsTargeting=true".into(),
                "-p:RestorePackagesConfig=true".into(),
            ]
        );
        // In the solution's folder (its global.json picks the SDK), read as `dotnet build`.
        assert_eq!(spec.cwd, dir.path().to_string_lossy());
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert_eq!(spec.env["DOTNET_CLI_UI_LANGUAGE"], "en");
        assert!(Path::new(&out).join("check.proj").is_file());
        assert!(Path::new(&out)
            .join("refs/BakuReferenceAssemblies.csproj")
            .is_file());
        // Nothing written next to the solution.
        assert!(!dir.path().join("src/Web/obj").exists());

        let clean = prepare(
            Path::new("dotnet"),
            &sln,
            BuildAction::Clean,
            &options(&cache, MAC),
        )
        .unwrap()
        .unwrap();
        assert_eq!(clean.args[2], "-t:Clean", "no restore for a clean");
        // Not a .NET Framework project: the usual build.
        let api = dir.path().join("src/Api/Api.csproj");
        assert!(prepare(
            Path::new("dotnet"),
            &api,
            BuildAction::Build,
            &options(&cache, MAC)
        )
        .unwrap()
        .is_none());
    }

    #[test]
    fn gives_the_language_server_the_reference_assemblies() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let check = plan(&sln, &MAC).unwrap().unwrap();
        let options = options(&cache, MAC);
        let dotnet = Path::new("/usr/bin/dotnet");
        let out = slashes(&target_dir(&cache, &sln));

        // The .NET SDK loads the projects: the compile check's targets and Visual Studio's
        // stand-ins, and the downloads first.
        let service = language_service(dotnet, &check, &options, false).unwrap();
        assert_eq!(
            service.env,
            [
                (
                    "CustomAfterMicrosoftCommonTargets".to_owned(),
                    format!("{out}/netfx.after.targets")
                ),
                ("VSToolsPath".to_owned(), slashes(&vstools_dir(&cache))),
            ]
        );
        assert!(vstools_dir(&cache)
            .join("WebApplications/Microsoft.WebApplication.targets")
            .is_file());
        let restore = service.restore.expect("reference assemblies to download");
        assert_eq!(
            restore.args,
            [
                "msbuild".to_owned(),
                format!("{out}/check.proj"),
                "-t:BakuPackagesConfig".into(),
                "-nologo".into(),
                "-v:m".into(),
                format!("-p:BakuOut={out}"),
            ]
        );
        assert_eq!(restore.cwd, dir.path().to_string_lossy());

        // Downloaded, and the packages.config packages in the solution's folder: nothing to
        // restore.
        let packages = packages_dir(&cache);
        for framework in check.reference_assemblies() {
            write(
                dir.path(),
                &slashes(&reference_targets(&packages, framework)),
                "<Project />",
            );
        }
        write(dir.path(), "packages/Newtonsoft.Json.13.0.3/x.nupkg", "");
        assert!(language_service(dotnet, &check, &options, false)
            .unwrap()
            .restore
            .is_none());

        // Visual Studio's MSBuild loads them: the reference assemblies only.
        let service = language_service(dotnet, &check, &options, true).unwrap();
        assert_eq!(
            service.env,
            [(
                "CustomAfterMicrosoftCommonTargets".to_owned(),
                format!("{out}/ls.after.targets")
            )]
        );
        let text =
            std::fs::read_to_string(target_dir(&cache, &sln).join("ls.after.targets")).unwrap();
        assert!(text.contains("Microsoft.NETFramework.ReferenceAssemblies.net48.targets"));
        assert!(!text.contains("BakuPackageAssets"));
    }

    #[test]
    fn diagnoses_what_the_machine_has() {
        let dir = tempfile::tempdir().unwrap();
        let sln = solution(dir.path());
        let cache = dir.path().join("cache");
        let check = plan(&sln, &MAC).unwrap().unwrap();
        let program_files = dir.path().join("Reference Assemblies");
        let diagnosis = diagnose(&check, &cache, Some(&program_files));
        assert!(diagnosis.projects >= 1);
        assert_eq!(diagnosis.packages, 1);
        assert_eq!(diagnosis.missing_packages, ["Newtonsoft.Json.13.0.3"]);
        let net48 = diagnosis
            .frameworks
            .iter()
            .find(|f| f.moniker == "net48")
            .unwrap();
        assert_eq!(
            (net48.developer_pack.as_deref(), net48.downloaded),
            (None, false)
        );
        assert!(diagnosis
            .skipped
            .iter()
            .any(|s| s.reason == SkipReason::Ssdt));

        // The Developer Pack of Windows, the download of Baku, the restored package.
        let pack = program_files.join("Microsoft/Framework/.NETFramework/v4.8");
        write(dir.path(), &slashes(&pack.join("mscorlib.dll")), "");
        let packages = packages_dir(&cache);
        write(
            dir.path(),
            &slashes(&reference_targets(&packages, "net48")),
            "",
        );
        write(dir.path(), "packages/Newtonsoft.Json.13.0.3/x.nupkg", "");
        let diagnosis = diagnose(&check, &cache, Some(&program_files));
        let net48 = diagnosis
            .frameworks
            .iter()
            .find(|f| f.moniker == "net48")
            .unwrap();
        // As paths: `join` keeps the separators it is given on Windows.
        assert_eq!(net48.developer_pack.as_deref().map(Path::new), Some(&*pack));
        assert!(net48.downloaded);
        assert!(diagnosis.missing_packages.is_empty());
        assert_eq!(
            developer_pack(&program_files, "net461"),
            None,
            "v4.6.1 is not installed"
        );

        // The restore: the downloads of the compile check's entry point, read as a build.
        let spec = restore_spec(Path::new("dotnet"), &check, &options(&cache, MAC)).unwrap();
        assert_eq!(spec.args[0], "msbuild");
        assert_eq!(spec.args[2], "-t:BakuPackagesConfig");
        assert_eq!(spec.profile.as_deref(), Some("dotnet-build"));
        assert_eq!(spec.cwd, dir.path().to_string_lossy());
    }
}
