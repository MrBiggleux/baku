// Locations of the files of a workspace and of its attached folders (issue #38).
//
// Everything in the UI addresses a file by one string relative to the workspace (editor
// documents, explorer keys, search results, Error List, file watcher events): `src/App.cs` for
// the main root, `@<id>/src/app.ts` for a folder attached with the id `<id>`. Path helpers keep
// working unchanged (`parentOf('@ui/src/a.ts')` is `@ui/src`, the root of an attached folder is
// `@ui`), and only the calls to the engine translate a location into an absolute root and a
// path relative to it (`onDisk`), since every engine command already takes `root` + `path`.
// See "Attached folders" in docs/ARCHITECTURE.md.
//
// A location is attached only when its first segment names a known attached folder: a real
// `@types` folder at the root of the workspace stays an ordinary path.
import { decompiledLocation, decompiledPath, isDecompiled, isMetadataPath } from './decompiled';
import type { AttachedFolder, Workspace } from './types';

/** Valid id of an attached folder (the same rule as `baku_core::workspace::AttachedStore`). */
const ID = /^[A-Za-z0-9_-]{1,32}$/;

/** Location of the root of an attached folder (`@ui`). */
export const attachedRoot = (id: string) => `@${id}`;

/** Location of a path relative to an attached folder (`''`: its root). */
export const inAttached = (id: string, relative: string) =>
  relative ? `@${id}/${relative}` : `@${id}`;

/** Id written in the first segment of a location (`@ui/src/a.ts` → `ui`), by syntax only. */
export function markedId(location: string): string | null {
  if (!location.startsWith('@')) return null;
  const slash = location.indexOf('/');
  const id = slash < 0 ? location.slice(1) : location.slice(1, slash);
  return ID.test(id) ? id : null;
}

/** A location translated for the engine. */
export interface Located {
  /** Absolute root: the workspace root, or the attached folder. */
  root: string;
  /** Path relative to that root (`''`: the root itself). */
  path: string;
  /** The attached folder, `null` for the main root. */
  folder: AttachedFolder | null;
}

/** Root and relative path of a location among the given attached folders (pure). */
export function resolveLocation(
  mainRoot: string,
  folders: readonly AttachedFolder[],
  location: string,
): Located {
  const id = markedId(location);
  const folder = id === null ? undefined : folders.find((f) => f.id === id);
  if (!folder) return { root: mainRoot, path: location, folder: null };
  return { root: folder.path, path: location.slice(folder.id.length + 2), folder };
}

/** New id for an attached folder, distinct from the given ones. */
export function newAttachedId(taken: readonly AttachedFolder[]): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8);
    if (id.length === 6 && !taken.some((f) => f.id === id)) return id;
  }
}

// ── Attached folders of the open workspaces ───────────────────────────────────────────────
// Kept by the workspace store (store/workspace.ts) whenever a workspace is loaded, attached
// or detached, so that code knowing only the root (editor facade, Markdown preview) can
// resolve a location. Ids are random, so the folders of every tab share one map.

const known = new Map<string, AttachedFolder>();

/** Replaces the known attached folders (those of every open workspace). */
export function setKnownFolders(folders: Iterable<AttachedFolder>) {
  known.clear();
  for (const folder of folders) known.set(folder.id, folder);
}

/** Attached folder of a location, `null` for the main root (or a folder detached since). */
export function attachedFolderOf(location: string): AttachedFolder | null {
  const id = markedId(location);
  return (id !== null && known.get(id)) || null;
}

/** Root and relative path of a location of a workspace whose main root is `mainRoot`. */
export function locate(mainRoot: string, location: string): Located {
  const folder = attachedFolderOf(location);
  return folder
    ? { root: folder.path, path: location.slice(folder.id.length + 2), folder }
    : { root: mainRoot, path: location, folder: null };
}

/** `[root, path]` of a location, for the engine calls (`backend.readFile(...onDisk(r, p))`). */
export function onDisk(mainRoot: string, location: string): [string, string] {
  const { root, path } = locate(mainRoot, location);
  return [root, path];
}

/**
 * `[root, paths]` of locations under one root (paste, drop, delete). Locations in different
 * roots are refused (`outside-workspace`): a move between roots is not supported.
 */
export function onDiskAll(mainRoot: string, locations: readonly string[]): [string, string[]] {
  const located = locations.map((l) => locate(mainRoot, l));
  const root = located[0]?.root ?? mainRoot;
  const other = located.find((l) => l.root !== root);
  if (other) throw { code: 'outside-workspace', subject: other.path };
  return [root, located.map((l) => l.path)];
}

/** Same root for every location (main root, or the same attached folder). */
export const sameRoot = (a: string, b: string) =>
  (attachedFolderOf(a)?.id ?? null) === (attachedFolderOf(b)?.id ?? null);

/** Location of a path the engine returned relative to the root of `like` (listings, moves). */
export function relocate(like: string, relative: string): string {
  const folder = attachedFolderOf(like);
  return folder ? inAttached(folder.id, relative) : relative;
}

/** Path relative to its own root (`@ui/src/a.ts` → `src/a.ts`): "copy relative path". */
export const relativePath = (location: string) => locate('', location).path;

// ── Language servers (src/editor/lsp.ts) ───────────────────────────────────────────────────
// A server runs in the main root of its tab; the engine takes a path relative to that root,
// or an absolute one (`LanguageServer::uri`), and answers the same way (`relative_path`).
// Some languages (TypeScript, issue #27) also run a server in an attached folder that has its
// own project: its key is `<language>@<id>` and its relative paths are the folder's.

