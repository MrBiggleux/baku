// VS Code's user settings (`settings.json`) and key bindings (`keybindings.json`), read as Baku's
// settings (settingsImport.ts). The forks that keep VS Code's files (VSCodium, Insiders) are
// read the same way.
//
// - Settings: the editor's font, size, whitespace, guides, rulers, minimap, indentation (global
//   and per language: `"[csharp]": { "editor.tabSize": 4 }`), format on save, the theme (by name),
//   the zoom of the window, file nesting and the Git blame of the line.
// - Key bindings: each command with a Baku counterpart takes its last binding of the file; a
//   removed default (`-command`) with no new binding unbinds it. `when` clauses are not kept:
//   Baku's shortcuts have their own scopes.
//
// Pure functions, tested in vscodeSettings.test.ts.
import { EDITOR_COMMANDS } from '../keymaps';
import type { Shortcut, ShortcutId, ShortcutOverrides } from '../shortcuts';
import {
  INDENT_LANGUAGES,
  WHITESPACE_MODES,
  indentLanguageOf,
  type IndentLanguage,
  type IndentOverride,
  type IndentOverrides,
} from '../textRules';
import { isObject, parseJsonc } from './jsonc';
import { parseVscodeKey } from './keys';
import {
  clampCodeSize,
  codeFontOf,
  emptyImport,
  nearestScale,
  themeOf,
  themeValues,
  type ImportValues,
  type SettingsImport,
} from './settingsImport';

/** Text sizes of Baku (`TEXT_SCALES` of store/settings.ts, checked by the tests). */
export const SCALES = [0.9, 1, 1.15, 1.3];

/** VS Code commands → Baku's shortcuts (the editor ones from `EDITOR_COMMANDS` too). */
export const VSCODE_COMMANDS: Record<string, ShortcutId> = {
  'workbench.action.showCommands': 'commandPalette',
  'workbench.action.quickOpen': 'quickOpen',
  'workbench.action.openSettings': 'settings',
  'workbench.action.openGlobalSettings': 'settings',
  'workbench.action.toggleSidebarVisibility': 'toggleSidebar',
  'workbench.action.togglePanel': 'togglePanel',
  'workbench.action.terminal.new': 'newTerminal',
  'workbench.action.findInFiles': 'findInFiles',
  'workbench.action.replaceInFiles': 'replaceInFiles',
  'workbench.action.tasks.build': 'build',
  'workbench.action.debug.start': 'debugStart',
  'workbench.action.debug.stop': 'debugStop',
  'workbench.action.debug.restart': 'debugRestart',
  'workbench.action.debug.pause': 'debugPause',
  'workbench.action.debug.stepOver': 'stepOver',
  'workbench.action.debug.stepInto': 'stepInto',
  'workbench.action.debug.stepOut': 'stepOut',
  'workbench.action.debug.run': 'runWithoutDebugging',
  'editor.debug.action.toggleBreakpoint': 'toggleBreakpoint',
  'editor.debug.action.runToCursor': 'runToCursor',
  'workbench.action.files.save': 'save',
  'workbench.action.closeActiveEditor': 'closeTab',
  'workbench.action.navigateBack': 'navigateBack',
  'workbench.action.navigateForward': 'navigateForward',
  'workbench.action.splitEditor': 'splitEditor',
  'workbench.action.moveEditorToNextGroup': 'moveEditorToNextGroup',
  'workbench.action.moveEditorToPreviousGroup': 'moveEditorToPreviousGroup',
  'workbench.action.pinEditor': 'pinTab',
  'workbench.action.compareEditor.nextChange': 'nextChange',
  'workbench.action.compareEditor.previousChange': 'previousChange',
  'workbench.action.newWindow': 'newWorkspaceTab',
  'workbench.action.closeWindow': 'closeWorkspaceTab',
  'workbench.action.terminal.copySelection': 'terminalCopy',
  'workbench.action.terminal.paste': 'terminalPaste',
  'workbench.action.terminal.focusFind': 'terminalFind',
  'workbench.action.terminal.split': 'terminalSplit',
  'workbench.action.gotoLine': 'goToLine',
  'workbench.action.gotoSymbol': 'goToSymbol',
  'workbench.action.showAllSymbols': 'searchEverywhere',
  renameFile: 'renameFile',
  deleteFile: 'deleteFile',
  moveFileToTrash: 'deleteFile',
  'filesExplorer.cut': 'cutFile',
  'filesExplorer.copy': 'copyFile',
  'filesExplorer.paste': 'pasteFile',
  'editor.action.rename': 'rename',
  'editor.action.quickFix': 'codeActions',
  'editor.action.marker.next': 'nextProblem',
  'editor.action.referenceSearch.trigger': 'findReferences',
  'references-view.findReferences': 'findReferences',
  'editor.action.toggleRenderWhitespace': 'toggleWhitespace',
  'editor.action.copyLinesDownAction': 'duplicateLine',
  ...Object.fromEntries(
    (Object.entries(EDITOR_COMMANDS) as [ShortcutId, string][])
      .filter(([, command]) => !command.startsWith('baku.'))
      .map(([id, command]) => [command, id]),
  ),
};

