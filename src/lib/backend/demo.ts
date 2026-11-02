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
import type { Backend } from './index';

const info: AppInfo = { version: __APP_VERSION__, platform: 'web' };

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
  // Integrated terminal: a fake shell (demoTerminal.ts).
  listShells: demoTerminal.listShells,
  spawnTerminal: (tabId, shellId, cwd) => demoTerminal.spawn(tabId, shellId, cwd),
  writeTerminal: demoTerminal.write,
  resizeTerminal: async () => {},
  killTerminal: demoTerminal.kill,
  killTabTerminals: demoTerminal.killTab,
  onTerminalEvent: (listener) => demoTerminal.listen(listener),
  openUrl: async (url) => void window.open(url, '_blank', 'noopener'),
};
