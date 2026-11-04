// Settings of each open workspace (issue #72), read from its `.baku/settings.json`
// (lib/workspaceSettings.ts) when a tab opens it and again when the file changes on disk, and
// written by Settings › Languages and files. `startLanguageSettings` keeps the engine in step:
// the exclusions of every root of every tab (the user's and the workspace's) for the explorer,
// the search, the file index and the watcher; the SchemaStore downloads of the JSON server.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { workspaceRoots } from '../lib/locations';
import {
  EMPTY_WORKSPACE_SETTINGS,
  mergePatterns,
  parseWorkspaceSettings,
  WORKSPACE_SETTINGS_FILE,
  writeWorkspaceSettings,
  type WorkspaceSettings,
} from '../lib/workspaceSettings';
import { useExplorer } from './explorer';
import { onFilesChanged } from './fsWatch';
import { useLanguages } from './languages';
import { errorText, notify } from './toasts';
import { useWorkspace } from './workspace';

interface WorkspaceSettingsState {
  /** Settings by workspace root (absent: not read yet). */
  roots: Record<string, WorkspaceSettings>;
  /** Reads `.baku/settings.json` of a root (none: empty settings). */
  load(root: string): Promise<void>;
  /** Writes the settings of a root into its `.baku/settings.json`. */
  save(root: string, settings: WorkspaceSettings): Promise<void>;
}

async function readText(root: string): Promise<string | null> {
  try {
    return (await backend.readFile(root, WORKSPACE_SETTINGS_FILE)).text;
  } catch {
    return null;
  }
}

export const useWorkspaceSettings = create<WorkspaceSettingsState>()((set) => ({
  roots: {},
  async load(root) {
    const settings = parseWorkspaceSettings(await readText(root));
    set((s) => ({ roots: { ...s.roots, [root]: settings } }));
  },
  async save(root, settings) {
    try {
      const previous = await readText(root);
      const text = writeWorkspaceSettings(previous, settings);
      if (previous === null) {
        await backend.createFolder(root, '.baku').catch(() => {});
        await backend.createFile(root, WORKSPACE_SETTINGS_FILE, text);
      } else await backend.writeFile(root, WORKSPACE_SETTINGS_FILE, text);
      set((s) => ({ roots: { ...s.roots, [root]: parseWorkspaceSettings(text) } }));
    } catch (error) {
      notify.error(t('languages.exclusions.saveFailed'), errorText(error));
    }
  },
}));

/** Settings of the workspace of a tab (empty while unread). */
export function workspaceSettingsOf(tabId: string): WorkspaceSettings {
  const root = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root;
  return (root && useWorkspaceSettings.getState().roots[root]) || EMPTY_WORKSPACE_SETTINGS;
}

/** Exclusions last given to the engine, by root (`\n`-joined patterns). */
const pushed = new Map<string, string>();

/** Gives the engine the exclusions of every root of the open tabs; refreshes what changed. */
function pushExclusions() {
  const user = useLanguages.getState().exclusions;
  const { roots } = useWorkspaceSettings.getState();
  for (const tab of useWorkspace.getState().tabs) {
    const workspace = tab.workspace;
    if (!workspace) continue;
    const own = roots[workspace.root];
    // Not read yet: the engine waits for the workspace's own list (one refresh only).
    if (!own) continue;
    const patterns = mergePatterns(user, own.filesExclude);
    let changed = false;
    for (const { root } of workspaceRoots(workspace)) {
      const key = patterns.join('\n');
      if ((pushed.get(root) ?? '') === key) continue;
      pushed.set(root, key);
      changed = true;
      void backend.languages.setExclusions(root, patterns).catch(() => {});
    }
    if (changed) setTimeout(() => useExplorer.getState().refresh(tab.id), 0);
  }
}

/** Reads the settings of the workspaces newly open in a tab. */
function loadNew() {
  const { roots, load } = useWorkspaceSettings.getState();
  for (const tab of useWorkspace.getState().tabs) {
    const root = tab.workspace?.root;
    if (root && !(root in roots)) void load(root);
  }
}

let started = false;

/** Follows the tabs, the settings and `.baku/settings.json` (main.tsx, at start-up). */
export function startLanguageSettings() {
  if (started) return;
  started = true;
  loadNew();
  useWorkspace.subscribe((state, previous) => {
    if (state.tabs === previous.tabs) return;
    loadNew();
    pushExclusions();
  });
  useWorkspaceSettings.subscribe(pushExclusions);
  useLanguages.subscribe((state, previous) => {
    if (state.exclusions !== previous.exclusions) pushExclusions();
    if (state.schemaDownloads !== previous.schemaDownloads)
      void backend.languages.schemaDownloads(state.schemaDownloads).catch(() => {});
    if (state.decompiledSources !== previous.decompiledSources)
      void backend.decompiled.setDecompiledSources(state.decompiledSources).catch(() => {});
  });
  if (!useLanguages.getState().schemaDownloads)
    void backend.languages.schemaDownloads(false).catch(() => {});
  // The engine starts with decompiled sources on (issue #78).
  if (!useLanguages.getState().decompiledSources)
    void backend.decompiled.setDecompiledSources(false).catch(() => {});
  onFilesChanged((_tabId, root, files) => {
    if (files === null || files.includes(WORKSPACE_SETTINGS_FILE))
      void useWorkspaceSettings.getState().load(root);
  });
}
