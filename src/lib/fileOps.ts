// Pure helpers of the explorer's file operations (issue #31): names valid on every system,
// free names on a paste (`Order (2).cs`), paths after a rename or a move. Tested; the engine
// applies the same rules (`baku_core::files::check_name`, `free_name`), the demo engine uses
// these.

/** Last segment of a relative path. */
export const nameOf = (path: string) => path.split('/').pop() ?? path;

/** Folder of a relative path (`src/A/B.cs` → `src/A`, `a.cs` → ''). */
export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** `dir` + `name` (`''` is the root). */
export const joinName = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** Names Windows reserves for devices, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Why a name is refused (`explorer.nameErrors.*` locale keys). */
export type NameError = 'empty' | 'chars' | 'trailing' | 'reserved' | 'exists';

/**
 * Checks a new file or folder name: valid on every system (Windows is the strictest), and not
 * taken in its folder (`siblings`, compared without case: Windows and macOS disks ignore it).
 * `current`: the name being renamed, which may change case only.
 */
export function validateName(
  name: string,
  siblings: readonly string[] = [],
  current?: string,
): NameError | null {
  if (!name.trim() || name === '.' || name === '..') return 'empty';
  // eslint-disable-next-line no-control-regex
  if (/[/\\:*?"<>|\u0000-\u001f]/.test(name)) return 'chars';
  if (/[. ]$/.test(name)) return 'trailing';
  if (RESERVED.test(name.split('.')[0].trimEnd())) return 'reserved';
  const lower = name.toLowerCase();
  if (current !== undefined && current.toLowerCase() === lower) return null;
  if (siblings.some((s) => s.toLowerCase() === lower)) return 'exists';
  return null;
}

/**
 * Free name for `name` among `taken`: itself, else `Order (2).cs`, `Order (3).cs`… (the number
 * before the extension of a file; a folder keeps its dots). An existing ` (n)` is replaced.
 */
export function freeName(name: string, taken: ReadonlySet<string>, isDir = false): string {
  if (!taken.has(name)) return name;
  const dot = isDir ? -1 : name.lastIndexOf('.');
  let stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  stem = stem.replace(/ \(\d+\)$/, '');
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${extension}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Path of `path` after `from` was renamed or moved to `to`: itself, or something inside it;
 * `null` when it is not concerned.
 */
export function movedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  return null;
}

/** `path` is `dir` or inside it. */
export const isInside = (path: string, dir: string) =>
  dir === '' || path === dir || path.startsWith(`${dir}/`);
