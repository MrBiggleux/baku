// Arduino sketches in the LSP bridge (ADR 0019, E-M3): every source of a sketch goes to the
// sketch's own arduino-language-server (server key `arduino@<sketch folder>`, paths relative to
// the folder), started with the board of its `sketch.yaml`.
//
// The E-M3 spike (docs/spikes/arduino-language-server.md) found that a location in a sketch file
// the client has not opened makes arduino-language-server 0.7.7 fail and exit. So the bridge
// keeps every source of a sketch open in its server: the ones without an editor are opened
// from the disk ("shadow" documents), again after each restart, and a source closed in the
// editor goes back to its text on disk instead of `didClose`.
import { backend } from '../lib/backend';
import { onDisk, sketchServerKey } from '../lib/locations';

/** Sources of a sketch the server compiles (`arduino-cli`'s list, lower case). */
const SOURCE_EXTENSIONS = new Set([
  'ino',
  'pde',
  'c',
  'cpp',
  'cc',
  'cxx',
  'h',
  'hpp',
  'hh',
  'hxx',
  's',
]);
/** Shadow documents at most per sketch, and depth of its `src` folder searched. */
const MAX_SOURCES = 200;
const MAX_DEPTH = 4;

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const isSketchSource = (name: string) =>
  name.includes('.') && SOURCE_EXTENSIONS.has(extensionOf(name));

/** Folder part of a location (`Blink/a.ino` → `Blink`, `a.ino` → `''`). */
const folderOf = (location: string) => location.slice(0, Math.max(0, location.lastIndexOf('/')));
const baseName = (path: string) =>
  path
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() ?? '';

/**
 * Folders that may be the sketch of a source, nearest first: its own folder, then for a file
 * under a `src` folder (compiled recursively by arduino-cli) the folder that holds `src`.
 */
export function sketchCandidates(location: string): string[] {
  const dir = folderOf(location);
  const candidates = [dir];
  const parts = dir.split('/');
  const src = parts.lastIndexOf('src');
  if (src >= 0) {
    const sketch = parts.slice(0, src).join('/');
    if (sketch !== dir) candidates.push(sketch);
  }
  return candidates;
}

/** Absolute path of a folder location (main root or attached folder). */
export function absoluteFolder(root: string, location: string) {
  const [base, path] = onDisk(root, location);
  const trimmed = base.replace(/[\\/]+$/, '');
  return path ? `${trimmed}/${path}` : trimmed;
}

/** Whether a folder is a sketch (`<folder>/<folder>.ino` or `.pde`), asked once per folder. */
const sketchDirs = new Map<string, Promise<boolean>>();
function isSketchDir(absolute: string) {
  let found = sketchDirs.get(absolute);
  if (!found) {
    const name = baseName(absolute);
    found = backend
      .listFiles(absolute, '', [], true)
      .then((entries) =>
        entries.some((e) => !e.isDir && (e.name === `${name}.ino` || e.name === `${name}.pde`)),
      )
      .catch(() => false);
    sketchDirs.set(absolute, found);
  }
  return found;
}

/** Forgets the folders known to be sketches or not (files created or deleted). */
export function forgetSketchFolders() {
  sketchDirs.clear();
}

/** Route of a document to its sketch's server, or `null` when it is in no sketch. */
export async function sketchRoute(root: string, location: string) {
  for (const dir of sketchCandidates(location)) {
    const absolute = absoluteFolder(root, dir);
    if (!(await isSketchDir(absolute))) continue;
    return {
      language: sketchServerKey(dir),
      serverRoot: absolute,
      server: dir ? location.slice(dir.length + 1) : location,
    };
  }
  return null;
}

/** Sources of a sketch folder (paths relative to it): its own files and its `src` tree. */
export async function sketchSources(folder: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (relative: string, depth: number) => {
    const entries = await backend.listFiles(folder, relative, [], false).catch(() => []);
    for (const entry of entries) {
      if (found.length >= MAX_SOURCES) return;
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (!entry.isDir) {
        if (isSketchSource(entry.name)) found.push(path);
      } else if (depth < MAX_DEPTH && (relative || entry.name === 'src')) {
        await walk(path, depth + 1);
      }
    }
  };
  await walk('', 0);
  return found;
}

/**
 * Opens from the disk the sources of a sketch that have no editor (`attached(path)` false just
 * before each one is sent, so a document opened meanwhile keeps the editor's text).
 */
export async function openShadowSources(
  tabId: string,
  key: string,
  serverRoot: string,
  workspace: string,
  attached: (path: string) => boolean,
) {
  for (const path of await sketchSources(serverRoot)) {
    if (attached(path)) continue;
    const file = await backend.readFile(serverRoot, path).catch(() => null);
    if (!file || file.tooLarge || attached(path)) continue;
    await backend.lspOpen(tabId, key, serverRoot, workspace, path, 0, file.text).catch(() => {});
  }
}

/** A source closed in the editor: its server gets its text on disk again. */
export async function reopenFromDisk(
  tabId: string,
  key: string,
  serverRoot: string,
  workspace: string,
  path: string,
) {
  const file = await backend.readFile(serverRoot, path).catch(() => null);
  if (!file || file.tooLarge) return backend.lspClose(tabId, key, path).catch(() => {});
  await backend.lspOpen(tabId, key, serverRoot, workspace, path, 0, file.text).catch(() => {});
}
