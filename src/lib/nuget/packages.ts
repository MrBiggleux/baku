// NuGet package manager (issue #35): pure logic of the window, tested (packages.test.ts).
// Installed packages of a scope (the solution or one project) by id, updates, consolidation,
// versions, and the operations sent to the workspace host for several projects at once.
import type {
  NugetAction,
  NugetInstalled,
  NugetOperation,
  NugetPackageMetadata,
  NugetProject,
  NugetVersionState,
} from './types';

/* ── Versions (NuGet's SemVer 2.0: up to four numbers, case-insensitive labels) ─────────── */

const parse = (version: string) => {
  const clean = version.trim().split('+')[0];
  const dash = clean.indexOf('-');
  const core = dash < 0 ? clean : clean.slice(0, dash);
  const label = dash < 0 ? '' : clean.slice(dash + 1);
  return { numbers: core.split('.').map((n) => Number.parseInt(n, 10) || 0), label };
};

/** Negative when `a` is older than `b`, zero when equal (`1.0` = `1.0.0`), positive else. */
export function compareVersions(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.numbers.length, y.numbers.length, 3); i++) {
    const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
    if (d) return d;
  }
  if (!x.label || !y.label) return (x.label ? -1 : 0) - (y.label ? -1 : 0);
  const left = x.label.toLowerCase().split('.');
  const right = y.label.toLowerCase().split('.');
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i] === undefined) return -1;
    if (right[i] === undefined) return 1;
    const numeric = /^\d+$/.test(left[i]) && /^\d+$/.test(right[i]);
    const d = numeric
      ? Number(left[i]) - Number(right[i])
      : left[i] < right[i]
        ? -1
        : left[i] > right[i]
          ? 1
          : 0;
    if (d) return d;
  }
  return 0;
}

export const isPrerelease = (version: string) => parse(version).label !== '';

/** Version restored for a requested one: `1.2.3`, or the lower bound of a range `[1.2,2.0)`. */
export function requestedVersion(version: string | undefined): string | undefined {
  if (!version) return undefined;
  const range = /^\s*[[(]\s*([^,\])]*)/.exec(version);
  return range ? range[1].trim() || undefined : version.trim();
}

/** Latest version to offer: the latest stable one, or the latest at all with prereleases (or
 * when the package has only prereleases). */
export function latestOf(meta: NugetPackageMetadata | undefined, prerelease: boolean) {
  if (!meta) return undefined;
  return prerelease ? (meta.latest ?? meta.latestStable) : (meta.latestStable ?? meta.latest);
}

/**
 * Latest version every given framework can use (the feed answered `frameworks`): the oldest of
 * the per-framework latest versions, so that a multi-targeted project restores it everywhere.
 * `latestOf` when the feed did not answer for these frameworks (older host, no framework).
 */
export function latestCompatibleOf(
  meta: NugetPackageMetadata | undefined,
  prerelease: boolean,
  frameworks: readonly string[],
): string | undefined {
  if (!meta) return undefined;
  const known = frameworks
    .map((f) => meta.frameworks?.find((x) => x.targetFramework.toLowerCase() === f.toLowerCase()))
    .filter((x): x is NonNullable<typeof x> => !!x);
  if (!known.length || known.length < frameworks.length) return latestOf(meta, prerelease);
  const candidates = known.map((x) =>
    prerelease ? (x.latest ?? x.latestStable) : (x.latestStable ?? x.latest),
  );
  // One framework without any usable version: nothing to offer.
  if (candidates.some((v) => !v)) return undefined;
  return (candidates as string[]).sort(compareVersions)[0];
}

/** `major`, `minor` or `patch` (SemVer), from an installed version to a newer one. */
export type UpdateKind = 'major' | 'minor' | 'patch';
export function updateKind(from: string, to: string): UpdateKind {
  const a = parse(from).numbers;
  const b = parse(to).numbers;
  if ((a[0] ?? 0) !== (b[0] ?? 0)) return 'major';
  if ((a[1] ?? 0) !== (b[1] ?? 0)) return 'minor';
  return 'patch';
}

/** Versions of the picker: newest first, prereleases only when asked (the current one kept). */
export function pickableVersions(
  meta: NugetPackageMetadata | undefined,
  prerelease: boolean,
  keep?: string,
): string[] {
  return (meta?.versions ?? []).filter((v) => prerelease || !isPrerelease(v) || v === keep);
}

/* ── Installed packages of a scope ──────────────────────────────────────────────────── */

/** One project's use of a package. */
export interface PackageUse extends NugetInstalled {
  project: string;
}

