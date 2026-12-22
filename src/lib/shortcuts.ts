// From Makeneko 08ae795 `src/lib/shortcuts.ts` (itself from Gitsune and Datanuki); differences:
// English comments, Baku's own shortcuts instead of Makeneko's, bindings overridable by a preset
// (`useShortcutBindings`, issue #28: Rider / Visual Studio keymaps), physical key `code` for keys
// whose character depends on Shift or the layout (`` ` ``), more named keys, key names in the
// `ui.keys` zone.
import { create } from 'zustand';
import type { Translate } from '../i18n';

/**
 * Keyboard shortcuts, adapted to the system:
 * - shown as symbols on macOS (⇧⌘P, like Apple's menus) and as translated key names on Windows
 *   and Linux (Ctrl+Maj+P);
 * - "mod" is ⌘ on macOS and Ctrl elsewhere (like `Mod-` in CodeMirror);
 * - function keys, awkward on a Mac keyboard, may have a macOS variant.
 *
 * One single source for the keys and their display: never "Ctrl+…" hard-coded in a text, use
 * `shortcutText` / `withShortcut` / `<Keys>` (components/ui.tsx).
 */

export const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
      navigator.platform ??
      navigator.userAgent,
  );

/** Windows (MSVC's messages, `.exe`…). */
export const isWindows =
  typeof navigator !== 'undefined' &&
  /Win/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
      navigator.platform ??
      navigator.userAgent,
  );

/** One key press with its modifiers. */
export interface Stroke {
  /** Ctrl (Windows, Linux) or ⌘ (macOS). */
  mod?: boolean;
  /** The Control key itself, on every system (⌃ on macOS). */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** `KeyboardEvent.key` (a letter in any case, `F1`, `Enter`, `ArrowUp`, `Space`…). */
  key: string;
  /**
   * `KeyboardEvent.code` (physical key) when the character depends on Shift or on the keyboard
   * layout: `` ` `` is `~` with Shift on a US keyboard, a dead key on a French one.
   */
  code?: string;
  /** A modifier pressed twice alone (`Shift` of Rider's Search Everywhere, issue #50). */
  double?: boolean;
}

/** A key combination: one stroke, or a chord of two (Ctrl+K Ctrl+C, as in Visual Studio). */
export interface Combo extends Stroke {
  /** Second stroke of a chord. */
  chord?: Stroke;
}

/** A shortcut, with its optional macOS variant. */
export interface Shortcut extends Combo {
  mac?: Combo;
}

/**
 * Default shortcuts of Baku (close to VS Code, which most .NET and web developers know, and to
 * Monaco's own bindings). A preset (Rider, Visual Studio: `lib/keymaps.ts`, issue #28) and the
 * user's own bindings override some of them through `useShortcutBindings`. The editor shortcuts
 * (`EDITOR_COMMANDS` of keymaps.ts) are given to Monaco (editor/keybindings.ts).
 */
