// Launch configurations of the workspaces (issue #43): `.baku/launch.json`, read by the engine
// once per root (and again before each start), saved by the editor (LaunchConfigDialog).
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { EMPTY_LAUNCH_FILE } from '../lib/debug/configurations';
import type { LaunchFile } from '../lib/types';
import { notify } from './toasts';
import { t } from '../i18n';

/** What the editor opens on. */
export interface LaunchEditRequest {
  tabId: string;
  root: string;
  /** Name of the configuration or compound to select first. */
  select?: string;
}

interface LaunchConfigsState {
  /** By workspace root. */
  files: Record<string, LaunchFile>;
  editing: LaunchEditRequest | null;
  /** Reads the file of a root (an unreadable file is reported once, and counts as empty). */
  load(root: string): Promise<LaunchFile>;
  save(root: string, file: LaunchFile): Promise<void>;
  edit(request: LaunchEditRequest | null): void;
}

const reported = new Set<string>();

export const useLaunchConfigs = create<LaunchConfigsState>()((set) => ({
  files: {},
  editing: null,
  async load(root) {
    try {
      const file = await backend.readLaunchConfigurations(root);
      reported.delete(root);
      set((s) => ({ files: { ...s.files, [root]: file } }));
      return file;
    } catch (error) {
      if (!reported.has(root)) {
        reported.add(root);
        notify.error(t('debug.launch.unreadable'), error);
      }
      return EMPTY_LAUNCH_FILE;
    }
  },
  async save(root, file) {
    await backend.writeLaunchConfigurations(root, file);
    set((s) => ({ files: { ...s.files, [root]: file } }));
  },
  edit: (editing) => set({ editing }),
}));

/** Launch configurations of a root (React tip: a narrow selector; read with `load` first). */
export const useLaunchFile = (root: string | null | undefined) =>
  useLaunchConfigs((s) => (root && s.files[root]) || EMPTY_LAUNCH_FILE);