/** A package installed in the scope: every project that uses it. */
export interface InstalledRow {
  id: string;
  uses: PackageUse[];
  /** Distinct requested versions, oldest first. */
  versions: string[];
  /** Added by the SDK in every project: shown, not editable. */
  implicit: boolean;
}

/** Packages of the projects in scope (`null`: every project, the solution), by id. */
export function installedRows(
  projects: readonly NugetProject[],
  scope: string | null,
): InstalledRow[] {
  const rows = new Map<string, InstalledRow>();
  for (const project of projects) {
    if (scope && project.path !== scope) continue;
    for (const p of project.packages) {
      const key = p.id.toLowerCase();
      let row = rows.get(key);
      if (!row) rows.set(key, (row = { id: p.id, uses: [], versions: [], implicit: true }));
      row.uses.push({ ...p, project: project.path });
      row.implicit &&= !!p.implicit;
      const version = requestedVersion(p.version);
      if (version && !row.versions.some((v) => compareVersions(v, version) === 0))
        row.versions.push(version);
    }
  }
  return [...rows.values()]
    .map((row) => ({ ...row, versions: row.versions.sort(compareVersions) }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { sensitivity: 'base' }));
}

/** What the badges, the Updates tab, the filters and the export need about a row. */
export interface RowStatus {
  /** Latest version the projects of the row can use (their frameworks), else the latest. */
  latest?: string;
  /** Latest version at all, when the projects' frameworks cannot use it. */
  latestIncompatible?: string;
  /** A use is older than `latest`. */
  outdated: boolean;
  /** Widest kind of the updates (`major` over `minor` over `patch`), when outdated. */
  updateKind?: UpdateKind;
  /** Highest severity of the installed versions' known vulnerabilities, -1 for none. */
  severity: number;
  deprecated: boolean;
  /** An installed version is a prerelease. */
  prerelease: boolean;
  /** The feed answered (versions known). */
  known: boolean;
}

/** State of an installed version (deprecation, vulnerabilities), when the feed told it. */
export function stateOf(meta: NugetPackageMetadata | undefined, version: string | undefined) {
  if (!meta || !version) return undefined;
  return meta.states.find((s) => compareVersions(requestedVersion(s.version) ?? '', version) === 0);
}

const worst = (states: (NugetVersionState | undefined)[]) =>
  Math.max(-1, ...states.flatMap((s) => s?.vulnerabilities.map((v) => v.severity) ?? []));

/** Frameworks of the projects using a row (the latest version must fit them all). */
export function rowFrameworks(row: InstalledRow, projects: readonly NugetProject[]): string[] {
  const paths = new Set(row.uses.map((u) => u.project));
  return [...new Set(projects.filter((p) => paths.has(p.path)).flatMap((p) => p.targetFrameworks))];
}

export function rowStatus(
  row: InstalledRow,
  meta: NugetPackageMetadata | undefined,
  prerelease: boolean,
  frameworks: readonly string[] = [],
): RowStatus {
  // A prerelease installed: its newer prereleases count as updates too.
  const anyPrerelease = row.versions.some(isPrerelease);
  const withPrerelease = prerelease || anyPrerelease;
  const latest = latestCompatibleOf(meta, withPrerelease, frameworks);
  const overall = latestOf(meta, withPrerelease);
  const states = row.versions.map((v) => stateOf(meta, v));
  const older = latest ? row.versions.filter((v) => compareVersions(v, latest) < 0) : [];
  const outdated = !row.implicit && older.length > 0;
  const kinds = outdated ? older.map((v) => updateKind(v, latest!)) : [];
  return {
    latest,
    latestIncompatible:
      overall && (!latest || compareVersions(overall, latest) > 0) ? overall : undefined,
    outdated,
    updateKind: kinds.includes('major')
      ? 'major'
      : kinds.includes('minor')
        ? 'minor'
        : kinds.length
          ? 'patch'
          : undefined,
    severity: worst(states),
    deprecated: states.some((s) => !!s?.deprecation),
    prerelease: anyPrerelease,
    known: !!meta && !meta.error,
  };
}

/* ── Filters of the installed lists ───────────────────────────────────────────────── */

/** Filters of the Installed, Updates and Consolidate tabs (all off: every row). */
export interface RowFilters {
  outdated: boolean;
  /** Kinds kept among the outdated rows (empty: every kind). */
  updateKinds: UpdateKind[];
  vulnerable: boolean;
  /** Severities kept among the vulnerable rows (empty: every severity). */
  severities: number[];
  deprecated: boolean;
  prerelease: boolean;
  /** The latest version exists but the projects' frameworks cannot use it. */
  latestIncompatible: boolean;
}

