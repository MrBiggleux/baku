/*
 * Simulated disk of the demo engine: the files of the demo workspaces (`DEMO_FILES`), their
 * contents (demoFiles.ts, loaded on the first opening, or saved in this session), empty
 * folders, and the file operations of the explorer (issue #31) applied in memory. Every change
 * is reported by the simulated watcher, as the real one would, so the explorer and the editor
 * refresh in demo mode too.
 */
import {
  freeName,
  isInside,
  joinName,
  movedPath,
  nameOf,
  parentOf,
  validateName,
} from '../fileOps';
import type { FolderScan, ImportedEntry } from '../types';
import { DEMO_FILES } from './demoData';
import { DEMO_IMPORT_CONTENTS } from './demoImport';
import { DEMO_RESOURCE_CONTENTS } from './demoResources';
import { demoFilesChanged } from './demoWatch';

/** Files written during the session (kept in memory only), by `root\npath`. */
const written = new Map<string, string>();
/** Folders created empty during the session, by root. */
const emptyDirs = new Map<string, Set<string>>();

const key = (root: string, path: string) => `${root}\n${path}`;
const filesOf = (root: string) => (DEMO_FILES[root] ??= []);
const dirsOf = (root: string) => {
  let dirs = emptyDirs.get(root);
  if (!dirs) emptyDirs.set(root, (dirs = new Set()));
  return dirs;
};

/** Same rule as `baku_core::files::resolve_inside`: no absolute path, no `..`. */
export function checkInside(path: string) {
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split(/[\\/]/).includes('..'))
    throw { code: 'outside-workspace', subject: path };
}

/** Content of a demo file: saved in this session, else written in demoFiles.ts. */
export async function demoContent(root: string, path: string): Promise<string | undefined> {
  const saved = written.get(key(root, path));
  if (saved !== undefined) return saved;
  // Log files of the structured log viewer (issue #57), in their own module.
  if (root === '/demo/contoso-shop' && path.startsWith('logs/')) {
    const logs = await import('./demoLogs');
    if (path === logs.PERF_FILE.path) return logs.perfFileText();
    return (await import('./demoLogFiles')).DEMO_LOG_FILES[path];
  }
  // VS Code files of the workspaces and the other IDEs' settings (demoImport.ts).
  const imported = DEMO_IMPORT_CONTENTS[root]?.[path];
  if (imported !== undefined) return imported;
  // Resources, settings and nesting (issues #61, #62, demoResources.ts).
  const resource = DEMO_RESOURCE_CONTENTS[root]?.[path];
  if (resource !== undefined) return resource;
  // Loaded on the first opening only: the start-up of the demo stays light.
  const files = await import('./demoFiles');
  if (root === files.HUGE_FILE.root && path === files.HUGE_FILE.path) return files.hugeCSharp();
  if (root === files.LARGE_MARKDOWN.root && path === files.LARGE_MARKDOWN.path)
    return files.largeMarkdown();
  return files.DEMO_CONTENTS[root]?.[path];
}

/** Keeps the text of a file of the session. */
export function setContent(root: string, path: string, text: string) {
  written.set(key(root, path), text);
}

export const isFile = (root: string, path: string) => filesOf(root).some((f) => f.path === path);

/** A folder: holds a file, or was created empty. */
export const isDir = (root: string, path: string) =>
  path === '' ||
  dirsOf(root).has(path) ||
  filesOf(root).some((f) => f.path.startsWith(`${path}/`)) ||
  [...dirsOf(root)].some((d) => d.startsWith(`${path}/`));

const exists = (root: string, path: string) => isFile(root, path) || isDir(root, path);

/** Empty folders directly in `dir` (listing of the Files view). */
export function emptyDirsIn(root: string, dir: string): string[] {
  const prefix = dir ? `${dir}/` : '';
  return [...dirsOf(root)]
    .filter((d) => d.startsWith(prefix))
    .map((d) => d.slice(prefix.length).split('/')[0]);
}

/** Names in a folder, files and folders. */
function namesIn(root: string, dir: string): Set<string> {
  const prefix = dir ? `${dir}/` : '';
  const names = new Set(emptyDirsIn(root, dir));
  for (const { path } of filesOf(root))
    if (path.startsWith(prefix)) names.add(path.slice(prefix.length).split('/')[0]);
  return names;
}

/** Checks the new segments of a path to create, as `resolve_new` does. */
function checkNew(root: string, path: string) {
  checkInside(path);
  if (exists(root, path)) throw { code: 'already-exists', subject: path };
  for (const name of path.split('/'))
    if (validateName(name)) throw { code: 'invalid-name', subject: name };
  // A file in the way of a folder to create.
  for (let dir = parentOf(path); dir; dir = parentOf(dir))
    if (isFile(root, dir)) throw { code: 'already-exists', subject: dir };
}

/** Reports changed paths to the simulated watcher (their folders' listings changed). */
function changed(root: string, paths: string[]) {
  const dirs = [...new Set(paths.map(parentOf))];
  demoFilesChanged(root, paths, dirs);
}

