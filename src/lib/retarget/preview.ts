// Retargeting of a solution (issue #36): what the dialog shows and sends, from the facts the
// workspace host reports (where each framework is defined) and the packages checked against
// the new frameworks. Pure functions, tested (preview.test.ts); the host only reads and writes.
import type {
  CheckedProject,
  FrameworkDefinition,
  FrameworkProblem,
  FrameworksFacts,
  GlobalJson,
  PackageStatus,
  RetargetRequest,
} from './types';

/**
 * How the target applies to a project: `upgrade` replaces the frameworks of the target's family
 * (net8.0 → net10.0, keeping netstandard2.0 and a platform suffix), `replace` leaves only the
 * target, `add` adds it (multi-targeting).
 */
export type RetargetMode = 'upgrade' | 'replace' | 'add';

export type FrameworkFamily = 'net' | 'netstandard' | 'netfx' | 'other';

export interface ParsedFramework {
  family: FrameworkFamily;
  /** Numeric version, comparable within a family (net8.0 → 8.0, net472 → 4.72). */
  version: number;
  /** `-windows`, `-android34.0`… */
  platform: string;
}

/** `net8.0-windows`, `netcoreapp3.1`, `netstandard2.0`, `net472`. */
export function parseFramework(framework: string): ParsedFramework {
  const name = framework.trim().toLowerCase();
  const net = /^net(\d+)\.(\d+)(-.+)?$/.exec(name);
  if (net)
    return {
      family: 'net',
      version: Number(net[1]) + Number(net[2]) / 10,
      platform: net[3] ?? '',
    };
  const core = /^netcoreapp(\d+)\.(\d+)$/.exec(name);
  if (core) return { family: 'net', version: Number(core[1]) + Number(core[2]) / 10, platform: '' };
  const standard = /^netstandard(\d+)\.(\d+)$/.exec(name);
  if (standard)
    return {
      family: 'netstandard',
      version: Number(standard[1]) + Number(standard[2]) / 10,
      platform: '',
    };
  const fx = /^net([1-4])(\d)(\d)?$/.exec(name);
  if (fx)
    return {
      family: 'netfx',
      version: Number(fx[1]) + Number(fx[2]) / 10 + Number(fx[3] ?? 0) / 100,
      platform: '',
    };
  return { family: 'other', version: 0, platform: '' };
}

/** Frameworks offered whatever the installed SDKs, newest first in each family. */
export const KNOWN_FRAMEWORKS = [
  'net10.0',
  'net9.0',
  'net8.0',
  'net7.0',
  'net6.0',
  'netstandard2.1',
  'netstandard2.0',
  'net481',
  'net48',
  'net472',
  'net471',
  'net47',
  'net462',
  'net461',
] as const;

const FAMILY_ORDER: FrameworkFamily[] = ['net', 'netstandard', 'netfx', 'other'];

/** Major version of an SDK version (`10.0.100-rc.2` → 10). */
const sdkMajor = (version: string) => Number(/^(\d+)/.exec(version)?.[1] ?? 0);

/** Newest SDK of a list (`dotnet --list-sdks`), by version. */
export function newestSdk(sdks: string[]): string | undefined {
  return [...sdks].sort((a, b) => compareSdk(b, a))[0];
}

function compareSdk(a: string, b: string): number {
  const parts = (v: string) => v.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export interface TargetChoice {
  framework: string;
  family: FrameworkFamily;
  /** An installed SDK builds it (`.NET` only): its version. */
  sdk?: string;
  /** No installed SDK builds it. */
  missingSdk: boolean;
}

/** The list of targets: the known frameworks and those of the installed SDKs (net11.0 of a preview). */
export function targetChoices(sdks: string[], current: string[] = []): TargetChoice[] {
  const names = new Set<string>(KNOWN_FRAMEWORKS);
  for (const sdk of sdks) if (sdkMajor(sdk) >= 5) names.add(`net${sdkMajor(sdk)}.0`);
  // A framework the solution already uses stays reachable (net5.0, net8.0-windows…).
  for (const framework of current)
    if (parseFramework(framework).family !== 'other') names.add(framework);
  return [...names]
    .map((framework) => {
      const parsed = parseFramework(framework);
      const required = requiredSdk(framework);
      const sdk =
        required === null
          ? undefined
          : newestSdk(sdks.filter((s) => sdkMajor(s) >= required && sdkMajor(s) > 0));
      return {
        framework,
        family: parsed.family,
        sdk,
        missingSdk: required !== null && !sdk,
        order: parsed,
      };
    })
    .sort(
      (a, b) =>
        FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family) ||
        b.order.version - a.order.version ||
        a.order.platform.localeCompare(b.order.platform),
    )
    .map(({ framework, family, sdk, missingSdk }) => ({ framework, family, sdk, missingSdk }));
}

