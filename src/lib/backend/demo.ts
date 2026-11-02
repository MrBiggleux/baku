/*
 * Demo engine: simulated workspaces in memory. It shows the whole UI in a browser
 * (`npm run dev`), without Tauri, for development and screenshots.
 *
 * Internal state is never exposed: every method returns a copy (structuredClone), so that
 * React sees new objects and the UI cannot modify the state by mistake.
 */
import type { AppInfo } from '../types';
import { DEMO_FILES, DEMO_WORKSPACES } from './demoData';
import type { Backend } from './index';

const info: AppInfo = { version: __APP_VERSION__, platform: 'web' };

/** Files saved during the session (kept in memory only), by `root\npath`. */
const written = new Map<string, string>();

/** Same rule as `baku_core::files::resolve_inside`: no absolute path, no `..`. */
function checkInside(path: string) {
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split(/[\\/]/).includes('..'))
    throw { code: 'outside-workspace', subject: path };
}

/** Content of a demo file: saved in this session, else written in demoFiles.ts (loaded once). */
async function demoContent(root: string, path: string): Promise<string | undefined> {
  const saved = written.get(`${root}\n${path}`);
  if (saved !== undefined) return saved;
  // Loaded on the first opening only: the start-up of the demo stays light.
  const files = await import('./demoFiles');
  if (root === files.HUGE_FILE.root && path === files.HUGE_FILE.path) return files.hugeCSharp();
  return files.DEMO_CONTENTS[root]?.[path];
}

export const demoBackend: Backend = {
  appInfo: async () => structuredClone(info),
  // No-op in the browser: the browser's own zoom (Ctrl +) plays that role.
  setZoom: async () => {},
  openWorkspace: async (path) => {
    const workspace = DEMO_WORKSPACES.find((w) => w.path === path);
    if (!workspace) throw { code: 'not-found', subject: path };
    return structuredClone(workspace);
  },
  // No system dialog in the browser: the start page lists the demo workspaces instead.
  pickWorkspace: async () => null,
  listFiles: async (root, relative, exclusions, showIgnored) => {
    const prefix = relative ? `${relative}/` : '';
    const files = DEMO_FILES[root] ?? [];
    const names = new Map<string, { isDir: boolean; ignored: boolean }>();
    for (const file of files) {
      if (!file.path.startsWith(prefix)) continue;
      const [name, ...rest] = file.path.slice(prefix.length).split('/');
      if (!name || exclusions.includes(name)) continue;
      const ignored = !!file.ignored;
      if (ignored && !showIgnored) continue;
      // A folder is ignored only if everything in it is (`bin/`, `node_modules/`).
      const known = names.get(name);
      names.set(name, {
        isDir: rest.length > 0 || known?.isDir === true,
        ignored: known ? known.ignored && ignored : ignored,
      });
    }
    return [...names]
      .map(([name, entry]) => ({ name, path: prefix + name, ...entry }))
      .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
  },
  readFile: async (root, path) => {
    checkInside(path);
    if (path.endsWith('.dll')) throw { code: 'invalid-data', subject: path, detail: 'binary file' };
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    return { text, encoding: 'utf8' };
  },
  writeFile: async (root, path, text) => {
    checkInside(path);
    if (!(DEMO_FILES[root] ?? []).some((f) => f.path === path))
      throw { code: 'not-found', subject: path };
    written.set(`${root}\n${path}`, text);
  },
};
