// From Gitsune ae9906a `src/store/settings.ts`; differences: English comments, only the
// appearance and general fields (no Git, AI or spelling settings), `textScale` and `strongFocus`
// from Makeneko 08ae795, row heights for IDE trees, editor display and indentation (issue #63),
// persisted under `baku.settings`.
import { isOccasion, type FeastCalendar, type Hemisphere, type Occasion } from '@bestiaire/seasons';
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
import { bindingsOf, isKeymapId, validOverrides, type KeymapId } from '../lib/keymaps';
import { useShortcutBindings, type ShortcutOverrides } from '../lib/shortcuts';
import {
  DEFAULT_INDENT,
  DEFAULT_OVERRIDES,
  INDENT_GUIDES,
  validIndent,
  validIndentOverrides,
  validRulers,
  WHITESPACE_MODES,
  type IndentGuides,
  type IndentOverrides,
  type IndentSettings,
  type WhitespaceMode,
} from '../lib/textRules';
import { OUTLINE_SORTS, type OutlineSort } from '../lib/outline';
import { DEFAULT_THEMES } from '../lib/themes';
import type { NetfxBuild } from '../lib/types';

export type ThemeMode = 'system' | 'dark' | 'light';

/** Values of the setting "MSBuild for .NET Framework", in the order of its list. */
/** Occasion shown by the "Seasons" themes and the logo: from the date, or a chosen one. */
export type SeasonShown = 'auto' | Occasion;
export const HEMISPHERES: readonly Hemisphere[] = ['north', 'south'];
export const FEAST_CALENDARS: readonly FeastCalendar[] = ['western', 'orthodox'];

export const NETFX_BUILDS: readonly NetfxBuild[] = [
  'auto',
  'visual-studio',
  'compile-check',
  'dotnet',
];

export type Density = 'compact' | 'normal' | 'comfortable';

/**
 * Inlay hints of the editor (parameter names, inferred types): always, while Ctrl+Alt (⌃⌥) is
 * held, or never (Monaco's `inlayHints.enabled`: `on`, `offUnlessPressed`, `off`).
 */
export const INLAY_HINTS = ['on', 'pressed', 'off'] as const;
export type InlayHints = (typeof INLAY_HINTS)[number];

/** Warning levels of arduino-cli's `compile --warnings`, in the order of the list. */
export const ARDUINO_WARNINGS = ['none', 'default', 'more', 'all'] as const;
export type ArduinoWarnings = (typeof ARDUINO_WARNINGS)[number];

/** Saved board manager URLs repaired: `http(s)` addresses only, once each. */
export const validUrls = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(value.filter((u): u is string => typeof u === 'string').map((u) => u.trim())),
      ].filter((u) => /^https?:\/\/\S+$/i.test(u))
    : [];

/** Minimap of the editor (issue #71): shown, its side, its size (Monaco's `minimap.size`). */
export interface MinimapSettings {
  enabled: boolean;
  side: 'right' | 'left';
  size: 'proportional' | 'fill' | 'fit';
}
export const MINIMAP_SIZES: readonly MinimapSettings['size'][] = ['proportional', 'fill', 'fit'];
const DEFAULT_MINIMAP: MinimapSettings = { enabled: true, side: 'right', size: 'proportional' };

