// NuGet package manager (issue #35): messages of the `nuget/*` methods of the workspace host,
// passed through by the engine (`src-tauri/src/nuget.rs`). Mirror of
// `dotnet/Baku.WorkspaceHost.NuGet/Model.cs`: keep both aligned.
import type { CheckedProject, FrameworkCheckParams } from '../retarget/types';

/** A source of `nuget.config`; credentials stay in the host (only whether some exist). */
export interface NugetSource {
  name: string;
  url: string;
  enabled: boolean;
  local: boolean;
  hasCredentials: boolean;
}

export interface NugetSources {
  sources: NugetSource[];
  /** Every `nuget.config` read, nearest first. */
  configFiles: string[];
  globalPackagesFolder: string;
  /** `packages/` folder of the `packages.config` projects. */
  repositoryPath: string;
}

/** A package of a search: latest version matching the prerelease choice. */
export interface NugetSearchPackage {
  id: string;
  version: string;
  description?: string;
  authors?: string;
  downloads?: number;
  iconUrl?: string;
  /** Prefix reserved on nuget.org (the verified badge). */
  verified: boolean;
  source: string;
}

export interface NugetSearchResult {
  packages: NugetSearchPackage[];
  hasMore: boolean;
  /** Sources that failed (the others answered). */
  errors: { source: string; message: string }[];
}

/** 0 low, 1 moderate, 2 high, 3 critical (GitHub advisories, as NuGet). */
export interface NugetVulnerability {
  severity: number;
  advisoryUrl?: string;
}

export interface NugetDeprecation {
  /** `Legacy`, `CriticalBugs`, `Other`. */
  reasons: string[];
  message?: string;
  alternateId?: string;
  alternateRange?: string;
}

export interface NugetVersionState {
  version: string;
  deprecation?: NugetDeprecation;
  vulnerabilities: NugetVulnerability[];
}

/** Latest versions a project framework can use (their dependency groups fit it; a package
 * without group fits every framework). Both absent when no version fits. */
export interface NugetFrameworkLatest {
  targetFramework: string;
  latestStable?: string;
  latest?: string;
}

/** Versions of a package (listed, newest first), the state of the asked versions and, per
 * asked framework, the latest versions it can use. */
export interface NugetPackageMetadata {
  id: string;
  versions: string[];
  latestStable?: string;
  latest?: string;
  source?: string;
  states: NugetVersionState[];
  /** `not-found`, or why the sources failed. */
  error?: string;
  /** Only when the request gave `targetFrameworks`. */
  frameworks?: NugetFrameworkLatest[];
}

export interface NugetCompatibility {
  targetFramework: string;
  /** `undefined`: the package declares no framework. */
  compatible?: boolean;
  nearest?: string;
}

export interface NugetDetails {
  id: string;
  version: string;
  title?: string;
  description?: string;
  authors?: string;
  owners?: string;
  /** SPDX expression (`MIT`), when the package has one. */
  license?: string;
  licenseUrl?: string;
  projectUrl?: string;
  packageUrl?: string;
  requireLicenseAcceptance: boolean;
  /** `2026-08-11`. */
  published?: string;
  downloads?: number;
  tags?: string;
  dependencyGroups: { targetFramework: string; dependencies: { id: string; range?: string }[] }[];
  deprecation?: NugetDeprecation;
  vulnerabilities: NugetVulnerability[];
  compatibility: NugetCompatibility[];
  source: string;
}

/** `packageReference`, `central` (Directory.Packages.props) or `packagesConfig`. */
export type NugetProjectStyle = 'packageReference' | 'central' | 'packagesConfig';

export interface NugetInstalled {
  id: string;
  /** Requested version (or range). */
  version?: string;
  /** A `VersionOverride` of central package management. */
  override?: boolean;
  /** From `Directory.Packages.props`. */
  central?: boolean;
  /** Added by the SDK: not editable. */
  implicit?: boolean;
  /** File where the version is written (absolute). */
  file?: string;
  /** Only for these frameworks (conditioned reference). */
  frameworks?: string[];
  /** npm: the range written in package.json (`^18.2.0`); `version` is the installed one. */
  range?: string;
  /** npm: `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`. */
  kind?: string;
}

export interface NugetProject {
  /** As requested (absolute). */
  path: string;
  /** Shown instead of the file's name (npm: the package.json's `name`). */
  name?: string;
  style: NugetProjectStyle;
  targetFrameworks: string[];
  packages: NugetInstalled[];
  centralFile?: string;
  error?: string;
}

export type NugetAction = 'install' | 'update' | 'uninstall';

export interface NugetOperation {
  /** Absolute path of the project file. */
  project: string;
  action: NugetAction;
  id: string;
  version?: string;
  /** npm: where an installed package goes (`devDependencies`…). */
  kind?: string;
}

export type NugetNoteCode =
  | 'defined-in-import'
  | 'not-installed'
  | 'central-shared'
  | 'content-skipped'
  | 'dependency-added'
  | 'already-installed'
  | 'implicit';

export interface NugetNote {
  project: string;
  id: string;
  code: NugetNoteCode;
  detail?: string;
}

export interface NugetEditResult {
  written: string[];
  /** `PackageReference` projects to restore (absolute paths). */
  restore: string[];
  notes: NugetNote[];
}

/** Parameters of the feed methods: `root` is the workspace root (its nuget.config hierarchy). */
interface Feed {
  root: string;
  /** Source names; every enabled source when absent. */
  sources?: string[];
}

/** Parameters and results of each method (`Backend.nugetCall`). */
export interface NugetMethods {
  'nuget/sources': { params: { root: string }; result: NugetSources };
  'nuget/search': {
    params: Feed & { query: string; prerelease: boolean; skip?: number; take?: number };
    result: NugetSearchResult;
  };
  'nuget/metadata': {
    params: Feed & {
      packages: { id: string; versions?: string[] }[];
      /** Frameworks of the projects: the latest version each can use is answered. */
      targetFrameworks?: string[];
    };
    result: { packages: NugetPackageMetadata[] };
  };
  'nuget/details': {
    params: Feed & { id: string; version: string; targetFrameworks?: string[] };
    result: NugetDetails;
  };
  'nuget/projects': {
    params: { projects: string[]; solutionPath?: string };
    result: { projects: NugetProject[] };
  };
  'nuget/edit': {
    params: { operations: NugetOperation[]; solutionPath?: string; sources?: string[] };
    result: NugetEditResult;
  };
  'nuget/clearCache': { params: Record<string, never>; result: unknown };
  /** Retargeting (issue #36): the packages against the new frameworks of projects. */
  'nuget/frameworkCheck': {
    params: FrameworkCheckParams;
    result: { projects: CheckedProject[] };
  };
}

export type NugetMethod = keyof NugetMethods;

/** Restore after an edit: `dotnet restore`, or the host's restore of `packages.config`. */
export type NugetRestoreKind = 'dotnet' | 'packages-config';
