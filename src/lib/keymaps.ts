// Keymap presets (issue #28): Baku's own bindings (close to VS Code), Rider and Visual Studio,
// plus the user's own bindings on top of the chosen preset. Pure data and functions: the
// bindings in force are pushed to `useShortcutBindings` by store/settings.ts, and the editor
// shortcuts to Monaco by editor/keybindings.ts.
import {
  comboStrokes,
  isModifierKey,
  SHORTCUTS,
  type Combo,
  type KeyEventLike,
  type Shortcut,
  type ShortcutId,
  type ShortcutOverrides,
  type Stroke,
} from './shortcuts';

export const KEYMAP_IDS = ['baku', 'rider', 'visual-studio'] as const;
export type KeymapId = (typeof KEYMAP_IDS)[number];

/** Names of the presets (product names, the same in every language). */
export const KEYMAP_NAMES: Record<KeymapId, string> = {
  baku: 'Baku (VS Code)',
  rider: 'Rider',
  'visual-studio': 'Visual Studio',
};

/**
 * Where a shortcut acts: anywhere in the window (`global`, registered commands), or only while
 * the editor, the explorer tree or a terminal has the focus. Two shortcuts with the same keys
 * conflict when their scopes overlap (`global` overlaps every other one).
 */
export type ShortcutScope = 'global' | 'editor' | 'explorer' | 'terminal';

export const SHORTCUT_SCOPES: Record<ShortcutId, ShortcutScope> = {
  commandPalette: 'global',
  quickOpen: 'global',
  settings: 'global',
  help: 'global',
  toggleSidebar: 'global',
  togglePanel: 'global',
  newTerminal: 'global',
  findInFiles: 'global',
  build: 'global',
  debugStart: 'global',
  debugStop: 'global',
  debugRestart: 'global',
  debugPause: 'global',
  stepOver: 'global',
  stepInto: 'global',
  stepOut: 'global',
  // The line of the editor's cursor.
  toggleBreakpoint: 'editor',
  runWithoutDebugging: 'global',
  runToCursor: 'editor',
  setNextStatement: 'editor',
  save: 'global',
  closeTab: 'global',
  newWorkspaceTab: 'global',
  newNote: 'global',
  closeWorkspaceTab: 'global',
  nextWorkspaceTab: 'global',
  previousWorkspaceTab: 'global',
  terminalCopy: 'terminal',
  terminalPaste: 'terminal',
  terminalFind: 'terminal',
  terminalSplit: 'terminal',
  renameFile: 'explorer',
  deleteFile: 'explorer',
  cutFile: 'explorer',
  copyFile: 'explorer',
  pasteFile: 'explorer',
  itemProperties: 'explorer',
  triggerSuggest: 'editor',
  parameterHints: 'editor',
  goToDefinition: 'editor',
  peekDefinition: 'editor',
  goToImplementation: 'editor',
  findReferences: 'editor',
  rename: 'editor',
  nextProblem: 'editor',
  goToLine: 'editor',
  goToSymbol: 'editor',
  navigateBack: 'global',
  navigateForward: 'global',
  find: 'editor',
  replace: 'editor',
  toggleLineComment: 'editor',
  addLineComment: 'editor',
  removeLineComment: 'editor',
  blockComment: 'editor',
  duplicateLine: 'editor',
  deleteLine: 'editor',
  moveLineUp: 'editor',
  moveLineDown: 'editor',
  expandSelection: 'editor',
  shrinkSelection: 'editor',
  addCursorAbove: 'editor',
  addCursorBelow: 'editor',
  addNextOccurrence: 'editor',
  selectAllOccurrences: 'editor',
  codeActions: 'editor',
  formatDocument: 'editor',
  formatSelection: 'editor',
  searchEverywhere: 'global',
  toggleWhitespace: 'editor',
  replaceInFiles: 'global',
  splitEditor: 'global',
  moveEditorToNextGroup: 'global',
  moveEditorToPreviousGroup: 'global',
  pinTab: 'global',
  nextChange: 'global',
  previousChange: 'global',
};