/** A saved minimap setting repaired (hand-edited, older version). */
const validMinimap = (value: Partial<MinimapSettings> | undefined): MinimapSettings => ({
  enabled: typeof value?.enabled === 'boolean' ? value.enabled : DEFAULT_MINIMAP.enabled,
  side: value?.side === 'left' ? 'left' : 'right',
  size: MINIMAP_SIZES.includes(value?.size as MinimapSettings['size'])
    ? (value!.size as MinimapSettings['size'])
    : 'proportional',
});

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
   * Seasons and holidays (@bestiaire/seasons): occasion of the "Seasons" themes and of the logo,
   * `auto` from the date (Christmas, New Year, Easter, otherwise the season).
   */
  seasonShown: SeasonShown;
  /** Hemisphere of the seasons (the south inverts them; the holidays keep their dates). */
  seasonHemisphere: Hemisphere;
  /** Calendar of the holidays: Western, or Orthodox (Easter, Christmas on 7 January). */
  seasonCalendar: FeastCalendar;
  /** Animated sky of the "Seasons" themes (snow, petals…), never without animations. */
  seasonalSky: boolean;
  /** Accessory of the occasion on the logo (Santa hat…), whatever the theme. */
  seasonalLogo: boolean;
  /**
   * Workspaces in main tabs (ADR 0009): opening a solution opens a new tab. Off: it replaces
   * the workspace of the current tab, as a single window.
   */
  workspaceTabs: boolean;
  /** Order of the explorer's Solution view: by name (default) or as in the solution file. */
  solutionSort: 'name' | 'file';
  /** Related files nested under their main file in the explorer (issue #61). */
  fileNesting: boolean;
  /** Shell of the new terminals (id of `Shell`); empty: the detected default one. */
  defaultShell: string;
  /**
   * MSBuild for .NET Framework projects (issues #37, #69): Visual Studio's on Windows when found
   * (`auto`), the compile check (.NET SDK alone, outputs in Baku's cache), or `dotnet build`.
   */
  netfxBuild: NetfxBuild;
  /**
   * Fast up-to-date check (as Visual Studio's): a start does not run `dotnet build` when no
   * input of the project changed since its last successful build.
   */
  upToDateCheck: boolean;
  /**
   * Debugging (issue #73): only the user's code is stepped into, and exceptions break where it
   * does not handle them (netcoredbg `justMyCode`, js-debug's `skipFiles` of `node_modules`).
   */
  justMyCode: boolean;
  /** Error List (issue #40): column sorted and its direction. */
  errorListSort: ErrorListSort;
  /** Error List: grouping of the diagnostics. */
  errorListGroup: GroupBy;
  /** Error List: widths of the columns in px (the description takes the rest). */
  errorListColumns: ErrorListColumns;
  /** Keymap preset (issue #28): Baku's own bindings, Rider or Visual Studio. */
  keymap: KeymapId;
  /** The user's own bindings, over the preset (`null`: unbound). */
  keyOverrides: ShortcutOverrides;
  /** The keymap was chosen (or the choice dismissed) on the start page, at the first start. */
  keymapChosen: boolean;
  /** Documents formatted by their language server before they are saved (issue #50). */
  formatOnSave: boolean;
  /** Whitespace drawn in the editor (issue #63): spaces as dots, tabs as arrows. */
  whitespace: WhitespaceMode;
  /** Control characters and invisible Unicode (zero-width, no-break spaces) marked. */
  invisibleCharacters: boolean;
  /** Indentation guides: none, plain, or coloured by bracket pair. */
  indentGuides: IndentGuides;
  /** Parameter names and inferred types from the language servers, in the code. */
  inlayHints: InlayHints;
  /** Code lenses above types and members: references (servers), tests (Baku). */
  codeLens: boolean;
  /** Vertical rulers at these columns. */
  rulers: number[];
  /** Indentation and save rules of every document (`.editorconfig` and languages win). */
  indentation: IndentSettings;
  /** Indentation and save rules per language, over `indentation`. */
  indentOverrides: IndentOverrides;
  /** Outline panel (issue #70): the symbol under the cursor is highlighted and revealed. */
  outlineFollowCursor: boolean;
  /** Outline panel: order of the symbols (position in the document, name or kind). */
  outlineSort: OutlineSort;
  /**
   * Git integration (issue #75): off, Baku never opens a repository (no status, no gutter, no
   * branch, no history); a folder outside a repository is never looked at beyond its `.git`.
   */
  gitEnabled: boolean;
  /** Git (issue #75): lines changed against HEAD in the gutter; blame of the cursor's line. */
  gitGutter: boolean;
  gitBlameLine: boolean;
  /** Git (issue #75): the last change and the authors of a member, beside its code lenses. */
  gitCodeLens: boolean;
  /** Minimap of the editor (issue #71). */
  minimap: MinimapSettings;
  /** Open editors of each workspace reopened with it (issue #71). */
  restoreEditors: boolean;
  /**
   * Boards (ADR 0019, decision E3): arduino-cli keeps its cores and libraries in a folder of
   * Baku's own instead of the standard Arduino15 folder shared with Arduino IDE 2.
   */
  arduinoPrivateData: boolean;
  /** gcc warning level of a Verify (`--warnings`). */
  arduinoWarnings: ArduinoWarnings;
  /** Additional board manager URLs (third-party cores), passed to arduino-cli. */
  arduinoAdditionalUrls: string[];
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
      seasonShown: 'auto',
      seasonHemisphere: 'north',
      seasonCalendar: 'western',
      seasonalSky: true,
      seasonalLogo: true,
      workspaceTabs: true,
      solutionSort: 'name',
      fileNesting: true,
      defaultShell: '',
      netfxBuild: 'auto',
      upToDateCheck: true,
      justMyCode: true,
      errorListSort: DEFAULT_SORT,
      errorListGroup: 'none',
      errorListColumns: DEFAULT_COLUMNS,
      keymap: 'baku',
      keyOverrides: {},
      keymapChosen: false,
      formatOnSave: false,
      whitespace: 'selection',
      invisibleCharacters: true,
      indentGuides: 'plain',
      inlayHints: 'on',
      codeLens: true,
      rulers: [],
      indentation: DEFAULT_INDENT,
      indentOverrides: DEFAULT_OVERRIDES,
      outlineFollowCursor: true,
      outlineSort: 'position',
      gitEnabled: true,
      gitGutter: true,
      gitBlameLine: false,
      gitCodeLens: true,
      minimap: DEFAULT_MINIMAP,
      restoreEditors: true,
      arduinoPrivateData: false,
      arduinoWarnings: 'default',
      arduinoAdditionalUrls: [],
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
        // The compile check turned off before #69 (`netfxCompileCheck`) is the usual build.
        const offBefore = (saved as { netfxCompileCheck?: boolean } | null)?.netfxCompileCheck;
        return {
          ...state,
          netfxBuild: NETFX_BUILDS.includes(state.netfxBuild)
            ? state.netfxBuild
            : offBefore === false
              ? 'dotnet'
              : 'auto',
          errorListColumns: validColumns(state.errorListColumns),
          keymap: isKeymapId(state.keymap) ? state.keymap : 'baku',
          keyOverrides: validOverrides(state.keyOverrides),
          whitespace: WHITESPACE_MODES.includes(state.whitespace) ? state.whitespace : 'selection',
          indentGuides: INDENT_GUIDES.includes(state.indentGuides) ? state.indentGuides : 'plain',
          inlayHints: INLAY_HINTS.includes(state.inlayHints) ? state.inlayHints : 'on',
          codeLens: state.codeLens !== false,
          rulers: validRulers(state.rulers),
          indentation: validIndent(state.indentation),
          indentOverrides: validIndentOverrides(state.indentOverrides),
          outlineSort: OUTLINE_SORTS.includes(state.outlineSort) ? state.outlineSort : 'position',
          minimap: validMinimap(state.minimap),
          arduinoWarnings: ARDUINO_WARNINGS.includes(state.arduinoWarnings)
            ? state.arduinoWarnings
            : 'default',
          arduinoAdditionalUrls: validUrls(state.arduinoAdditionalUrls),
          seasonShown:
            state.seasonShown === 'auto' || isOccasion(state.seasonShown)
              ? state.seasonShown
              : 'auto',
          seasonHemisphere: HEMISPHERES.includes(state.seasonHemisphere)
            ? state.seasonHemisphere
            : 'north',
          seasonCalendar: FEAST_CALENDARS.includes(state.seasonCalendar)
            ? state.seasonCalendar
            : 'western',
        };
      },
    },
  ),
);

/**
 * Key bindings in force (preset + the user's own) pushed to `useShortcutBindings`, at start-up
 * (the saved settings are already read: `localStorage` is synchronous) and on each change.
 */
const applyBindings = ({ keymap, keyOverrides }: SettingsState) =>
  useShortcutBindings.getState().setOverrides(bindingsOf(keymap, keyOverrides));
applyBindings(useSettings.getState());
useSettings.subscribe((state, previous) => {
  if (state.keymap !== previous.keymap || state.keyOverrides !== previous.keyOverrides)
    applyBindings(state);
});

/** Whitespace mode before "Show whitespace" turned it to `all` (this session). */
let whitespaceBefore: WhitespaceMode = 'selection';

/**
 * "Show whitespace" (issue #63: palette, editor shortcut): every space and tab drawn, or back to
 * the mode chosen before.
 */
export function toggleWhitespace() {
  const { whitespace, set } = useSettings.getState();
  if (whitespace !== 'all') {
    whitespaceBefore = whitespace;
    set({ whitespace: 'all' });
  } else set({ whitespace: whitespaceBefore === 'all' ? 'selection' : whitespaceBefore });
}
