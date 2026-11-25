// "Import settings from another IDE": the window's state. The sources are the settings folders
// found on the machine (`import_sources`) or a file chosen by the user; the files are read with
// `readFile` against their folder and converted by lib/import/ (VS Code, Visual Studio, Rider).
// The window lists what would change, each line checked; Import applies the lines kept.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { readRiderSettings, RIDER_FILES, type RiderFiles } from '../lib/import/rider';
import {
  applyImport,
  emptyImport,
  importItems,
  type ImportItemId,
  type SettingsImport,
} from '../lib/import/settingsImport';
import { readVisualStudioSettings } from '../lib/import/visualStudio';
import { readVscodeKeybindings, readVscodeSettings } from '../lib/import/vscodeSettings';
import { isMac } from '../lib/shortcuts';
import type { ImportSource } from '../lib/types';
import { useSettings } from './settings';
import { notify } from './toasts';

interface SettingsImportState {
  open: boolean;
  /** Sources found on the machine (`null`: still looking). */
  sources: ImportSource[] | null;
  /** The source shown: its folder (the chosen file's for a file). */
  selected: string | null;
  /** A file chosen with the dialog, offered with the sources found. */
  picked: ImportSource | null;
  plan: SettingsImport | null;
  /** Lines kept for the import. */
  chosen: ReadonlySet<ImportItemId>;
  loading: boolean;
  error: unknown;
  show(): void;
  hide(): void;
  select(source: ImportSource): Promise<void>;
  pickFile(): Promise<void>;
  toggle(id: ImportItemId, on: boolean): void;
  apply(): void;
}

const fileName = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? path;
const folderOf = (path: string) => {
  const normal = path.replace(/\\/g, '/');
  const at = normal.lastIndexOf('/');
  return at <= 0 ? normal.slice(0, at + 1) || '/' : normal.slice(0, at);
};

/** A file chosen by the user, as a source of the IDE its name and content say. */
async function sourceOfFile(path: string): Promise<ImportSource> {
  const name = fileName(path);
  const root = folderOf(path);
  if (/\.vssettings$/i.test(name)) return { ide: 'visual-studio', name, root, files: [name] };
  if (/\.xml$/i.test(name)) return { ide: 'rider', name, root, files: [name] };
  return { ide: 'vscode', name, root, files: [name] };
}

const read = (root: string, path: string) =>
  backend
    .readFile(root, path)
    .then((file) => file.text)
    .catch(() => undefined);

/** Reads and converts the files of a source. */
export async function planOf(source: ImportSource): Promise<SettingsImport> {
  const { root, files } = source;
  if (source.ide === 'visual-studio') {
    const text = await read(root, files[0]);
    if (text === undefined) throw { code: 'not-found', subject: files[0] };
    return readVisualStudioSettings(text, isMac);
  }
  if (source.ide === 'vscode') {
    let plan = emptyImport('vscode');
    for (const file of files) {
      const text = await read(root, file);
      if (text === undefined) continue;
      // `keybindings.json` is an array, `settings.json` an object: the name says which one,
      // and a renamed copy is recognised by its first character.
      const bindings =
        /keybindings/i.test(file) ||
        text
          .trimStart()
          .replace(/^(\/\/.*\n|\s)*/, '')
          .startsWith('[');
      plan = bindings ? readVscodeKeybindings(text, isMac, plan) : readVscodeSettings(text, plan);
    }
    return plan;
  }
  // Rider: the configuration folder, or one of its files chosen alone.
  const contents: RiderFiles = { keymaps: [] };
  for (const file of files) {
    const text = await read(root, file);
    if (text === undefined) continue;
    if (file.startsWith(`${RIDER_FILES.keymaps}/`) || /<keymap\b/.test(text))
      contents.keymaps.push(text);
    else if (file === RIDER_FILES.keymap || /<active_keymap\b/.test(text)) contents.keymap = text;
    else if (file === RIDER_FILES.font || /name="FONT_FAMILY"|name="FONT_SIZE/.test(text))
      contents.font = text;
    else if (file === RIDER_FILES.laf || /<laf\b/.test(text)) contents.laf = text;
    else if (file === RIDER_FILES.colors || /<global_color_scheme\b/.test(text))
      contents.colors = text;
    else if (file === RIDER_FILES.editor) contents.editor = text;
  }
  // A custom keymap chosen alone is the active one.
  if (!contents.keymap && contents.keymaps.length === 1) {
    const name = /<keymap\b[^>]*\bname="([^"]*)"/.exec(contents.keymaps[0])?.[1];
    if (name) contents.keymap = `<active_keymap name="${name}" />`;
  }
  return readRiderSettings(contents, isMac);
}

/** Key of a source in the list (its folder and files). */
export const sourceKey = (source: ImportSource) => source.root + '\n' + source.files.join('\n');

let generation = 0;

export const useSettingsImport = create<SettingsImportState>()((set, get) => ({
  open: false,
  sources: null,
  selected: null,
  picked: null,
  plan: null,
  chosen: new Set(),
  loading: false,
  error: null,
  show() {
    set({ open: true, sources: null, selected: null, plan: null, error: null, chosen: new Set() });
    void backend
      .importSources()
      .catch(() => [])
      .then((sources) => {
        if (!get().open) return;
        set({ sources });
        const first = get().picked ?? sources[0];
        if (first && !get().selected) void get().select(first);
      });
  },
  hide: () => set({ open: false, plan: null, selected: null }),
  async select(source) {
    const mine = ++generation;
    set({ selected: sourceKey(source), loading: true, error: null });
    try {
      const plan = await planOf(source);
      if (mine !== generation) return;
      set({ plan, chosen: new Set(importItems(plan)), loading: false });
    } catch (error) {
      if (mine !== generation) return;
      set({ plan: null, chosen: new Set(), loading: false, error });
    }
  },
  async pickFile() {
    const path = await backend.pickSettingsFile();
    if (!path) return;
    const source = await sourceOfFile(path);
    set({ picked: source });
    await get().select(source);
  },
  toggle(id, on) {
    const chosen = new Set(get().chosen);
    if (on) chosen.add(id);
    else chosen.delete(id);
    set({ chosen });
  },
  apply() {
    const { plan, chosen } = get();
    if (!plan || !chosen.size) return;
    const settings = useSettings.getState();
    const patch = applyImport(plan, chosen, settings);
    // The keymap question of the first start is answered by the import.
    settings.set({ ...patch, ...(chosen.has('keymap') ? { keymapChosen: true } : {}) });
    notify.success(
      t('imports.settings.done', { count: chosen.size }),
      t(`imports.settings.from.${plan.ide}`),
    );
    get().hide();
  },
}));
