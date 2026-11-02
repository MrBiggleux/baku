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

export interface Combo {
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
}

/** A shortcut, with its optional macOS variant. */
export interface Shortcut extends Combo {
  mac?: Combo;
}

/**
 * Default shortcuts of Baku (close to VS Code, which most .NET and web developers know). A preset
 * (Rider, Visual Studio: issue #28) only overrides some of them through `useShortcutBindings`.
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
  save: { mod: true, key: 'S' },
  closeTab: { mod: true, key: 'W' },
  // Main tabs (workspaces, ADR 0009).
  newWorkspaceTab: { mod: true, key: 'T' },
  closeWorkspaceTab: { ctrl: true, key: 'F4', mac: { mod: true, shift: true, key: 'W' } },
  nextWorkspaceTab: { ctrl: true, key: 'Tab' },
  previousWorkspaceTab: { ctrl: true, shift: true, key: 'Tab' },
  // Integrated terminal: Ctrl+C / Ctrl+V belong to the shell (interrupt, literal next); ⌘ on macOS.
  terminalCopy: { ctrl: true, shift: true, key: 'C', mac: { mod: true, key: 'C' } },
  terminalPaste: { ctrl: true, shift: true, key: 'V', mac: { mod: true, key: 'V' } },
  // Explorer (issue #31), active when the tree has the focus: as in VS Code and Rider.
  renameFile: { key: 'F2' },
  deleteFile: { key: 'Delete', mac: { mod: true, key: 'Backspace' } },
  cutFile: { mod: true, key: 'X' },
  copyFile: { mod: true, key: 'C' },
  pasteFile: { mod: true, key: 'V' },
  // Code intelligence (language servers, issue #25): Monaco's own bindings, declared here for
  // the help and the shortcut table (a preset does not change them yet).
  triggerSuggest: { ctrl: true, key: 'Space' },
  parameterHints: { mod: true, shift: true, key: 'Space' },
  goToDefinition: { key: 'F12' },
  peekDefinition: { alt: true, key: 'F12' },
  goToImplementation: { mod: true, key: 'F12' },
  findReferences: { shift: true, key: 'F12' },
  nextProblem: { key: 'F8' },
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

/** Keys of a combination, one by one (for separate `<kbd>`). */
export function comboKeys(combo: Combo, t: Translate, mac = isMac): string[] {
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

/** Combination as text: "⇧⌘S" on macOS, "Ctrl+Maj+S" elsewhere. */
export const formatCombo = (combo: Combo, t: Translate, mac = isMac) =>
  comboKeys(combo, t, mac).join(mac ? '' : '+');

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

/** Does the keyboard event match the combination (on this system)? */
export function comboMatches(e: KeyEventLike, combo: Combo, mac = isMac): boolean {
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