/**
 * Monaco command run by each editor shortcut (back and forward, the navigation history across
 * files, are commands of the window: lib/appCommands.ts; rename is Baku's own action,
 * src/editor/rename.ts). A command missing from the loaded editor features (rename, until a language server provides
 * it) keeps its keys in the table but is not bound.
 */
export const EDITOR_COMMANDS: Partial<Record<ShortcutId, string>> = {
  triggerSuggest: 'editor.action.triggerSuggest',
  parameterHints: 'editor.action.triggerParameterHints',
  goToDefinition: 'editor.action.revealDefinition',
  peekDefinition: 'editor.action.peekDefinition',
  goToImplementation: 'editor.action.goToImplementation',
  findReferences: 'editor.action.goToReferences',
  rename: 'baku.rename',
  toggleBreakpoint: 'baku.toggleBreakpoint',
  runToCursor: 'baku.runToCursor',
  setNextStatement: 'baku.setNextStatement',
  nextProblem: 'editor.action.marker.nextInFiles',
  goToLine: 'editor.action.gotoLine',
  goToSymbol: 'editor.action.quickOutline',
  find: 'actions.find',
  replace: 'editor.action.startFindReplaceAction',
  toggleLineComment: 'editor.action.commentLine',
  addLineComment: 'editor.action.addCommentLine',
  removeLineComment: 'editor.action.removeCommentLine',
  blockComment: 'editor.action.blockComment',
  duplicateLine: 'editor.action.duplicateSelection',
  deleteLine: 'editor.action.deleteLines',
  moveLineUp: 'editor.action.moveLinesUpAction',
  moveLineDown: 'editor.action.moveLinesDownAction',
  expandSelection: 'editor.action.smartSelect.expand',
  shrinkSelection: 'editor.action.smartSelect.shrink',
  addCursorAbove: 'editor.action.insertCursorAbove',
  addCursorBelow: 'editor.action.insertCursorBelow',
  addNextOccurrence: 'editor.action.addSelectionToNextFindMatch',
  selectAllOccurrences: 'editor.action.selectHighlights',
  // Baku's own action (src/editor/codeActions.ts): Monaco's `editor.action.quickFix` keeps Ctrl+.
  codeActions: 'baku.codeActions',
  formatDocument: 'editor.action.formatDocument',
  formatSelection: 'editor.action.formatSelection',
  // Baku's own action (src/editor/whitespace.ts): the setting of every editor.
  toggleWhitespace: 'baku.toggleWhitespace',
};

const F = (key: string, mods: Omit<Stroke, 'key'> = {}): Stroke => ({ ...mods, key });

/**
 * Presets: only what differs from `SHORTCUTS` (Baku's bindings). References: the default
 * keymaps of JetBrains Rider ("Rider" on Windows / Linux, "Rider (macOS)") and of Visual Studio
 * 2022 (General settings). A binding of the reference that would collide with another one of
 * Baku (closing a file and a workspace tab, both Ctrl+F4) gets the nearest free combination.
 */
