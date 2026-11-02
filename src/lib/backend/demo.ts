/*
 * Demo engine: simulated workspaces in memory. It shows the whole UI in a browser
 * (`npm run dev`), without Tauri, for development and screenshots.
 *
 * Internal state is never exposed: every method returns a copy (structuredClone), so that
 * React sees new objects and the UI cannot modify the state by mistake.
 */
import type { AppInfo } from '../types';
import { DEMO_FILES, DEMO_WORKSPACES } from './demoData';
import { demoTerminal } from './demoTerminal';
import { demoSearch } from './demoSearch';
import { demoDotnetStatus, demoDotnetStop, demoEvaluateProjects } from './demoDotnet';
import { demoFilesChanged, demoWatch, emitDemoFsEvent } from './demoWatch';
import { demoLsp } from './demoLsp';
import type { Backend } from './index';

const info: AppInfo = { version: __APP_VERSION__, platform: 'web' };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Demo: size and notes of the version "published" on the downloads website. */
const DEMO_UPDATE_SIZE = 38_412_288;
const DEMO_UPDATE_NOTES = `### Features

* **explorer:** solution explorer with the projects of a .sln or .slnx
* **app:** automatic updates from the Bestiaire website

### Bug fixes

* **shell:** the window opens at its last size and position`;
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
  if (root === files.LARGE_MARKDOWN.root && path === files.LARGE_MARKDOWN.path)
    return files.largeMarkdown();
  return files.DEMO_CONTENTS[root]?.[path];
}

/**
 * Another program writes a file of a demo workspace: kept in memory, then reported by the
 * simulated watcher (an open document reloads, or shows the "changed on disk" notice).
 */
export function demoExternalWrite(root: string, path: string, text: string) {
  checkInside(path);
  written.set(`${root}\n${path}`, text);
  demoFilesChanged(root, [path]);
}

// Test hook for the browser console and screenshot scripts (Playwright): simulated changes on
// disk, e.g. `bakuDemo.writeFile('/demo/contoso-shop', 'README.md', '# Changed')`.
if (typeof window !== 'undefined')
  Object.assign(window, {
    bakuDemo: { emitFsEvent: emitDemoFsEvent, writeFile: demoExternalWrite },
  });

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
  // Demo (as Gitsune's): a newer version is always published (a prerelease if asked), so that
  // the badge, the dialog and the download progress can be seen and captured.
  checkUpdate: async (prerelease) => {
    await sleep(700);
    const version = prerelease ? '0.2.0-beta.1' : '0.2.0';
    return {
      current: __APP_VERSION__,
      version,
      date: '2026-11-16',
      notes: DEMO_UPDATE_NOTES,
      prerelease,
      file: { name: `Baku_${version}_x64-setup.exe`, size: DEMO_UPDATE_SIZE },
      signed: true,
      installs: true,
      pageUrl: 'https://bestiaire-apps.runasp.net/#/',
    };
  },
  downloadUpdate: async (_version, onProgress) => {
    for (let i = 1; i <= 20; i++) {
      await sleep(120);
      onProgress({ received: Math.round((DEMO_UPDATE_SIZE * i) / 20), total: DEMO_UPDATE_SIZE });
    }
  },
  // Demo: nothing is installed; a real installation would close Baku.
  installUpdate: async () => {
    await sleep(400);
    return 'opened';
  },
  openUrl: async (url) => {
    window.open(url, '_blank', 'noopener');
  },
  // Integrated terminal: a fake shell (demoTerminal.ts).
  listShells: demoTerminal.listShells,
  spawnTerminal: (tabId, shellId, cwd) => demoTerminal.spawn(tabId, shellId, cwd),
  writeTerminal: demoTerminal.write,
  resizeTerminal: async () => {},
  killTerminal: demoTerminal.kill,
  killTabTerminals: demoTerminal.killTab,
  onTerminalEvent: (listener) => demoTerminal.listen(listener),
  // Find in files over the demo files (demoSearch.ts).
  startSearch: async (root, options, onUpdate) => demoSearch(root, options, onUpdate),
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
    // As on a real disk, the watcher reports the save too.
    demoFilesChanged(root, [path]);
  },
  // Simulated .NET workspace host (demoDotnet.ts).
  dotnetStatus: demoDotnetStatus,
  evaluateProjects: (tabId, solutionPath, projectPaths) =>
    demoEvaluateProjects(tabId, solutionPath, projectPaths),
  dotnetStop: demoDotnetStop,
  // Simulated file watcher (demoWatch.ts).
  watchWorkspace: demoWatch.watch,
  unwatchWorkspace: demoWatch.unwatch,
  onFsEvent: (listener) => demoWatch.listen(listener),
  // Simulated C# language server (demoLsp.ts).
  lspOpen: (tabId, language, root, _workspace, path, _version, text) =>
    demoLsp.open(tabId, language, root, path, text),
  lspChange: (tabId, language, path, _version, changes) =>
    demoLsp.change(tabId, language, path, changes),
  lspSaved: async () => {},
  lspClose: (tabId, _language, path) => demoLsp.close(tabId, path),
  lspRequest: async (tabId, _language, path, _version, method, params) =>
    structuredClone(await demoLsp.request(tabId, path, method, params)),
  lspCancel: async () => {},
  lspCapabilities: async (tabId, language) => demoLsp.capabilities(tabId, language),
  lspRestart: demoLsp.restart,
  lspCancelStart: async () => {},
  lspStop: demoLsp.stop,
  onLspEvent: (listener) => demoLsp.listen(listener),
  toolsStatus: demoLsp.toolsStatus,
  pickToolsBundle: async () => null,
  importTools: async () => [],
};