/** SDK major version needed to build a framework (`net10.0` → 10), null for any SDK. */
export function requiredSdk(framework: string): number | null {
  const parsed = parseFramework(framework);
  if (parsed.family !== 'net') return null;
  return Math.max(Math.floor(parsed.version), 1);
}

/** Default C# version of a framework (the SDK's rule: .NET N → C# N + 4, else 7.3). */
export function defaultLangVersion(framework: string): string {
  const parsed = parseFramework(framework);
  if (parsed.family === 'net')
    return parsed.version >= 5
      ? String(Math.floor(parsed.version) + 4)
      : parsed.version >= 3
        ? '8'
        : '7.3';
  if (parsed.family === 'netstandard' && parsed.version >= 2.1) return '8';
  return '7.3';
}

const langNumber = (version: string) => Number(/^(\d+(\.\d+)?)/.exec(version)?.[1] ?? NaN);

/**
 * The frameworks of a project after the retargeting; `null` when the mode does not apply to
 * it (`upgrade`: none of its frameworks is of the target's family).
 */
export function nextFrameworks(
  current: string[],
  target: string,
  mode: RetargetMode,
): string[] | null {
  const dedupe = (list: string[]) =>
    list.filter((f, i) => list.findIndex((g) => g.toLowerCase() === f.toLowerCase()) === i);
  if (mode === 'replace') return [target];
  if (mode === 'add') return dedupe([...current, target]);
  const family = parseFramework(target).family;
  if (!current.some((f) => parseFramework(f).family === family)) return null;
  return dedupe(
    current.map((f) => {
      const parsed = parseFramework(f);
      if (parsed.family !== family) return f;
      // net8.0-windows → net10.0-windows: the platform stays.
      return parsed.platform && !parseFramework(target).platform
        ? `${target}${parsed.platform}`
        : target;
    }),
  );
}

export type RowStatus =
  /** Retargeted when ticked. */
  | 'change'
  /** Already on the target. */
  | 'unchanged'
  /** `upgrade`: none of its frameworks is of the target's family. */
  | 'other-family'
  /** A project without SDK (.NET Framework) to .NET or .NET Standard: a conversion, out of scope. */
  | 'legacy-conversion'
  /** A project without SDK has one framework. */
  | 'legacy-multi'
  /** Its frameworks cannot be written by Baku (`problem`). */
  | 'problem'
  /** Not evaluated (`error`). */
  | 'error'
  /** Shares its definition with a project that would get other frameworks. */
  | 'conflict';

export type RetargetNote =
  /** The default C# version changes (LangVersion not set). */
  | { kind: 'langDefault'; from: string; to: string }
  /** LangVersion set explicitly: it stays, the target's default differs. */
  | { kind: 'langPinned'; version: string; defaultVersion: string }
  /** Nullable enabled on a framework without the nullable attributes. */
  | { kind: 'nullable' }
  /** `packages.config`: the entries follow, the packages whose assets change are flagged. */
  | { kind: 'packagesConfig' }
  /**
   * Windows Workflow Foundation 3 (ADR 0020) on .NET Framework 4.x: `System.Workflow.*` is still
   * there but obsolete (compiler warnings only); a later step converts the workflows.
   */
  | { kind: 'wf3' };

export interface RetargetRow {
  path: string;
  name: string;
  sdkStyle: boolean;
  current: string[];
  next: string[];
  status: RowStatus;
  problem?: FrameworkProblem;
  error?: string;
  definition?: FrameworkDefinition;
  /** Other projects whose frameworks are in the same element (written once). */
  sharedWith: string[];
  notes: RetargetNote[];
}

const projectName = (path: string) => (path.split('/').pop() ?? path).replace(/\.\w+proj$/, '');

const keyOf = (d: FrameworkDefinition) => `${d.file}\n${d.property}\n${d.line ?? ''}`;

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((f, i) => f.toLowerCase() === b[i].toLowerCase());