/** VS Code language ids of `"[id]"` sections that Baku groups differently. */
const LANGUAGE_ALIASES: Record<string, IndentLanguage> = {
  aspnetcorerazor: 'razor',
  vue: 'typescript',
};

/** Settings of `settings.json` that are read (the others are listed as not imported). */
const READ_KEYS = new Set([
  'editor.fontFamily',
  'editor.fontSize',
  'editor.renderWhitespace',
  'editor.renderControlCharacters',
  'editor.unicodeHighlight.invisibleCharacters',
  'editor.guides.indentation',
  'editor.guides.bracketPairs',
  'editor.rulers',
  'editor.inlayHints.enabled',
  'editor.minimap.enabled',
  'editor.minimap.side',
  'editor.minimap.size',
  'editor.formatOnSave',
  'editor.tabSize',
  'editor.insertSpaces',
  'editor.indentSize',
  'editor.detectIndentation',
  'files.trimTrailingWhitespace',
  'files.insertFinalNewline',
  'workbench.colorTheme',
  'workbench.preferredDarkColorTheme',
  'workbench.preferredLightColorTheme',
  'window.autoDetectColorScheme',
  'window.zoomLevel',
  'explorer.fileNesting.enabled',
  'git.blame.editorDecoration.enabled',
  'workbench.editor.restoreViewState',
  'window.restoreWindows',
]);

/** Indentation of a block (`settings.json`, or one of its `"[language]"` sections). */
function indentationOf(block: Record<string, unknown>): IndentOverride & { detect?: boolean } {
  const out: IndentOverride & { detect?: boolean } = {};
  const tabSize = block['editor.tabSize'];
  if (typeof tabSize === 'number' && tabSize >= 1 && tabSize <= 16) out.tabSize = tabSize;
  const indentSize = block['editor.indentSize'];
  if (typeof indentSize === 'number' && indentSize >= 1 && indentSize <= 16)
    out.indentSize = indentSize;
  else if (indentSize === 'tabSize' && out.tabSize) out.indentSize = out.tabSize;
  else if (out.tabSize && indentSize === undefined) out.indentSize = out.tabSize;
  if (typeof block['editor.insertSpaces'] === 'boolean')
    out.insertSpaces = block['editor.insertSpaces'];
  if (typeof block['editor.detectIndentation'] === 'boolean')
    out.detect = block['editor.detectIndentation'];
  if (typeof block['files.trimTrailingWhitespace'] === 'boolean')
    out.trimTrailingWhitespace = block['files.trimTrailingWhitespace'];
  if (typeof block['files.insertFinalNewline'] === 'boolean')
    out.insertFinalNewline = block['files.insertFinalNewline'];
  return out;
}