export const KEYMAPS: Record<KeymapId, ShortcutOverrides> = {
  baku: {},
  rider: {
    commandPalette: { mod: true, shift: true, key: 'A' }, // Find Action
    quickOpen: { mod: true, shift: true, key: 'N', mac: F('O', { mod: true, shift: true }) },
    settings: { mod: true, alt: true, key: 'S', mac: F(',', { mod: true }) },
    toggleSidebar: {
      alt: true,
      key: '1',
      code: 'Digit1',
      mac: { mod: true, key: '1', code: 'Digit1' },
    },
    togglePanel: {
      alt: true,
      key: '4',
      code: 'Digit4',
      mac: { mod: true, key: '4', code: 'Digit4' },
    },
    newTerminal: { alt: true, key: 'F12' },
    build: { mod: true, key: 'F9' }, // Build Solution
    // Debugging: Resume Program (F9, which also starts here), Stop, Rerun, Step Over / Into / Out,
    // Toggle Line Breakpoint.
    debugStart: { key: 'F9', mac: F('R', { mod: true, alt: true }) },
    debugStop: { mod: true, key: 'F2' },
    debugRestart: { mod: true, key: 'F5' },
    stepOver: { key: 'F8' },
    stepInto: { key: 'F7' },
    stepOut: { shift: true, key: 'F8' },
    toggleBreakpoint: { mod: true, key: 'F8' },
    // Run (Shift+F10, ⌃R), Run to Cursor (Alt+F9, ⌥F9), Set Next Statement (Rider's own).
    runWithoutDebugging: { shift: true, key: 'F10', mac: F('R', { ctrl: true }) },
    runToCursor: { alt: true, key: 'F9' },
    closeTab: { ctrl: true, key: 'F4', mac: F('W', { mod: true }) },
    closeWorkspaceTab: {
      ctrl: true,
      shift: true,
      key: 'F4',
      mac: F('W', { mod: true, shift: true }),
    },
    renameFile: { shift: true, key: 'F6' },
    parameterHints: { mod: true, key: 'P' },
    goToDefinition: { mod: true, key: 'B' },
    peekDefinition: { mod: true, shift: true, key: 'I', mac: F('Space', { alt: true }) },
    goToImplementation: { mod: true, alt: true, key: 'B' },
    findReferences: { alt: true, key: 'F7' }, // Find Usages
    rename: { shift: true, key: 'F6' },
    nextProblem: { key: 'F2' }, // Next Highlighted Error
    goToLine: { mod: true, key: 'G', mac: F('L', { mod: true }) },
    goToSymbol: { mod: true, key: 'F12' }, // File Structure
    navigateBack: { mod: true, alt: true, key: 'ArrowLeft', mac: F('[', { mod: true }) },
    navigateForward: { mod: true, alt: true, key: 'ArrowRight', mac: F(']', { mod: true }) },
    replace: { mod: true, key: 'R' },
    blockComment: {
      mod: true,
      shift: true,
      key: '/',
      code: 'Slash',
      mac: { mod: true, alt: true, key: '/', code: 'Slash' },
    },
    // Ctrl+K is Commit in Rider.
    addLineComment: null,
    removeLineComment: null,
    duplicateLine: { mod: true, key: 'D' },
    deleteLine: { mod: true, key: 'Y', mac: F('Backspace', { mod: true }) },
    moveLineUp: { alt: true, shift: true, key: 'ArrowUp' },
    moveLineDown: { alt: true, shift: true, key: 'ArrowDown' },
    expandSelection: { mod: true, key: 'W', mac: F('ArrowUp', { alt: true }) }, // Extend Selection
    shrinkSelection: { mod: true, shift: true, key: 'W', mac: F('ArrowDown', { alt: true }) },
    addNextOccurrence: { alt: true, key: 'J', mac: F('G', { ctrl: true }) },
    selectAllOccurrences: {
      mod: true,
      alt: true,
      shift: true,
      key: 'J',
      mac: F('G', { ctrl: true, mod: true }),
    },
    // Reformat Code (also the selection's: no separate shortcut).
    formatDocument: { mod: true, alt: true, key: 'L' },
    formatSelection: null,
    // Ctrl+R is Replace in Rider, which has no key for "Show Whitespaces".
    toggleWhitespace: null,
    replaceInFiles: { mod: true, shift: true, key: 'R' }, // Replace in Files
    // Rider has no keys for these (Ctrl+Alt+arrows are back / forward, Ctrl+K is Commit): the
    // tab menu and the palette.
    moveEditorToNextGroup: null,
    moveEditorToPreviousGroup: null,
    pinTab: null,
  },
  'visual-studio': {
    // Feature search; ⌘Q quits an application on macOS, so ⇧⌘P stays there.
    commandPalette: { mod: true, key: 'Q', mac: F('P', { mod: true, shift: true }) },
    searchEverywhere: { mod: true, key: 'T' }, // Go To All
    quickOpen: { mod: true, shift: true, key: 'T' }, // Go To File
    newWorkspaceTab: { mod: true, shift: true, key: 'N' }, // New Project
    toggleSidebar: { mod: true, alt: true, key: 'L' }, // Solution Explorer
    togglePanel: { mod: true, alt: true, key: 'O' }, // Output
    newTerminal: { ctrl: true, key: '`', code: 'Backquote' }, // View.Terminal
    debugPause: { mod: true, alt: true, key: 'Pause' }, // Debug.BreakAll
    closeTab: { ctrl: true, key: 'F4', mac: F('W', { mod: true }) },
    closeWorkspaceTab: {
      ctrl: true,
      shift: true,
      key: 'F4',
      mac: F('W', { mod: true, shift: true }),
    },
    rename: { mod: true, key: 'R', chord: F('R', { mod: true }) },
    nextProblem: { mod: true, shift: true, key: 'F12' }, // View.NextError
    goToSymbol: { alt: true, key: '\\', code: 'Backslash' }, // Go To Member
    navigateBack: { mod: true, key: '-', code: 'Minus' },
    navigateForward: { mod: true, shift: true, key: '-', code: 'Minus' },
    toggleLineComment: { mod: true, key: 'K', chord: { mod: true, key: '/', code: 'Slash' } },
    blockComment: { mod: true, shift: true, key: '/', code: 'Slash' },
    duplicateLine: { mod: true, key: 'D' },
    deleteLine: { mod: true, shift: true, key: 'L' },
    expandSelection: { shift: true, alt: true, key: '=', code: 'Equal' },
    shrinkSelection: { shift: true, alt: true, key: '-', code: 'Minus' },
    addNextOccurrence: { shift: true, alt: true, key: '.', code: 'Period' },
    selectAllOccurrences: { shift: true, alt: true, key: ';', code: 'Semicolon' },
    formatDocument: { mod: true, key: 'K', chord: F('D', { mod: true }) },
  },
};