/** Key of the server of a language rooted in an attached folder (`typescript@ui`). */
export const folderServerKey = (language: string, id: string) => `${language}@${id}`;

/** Language of a server key (`typescript@ui` → `typescript`). */
export const serverLanguage = (key: string) => key.split('@')[0];

/**
 * Location of a path the server `key` returned: relative to its root (the main root, or the
 * attached folder of a `<language>@<id>` key), or absolute (`fromServerPath`).
 */
export function fromServerKeyPath(key: string, path: string): string {
  const at = key.indexOf('@');
  if (at < 0 || /^(\/|[a-z]:)/i.test(path)) return fromServerPath(path);
  const sketch = sketchOfServerKey(key);
  if (sketch !== null) return sketch ? `${sketch}/${path}` : path;
  return inAttached(key.slice(at + 1), path);
}

/**
 * Key of the server of an Arduino sketch (E-M3): `arduino@<location of its folder>` (`Blink`,
 * `@ui/Blink`, `.` for the root itself), whose paths are relative to the sketch folder.
 */
export const sketchServerKey = (dir: string) => `arduino@${dir || '.'}`;

/** Location of the sketch folder of an `arduino@…` key (`''` for the root), else `null`. */
export function sketchOfServerKey(key: string): string | null {
  if (!key.startsWith('arduino@')) return null;
  const dir = key.slice('arduino@'.length);
  return dir === '.' ? '' : dir;
}

/**
 * Path of a location for a language server: absolute in an attached folder or for a document of
 * an assembly (`decompiled:`, issue #78), else unchanged.
 */
export function serverPath(location: string): string {
  if (isDecompiled(location)) return decompiledPath(location);
  const folder = attachedFolderOf(location);
  if (!folder) return location;
  const rest = location.slice(folder.id.length + 2);
  const base = folder.path.replace(/[\\/]+$/, '');
  return rest ? `${base}/${rest}` : base;
}

/**
 * Location of a path a language server returned: an absolute path inside a known attached
 * folder becomes `@<id>/…`, a document of an assembly in Roslyn's `MetadataAsSource` folder a
 * `decompiled:` location (issue #78); relative paths (main root) and other absolute ones are
 * unchanged.
 */
export function fromServerPath(path: string): string {
  if (!/^(\/|[a-z]:)/i.test(path)) return path;
  if (isMetadataPath(path)) return decompiledLocation(path);
  const normal = path.replace(/\\/g, '/');
  for (const folder of known.values()) {
    const base = folder.path.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normal.length <= base.length || normal[base.length] !== '/') continue;
    const head = normal.slice(0, base.length);
    // Drive letters (Windows): case-insensitive, the engine writes the drive in upper case.
    const same = /^[a-z]:/i.test(base) ? head.toLowerCase() === base.toLowerCase() : head === base;
    if (same) return inAttached(folder.id, normal.slice(base.length + 1));
  }
  return path;
}

/** Path for people: the label of the attached folder instead of its id (`UI/src/a.ts`). */
export function displayPath(location: string): string {
  if (isDecompiled(location)) return decompiledPath(location);
  const folder = attachedFolderOf(location);
  if (!folder) return location;
  const rest = location.slice(folder.id.length + 2);
  return rest ? `${folder.name}/${rest}` : folder.name;
}

/** Every root of a workspace, main first: what to watch, search and scan for tasks. */
export function workspaceRoots(
  workspace: Pick<Workspace, 'root' | 'attached'>,
): { id: string | null; root: string; prefix: string }[] {
  return [
    { id: null, root: workspace.root, prefix: '' },
    ...(workspace.attached ?? []).map((f) => ({ id: f.id, root: f.path, prefix: `@${f.id}/` })),
  ];
}

/** One root of a search, with the globs that apply to it (relative to it). */
export interface SearchRoot {
  id: string | null;
  root: string;
  /** Prefix of its result paths (`''`, `@ui/`). */
  prefix: string;
  include: string[];
  exclude: string[];
}

/**
 * Splits a search over the roots of a workspace. A glob starting with `@<id>/` (as "Find in
 * folder" writes for an attached folder) applies to that folder only, prefix removed; the others
 * apply to every root. A root left without any of the include globs typed is not searched.
 */
export function searchRoots(
  workspace: Pick<Workspace, 'root' | 'attached'>,
  include: readonly string[],
  exclude: readonly string[],
): SearchRoot[] {
  const ids = new Set((workspace.attached ?? []).map((f) => f.id));
  const scope = (glob: string) => {
    const id = markedId(glob);
    return id !== null && ids.has(id)
      ? { id, glob: glob.slice(id.length + 2) || '**' }
      : { id: null, glob };
  };
  const split = (globs: readonly string[]) => globs.map(scope);
  const inc = split(include);
  const exc = split(exclude);
  const out: SearchRoot[] = [];
  for (const { id, root, prefix } of workspaceRoots(workspace)) {
    const mine = (list: { id: string | null; glob: string }[]) =>
      list.filter((g) => g.id === null || g.id === id).map((g) => g.glob);
    const own = mine(inc);
    if (include.length && !own.length) continue;
    out.push({ id, root, prefix, include: own, exclude: mine(exc) });
  }
  return out;
}