/** Moves every entry at or under `from` to `to` (files, contents, empty folders). */
async function move(root: string, from: string, to: string, copy: boolean) {
  const files = filesOf(root);
  for (const file of [...files]) {
    const target = movedPath(file.path, from, to);
    if (target === null) continue;
    const text = await demoContent(root, file.path);
    if (text !== undefined) setContent(root, target, text);
    if (copy) files.push({ ...file, path: target });
    else {
      written.delete(key(root, file.path));
      file.path = target;
    }
  }
  const dirs = dirsOf(root);
  for (const dir of [...dirs]) {
    const target = movedPath(dir, from, to);
    if (target === null) continue;
    if (!copy) dirs.delete(dir);
    dirs.add(target);
  }
}

function remove(root: string, path: string) {
  checkInside(path);
  if (!exists(root, path)) throw { code: 'not-found', subject: path };
  const files = filesOf(root);
  for (let i = files.length - 1; i >= 0; i--)
    if (isInside(files[i].path, path)) {
      written.delete(key(root, files[i].path));
      files.splice(i, 1);
    }
  const dirs = dirsOf(root);
  for (const dir of [...dirs]) if (isInside(dir, path)) dirs.delete(dir);
}

export const demoFs = {
  async createFile(root: string, path: string, text: string) {
    checkNew(root, path);
    filesOf(root).push({ path });
    setContent(root, path, text);
    for (let dir = parentOf(path); dir; dir = parentOf(dir)) dirsOf(root).delete(dir);
    changed(root, [path]);
  },
  async createFolder(root: string, path: string) {
    checkNew(root, path);
    dirsOf(root).add(path);
    changed(root, [path]);
  },
  async rename(root: string, from: string, to: string) {
    checkInside(from);
    checkInside(to);
    if (!exists(root, from)) throw { code: 'not-found', subject: from };
    if (from === to) return;
    if (isInside(to, from)) throw { code: 'into-itself', subject: from };
    if (from.toLowerCase() !== to.toLowerCase()) checkNew(root, to);
    else if (validateName(nameOf(to))) throw { code: 'invalid-name', subject: nameOf(to) };
    await move(root, from, to, false);
    changed(root, [from, to]);
  },
  async transfer(root: string, sources: string[], dir: string, copy: boolean) {
    if (dir) checkInside(dir);
    if (!isDir(root, dir)) throw { code: 'not-found', subject: dir };
    const out: string[] = [];
    for (const source of sources) {
      checkInside(source);
      if (!exists(root, source)) throw { code: 'not-found', subject: source };
      const folder = isDir(root, source);
      if (folder && isInside(dir, source)) throw { code: 'into-itself', subject: source };
      if (!copy && parentOf(source) === dir) {
        out.push(source);
        continue;
      }
      const target = joinName(dir, freeName(nameOf(source), namesIn(root, dir), folder));
      await move(root, source, target, copy);
      out.push(target);
      changed(root, copy ? [target] : [source, target]);
    }
    return out;
  },
  /** "Add existing": the files of `pickFiles`, outside the workspace, get a made-up content. */
  async import(root: string, sources: string[], dir: string): Promise<ImportedEntry[]> {
    if (dir) checkInside(dir);
    if (!isDir(root, dir)) throw { code: 'not-found', subject: dir };
    const out: ImportedEntry[] = [];
    for (const source of sources) {
      const path = joinName(dir, freeName(nameOf(source), namesIn(root, dir), false));
      const text = /\.svg$/i.test(source)
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" /></svg>\n'
        : 'code;name\nFR;France\nRS;Serbia\n';
      await demoFs.createFile(root, path, text);
      out.push({ path, isDir: false, files: [path] });
    }
    return out;
  },
  /** Projects and loose files of a folder, as `baku_core::additions::scan`. */
  async scan(root: string, folder: string): Promise<FolderScan> {
    const base = folder
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .replace(new RegExp(`^${root}(/|$)`), '');
    if (base) checkInside(base);
    if (!isDir(root, base)) throw { code: 'not-found', subject: folder };
    const prefix = base ? `${base}/` : '';
    const inside = filesOf(root)
      .filter((f) => !f.ignored && f.path.startsWith(prefix))
      .map((f) => f.path.slice(prefix.length));
    const projects = inside.filter((p) => /\.(cs|fs|vb|es|sql)?proj$/i.test(p)).sort();
    const dirs = projects.map((p) => (parentOf(p) ? `${parentOf(p)}/` : ''));
    const files = inside
      .filter((p) => !projects.includes(p) && !/\.(sln|slnx|user|suo)$/i.test(p))
      .filter((p) => !dirs.some((d) => p.startsWith(d)))
      .sort();
    return { name: nameOf(base || root), base, projects, files, truncated: false };
  },
  /** The simulated system always has a trash. */
  async delete(root: string, paths: string[]) {
    for (const path of paths) remove(root, path);
    changed(root, paths);
  },
};
