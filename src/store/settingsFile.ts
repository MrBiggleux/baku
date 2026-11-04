// Sessions of the `.settings` editor (issue #62), one per open document of a main tab: the
// settings read from the file, the rows being edited with their undo and redo stacks, and the
// save: the file written in place (lib/resx/settings.ts), then `App.config` / `Web.config` and
// `Settings.Designer.cs` updated by the workspace host, as Visual Studio does.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { touches } from '../lib/fsChanges';
import { onDisk } from '../lib/locations';
import {
  parseSettings,
  writeSettings,
  type Setting,
  type SettingsDocument,
} from '../lib/resx/settings';
import { useEditors } from './editors';
import { onFilesChanged } from './fsWatch';
import { notify } from './toasts';

export interface SettingRow extends Setting {
  id: number;
  /** Name in the file as read; absent for a new setting. */
  origin?: string;
}

export interface SettingsSession {
  tabId: string;
  root: string;
  path: string;
  status: 'loading' | 'ready' | 'error';
  error?: unknown;
  doc: SettingsDocument | null;
  rows: readonly SettingRow[];
  saved: readonly SettingRow[];
  undo: readonly (readonly SettingRow[])[];
  redo: readonly (readonly SettingRow[])[];
  saving: boolean;
  diskChanged: boolean;
}

const MAX_UNDO = 200;
let nextId = 1;
const keyOf = (tabId: string, path: string) => `${tabId}\n${path}`;
const nameOf = (path: string) => path.split('/').pop() ?? path;
const rowsOf = (doc: SettingsDocument): SettingRow[] =>
  doc.settings.map((s) => ({ ...s, id: nextId++, origin: s.name }));

/** A new row (`System.String`, user scope), with a fresh id. */
export const newSettingRow = (name: string): SettingRow => ({
  id: nextId++,
  name,
  type: 'System.String',
  scope: 'User',
  value: '',
});

interface SettingsFileState {
  sessions: Record<string, SettingsSession>;
  get(tabId: string, path: string): SettingsSession | undefined;
  open(tabId: string, root: string, path: string, force?: boolean): Promise<void>;
  edit(
    tabId: string,
    path: string,
    change: (rows: readonly SettingRow[]) => readonly SettingRow[],
  ): void;
  undo(tabId: string, path: string): void;
  redo(tabId: string, path: string): void;
  isDirty(tabId: string, path: string): boolean;
  save(tabId: string, path: string): Promise<void>;
  drop(tabId: string, path: string): void;
}

export const useSettingsFile = create<SettingsFileState>()((set, get) => {
  const patch = (tabId: string, path: string, change: Partial<SettingsSession>) =>
    set((s) => {
      const key = keyOf(tabId, path);
      const current = s.sessions[key];
      return current ? { sessions: { ...s.sessions, [key]: { ...current, ...change } } } : s;
    });
  const syncDirty = (tabId: string, path: string) => {
    const session = get().get(tabId, path);
    if (session) useEditors.getState().setDirty(tabId, path, session.rows !== session.saved);
  };
  return {
    sessions: {},
    get: (tabId, path) => get().sessions[keyOf(tabId, path)],
    async open(tabId, root, path, force) {
      const key = keyOf(tabId, path);
      const existing = get().sessions[key];
      if (existing && !force) return;
      if (!existing)
        set((s) => ({
          sessions: {
            ...s.sessions,
            [key]: {
              tabId,
              root,
              path,
              status: 'loading',
              doc: null,
              rows: [],
              saved: [],
              undo: [],
              redo: [],
              saving: false,
              diskChanged: false,
            },
          },
        }));
      try {
        const { text } = await backend.readFile(...onDisk(root, path));
        const current = get().sessions[key];
        if (!current || (current.status === 'ready' && current.doc?.text === text)) return;
        const doc = parseSettings(text);
        const rows = rowsOf(doc);
        patch(tabId, path, {
          status: 'ready',
          error: undefined,
          doc,
          rows,
          saved: rows,
          undo: [],
          redo: [],
          diskChanged: false,
        });
        syncDirty(tabId, path);
      } catch (error) {
        patch(tabId, path, { status: 'error', error });
      }
    },
    edit(tabId, path, change) {
      const session = get().get(tabId, path);
      if (!session || session.status !== 'ready') return;
      const rows = change(session.rows);
      if (rows === session.rows) return;
      patch(tabId, path, {
        rows,
        undo: [...session.undo.slice(-(MAX_UNDO - 1)), session.rows],
        redo: [],
      });
      syncDirty(tabId, path);
    },
    undo(tabId, path) {
      const session = get().get(tabId, path);
      const previous = session?.undo.at(-1);
      if (!session || !previous) return;
      patch(tabId, path, {
        rows: previous,
        undo: session.undo.slice(0, -1),
        redo: [...session.redo, session.rows],
      });
      syncDirty(tabId, path);
    },
    redo(tabId, path) {
      const session = get().get(tabId, path);
      const next = session?.redo.at(-1);
      if (!session || !next) return;
      patch(tabId, path, {
        rows: next,
        redo: session.redo.slice(0, -1),
        undo: [...session.undo, session.rows],
      });
      syncDirty(tabId, path);
    },
    isDirty: (tabId, path) => {
      const session = get().get(tabId, path);
      return !!session && session.rows !== session.saved;
    },
    async save(tabId, path) {
      const session = get().get(tabId, path);
      if (!session?.doc || session.saving) return;
      const { root, doc, rows } = session;
      const text = writeSettings(doc, rows);
      patch(tabId, path, { saving: true });
      try {
        if (text !== doc.text) await backend.writeFile(...onDisk(root, path), text);
      } catch (error) {
        patch(tabId, path, { saving: false });
        notify.error(t('resx.saveFailed', { name: nameOf(path) }), error);
        return;
      }
      const written = parseSettings(text);
      const ids = new Map(rows.map((r) => [r.name, r.id]));
      const saved = rowsOf(written).map((r) => ({ ...r, id: ids.get(r.name) ?? r.id }));
      patch(tabId, path, {
        doc: written,
        rows: saved,
        saved,
        undo: [],
        redo: [],
        saving: false,
        diskChanged: false,
      });
      syncDirty(tabId, path);
      if (text === doc.text) return;
      // App.config / Web.config and Settings.Designer.cs, as Visual Studio does on save.
      void backend.generateSettings(tabId, root, path).then(
        (result) => {
          if (result.written.length)
            notify.flash(
              t('resx.settingsWritten', { names: result.written.map(nameOf).join(', ') }),
            );
        },
        (error: unknown) => notify.error(t('resx.designerFailed'), error),
      );
    },
    drop(tabId, path) {
      set((s) => {
        const key = keyOf(tabId, path);
        if (!s.sessions[key]) return s;
        const sessions = { ...s.sessions };
        delete sessions[key];
        return { sessions };
      });
    },
  };
});

onFilesChanged((tabId, _root, files) => {
  for (const session of Object.values(useSettingsFile.getState().sessions)) {
    if (session.tabId !== tabId || session.saving || !touches(files, session.path)) continue;
    if (session.rows === session.saved)
      void useSettingsFile.getState().open(tabId, session.root, session.path, true);
    else
      useSettingsFile.setState((s) => ({
        sessions: {
          ...s.sessions,
          [keyOf(tabId, session.path)]: { ...session, diskChanged: true },
        },
      }));
  }
});

useEditors.subscribe((state) => {
  for (const session of Object.values(useSettingsFile.getState().sessions))
    if (!state.tabs[session.tabId]?.docs.some((d) => d.path === session.path))
      useSettingsFile.getState().drop(session.tabId, session.path);
});