/** One row per project, in the order of the facts. */
export function planRows(
  facts: FrameworksFacts,
  target: string,
  mode: RetargetMode,
): RetargetRow[] {
  const targetFamily = parseFramework(target).family;
  const rows: RetargetRow[] = facts.projects.map((p) => {
    const base = {
      path: p.path,
      name: projectName(p.path),
      sdkStyle: p.sdkStyle,
      current: p.frameworks,
      next: p.frameworks,
      definition: p.definition,
      sharedWith: [] as string[],
      notes: [] as RetargetNote[],
    };
    if (p.error) return { ...base, status: 'error' as const, error: p.error };
    if (!p.sdkStyle && targetFamily !== 'netfx')
      return { ...base, status: 'legacy-conversion' as const };
    if (!p.sdkStyle && mode === 'add') return { ...base, status: 'legacy-multi' as const };
    const next = p.sdkStyle ? nextFrameworks(p.frameworks, target, mode) : [target];
    if (!next) return { ...base, status: 'other-family' as const };
    if (sameList(next, p.frameworks)) return { ...base, status: 'unchanged' as const };
    if (p.problem) return { ...base, next, status: 'problem' as const, problem: p.problem };
    return { ...base, next, status: 'change' as const, notes: notesOf(p, next) };
  });

  // Projects whose frameworks come from the same element: written once, ticked together.
  const groups = new Map<string, RetargetRow[]>();
  for (const row of rows)
    if (row.definition && (row.status === 'change' || row.status === 'unchanged')) {
      const list = groups.get(keyOf(row.definition)) ?? [];
      list.push(row);
      groups.set(keyOf(row.definition), list);
    }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (const row of list) row.sharedWith = list.filter((r) => r !== row).map((r) => r.path);
    const changing = list.filter((r) => r.status === 'change');
    if (changing.some((r) => !sameList(r.next, changing[0].next)))
      for (const row of changing) row.status = 'conflict';
  }
  return rows;
}

function notesOf(project: FrameworksFacts['projects'][number], next: string[]): RetargetNote[] {
  const notes: RetargetNote[] = [];
  if (project.sdkStyle) {
    // The lowest framework decides what the code may use.
    const lowest = (list: string[]) =>
      list.map(defaultLangVersion).sort((a, b) => langNumber(a) - langNumber(b))[0];
    const from = lowest(project.frameworks);
    const to = lowest(next);
    if (!project.langVersionExplicit) {
      if (from && to && from !== to) notes.push({ kind: 'langDefault', from, to });
    } else if (project.langVersion && to) {
      const pinned = langNumber(project.langVersion);
      if (!Number.isNaN(pinned) && pinned !== langNumber(to))
        notes.push({ kind: 'langPinned', version: project.langVersion, defaultVersion: to });
    }
    const nullable = project.nullable?.toLowerCase();
    if (
      (nullable === 'enable' || nullable === 'warnings' || nullable === 'annotations') &&
      next.some((f) => langNumber(defaultLangVersion(f)) < 8)
    )
      notes.push({ kind: 'nullable' });
  }
  if (project.packagesConfig) notes.push({ kind: 'packagesConfig' });
  if (
    project.workflow &&
    next.some((f) => {
      const parsed = parseFramework(f);
      return parsed.family === 'netfx' && parsed.version >= 4;
    })
  )
    notes.push({ kind: 'wf3' });
  return notes;
}

/** Ticked when the dialog opens: the changes of the chosen projects (all of them without a scope). */
export function initialSelection(rows: RetargetRow[], scope?: string[]): Set<string> {
  const selected = new Set<string>();
  for (const row of rows)
    if (row.status === 'change' && (!scope?.length || scope.includes(row.path)))
      for (const path of [row.path, ...row.sharedWith]) selected.add(path);
  // A shared element is written for all of its projects: they are ticked together.
  return new Set(
    [...selected].filter((p) => rows.some((r) => r.path === p && r.status === 'change')),
  );
}

/** Ticks or unticks a project, and the projects that share its definition. */
export function toggleRow(
  selected: ReadonlySet<string>,
  rows: RetargetRow[],
  path: string,
  on: boolean,
): Set<string> {
  const row = rows.find((r) => r.path === path);
  const next = new Set(selected);
  if (!row || row.status !== 'change') return next;
  for (const p of [row.path, ...row.sharedWith]) {
    if (on) next.add(p);
    else next.delete(p);
  }
  return next;
}

/** Selected projects that will change. */
export const changedRows = (rows: RetargetRow[], selected: ReadonlySet<string>) =>
  rows.filter((r) => r.status === 'change' && selected.has(r.path));

// ── SDK ──────────────────────────────────────────────────────────────────────────────────

export type SdkWarning =
  /** No installed SDK builds the target. */
  | { kind: 'noSdk'; required: number; newest?: string }
  /** `global.json` pins an older SDK: `proposal` is an installed one that builds the target. */
  | {
      kind: 'globalJson';
      required: number;
      pinned: string;
      rollForward?: string;
      proposal?: string;
    };

export function sdkWarnings(
  frameworks: string[],
  sdks: string[],
  globalJson: GlobalJson | undefined,
): SdkWarning[] {
  const required = Math.max(0, ...frameworks.map((f) => requiredSdk(f) ?? 0));
  if (!required) return [];
  const warnings: SdkWarning[] = [];
  const newest = newestSdk(sdks);
  if (!newest || sdkMajor(newest) < required) warnings.push({ kind: 'noSdk', required, newest });
  const pinned = globalJson?.version;
  if (
    pinned &&
    sdkMajor(pinned) < required &&
    globalJson.rollForward?.toLowerCase() !== 'latestmajor'
  ) {
    const proposal = newestSdk(sdks.filter((s) => sdkMajor(s) >= required));
    warnings.push({
      kind: 'globalJson',
      required,
      pinned,
      rollForward: globalJson.rollForward,
      proposal,
    });
  }
  return warnings;
}

