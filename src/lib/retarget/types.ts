// Retargeting of a solution (issue #36): messages of the workspace host's `project/frameworks`
// and `project/retarget` (dotnet/Baku.WorkspaceHost/Retarget.cs) and of the NuGet plugin's
// `nuget/frameworkCheck` (dotnet/Baku.WorkspaceHost.NuGet/Retarget.cs). Keep them aligned.

/** The element that holds a project's frameworks. */
export interface FrameworkDefinition {
  /** `TargetFramework(s)`, `TargetFrameworkVersion`, or the property a `$(Name)` points to. */
  property: string;
  /** Absolute path: the project, `Directory.Build.props`… */
  file: string;
  line?: number;
  raw: string;
  condition?: string;
}

/** Why a project's frameworks cannot be written by Baku. */
export type FrameworkProblem =
  'expression' | 'conditioned' | 'not-defined' | 'sdk' | 'global' | 'not-netfx';

export interface ProjectFrameworks {
  /** As requested: relative to the workspace root. */
  path: string;
  sdkStyle: boolean;
  /** `TargetFramework`, `TargetFrameworks` or `TargetFrameworkVersion` (classic project). */
  property: string;
  /** Short names: `net8.0`, `net472`. */
  frameworks: string[];
  definition?: FrameworkDefinition;
  problem?: FrameworkProblem;
  /** Absolute path of the project's `packages.config`. */
  packagesConfig?: string;
  langVersion?: string;
  /** Set by the project or an imported file (not the SDK's default). */
  langVersionExplicit: boolean;
  nullable?: string;
  error?: string;
  /** Windows Workflow Foundation 3 project (ADR 0020): type GUID, `System.Workflow.*` reference, `.xoml` or `.rules`. */
  workflow?: boolean;
}

export interface GlobalJson {
  path: string;
  version?: string;
  rollForward?: string;
}

export interface FrameworksFacts {
  projects: ProjectFrameworks[];
  globalJson?: GlobalJson;
  durationMs: number;
}

/**
 * A package against the new frameworks: `fallback` = .NET Framework assets only, restored
 * through `AssetTargetFallback` (warning NU1701); `condition` = referenced only for frameworks
 * that go; `unknown` = not restored and the feed declares nothing (or failed: `error`).
 */
export type PackageStatus = 'compatible' | 'fallback' | 'incompatible' | 'unknown' | 'condition';

export interface CheckedPackage {
  id: string;
  version?: string;
  status: PackageStatus;
  /** The new frameworks without assets (the conditions of a `condition` package). */
  frameworks?: string[];
  nearest?: string;
  /** Newest version with assets for every new framework, when this one has not. */
  update?: string;
  /** Version of a platform package (Microsoft.Extensions.*, EF Core…) for the new .NET. */
  aligned?: string;
  /** `packages.config`: its assets change (Visual Studio's `requireReinstallation`). */
  reinstall: boolean;
  central: boolean;
  file?: string;
  error?: string;
}

export interface CheckedProject {
  path: string;
  /** `packageReference`, `central` or `packagesConfig`. */
  style: string;
  packages: CheckedPackage[];
  error?: string;
}

export interface FrameworkCheckParams {
  root: string;
  solutionPath?: string;
  projects: { path: string; frameworks: string[]; previous?: string[] }[];
}

/** One operation: new frameworks, package updates, the SDK of `global.json`. */
export interface RetargetRequest {
  changes: { path: string; frameworks: string[] }[];
  packageUpdates?: { project: string; id: string; version: string }[];
  globalJsonVersion?: string;
}

export interface RetargetResult {
  /** Absolute paths. */
  written: string[];
  /** Projects to restore, as requested. */
  restore: string[];
  /** `packages.config` packages marked `requireReinstallation`. */
  reinstall: { project: string; id: string }[];
}