export const isKeymapId = (value: unknown): value is KeymapId =>
  typeof value === 'string' && (KEYMAP_IDS as readonly string[]).includes(value);

/** Bindings in force: the preset, then the user's own bindings over it. */
export const bindingsOf = (keymap: KeymapId, user: ShortcutOverrides): ShortcutOverrides => ({
  ...KEYMAPS[keymap],
  ...user,
});

/** Shortcut of an id with the given bindings (`null`: unbound). */
const resolve = (id: ShortcutId, bindings: ShortcutOverrides): Shortcut | null =>
  id in bindings ? (bindings[id] ?? null) : SHORTCUTS[id];

/** Combination of a shortcut on a system (`null`: unbound). */
export function comboFor(id: ShortcutId, bindings: ShortcutOverrides, mac: boolean): Combo | null {
  const shortcut = resolve(id, bindings);
  if (!shortcut) return null;
  return mac && shortcut.mac ? shortcut.mac : shortcut;
}

/** Physical key of a stroke, whatever Shift or the layout makes of the character. */
const keyOf = (stroke: Stroke) =>
  stroke.code ?? (stroke.key.length === 1 ? stroke.key.toUpperCase() : stroke.key);

/** Comparable form of a stroke: Ctrl and ⌘ are one key outside macOS. */
export function strokeId(stroke: Stroke, mac: boolean): string {
  const mods = mac
    ? `${stroke.ctrl ? 'C' : ''}${stroke.mod ? 'M' : ''}`
    : stroke.mod || stroke.ctrl
      ? 'C'
      : '';
  return `${mods}${stroke.alt ? 'A' : ''}${stroke.shift ? 'S' : ''}${stroke.double ? '2' : ''}+${keyOf(stroke)}`;
}

