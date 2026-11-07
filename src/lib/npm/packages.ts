// npm package manager (modelled on the NuGet manager): which package manager a project uses
// (the `packageManager` field, else its lock file), its dependencies, the commands that add,
// update and remove a package with that manager, and how far behind a dependency is. Pure and
// tested (packages.test.ts).

export type NodeManager = 'npm' | 'pnpm' | 'yarn' | 'bun';
export type DependencyKind =
  'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
export const DEPENDENCY_KINDS: DependencyKind[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

const LOCKS: [string, NodeManager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
];

/**
 * The project's package manager: `packageManager` of package.json (`pnpm@9.12.0`, Corepack),
 * else its lock file (in its folder or a parent: a workspace), else npm.
 */
export function detectManager(
  packageJson: { packageManager?: string } | null,
  lockFiles: readonly string[],
): NodeManager {
  const declared = /^(npm|pnpm|yarn|bun)@/.exec(packageJson?.packageManager ?? '')?.[1];
  if (declared) return declared as NodeManager;
  const names = lockFiles.map((f) => f.split('/').pop()!);
  return LOCKS.find(([lock]) => names.includes(lock))?.[1] ?? 'npm';
}

export interface Dependency {
  name: string;
  /** As written (`^18.3.1`, `workspace:*`, `github:x/y`). */
  range: string;
  kind: DependencyKind;
}

/** The dependencies of a package.json, by name within each kind. */
export function dependenciesOf(packageJson: Record<string, unknown> | null): Dependency[] {
  if (!packageJson) return [];
  return DEPENDENCY_KINDS.flatMap((kind) =>
    Object.entries((packageJson[kind] as Record<string, string> | undefined) ?? {})
      .map(([name, range]) => ({ name, range: String(range), kind }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
}

/** A registry version range (not `workspace:`, `file:`, `git…`, an URL or a tag). */
export const isRegistryRange = (range: string) =>
  !/^(workspace:|file:|link:|portal:|git|github:|https?:|npm:)/.test(range) && /\d/.test(range);

/** The lowest version a range names (`^18.2.0` → `18.2.0`, `~1.2` → `1.2.0`). */
export function rangeVersion(range: string): string | null {
  const m = /(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[\w.]+)?/.exec(range);
  if (!m) return null;
  const part = (p: string | undefined) => (p && /\d/.test(p) ? p : '0');
  return `${m[1]}.${part(m[2])}.${part(m[3])}${m[4] ?? ''}`;
}

const numbers = (v: string) =>
  v
    .split('-')[0]
    .split('.')
    .map((p) => parseInt(p, 10) || 0);

/** -1, 0 or 1; a prerelease before its release. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  const [pa, pb] = [a.includes('-'), b.includes('-')];
  return pa === pb ? a.localeCompare(b) : pa ? -1 : 1;
}

export type UpdateKind = 'major' | 'minor' | 'patch';

/** How far `current` is behind `latest`, `null` when it is not. */
export function updateKind(current: string, latest: string): UpdateKind | null {
  if (compareVersions(current, latest) >= 0) return null;
  const [x, y] = [numbers(current), numbers(latest)];
  // 0.x: a minor is breaking, as semver says.
  if (x[0] !== y[0] || (x[0] === 0 && x[1] !== y[1])) return 'major';
  return x[1] !== y[1] ? 'minor' : 'patch';
}

/** The range written for a version: the same prefix as the current range (`^`, `~`, exact). */
export function rangeFor(version: string, current?: string): string {
  const prefix = /^[\^~]/.exec(current ?? '^')?.[0] ?? '';
  return `${prefix}${version}`;
}

/** The command adding (or updating) packages. */
export function addCommand(
  manager: NodeManager,
  specs: string[],
  kind: DependencyKind = 'dependencies',
): string[] {
  const dev = kind === 'devDependencies';
  const peer = kind === 'peerDependencies';
  const optional = kind === 'optionalDependencies';
  switch (manager) {
    case 'npm':
      return [
        'install',
        ...specs,
        ...(dev ? ['--save-dev'] : peer ? ['--save-peer'] : optional ? ['--save-optional'] : []),
      ];
    case 'pnpm':
      return [
        'add',
        ...specs,
        ...(dev ? ['--save-dev'] : peer ? ['--save-peer'] : optional ? ['--save-optional'] : []),
      ];
    case 'yarn':
      return [
        'add',
        ...specs,
        ...(dev ? ['--dev'] : peer ? ['--peer'] : optional ? ['--optional'] : []),
      ];
    case 'bun':
      return ['add', ...specs, ...(dev ? ['--dev'] : optional ? ['--optional'] : [])];
  }
}

/** The command removing packages. */
export function removeCommand(manager: NodeManager, names: string[]): string[] {
  return [manager === 'npm' ? 'uninstall' : 'remove', ...names];
}

/** The command installing every dependency (after a clone, a pull). */
export const installCommand = (manager: NodeManager) => (manager === 'yarn' ? [] : ['install']);
