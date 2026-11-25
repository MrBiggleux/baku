// JetBrains Rider's settings (the configuration folder `JetBrains/Rider<version>`), read as
// Baku's settings (settingsImport.ts):
//
// - `options/keymap.xml`: the active keymap. A built-in one is mapped to Baku's nearest preset
//   (Visual Studio and ReSharper → Visual Studio, VS Code → Baku's, the others → Rider); a custom
//   one (`keymaps/<name>.xml`) takes the preset of its parent, with its own actions over it (an
//   action without shortcut: unbound);
// - `options/editor-font.xml`: the font and size of the editor;
// - `options/laf.xml` and `options/colors.scheme.xml`: the theme (dark or light, Darcula…);
// - `options/editor.xml`: whitespace shown.
//
// The files are XML; only these few elements are read, with regular expressions.
// Pure functions, tested in rider.test.ts.
import type { KeymapId } from '../keymaps';
import type { Shortcut, ShortcutId, ShortcutOverrides } from '../shortcuts';
import { parseJetBrainsKey } from './keys';
import {
  clampCodeSize,
  codeFontOf,
  emptyImport,
  themeValues,
  type SettingsImport,
} from './settingsImport';

/** The files of the configuration folder that are read (relative paths). */
export const RIDER_FILES = {
  keymap: 'options/keymap.xml',
  font: 'options/editor-font.xml',
  laf: 'options/laf.xml',
  colors: 'options/colors.scheme.xml',
  editor: 'options/editor.xml',
  keymaps: 'keymaps',
} as const;

/** What was read from the folder (absent files: `undefined`). */
export interface RiderFiles {
  keymap?: string;
  font?: string;
  laf?: string;
  colors?: string;
  editor?: string;
  /** Custom keymaps (`keymaps/*.xml`), by their file content. */
  keymaps: string[];
}

/** JetBrains actions → Baku's shortcuts. */
export const RIDER_ACTIONS: Record<string, ShortcutId> = {
  GotoAction: 'commandPalette',
  GotoFile: 'quickOpen',
  SearchEverywhere: 'searchEverywhere',
  ShowSettings: 'settings',
  ActivateProjectToolWindow: 'toggleSidebar',
  ActivateExplorerToolWindow: 'toggleSidebar',
  ActivateTerminalToolWindow: 'newTerminal',
  FindInPath: 'findInFiles',
  ReplaceInPath: 'replaceInFiles',
  BuildSolutionAction: 'build',
  CompileDirty: 'build',
  Debug: 'debugStart',
  Resume: 'debugStart',
  Stop: 'debugStop',
  Rerun: 'debugRestart',
  Pause: 'debugPause',
  StepOver: 'stepOver',
  StepInto: 'stepInto',
  StepOut: 'stepOut',
  ToggleLineBreakpoint: 'toggleBreakpoint',
  Run: 'runWithoutDebugging',
  RunToCursor: 'runToCursor',
  RiderSetNextStatement: 'setNextStatement',
  SaveAll: 'save',
  CloseContent: 'closeTab',
  CloseEditor: 'closeTab',
  CodeCompletion: 'triggerSuggest',
  ParameterInfo: 'parameterHints',
  GotoDeclaration: 'goToDefinition',
  QuickImplementations: 'peekDefinition',
  GotoImplementation: 'goToImplementation',
  FindUsages: 'findReferences',
  RenameElement: 'rename',
  GotoNextError: 'nextProblem',
  GotoLine: 'goToLine',
  FileStructurePopup: 'goToSymbol',
  Back: 'navigateBack',
  Forward: 'navigateForward',
  Find: 'find',
  Replace: 'replace',
  CommentByLineComment: 'toggleLineComment',
  CommentByBlockComment: 'blockComment',
  EditorDuplicate: 'duplicateLine',
  EditorDeleteLine: 'deleteLine',
  MoveLineUp: 'moveLineUp',
  MoveLineDown: 'moveLineDown',
  EditorSelectWord: 'expandSelection',
  EditorUnSelectWord: 'shrinkSelection',
  SelectNextOccurrence: 'addNextOccurrence',
  SelectAllOccurrences: 'selectAllOccurrences',
  EditorCloneCaretAbove: 'addCursorAbove',
  EditorCloneCaretBelow: 'addCursorBelow',
  ShowIntentionActions: 'codeActions',
  ReformatCode: 'formatDocument',
  SplitVertically: 'splitEditor',
  PinActiveTab: 'pinTab',
  PinActiveTabToggle: 'pinTab',
};

const decode = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const attribute = (tag: string, name: string) => {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match ? decode(match[1]) : null;
};

/** `<option name="X" value="…"/>` of a file. */
const option = (xml: string | undefined, name: string) => {
  if (!xml) return null;
  const tag = new RegExp(`<option\\b[^>]*\\bname="${name}"[^>]*>`).exec(xml)?.[0];
  return tag ? attribute(tag, 'value') : null;
};

/** Baku's preset for a JetBrains keymap name. */
export function presetOf(name: string): KeymapId {
  if (/visual studio|resharper/i.test(name)) return 'visual-studio';
  if (/vs ?code/i.test(name)) return 'baku';
  return 'rider';
}