/** `settings.json` → Baku's settings; settings Baku has no counterpart for are listed. */
export function readVscodeSettings(
  text: string,
  into: SettingsImport = emptyImport('vscode'),
): SettingsImport {
  const json = parseJsonc(text);
  if (!isObject(json)) return into;
  const values: ImportValues = { ...into.values };
  const ignored = [...into.ignored];

  const family = json['editor.fontFamily'];
  if (typeof family === 'string') {
    const font = codeFontOf(family);
    if (font) values.codeFont = font;
    else ignored.push(`editor.fontFamily: ${family}`);
  }
  const size = json['editor.fontSize'];
  if (typeof size === 'number' && size > 0) values.codeSize = clampCodeSize(size);

  const whitespace = json['editor.renderWhitespace'];
  if (
    typeof whitespace === 'string' &&
    (WHITESPACE_MODES as readonly string[]).includes(whitespace)
  )
    values.whitespace = whitespace as ImportValues['whitespace'];
  const invisible =
    json['editor.unicodeHighlight.invisibleCharacters'] ?? json['editor.renderControlCharacters'];
  if (typeof invisible === 'boolean') values.invisibleCharacters = invisible;

  const guides = json['editor.guides.indentation'];
  const pairs = json['editor.guides.bracketPairs'];
  if (guides === false) values.indentGuides = 'off';
  else if (pairs === true || pairs === 'active') values.indentGuides = 'brackets';
  else if (guides === true || pairs === false) values.indentGuides = 'plain';

  const inlay = json['editor.inlayHints.enabled'];
  if (inlay === 'off') values.inlayHints = 'off';
  else if (inlay === 'offUnlessPressed') values.inlayHints = 'pressed';
  else if (inlay === 'on' || inlay === 'onUnlessPressed') values.inlayHints = 'on';

  const rulers = json['editor.rulers'];
  if (Array.isArray(rulers))
    values.rulers = rulers
      .map((r) =>
        typeof r === 'number' ? r : isObject(r) && typeof r.column === 'number' ? r.column : NaN,
      )
      .filter((r) => Number.isInteger(r) && r > 0 && r <= 500);

  const minimap: NonNullable<ImportValues['minimap']> = {};
  if (typeof json['editor.minimap.enabled'] === 'boolean')
    minimap.enabled = json['editor.minimap.enabled'];
  if (json['editor.minimap.side'] === 'left' || json['editor.minimap.side'] === 'right')
    minimap.side = json['editor.minimap.side'];
  const minimapSize = json['editor.minimap.size'];
  if (minimapSize === 'proportional' || minimapSize === 'fill' || minimapSize === 'fit')
    minimap.size = minimapSize;
  if (Object.keys(minimap).length) values.minimap = minimap;

  if (typeof json['editor.formatOnSave'] === 'boolean')
    values.formatOnSave = json['editor.formatOnSave'];

  const indentation = indentationOf(json);
  if (Object.keys(indentation).length) values.indentation = indentation;
  const overrides: IndentOverrides = {};
  for (const [key, block] of Object.entries(json)) {
    const match = /^\[(.+)\]$/.exec(key);
    if (!match || !isObject(block)) continue;
    // `"[javascript][typescript]"`: one section for several languages.
    const ids = match[1].split('][');
    const own = indentationOf(block);
    delete own.detect;
    let used = false;
    for (const id of ids) {
      const language = LANGUAGE_ALIASES[id] ?? indentLanguageOf(id);
      if (!language || !(INDENT_LANGUAGES as readonly string[]).includes(language)) continue;
      if (!Object.keys(own).length) continue;
      overrides[language] = { ...overrides[language], ...own };
      used = true;
    }
    if (!used) ignored.push(key);
  }
  if (Object.keys(overrides).length) values.indentOverrides = overrides;

  // Theme: the one in use, or the preferred pair when VS Code follows the system.
  const auto = json['window.autoDetectColorScheme'] === true;
  const dark = json['workbench.preferredDarkColorTheme'];
  const light = json['workbench.preferredLightColorTheme'];
  const theme = json['workbench.colorTheme'];
  if (auto && (typeof dark === 'string' || typeof light === 'string')) {
    values.theme = 'system';
    const darkId = typeof dark === 'string' ? themeOf(dark).id : null;
    const lightId = typeof light === 'string' ? themeOf(light).id : null;
    if (darkId) values.darkTheme = darkId;
    if (lightId) values.lightTheme = lightId;
  } else if (typeof theme === 'string') {
    Object.assign(values, themeValues(theme));
    if (!themeOf(theme).id) ignored.push(`workbench.colorTheme: ${theme}`);
  }

  // `window.zoomLevel`: each level is 20 % (VS Code's own factor).
  const zoom = json['window.zoomLevel'];
  if (typeof zoom === 'number') values.textScale = nearestScale(1.2 ** zoom, SCALES);

  if (typeof json['explorer.fileNesting.enabled'] === 'boolean')
    values.fileNesting = json['explorer.fileNesting.enabled'];
  if (typeof json['git.blame.editorDecoration.enabled'] === 'boolean')
    values.gitBlameLine = json['git.blame.editorDecoration.enabled'];
  const restore = json['window.restoreWindows'];
  if (restore === 'none') values.restoreEditors = false;
  else if (typeof restore === 'string') values.restoreEditors = true;

  for (const key of Object.keys(json))
    if (!READ_KEYS.has(key) && !/^\[.+\]$/.test(key)) ignored.push(key);
  return { ...into, values, ignored };
}

/** `keybindings.json` → Baku's own bindings (over its own preset: VS Code's keys). */
export function readVscodeKeybindings(
  text: string,
  mac: boolean,
  into: SettingsImport = emptyImport('vscode'),
): SettingsImport {
  const json = parseJsonc(text);
  if (!Array.isArray(json)) return into;
  const added = new Map<ShortcutId, Shortcut>();
  const removed = new Set<ShortcutId>();
  const ignored = new Set(into.ignored);
  for (const entry of json) {
    if (!isObject(entry) || typeof entry.command !== 'string' || typeof entry.key !== 'string')
      continue;
    const remove = entry.command.startsWith('-');
    const command = remove ? entry.command.slice(1) : entry.command;
    const id = VSCODE_COMMANDS[command];
    if (!id) {
      if (!remove) ignored.add(command);
      continue;
    }
    if (remove) {
      removed.add(id);
      continue;
    }
    const combo = parseVscodeKey(entry.key, mac);
    if (!combo) {
      ignored.add(`${command}: ${entry.key}`);
      continue;
    }
    // The last binding of a command wins (VS Code reads the file in order).
    added.set(id, combo);
  }
  const bindings: ShortcutOverrides = { ...into.bindings };
  for (const id of removed) if (!added.has(id)) bindings[id] = null;
  for (const [id, combo] of added) bindings[id] = combo;
  return { ...into, keymap: into.keymap ?? 'baku', bindings, ignored: [...ignored] };
}
