// Settings of another IDE (VS Code, Visual Studio, Rider), read as Baku's own: what the import
// window offers, one line per setting, each one checked by default. The readers of each IDE are
// in vscodeSettings.ts, visualStudio.ts and rider.ts; this module holds what they share: the
// values found, the lines shown and the change applied to the settings.
// Pure functions, tested in settingsImport.test.ts.
import type {
  CodeFont,
  InlayHints,
  MinimapSettings,
  SettingsState,
  ThemeMode,
} from '../../store/settings';
import { presetShortcut, sameShortcut, type KeymapId } from '../keymaps';
import type { ShortcutId, ShortcutOverrides } from '../shortcuts';
import type { IndentGuides, IndentOverrides, IndentSettings, WhitespaceMode } from '../textRules';
import { THEMES, type ThemeKind } from '../themes';

export type ImportIde = 'vscode' | 'visual-studio' | 'rider';

/** Baku's settings an import can set (only those the source configures). */
export interface ImportValues {
  theme?: ThemeMode;
  darkTheme?: string;
  lightTheme?: string;
  codeFont?: CodeFont;
  codeSize?: number;
  textScale?: number;
  whitespace?: WhitespaceMode;
  invisibleCharacters?: boolean;
  indentGuides?: IndentGuides;
  inlayHints?: InlayHints;
  rulers?: number[];
  minimap?: Partial<MinimapSettings>;
  formatOnSave?: boolean;
  indentation?: Partial<Omit<IndentSettings, never>>;
  indentOverrides?: IndentOverrides;
  fileNesting?: boolean;
  gitBlameLine?: boolean;
  restoreEditors?: boolean;
}

export interface SettingsImport {
  ide: ImportIde;
  values: ImportValues;
  /** Keymap preset closest to the source's keymap. */
  keymap?: KeymapId;
  /** The user's own bindings of the source, over that preset. */
  bindings: ShortcutOverrides;
  /** Settings, commands and fonts of the source Baku has no counterpart for. */
  ignored: string[];
}

export const emptyImport = (ide: ImportIde): SettingsImport => ({
  ide,
  values: {},
  bindings: {},
  ignored: [],
});

/** A line of the import window: the settings it changes, chosen together. */
export type ImportItemId =
  | 'theme'
  | 'codeFont'
  | 'codeSize'
  | 'textScale'
  | 'whitespace'
  | 'invisibleCharacters'
  | 'indentGuides'
  | 'inlayHints'
  | 'rulers'
  | 'minimap'
  | 'formatOnSave'
  | 'indentation'
  | 'indentOverrides'
  | 'fileNesting'
  | 'gitBlameLine'
  | 'restoreEditors'
  | 'keymap'
  | 'bindings';

/** Order of the lines in the window: appearance, editor, keyboard. */
export const ITEM_ORDER: readonly ImportItemId[] = [
  'theme',
  'textScale',
  'codeFont',
  'codeSize',
  'whitespace',
  'invisibleCharacters',
  'indentGuides',
  'inlayHints',
  'rulers',
  'minimap',
  'indentation',
  'indentOverrides',
  'formatOnSave',
  'fileNesting',
  'gitBlameLine',
  'restoreEditors',
  'keymap',
  'bindings',
];

/** The lines an import offers, in display order. */
export function importItems(plan: SettingsImport): ImportItemId[] {
  const v = plan.values;
  const present: Record<ImportItemId, boolean> = {
    theme: v.theme !== undefined || !!v.darkTheme || !!v.lightTheme,
    codeFont: v.codeFont !== undefined,
    codeSize: v.codeSize !== undefined,
    textScale: v.textScale !== undefined,
    whitespace: v.whitespace !== undefined,
    invisibleCharacters: v.invisibleCharacters !== undefined,
    indentGuides: v.indentGuides !== undefined,
    inlayHints: v.inlayHints !== undefined,
    rulers: v.rulers !== undefined,
    minimap: !!v.minimap && Object.keys(v.minimap).length > 0,
    formatOnSave: v.formatOnSave !== undefined,
    indentation: !!v.indentation && Object.keys(v.indentation).length > 0,
    indentOverrides: !!v.indentOverrides && Object.keys(v.indentOverrides).length > 0,
    fileNesting: v.fileNesting !== undefined,
    gitBlameLine: v.gitBlameLine !== undefined,
    restoreEditors: v.restoreEditors !== undefined,
    keymap: plan.keymap !== undefined,
    bindings: Object.keys(plan.bindings).length > 0,
  };
  return ITEM_ORDER.filter((id) => present[id]);
}

type Settable = Omit<SettingsState, 'set'>;

/**
 * The change of the settings for the chosen lines: partial values (minimap, indentation,
 * languages, bindings) merged over the current ones. The imported bindings equal to the
 * keymap's own are not kept (nothing to override).
 */