/** The keymaps Rider ships (any other name is a custom keymap of `keymaps/`). */
const BUILT_IN =
  /^(\$default|default for (xwin|gnome|kde)|mac os x( 10\.5\+)?|macos( system shortcuts)?|visual studio( osx| for mac)?|vscode( osx|\s*\(macos\))?|resharper( osx| \(macos\))?|rider( osx| \(macos\))?|eclipse( \(mac os x\))?|netbeans 6\.5|emacs|sublime text( \(mac os x\))?|xcode)$/i;

interface Keymap {
  name: string;
  parent: string | null;
  actions: Map<string, Shortcut | null>;
}

/** A custom keymap file: its name, parent and actions. */
function parseKeymap(xml: string, mac: boolean, ignored: Set<string>): Keymap | null {
  const head = /<keymap\b[^>]*>/.exec(xml)?.[0];
  if (!head) return null;
  const name = attribute(head, 'name');
  if (!name) return null;
  const actions = new Map<string, Shortcut | null>();
  const re = /<action\b([^>]*?)(\/>|>([\s\S]*?)<\/action>)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const id = attribute(m[1], 'id');
    if (!id) continue;
    const body = m[3] ?? '';
    const stroke = /<keyboard-shortcut\b[^>]*>/.exec(body)?.[0];
    if (!stroke) {
      // An action listed without a keyboard shortcut: its keys were removed.
      if (!/<mouse-shortcut\b/.test(body)) actions.set(id, null);
      continue;
    }
    const first = attribute(stroke, 'first-keystroke');
    const combo = first
      ? parseJetBrainsKey(first, attribute(stroke, 'second-keystroke') ?? undefined, mac)
      : null;
    if (combo) actions.set(id, combo);
    else ignored.add(`${id}: ${first ?? ''}`);
  }
  return { name, parent: attribute(head, 'parent'), actions };
}

/** The contents of a Rider configuration folder → Baku's settings. */
export function readRiderSettings(files: RiderFiles, mac: boolean): SettingsImport {
  const plan = emptyImport('rider');
  const ignored = new Set<string>();

  // Keymap: the active one, built in or custom (its parents followed, a few levels at most).
  const activeTag = files.keymap ? /<active_keymap\b[^>]*>/.exec(files.keymap)?.[0] : undefined;
  const active = activeTag ? attribute(activeTag, 'name') : null;
  const custom = new Map<string, Keymap>();
  for (const xml of files.keymaps) {
    const keymap = parseKeymap(xml, mac, ignored);
    if (keymap) custom.set(keymap.name, keymap);
  }
  if (active) {
    const chain: Keymap[] = [];
    let name: string | null = active;
    while (name && custom.has(name) && !BUILT_IN.test(name) && chain.length < 5) {
      const keymap: Keymap = custom.get(name)!;
      chain.unshift(keymap);
      name = keymap.parent;
    }
    plan.keymap = presetOf(name ?? active);
    const bindings: ShortcutOverrides = {};
    for (const keymap of chain)
      for (const [action, shortcut] of keymap.actions) {
        const id = RIDER_ACTIONS[action];
        if (id) bindings[id] = shortcut;
        else if (shortcut) ignored.add(action);
      }
    plan.bindings = bindings;
  }
  // No active keymap: Rider's default one (keymap.xml is written only when another is chosen).
  else plan.keymap = 'rider';

  // Font of the editor.
  const family = option(files.font, 'FONT_FAMILY');
  if (family) {
    const font = codeFontOf(family);
    if (font) plan.values.codeFont = font;
    else ignored.add(`FONT_FAMILY: ${family}`);
  }
  const size = Number(option(files.font, 'FONT_SIZE_2D') ?? option(files.font, 'FONT_SIZE'));
  if (size > 0) plan.values.codeSize = clampCodeSize(size);

  // Theme: the colour scheme's name says the most (Darcula, IntelliJ Light…), then the UI theme.
  const schemeTag = files.colors
    ? /<global_color_scheme\b[^>]*>/.exec(files.colors)?.[0]
    : undefined;
  const scheme = schemeTag ? attribute(schemeTag, 'name') : null;
  const lafTag = files.laf ? /<laf\b[^>]*>/.exec(files.laf)?.[0] : undefined;
  const laf = lafTag ? (attribute(lafTag, 'themeId') ?? attribute(lafTag, 'class-name')) : null;
  const themeName = scheme && !/^_@user_/.test(scheme) ? scheme : laf;
  if (themeName) {
    // `ExperimentalDark` (the New UI's Dark), `JetBrainsLightTheme`…
    const name = themeName
      .replace(/^_@user_/, '')
      .replace(/^Experimental/, '')
      .replace(/^JetBrains(?=Light)/, 'IntelliJ ')
      .replace(/Theme$/, '');
    const named = /^dark$/i.test(name)
      ? 'Darcula'
      : /^light$/i.test(name)
        ? 'IntelliJ Light'
        : name;
    Object.assign(plan.values, themeValues(named));
  }

  // Editor: whitespace shown everywhere.
  const whitespace = option(files.editor, 'IS_WHITESPACES_SHOWN');
  if (whitespace === 'true') plan.values.whitespace = 'all';

  plan.ignored = [...ignored];
  return plan;
}
