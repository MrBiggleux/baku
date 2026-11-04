// State of the plugin host for the UI: installed plugins (for the active workspace), the state
// of each worker, and what the plugins contribute at run time (status items, views to refresh,
// editor decorations and comment threads, the device-flow dialog). The workers themselves are
// in manager.ts, loaded after start-up.
import { create } from 'zustand';
import type {
  CommentThread,
  Decoration,
  InputOptions,
  PickItem,
  PickOptions,
  PluginError,
  StatusItem,
} from '@baku/plugin-api';
import { backend } from '../lib/backend';
import type { DeviceStart, PluginInfo, PluginList } from './types';

export type WorkerState = 'inactive' | 'starting' | 'active' | 'failed';

export interface PluginRuntimeInfo {
  state: WorkerState;
  error?: PluginError;
  /** Activation event that started it. */
  reason?: string;
}

interface PluginsState {
  list: PluginList;
  loaded: boolean;
  /** Workspace the list was read for (what the active tab opened). */
  workspace: string | null;
  runtime: Record<string, PluginRuntimeInfo>;
  /** Status items, by `<plugin id>\n<item id>`. */
  status: Record<string, StatusItem & { pluginId: string }>;
  /** Incremented when a plugin asks to refresh a view, by `<plugin id>\n<view id>`. */
  viewVersions: Record<string, number>;
  /** A view to show with one of its items selected (`views.reveal`, API 1.1). */
  reveal: { pluginId: string; view: string; item: string; n: number } | null;
  load(workspace: string | null): Promise<void>;
  /** Replaces one plugin of the list (after enabling, installing…). */
  put(info: PluginInfo): void;
  setRuntime(id: string, info: PluginRuntimeInfo): void;
  setStatus(pluginId: string, itemId: string, item: StatusItem | null): void;
  bumpView(pluginId: string, viewId: string): void;
  revealItem(pluginId: string, view: string, item: string): void;
  /** Forgets what a stopped plugin contributed at run time. */
  forget(pluginId: string): void;
}

export const usePlugins = create<PluginsState>()((set, get) => ({
  list: { plugins: [], broken: [] },
  loaded: false,
  workspace: null,
  runtime: {},
  status: {},
  viewVersions: {},
  reveal: null,
  async load(workspace) {
    const list = await backend.plugins.list(workspace);
    set({ list, loaded: true, workspace });
  },
  put(info) {
    const { list } = get();
    const plugins = list.plugins.some((p) => p.manifest.id === info.manifest.id)
      ? list.plugins.map((p) => (p.manifest.id === info.manifest.id ? info : p))
      : [...list.plugins, info];
    set({ list: { ...list, plugins } });
  },
  setRuntime: (id, info) => set((s) => ({ runtime: { ...s.runtime, [id]: info } })),
  setStatus: (pluginId, itemId, item) =>
    set((s) => {
      const status = { ...s.status };
      const key = `${pluginId}\n${itemId}`;
      if (item) status[key] = { ...item, pluginId };
      else delete status[key];
      return { status };
    }),
  bumpView: (pluginId, viewId) =>
    set((s) => {
      const key = `${pluginId}\n${viewId}`;
      return { viewVersions: { ...s.viewVersions, [key]: (s.viewVersions[key] ?? 0) + 1 } };
    }),
  revealItem: (pluginId, view, item) =>
    set((s) => ({ reveal: { pluginId, view, item, n: (s.reveal?.n ?? 0) + 1 } })),
  forget: (pluginId) =>
    set((s) => ({
      status: Object.fromEntries(
        Object.entries(s.status).filter(([, v]) => v.pluginId !== pluginId),
      ),
    })),
}));

/** Enabled plugins of the active workspace (React tip: derive with `useMemo` in components). */
export const activePlugins = () => usePlugins.getState().list.plugins.filter((p) => p.active);

/** Decorations and comment threads of the plugins, read by the editor (src/editor/plugins.ts). */
interface EditorContributions {
  /** By `<plugin id>\n<key>`. */
  decorations: Record<string, Decoration[]>;
  /** By plugin id. */
  threads: Record<string, CommentThread[]>;
  setDecorations(pluginId: string, key: string, decorations: Decoration[]): void;
  setThreads(pluginId: string, threads: CommentThread[]): void;
  forget(pluginId: string): void;
}

export const useEditorContributions = create<EditorContributions>()((set) => ({
  decorations: {},
  threads: {},
  setDecorations: (pluginId, key, decorations) =>
    set((s) => ({ decorations: { ...s.decorations, [`${pluginId}\n${key}`]: decorations } })),
  setThreads: (pluginId, threads) =>
    set((s) => ({ threads: { ...s.threads, [pluginId]: threads } })),
  forget: (pluginId) =>
    set((s) => ({
      decorations: Object.fromEntries(
        Object.entries(s.decorations).filter(([k]) => !k.startsWith(`${pluginId}\n`)),
      ),
      threads: Object.fromEntries(Object.entries(s.threads).filter(([k]) => k !== pluginId)),
    })),
}));

/** Dialogs of the host: approval of the permissions, OAuth device code, reply to a thread. */
interface PluginDialogs {
  approval: { info: PluginInfo; workspace: string | null; resolve(ok: boolean): void } | null;
  device: {
    pluginId: string;
    start: DeviceStart;
    state: 'waiting' | 'done' | 'failed';
    cancel(): void;
  } | null;
  reply: { pluginId: string; thread: CommentThread } | null;
  /** `window.pick` of a plugin (API 1.1). */
  pick:
    | (PickOptions & { pluginId: string; items: PickItem[]; resolve(id: string | null): void })
    | null;
  /** `window.input` of a plugin (API 1.1). */
  input: (InputOptions & { pluginId: string; resolve(text: string | null): void }) | null;
}

export const usePluginDialogs = create<PluginDialogs>()(() => ({
  approval: null,
  device: null,
  reply: null,
  pick: null,
  input: null,
}));

/** Shows a plugin's `window.pick` (one at a time: a new one dismisses the previous). */
export function askPick(
  pluginId: string,
  items: PickItem[],
  options: PickOptions,
): Promise<string | null> {
  return new Promise((resolve) => {
    usePluginDialogs.getState().pick?.resolve(null);
    usePluginDialogs.setState({
      pick: {
        ...options,
        pluginId,
        items,
        resolve: (id) => {
          usePluginDialogs.setState({ pick: null });
          resolve(id);
        },
      },
    });
  });
}

/** Shows a plugin's `window.input`. */
export function askInput(pluginId: string, options: InputOptions): Promise<string | null> {
  return new Promise((resolve) => {
    usePluginDialogs.getState().input?.resolve(null);
    usePluginDialogs.setState({
      input: {
        ...options,
        pluginId,
        resolve: (text) => {
          usePluginDialogs.setState({ input: null });
          resolve(text);
        },
      },
    });
  });
}

/** Asks the user to approve a plugin's permissions (resolves false when declined). */
export function askApproval(info: PluginInfo, workspace: string | null): Promise<boolean> {
  return new Promise((resolve) => {
    usePluginDialogs.getState().approval?.resolve(false);
    usePluginDialogs.setState({
      approval: {
        info,
        workspace,
        resolve: (ok) => {
          usePluginDialogs.setState({ approval: null });
          resolve(ok);
        },
      },
    });
  });
}