/** Comparable form of a combination (its strokes). */
export const comboId = (combo: Combo, mac: boolean) =>
  comboStrokes(combo)
    .map((stroke) => strokeId(stroke, mac))
    .join(' ');

const overlap = (a: ShortcutScope, b: ShortcutScope) => a === b || a === 'global' || b === 'global';

/**
 * Shortcuts that collide on a system, by id: the same keys, or a single stroke that is also
 * the start of a chord, in scopes that overlap.
 */
export function findConflicts(
  bindings: ShortcutOverrides,
  mac: boolean,
): Partial<Record<ShortcutId, ShortcutId[]>> {
  const ids = Object.keys(SHORTCUTS) as ShortcutId[];
  const combos = ids
    .map((id) => ({ id, combo: comboFor(id, bindings, mac) }))
    .filter((e): e is { id: ShortcutId; combo: Combo } => !!e.combo)
    .map(({ id, combo }) => ({
      id,
      full: comboId(combo, mac),
      first: strokeId(combo, mac),
      chord: !!combo.chord,
    }));
  const result: Partial<Record<ShortcutId, ShortcutId[]>> = {};
  for (const a of combos)
    for (const b of combos) {
      if (a.id === b.id || !overlap(SHORTCUT_SCOPES[a.id], SHORTCUT_SCOPES[b.id])) continue;
      const clash = a.full === b.full || (a.first === b.first && a.chord !== b.chord);
      if (clash) (result[a.id] ??= []).push(b.id);
    }
  return result;
}

/** Physical keys recorded by their code: the character depends on Shift and on the layout. */
const CODE_KEYS: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

/**
 * Stroke of a key press, to record a binding (`null` for a modifier pressed alone). Digits and
 * symbols keep their physical key (`code`); letters are read from the physical key too, since
 * Option changes the character on macOS (⌥J types ∆).
 */
export function strokeFromEvent(e: KeyEventLike, mac: boolean): Stroke | null {
  if (isModifierKey(e.key)) return null;
  const physical = !!e.code && (e.code in CODE_KEYS || /^(Digit\d|Key[A-Z])$/.test(e.code));
  // A dead key (accent of a French keyboard) only counts by its physical key.
  if ((e.key === 'Dead' || e.key === 'Unidentified') && !physical) return null;
  const mods: Omit<Stroke, 'key'> = {};
  if (mac) {
    if (e.metaKey) mods.mod = true;
    if (e.ctrlKey) mods.ctrl = true;
  } else if (e.ctrlKey) mods.mod = true;
  if (e.altKey) mods.alt = true;
  if (e.shiftKey) mods.shift = true;
  const code = e.code ?? '';
  if (/^Key[A-Z]$/.test(code)) return { ...mods, key: code.slice(3) };
  if (/^Digit\d$/.test(code)) return { ...mods, key: code.slice(5), code };
  if (code in CODE_KEYS) return { ...mods, key: CODE_KEYS[code], code };
  if (e.key === ' ') return { ...mods, key: 'Space' };
  return { ...mods, key: e.key.length === 1 ? e.key.toUpperCase() : e.key };
}

/** Same keys (to drop a user binding equal to the preset's). */
export const sameShortcut = (a: Shortcut | null, b: Shortcut | null) =>
  a === b ||
  (!!a &&
    !!b &&
    comboId(a, false) === comboId(b, false) &&
    comboId(a.mac ?? a, true) === comboId(b.mac ?? b, true));

/** Bindings of the preset for a shortcut (to reset the user's one). */
export const presetShortcut = (keymap: KeymapId, id: ShortcutId): Shortcut | null =>
  resolve(id, KEYMAPS[keymap]);

/**
 * User bindings read from the saved settings: unknown ids and malformed combinations dropped
 * (hand-edited file, shortcut renamed by an update).
 */
