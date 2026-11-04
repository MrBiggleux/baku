// .NET resource editors (issue #62): which files open in a dedicated view rather than in the
// text editor — `.resx` (the resources table), `.settings` (the settings table), both by
// default; `appsettings.json` (the effective configuration, on demand) — and the mode chosen
// for each file, remembered under `baku.resourceView`. Saving and switching modes go through
// the view's session (store/resx.ts, store/settingsFile.ts) while the view is shown.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { askConfirm } from '../lib/confirm';
import { configBase } from '../lib/resx/appsettings';
import { useResx } from './resx';
import { useSettingsFile } from './settingsFile';

export type ResourceKind = 'resx' | 'settings' | 'appsettings';

/** Kind of a file with a dedicated view, `null` for the others. */
export function resourceKind(path: string): ResourceKind | null {
  const name = path.split('/').pop() ?? path;
  if (/\.resx$/i.test(name)) return 'resx';
  if (/\.settings$/i.test(name)) return 'settings';
  if (configBase(name)) return 'appsettings';
  return null;
}

/** `view`: the dedicated view; `text`: the text editor (XML, JSON). */
export type ResourceMode = 'view' | 'text';

/** Mode of a kind when the user never chose one: the tables for resources, JSON for settings. */
const DEFAULT_MODE: Record<ResourceKind, ResourceMode> = {
  resx: 'view',
  settings: 'view',
  appsettings: 'text',
};

const MAX_REMEMBERED = 200;

interface ResourceViewState {
  /** Mode chosen, by absolute path (the default of the kind otherwise). */
  modes: Record<string, ResourceMode>;
  setMode(key: string, mode: ResourceMode): void;
}

export const useResourceView = create<ResourceViewState>()(
  persist(
    (set) => ({
      modes: {},
      setMode: (key, mode) =>
        set((s) => {
          const modes = { ...s.modes };
          delete modes[key];
          modes[key] = mode;
          const keys = Object.keys(modes);
          for (const old of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED)))
            delete modes[old];
          return { modes };
        }),
    }),
    { name: 'baku.resourceView', version: 1 },
  ),
);

/** Mode of a file (`key`: its absolute path). */
export const modeOf = (kind: ResourceKind, stored: ResourceMode | undefined) =>
  stored ?? DEFAULT_MODE[kind];

/** Saves the session of the view of a document (`file.save` while the view is shown). */
export function saveResourceView(tabId: string, path: string): Promise<void> {
  const kind = resourceKind(path);
  if (kind === 'resx') return useResx.getState().save(tabId, path);
  if (kind === 'settings') return useSettingsFile.getState().save(tabId, path);
  return Promise.resolve();
}

/** The view of a document has unsaved changes. */
function viewDirty(tabId: string, path: string): boolean {
  const kind = resourceKind(path);
  if (kind === 'resx') return useResx.getState().isDirty(tabId, path);
  if (kind === 'settings') return useSettingsFile.getState().isDirty(tabId, path);
  return false;
}

/**
 * Switches a document between its view and its text. Unsaved changes of the side being left
 * are saved first, after asking (the other side reads the file again): one place edits a file
 * at a time. `saveText` saves the text editor's document.
 */
export async function switchResourceMode(
  tabId: string,
  path: string,
  key: string,
  to: ResourceMode,
  textDirty: boolean,
  saveText: () => Promise<void>,
): Promise<void> {
  const leavingDirty = to === 'text' ? viewDirty(tabId, path) : textDirty;
  if (leavingDirty) {
    const ok = await askConfirm({
      title: t('resx.switch.title'),
      message: t('resx.switch.message'),
      confirmLabel: t('resx.switch.confirm'),
    });
    if (!ok) return;
    if (to === 'text') await saveResourceView(tabId, path);
    else await saveText();
  }
  // The view reads the files again when it comes back (the text may have changed them).
  if (to === 'view') {
    useResx.getState().drop(tabId, path);
    useSettingsFile.getState().drop(tabId, path);
  }
  useResourceView.getState().setMode(key, to);
}