export const SHORTCUTS = {
  commandPalette: { mod: true, shift: true, key: 'P' },
  quickOpen: { mod: true, key: 'P' },
  settings: { mod: true, key: ',' },
  // Help: ⇧⌘? on macOS (function keys are awkward there), like Apple's applications.
  help: { key: 'F1', mac: { mod: true, shift: true, key: '?' } },
  toggleSidebar: { mod: true, key: 'B' },
  togglePanel: { mod: true, key: 'J' },
  // ⌃⇧` on macOS too (the Control key itself), as in VS Code.
  newTerminal: { ctrl: true, shift: true, key: '`', code: 'Backquote' },
  findInFiles: { mod: true, shift: true, key: 'F' },
  // Build the solution (Visual Studio, VS Code: the default build task).
  build: { mod: true, shift: true, key: 'B' },
  // Debugging (issue #42): the keys of VS Code and Visual Studio. F5 starts, or continues a
  // paused program.
  debugStart: { key: 'F5' },
  debugStop: { shift: true, key: 'F5' },
  debugRestart: { mod: true, shift: true, key: 'F5' },
  debugPause: { key: 'F6' },
  stepOver: { key: 'F10' },
  stepInto: { key: 'F11' },
  stepOut: { shift: true, key: 'F11' },
  toggleBreakpoint: { key: 'F9' },
  // Issue #73: run without debugging, run to cursor and set next statement (Visual Studio's,
  // VS Code's Ctrl+F5).
  runWithoutDebugging: { mod: true, key: 'F5' },
  runToCursor: { mod: true, key: 'F10' },
  setNextStatement: { mod: true, shift: true, key: 'F10' },
  save: { mod: true, key: 'S' },
  closeTab: { mod: true, key: 'W' },
  // Main tabs (workspaces, ADR 0009).
  newWorkspaceTab: { mod: true, key: 'T' },
  // Notes (a scratchpad, as Notepad++'s Ctrl+N): a new note in the active tab.
  newNote: { mod: true, key: 'N' },
  closeWorkspaceTab: { ctrl: true, key: 'F4', mac: { mod: true, shift: true, key: 'W' } },
  nextWorkspaceTab: { ctrl: true, key: 'Tab' },
  previousWorkspaceTab: { ctrl: true, shift: true, key: 'Tab' },
  // Integrated terminal: Ctrl+C / Ctrl+V belong to the shell (interrupt, literal next); ⌘ on macOS.
  terminalCopy: { ctrl: true, shift: true, key: 'C', mac: { mod: true, key: 'C' } },
  terminalPaste: { ctrl: true, shift: true, key: 'V', mac: { mod: true, key: 'V' } },
  // Find in the terminal's buffer and split it (issue #73), as in VS Code.
  terminalFind: { mod: true, key: 'F' },
  // ⇧⌘5 on macOS too: ⌘\ splits the editor (issue #71).
  terminalSplit: { mod: true, shift: true, key: '5', code: 'Digit5' },
  // Explorer (issue #31), active when the tree has the focus: as in VS Code and Rider.
  renameFile: { key: 'F2' },
  deleteFile: { key: 'Delete', mac: { mod: true, key: 'Backspace' } },
  cutFile: { mod: true, key: 'X' },
  copyFile: { mod: true, key: 'C' },
  pasteFile: { mod: true, key: 'V' },
  // Properties of the selected file or project: Visual Studio's and Windows' Alt+Enter.
  itemProperties: { alt: true, key: 'Enter' },
  // Editor (Monaco commands, issue #28): VS Code's bindings, the ones Monaco has by default.
  // Code intelligence (language servers, issue #25).
  triggerSuggest: { ctrl: true, key: 'Space' },
  parameterHints: { mod: true, shift: true, key: 'Space' },
  goToDefinition: { key: 'F12' },
  peekDefinition: { alt: true, key: 'F12' },
  goToImplementation: { mod: true, key: 'F12' },
  findReferences: { shift: true, key: 'F12' },
  rename: { key: 'F2' },
  nextProblem: { key: 'F8' },
  // Navigation.
  goToLine: { mod: true, key: 'G', mac: { ctrl: true, key: 'G' } },
  goToSymbol: { mod: true, shift: true, key: 'O' },
  navigateBack: { alt: true, key: 'ArrowLeft', mac: { ctrl: true, key: '-', code: 'Minus' } },
  navigateForward: {
    alt: true,
    key: 'ArrowRight',
    mac: { ctrl: true, shift: true, key: '-', code: 'Minus' },
  },
  // Find in the file.
  find: { mod: true, key: 'F' },
  replace: { mod: true, key: 'H', mac: { mod: true, alt: true, key: 'F' } },
  // Editing.
  toggleLineComment: { mod: true, key: '/', code: 'Slash' },
  addLineComment: { mod: true, key: 'K', chord: { mod: true, key: 'C' } },
  removeLineComment: { mod: true, key: 'K', chord: { mod: true, key: 'U' } },
  blockComment: { shift: true, alt: true, key: 'A' },
  duplicateLine: { shift: true, alt: true, key: 'ArrowDown' },
  deleteLine: { mod: true, shift: true, key: 'K' },
  moveLineUp: { alt: true, key: 'ArrowUp' },
  moveLineDown: { alt: true, key: 'ArrowDown' },
  expandSelection: {
    shift: true,
    alt: true,
    key: 'ArrowRight',
    mac: { ctrl: true, shift: true, mod: true, key: 'ArrowRight' },
  },
  shrinkSelection: {
    shift: true,
    alt: true,
    key: 'ArrowLeft',
    mac: { ctrl: true, shift: true, mod: true, key: 'ArrowLeft' },
  },
  // Multiple cursors.
  addCursorAbove: { mod: true, alt: true, key: 'ArrowUp' },
  addCursorBelow: { mod: true, alt: true, key: 'ArrowDown' },
  addNextOccurrence: { mod: true, key: 'D' },
  selectAllOccurrences: { mod: true, shift: true, key: 'L' },
  // Code actions and formatting (issue #50): Alt+Enter, as Rider and Visual Studio (Monaco's
  // Ctrl+. of VS Code stays bound); formatting as in VS Code.
  codeActions: { alt: true, key: 'Enter' },
  formatDocument: { shift: true, alt: true, key: 'F' },
  formatSelection: { mod: true, key: 'K', chord: { mod: true, key: 'F' } },
  // Search everywhere (issue #50): Shift twice, as in Rider.
  searchEverywhere: { key: 'Shift', double: true },
  // Show whitespace (issue #63): Visual Studio's Ctrl+R Ctrl+W (VS Code has no default key).
  toggleWhitespace: { mod: true, key: 'R', chord: { mod: true, key: 'W' } },
  // Replace in files and editor groups (issue #71): VS Code's keys.
  replaceInFiles: { mod: true, shift: true, key: 'H' },
  splitEditor: { mod: true, key: '\\', code: 'Backslash' },
  moveEditorToNextGroup: { mod: true, alt: true, key: 'ArrowRight' },
  moveEditorToPreviousGroup: { mod: true, alt: true, key: 'ArrowLeft' },
  pinTab: { mod: true, key: 'K', chord: { shift: true, key: 'Enter' } },
  // Comparisons (compare: documents): VS Code's keys for the next and previous change.
  nextChange: { alt: true, key: 'F5' },
  previousChange: { shift: true, alt: true, key: 'F5' },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** Bindings replaced by a preset or by the user; `null` unbinds a shortcut. */
export type ShortcutOverrides = Partial<Record<ShortcutId, Shortcut | null>>;

interface BindingsState {
  overrides: ShortcutOverrides;
  setOverrides: (overrides: ShortcutOverrides) => void;
}

/**
 * Active overrides of the default bindings. React tip: a zustand store rather than a module
 * variable, so the components that show a shortcut (`<Keys>`, menus) re-render when a preset
 * changes the keys.
 */
export const useShortcutBindings = create<BindingsState>()((set) => ({
  overrides: {},
  setOverrides: (overrides) => set({ overrides }),
}));

/** Shortcut in force (default or overridden); `null` when it is unbound. */
export function shortcutOf(
  id: ShortcutId,
  overrides: ShortcutOverrides = useShortcutBindings.getState().overrides,
): Shortcut | null {
  return id in overrides ? (overrides[id] ?? null) : SHORTCUTS[id];
}

/** Combination in force on this system; `null` when the shortcut is unbound. */
export function comboOf(id: ShortcutId, mac = isMac, overrides?: ShortcutOverrides): Combo | null {
  const shortcut = shortcutOf(id, overrides);
  if (!shortcut) return null;
  return mac && shortcut.mac ? shortcut.mac : shortcut;
}

type NamedKey =
  | 'enter'
  | 'tab'
  | 'escape'
  | 'space'
  | 'insert'
  | 'delete'
  | 'backspace'
  | 'pageUp'
  | 'pageDown'
  | 'home'
  | 'end'
  | 'up'
  | 'down'
  | 'left'
  | 'right';

/** Named keys: macOS symbol, and translation key (`ui.keys.*`) elsewhere. */
const NAMED: Record<string, { mac: string; key: NamedKey }> = {
  Enter: { mac: '↩', key: 'enter' },
  Tab: { mac: '⇥', key: 'tab' },
  Escape: { mac: '⎋', key: 'escape' },
  Space: { mac: 'Space', key: 'space' },
  Insert: { mac: 'Ins', key: 'insert' },
  Delete: { mac: '⌦', key: 'delete' },
  Backspace: { mac: '⌫', key: 'backspace' },
  PageUp: { mac: '⇞', key: 'pageUp' },
  PageDown: { mac: '⇟', key: 'pageDown' },
  Home: { mac: '↖', key: 'home' },
  End: { mac: '↘', key: 'end' },
  ArrowUp: { mac: '↑', key: 'up' },
  ArrowDown: { mac: '↓', key: 'down' },
  ArrowLeft: { mac: '←', key: 'left' },
  ArrowRight: { mac: '→', key: 'right' },
};

/** Strokes of a combination: one, or two for a chord. */
export const comboStrokes = (combo: Combo): Stroke[] =>
  combo.chord ? [combo, combo.chord] : [combo];

/** Keys of one stroke, one by one (for separate `<kbd>`). */
export function comboKeys(combo: Stroke, t: Translate, mac = isMac): string[] {
  if (combo.double) {
    const key = combo.key === 'Shift' ? (mac ? '⇧' : t('ui.keys.shift')) : combo.key;
    return [key, key];
  }
  const named = NAMED[combo.key];
  if (mac) {
    return [
      ...(combo.ctrl ? ['⌃'] : []),
      ...(combo.alt ? ['⌥'] : []),
      ...(combo.shift ? ['⇧'] : []),
      ...(combo.mod ? ['⌘'] : []),
      named?.mac ?? combo.key.toUpperCase(),
    ];
  }
  return [
    ...(combo.mod || combo.ctrl ? [t('ui.keys.ctrl')] : []),
    ...(combo.alt ? [t('ui.keys.alt')] : []),
    ...(combo.shift ? [t('ui.keys.shift')] : []),
    named ? t(`ui.keys.${named.key}`) : combo.key.toUpperCase(),
  ];
}

/**
 * Combination as text: "⇧⌘S" on macOS, "Ctrl+Maj+S" elsewhere; a chord "⌘K ⌘C" or
 * "Ctrl+K, Ctrl+C".
 */
export const formatCombo = (combo: Combo, t: Translate, mac = isMac) =>
  comboStrokes(combo)
    .map((stroke) =>
      stroke.double
        ? t('ui.keys.double', { key: comboKeys(stroke, t, mac)[0] })
        : comboKeys(stroke, t, mac).join(mac ? '' : '+'),
    )
    .join(mac ? ' ' : ', ');

/**
 * Taps of a modifier alone (`double` shortcuts): call it with every `keydown` and `keyup` of
 * the window; returns the modifier tapped twice within `interval` ms (nothing else pressed in
 * between, each tap short), once.
 */
export function doubleTapDetector(interval = 400) {
  let down: { key: string; at: number } | null = null;
  let last: { key: string; at: number } | null = null;
  return (e: KeyEventLike & { type: string; timeStamp: number; repeat?: boolean }) => {
    const alone = isModifierKey(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.type === 'keydown') {
      if (e.repeat) return null;
      down = alone ? { key: e.key, at: e.timeStamp } : null;
      if (!alone) last = null;
      return null;
    }
    if (!down || down.key !== e.key || e.timeStamp - down.at > interval) {
      down = null;
      return null;
    }
    down = null;
    if (last?.key === e.key && e.timeStamp - last.at <= interval) {
      last = null;
      return e.key;
    }
    last = { key: e.key, at: e.timeStamp };
    return null;
  };
}

/** Named shortcut as text, for this system; empty when it is unbound. */
export function shortcutText(id: ShortcutId, t: Translate, mac = isMac): string {
  const combo = comboOf(id, mac);
  return combo ? formatCombo(combo, t, mac) : '';
}

/** Label followed by the shortcut between parentheses (tooltips of the buttons). */
export function withShortcut(label: string, id: ShortcutId, t: Translate): string {
  const text = shortcutText(id, t);
  return text ? `${label} (${text})` : label;
}

/** "mod" key of a keyboard event: ⌘ on macOS (Ctrl stays the Control key there), Ctrl elsewhere. */
export const hasMod = (e: { ctrlKey: boolean; metaKey: boolean }, mac = isMac) =>
  mac ? e.metaKey : e.ctrlKey;

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Does the keyboard event match one stroke (on this system)? */
export function strokeMatches(e: KeyEventLike, combo: Stroke, mac = isMac): boolean {
  const expected = combo.key === 'Space' ? ' ' : combo.key;
  const same = combo.code
    ? e.code === combo.code
    : expected.length === 1
      ? e.key.toUpperCase() === expected.toUpperCase()
      : e.key === expected;
  if (!same || !!combo.alt !== e.altKey) return false;
  // A symbol typed with Shift (`?` of ⇧⌘?) carries Shift in the event, whatever the layout.
  if (!!combo.shift !== e.shiftKey) return false;
  // macOS: ⌘ (`mod`) and Control (`ctrl`) are two keys; elsewhere, both are Ctrl.
  return mac
    ? !!combo.mod === e.metaKey && !!combo.ctrl === e.ctrlKey
    : !!(combo.mod || combo.ctrl) === e.ctrlKey && !e.metaKey;
}

/** Does the keyboard event match a single-stroke combination (never a chord)? */
export const comboMatches = (e: KeyEventLike, combo: Combo, mac = isMac): boolean =>
  !combo.chord && strokeMatches(e, combo, mac);

/**
 * A key press against a combination, knowing the first stroke of a chord already pressed
 * (`pending`): `match` runs it, `prefix` waits for the second stroke of the chord.
 */
export function chordStep(
  e: KeyEventLike,
  combo: Combo,
  pending: KeyEventLike | null,
  mac = isMac,
): 'match' | 'prefix' | null {
  if (!combo.chord) return !pending && strokeMatches(e, combo, mac) ? 'match' : null;
  if (pending)
    return strokeMatches(pending, combo, mac) && strokeMatches(e, combo.chord, mac)
      ? 'match'
      : null;
  return strokeMatches(e, combo, mac) ? 'prefix' : null;
}

/** Modifier pressed alone (before the key of a combination): never a shortcut by itself. */
export const isModifierKey = (key: string) =>
  key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta' || key === 'AltGraph';

/** Does the keyboard event match the named shortcut (on this system, with the active preset)? */
export function matches(
  e: KeyEventLike,
  id: ShortcutId,
  mac = isMac,
  overrides?: ShortcutOverrides,
): boolean {
  const combo = comboOf(id, mac, overrides);
  return !!combo && comboMatches(e, combo, mac);
}