export const NO_FILTERS: RowFilters = {
  outdated: false,
  updateKinds: [],
  vulnerable: false,
  severities: [],
  deprecated: false,
  prerelease: false,
  latestIncompatible: false,
};

export const activeFilters = (f: RowFilters) =>
  [f.outdated, f.vulnerable, f.deprecated, f.prerelease, f.latestIncompatible].filter(Boolean)
    .length;

/** Whether a row's status passes the filters (every active filter must match). */
export function matchesFilters(status: RowStatus, f: RowFilters): boolean {
  if (f.outdated) {
    if (!status.outdated) return false;
    if (f.updateKinds.length && (!status.updateKind || !f.updateKinds.includes(status.updateKind)))
      return false;
  }
  if (f.vulnerable) {
    if (status.severity < 0) return false;
    if (f.severities.length && !f.severities.includes(status.severity)) return false;
  }
  if (f.deprecated && !status.deprecated) return false;
  if (f.prerelease && !status.prerelease) return false;
  if (f.latestIncompatible && !status.latestIncompatible) return false;
  return true;
}

/** Rows with an update their projects can use. */
export const updatable = (
  rows: readonly InstalledRow[],
  metadata: Readonly<Record<string, NugetPackageMetadata>>,
  prerelease: boolean,
  projects: readonly NugetProject[] = [],
) =>
  rows.filter(
    (row) =>
      rowStatus(row, metadata[row.id.toLowerCase()], prerelease, rowFrameworks(row, projects))
        .outdated,
  );

/** Rows installed with different versions across the projects (Consolidate tab). */
export const toConsolidate = (rows: readonly InstalledRow[]) =>
  rows.filter((row) => !row.implicit && row.versions.length > 1);

/** One metadata request per package id, with its installed versions (deprecation, vulnerabilities). */
export function metadataRequests(projects: readonly NugetProject[]) {
  return installedRows(projects, null)
    .filter((row) => !row.implicit)
    .map((row) => ({ id: row.id, versions: row.versions }));
}

/** Frameworks of every project (the latest usable version is asked for each of them). */
export const projectFrameworks = (projects: readonly NugetProject[]) => [
  ...new Set(projects.flatMap((p) => p.targetFrameworks)),
];

/* ── Operations ─────────────────────────────────────────────────────────────────────── */

/**
 * Operations of an action on the chosen projects: install where the package is missing,
 * update where it has another version, uninstall where it is installed (never an SDK package).
 */
export function operationsFor(
  action: NugetAction,
  id: string,
  version: string | undefined,
  projects: readonly NugetProject[],
  chosen: readonly string[],
): NugetOperation[] {
  const operations: NugetOperation[] = [];
  for (const project of projects) {
    if (!chosen.includes(project.path)) continue;
    const installed = project.packages.find((p) => p.id.toLowerCase() === id.toLowerCase());
    if (installed?.implicit) continue;
    if (action === 'uninstall') {
      if (installed) operations.push({ project: project.path, action, id: installed.id });
      continue;
    }
    if (!version) continue;
    const current = requestedVersion(installed?.version);
    if (installed && current && compareVersions(current, version) === 0) continue;
    operations.push({
      project: project.path,
      action: installed ? 'update' : 'install',
      id,
      version,
    });
  }
  return operations;
}

/** Update of every outdated row ("update all"), each to its latest version. */
export function updateAll(
  rows: readonly InstalledRow[],
  metadata: Readonly<Record<string, NugetPackageMetadata>>,
  prerelease: boolean,
  projects: readonly NugetProject[],
): NugetOperation[] {
  return updatable(rows, metadata, prerelease, projects).flatMap((row) => {
    const latest = rowStatus(
      row,
      metadata[row.id.toLowerCase()],
      prerelease,
      rowFrameworks(row, projects),
    ).latest!;
    return operationsFor('update', row.id, latest, projects, [
      ...new Set(row.uses.map((u) => u.project)),
    ]);
  });
}

/** Severity name of a vulnerability (`NugetVulnerability.severity`). */
export const SEVERITIES = ['low', 'moderate', 'high', 'critical'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const severityName = (severity: number): Severity =>
  SEVERITIES[Math.min(Math.max(severity, 0), 3)];

/** Project paths (absolute) of a workspace's evaluable projects. */
export function absoluteProject(root: string, relative: string) {
  return `${root.replace(/[\\/]+$/, '')}/${relative}`;
}

/** Relative to the root, `/` separators (the explorer's project paths). */
export function relativeProject(root: string, absolute: string) {
  const base = root.replace(/[\\/]+$/, '').replace(/\\/g, '/');
  const path = absolute.replace(/\\/g, '/');
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}
