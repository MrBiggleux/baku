// From Gitsune ae9906a `src/store/settings.ts`; differences: English comments, only the
// appearance and general fields (no Git, AI or spelling settings), `textScale` and `strongFocus`
// from Makeneko 08ae795, row heights for IDE trees, persisted under `baku.settings`.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { systemLanguage, type Language } from '../i18n/languages';
import {
  DEFAULT_COLUMNS,
  DEFAULT_SORT,
  validColumns,
  type ErrorListColumns,
  type ErrorListSort,
  type GroupBy,
} from '../lib/errorList';
import { DEFAULT_THEMES } from '../lib/themes';

export type ThemeMode = 'system' | 'dark' | 'light';

export type Density = 'compact' | 'normal' | 'comfortable';

/** Fonts of the code (editor, terminal, diffs). */
export const CODE_FONTS = {
  system: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  cascadia: '"Cascadia Code", "Cascadia Mono", ui-monospace, monospace',
  jetbrains: '"JetBrains Mono", ui-monospace, monospace',
  fira: '"Fira Code", ui-monospace, monospace',
};
export type CodeFont = keyof typeof CODE_FONTS;

/** Height of a row (trees, lists), in px, by density: close to VS Code and Rider. */
export const ROW_HEIGHTS: Record<Density, number> = { compact: 22, normal: 26, comfortable: 32 };

/** Text sizes offered (zoom of the whole UI, from Makeneko). */
export const TEXT_SCALES = [0.9, 1, 1.15, 1.3];

export interface SettingsState {
  /** UI language (default: the system one if available, otherwise English). */
  language: Language;
  theme: ThemeMode;
  darkTheme: string;
  lightTheme: string;
  /** Custom accent colour (empty: the theme's own). */
  accent: string;
  /**
   * High contrast theme when the system asks for one (macOS "Increase contrast", Windows
   * contrast themes…), instead of the chosen theme.
   */
  systemContrast: boolean;
  density: Density;
  codeFont: CodeFont;
  codeSize: number;
  /** Text size: zoom of the whole UI (1 = 100 %). */
  textScale: number;
  /** Thick focus outline on the active element when navigating with the keyboard. */
  strongFocus: boolean;
  /** UI animations (also off when the system reduces motion). */
  animations: boolean;
  /**
   * Workspaces in main tabs (ADR 0009): opening a solution opens a new tab. Off: it replaces
   * the workspace of the current tab, as a single window.
   */
  workspaceTabs: boolean;
  /** Order of the explorer's Solution view: by name (default) or as in the solution file. */
  solutionSort: 'name' | 'file';
  /** Shell of the new terminals (id of `Shell`); empty: the detected default one. */
  defaultShell: string;
  /** Error List (issue #40): column sorted and its direction. */
  errorListSort: ErrorListSort;
  /** Error List: grouping of the diagnostics. */
  errorListGroup: GroupBy;
  /** Error List: widths of the columns in px (the description takes the rest). */
  errorListColumns: ErrorListColumns;
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const useSettings = create<SettingsState>()(
  // React tip: `persist` saves the store in `localStorage` and restores it at start-up; the
  // functions (`set`) are not saved, only the data.
  persist(
    (set) => ({
      language: systemLanguage(),
      theme: 'system',
      darkTheme: DEFAULT_THEMES.dark,
      lightTheme: DEFAULT_THEMES.light,
      accent: '',
      systemContrast: true,
      density: 'normal',
      codeFont: 'system',
      codeSize: 13,
      textScale: 1,
      strongFocus: false,
      animations: true,
      workspaceTabs: true,
      solutionSort: 'name',
      defaultShell: '',
      errorListSort: DEFAULT_SORT,
      errorListGroup: 'none',
      errorListColumns: DEFAULT_COLUMNS,
      set: (patch) => set(patch),
    }),
    {
      name: 'baku.settings',
      // Bump it and add a step to `migrate` when a saved field changes meaning.
      version: 1,
      migrate: (state) => state as SettingsState,
      // Saved widths repaired (hand-edited or from an older column set); new fields take
      // their default through the shallow merge of `persist`.
      merge: (saved, current) => {
        const state = { ...current, ...(saved as Partial<SettingsState>) };
        return { ...state, errorListColumns: validColumns(state.errorListColumns) };
      },
    },
  ),
);