export function validOverrides(value: unknown): ShortcutOverrides {
  if (!value || typeof value !== 'object') return {};
  const validStroke = (s: unknown): s is Stroke =>
    !!s && typeof s === 'object' && typeof (s as Stroke).key === 'string' && !!(s as Stroke).key;
  const validCombo = (c: unknown): c is Combo =>
    validStroke(c) && ((c as Combo).chord === undefined || validStroke((c as Combo).chord));
  const out: ShortcutOverrides = {};
  for (const [id, shortcut] of Object.entries(value)) {
    if (!(id in SHORTCUTS)) continue;
    if (shortcut === null) out[id as ShortcutId] = null;
    else if (validCombo(shortcut)) {
      const mac = (shortcut as Shortcut).mac;
      if (mac === undefined || validCombo(mac)) out[id as ShortcutId] = shortcut as Shortcut;
    }
  }
  return out;
}

/** Key codes of Monaco (`monaco.KeyCode` member names) for the named keys of the shortcuts. */
const MONACO_NAMED: Record<string, string> = {
  ArrowUp: 'UpArrow',
  ArrowDown: 'DownArrow',
  ArrowLeft: 'LeftArrow',
  ArrowRight: 'RightArrow',
  Enter: 'Enter',
  Escape: 'Escape',
  Tab: 'Tab',
  Space: 'Space',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};
const MONACO_SYMBOLS = Object.fromEntries(Object.entries(CODE_KEYS).map(([code, k]) => [k, code]));

/** One stroke for Monaco: its modifiers and the name of its `KeyCode`. */
export interface MonacoStroke {
  ctrlCmd: boolean;
  winCtrl: boolean;
  shift: boolean;
  alt: boolean;
  keyCode: string;
}

/**
 * A stroke as Monaco sees it: `CtrlCmd` is ⌘ on macOS and Ctrl elsewhere, `WinCtrl` the Control
 * key of macOS. `null` for a key Monaco cannot bind.
 */
export function monacoStroke(stroke: Stroke, mac: boolean): MonacoStroke | null {
  const k = stroke.key;
  const keyCode =
    stroke.code && /^(Digit\d|Key[A-Z])$/.test(stroke.code)
      ? stroke.code
      : stroke.code && stroke.code in CODE_KEYS
        ? stroke.code
        : /^F([1-9]|1[0-9])$/.test(k)
          ? k
          : (MONACO_NAMED[k] ??
            (/^[A-Za-z]$/.test(k)
              ? `Key${k.toUpperCase()}`
              : /^\d$/.test(k)
                ? `Digit${k}`
                : MONACO_SYMBOLS[k]));
  if (!keyCode) return null;
  return {
    ctrlCmd: mac ? !!stroke.mod : !!(stroke.mod || stroke.ctrl),
    winCtrl: mac && !!stroke.ctrl,
    shift: !!stroke.shift,
    alt: !!stroke.alt,
    keyCode,
  };
}

/** A keybinding rule for Monaco: remove the default keys of a command, or bind new ones. */
export interface EditorRule {
  command: string;
  /** Strokes (two for a chord); none: removes every default binding of the command. */
  strokes: MonacoStroke[];
}

/**
 * Rules that give Monaco the editor shortcuts in force: every default binding of the commands
 * of `EDITOR_COMMANDS` removed, then their keys from the bindings. `available`: the commands of
 * the loaded editor features (a rule for a missing command would swallow its keys).
 */
export function editorRules(
  bindings: ShortcutOverrides,
  mac: boolean,
  available: (command: string) => boolean,
): EditorRule[] {
  const rules: EditorRule[] = [];
  for (const [id, command] of Object.entries(EDITOR_COMMANDS) as [ShortcutId, string][]) {
    if (!available(command)) continue;
    rules.push({ command: `-${command}`, strokes: [] });
    const combo = comboFor(id, bindings, mac);
    if (!combo) continue;
    const strokes = comboStrokes(combo).map((s) => monacoStroke(s, mac));
    if (strokes.every((s): s is MonacoStroke => !!s)) rules.push({ command, strokes });
  }
  return rules;
}