export function applyImport(
  plan: SettingsImport,
  chosen: ReadonlySet<ImportItemId>,
  current: Pick<
    Settable,
    'minimap' | 'indentation' | 'indentOverrides' | 'keyOverrides' | 'keymap'
  >,
): Partial<Settable> {
  const v = plan.values;
  const patch: Partial<Settable> = {};
  const take = <K extends keyof Settable>(
    id: ImportItemId,
    key: K,
    value: Settable[K] | undefined,
  ) => {
    if (chosen.has(id) && value !== undefined) patch[key] = value;
  };
  take('theme', 'theme', v.theme);
  take('theme', 'darkTheme', v.darkTheme);
  take('theme', 'lightTheme', v.lightTheme);
  take('codeFont', 'codeFont', v.codeFont);
  take('codeSize', 'codeSize', v.codeSize);
  take('textScale', 'textScale', v.textScale);
  take('whitespace', 'whitespace', v.whitespace);
  take('invisibleCharacters', 'invisibleCharacters', v.invisibleCharacters);
  take('indentGuides', 'indentGuides', v.indentGuides);
  take('inlayHints', 'inlayHints', v.inlayHints);
  take('rulers', 'rulers', v.rulers);
  take('formatOnSave', 'formatOnSave', v.formatOnSave);
  take('fileNesting', 'fileNesting', v.fileNesting);
  take('gitBlameLine', 'gitBlameLine', v.gitBlameLine);
  take('restoreEditors', 'restoreEditors', v.restoreEditors);
  if (chosen.has('minimap') && v.minimap) patch.minimap = { ...current.minimap, ...v.minimap };
  if (chosen.has('indentation') && v.indentation)
    patch.indentation = { ...current.indentation, ...v.indentation };
  if (chosen.has('indentOverrides') && v.indentOverrides) {
    const merged: IndentOverrides = { ...current.indentOverrides };
    for (const [language, override] of Object.entries(v.indentOverrides) as [
      keyof IndentOverrides,
      IndentOverrides[keyof IndentOverrides],
    ][])
      merged[language] = { ...merged[language], ...override };
    patch.indentOverrides = merged;
  }
  const keymap = chosen.has('keymap') && plan.keymap ? plan.keymap : current.keymap;
  if (keymap !== current.keymap) patch.keymap = keymap;
  if (chosen.has('bindings')) {
    const merged: ShortcutOverrides = { ...current.keyOverrides };
    for (const [id, shortcut] of Object.entries(plan.bindings) as [
      ShortcutId,
      ShortcutOverrides[ShortcutId],
    ][]) {
      if (sameShortcut(shortcut ?? null, presetShortcut(keymap, id))) delete merged[id];
      else merged[id] = shortcut;
    }
    patch.keyOverrides = merged;
  }
  return patch;
}

/* ── Helpers shared by the readers ───────────────────────────────────────── */

/** Font of the code from a font family list (`'Cascadia Code', Consolas, monospace`). */
export function codeFontOf(family: string): CodeFont | null {
  const first = family
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
  if (first.startsWith('cascadia')) return 'cascadia';
  if (first.startsWith('jetbrains mono')) return 'jetbrains';
  if (first.startsWith('fira code') || first.startsWith('fira mono')) return 'fira';
  if (
    [
      'consolas',
      'menlo',
      'monaco',
      'sf mono',
      'monospace',
      'courier new',
      'ui-monospace',
      'droid sans mono',
      'liberation mono',
      'dejavu sans mono',
      'ubuntu mono',
    ].includes(first)
  )
    return 'system';
  return null;
}

/** A size of the code kept within Baku's range (10–20 px, half pixels). */
export const clampCodeSize = (px: number) => Math.min(20, Math.max(10, Math.round(px * 2) / 2));

/** Theme names of other IDEs → Baku's palettes. */
const THEME_NAMES: [RegExp, string][] = [
  [/high contrast.*light|light.*high contrast/i, 'high-contrast-light'],
  [/high contrast/i, 'high-contrast-dark'],
  [/solarized.*light/i, 'solarized-light'],
  [/solarized/i, 'solarized-dark'],
  [/github.*light/i, 'github-light'],
  [/github/i, 'github-dark'],
  [/one dark/i, 'one-dark'],
  [/nord/i, 'nord'],
  [/darcula/i, 'darcula'],
  [/intellij|jetbrains light|light with light header/i, 'intellij-light'],
  [
    /^(default )?(light( modern| \+|\+)?|quiet light|visual studio light|vs light|blue)$/i,
    'vs-light',
  ],
  [
    /^(default )?(dark( modern| \+|\+)?|visual studio dark|vs dark|abyss|monokai.*|tomorrow night.*)$/i,
    'vs-dark',
  ],
];

/** Baku's theme for another IDE's theme name; `kind` guessed from the name otherwise. */
export function themeOf(name: string): { kind: ThemeKind; id: string | null } {
  const found = THEME_NAMES.find(([pattern]) => pattern.test(name.trim()))?.[1];
  const info = THEMES.find((theme) => theme.id === found);
  if (info) return { kind: info.kind, id: info.id };
  return { kind: /light|day|latte|white/i.test(name) ? 'light' : 'dark', id: null };
}

/** Values for a single theme name: the mode of its family, and its palette when Baku has one. */
export function themeValues(
  name: string,
): Pick<ImportValues, 'theme' | 'darkTheme' | 'lightTheme'> {
  const { kind, id } = themeOf(name);
  return {
    theme: kind,
    ...(id ? (kind === 'dark' ? { darkTheme: id } : { lightTheme: id }) : {}),
  };
}

/** Text sizes of Baku (lib: store/settings.ts `TEXT_SCALES`): the nearest to a zoom factor. */
export function nearestScale(factor: number, scales: readonly number[]): number {
  return scales.reduce((best, s) => (Math.abs(s - factor) < Math.abs(best - factor) ? s : best));
}