// ── Packages ─────────────────────────────────────────────────────────────────────────────

export interface PackageItem {
  /** `<project>\n<id>`. */
  key: string;
  project: string;
  id: string;
  version?: string;
  status: PackageStatus;
  frameworks?: string[];
  error?: string;
  reinstall: boolean;
  central: boolean;
  /** The version offered in the same operation, and why. */
  offer?: string;
  offerKind?: 'update' | 'aligned';
}

export const packageKey = (project: string, id: string) => `${project}\n${id.toLowerCase()}`;

/** Parameters of `nuget/frameworkCheck` for the projects that change (ticked or not). */
export function checkProjects(rows: RetargetRow[]) {
  return rows
    .filter((r) => r.status === 'change')
    .map((r) => ({ path: r.path, frameworks: r.next, previous: r.current }));
}

/** Packages worth showing, by project: a problem, an update offered, a reinstallation. */
export function packageItems(checked: CheckedProject[] | null): Map<string, PackageItem[]> {
  const out = new Map<string, PackageItem[]>();
  for (const project of checked ?? []) {
    const items = project.packages
      .filter((p) => p.status !== 'compatible' || p.aligned || p.reinstall)
      .map((p): PackageItem => ({
        key: packageKey(project.path, p.id),
        project: project.path,
        id: p.id,
        version: p.version,
        status: p.status,
        frameworks: p.frameworks,
        error: p.error,
        reinstall: p.reinstall,
        central: p.central,
        offer: p.update ?? p.aligned,
        offerKind: p.update ? 'update' : p.aligned ? 'aligned' : undefined,
      }))
      // Problems first, then the suggestions.
      .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
    if (items.length) out.set(project.path, items);
  }
  return out;
}

const RANK: Record<PackageStatus, number> = {
  incompatible: 0,
  fallback: 1,
  condition: 2,
  unknown: 3,
  compatible: 4,
};
const rank = (item: PackageItem) => RANK[item.status];

/** Updates ticked at first: those that give a package assets for the new framework. */
export function defaultUpdates(items: Map<string, PackageItem[]>): Set<string> {
  const keys = new Set<string>();
  for (const list of items.values())
    for (const item of list) if (item.offerKind === 'update') keys.add(item.key);
  return keys;
}

/**
 * Ticks or unticks an update; a central version (`Directory.Packages.props`) is one for every
 * project, so the same package of the other projects follows.
 */
export function toggleUpdate(
  updates: ReadonlySet<string>,
  items: Map<string, PackageItem[]>,
  key: string,
  on: boolean,
): Set<string> {
  const next = new Set(updates);
  const all = [...items.values()].flat();
  const item = all.find((i) => i.key === key);
  if (!item?.offer) return next;
  const linked = item.central
    ? all.filter((i) => i.central && i.id.toLowerCase() === item.id.toLowerCase() && i.offer)
    : [item];
  for (const i of linked) {
    if (on) next.add(i.key);
    else next.delete(i.key);
  }
  return next;
}

/** Counts for the summary: projects, files written once, package problems left. */
export function summary(
  rows: RetargetRow[],
  selected: ReadonlySet<string>,
  items: Map<string, PackageItem[]>,
  updates: ReadonlySet<string>,
) {
  const changed = changedRows(rows, selected);
  const files = new Set(changed.map((r) => r.definition?.file ?? r.path));
  let problems = 0;
  for (const row of changed)
    for (const item of items.get(row.path) ?? [])
      if (
        (item.status === 'incompatible' || item.status === 'fallback') &&
        !(item.offer && item.offerKind === 'update' && updates.has(item.key))
      )
        problems++;
  return { projects: changed.length, files: files.size, problems };
}

/** The operation sent to the host. */
export function buildRequest(
  rows: RetargetRow[],
  selected: ReadonlySet<string>,
  items: Map<string, PackageItem[]>,
  updates: ReadonlySet<string>,
  globalJsonVersion?: string,
): RetargetRequest {
  const changed = changedRows(rows, selected);
  const packageUpdates = changed.flatMap((row) =>
    (items.get(row.path) ?? [])
      .filter((i) => i.offer && updates.has(i.key))
      .map((i) => ({ project: row.path, id: i.id, version: i.offer! })),
  );
  return {
    changes: changed.map((r) => ({ path: r.path, frameworks: r.next })),
    ...(packageUpdates.length ? { packageUpdates } : {}),
    ...(globalJsonVersion ? { globalJsonVersion } : {}),
  };
}
