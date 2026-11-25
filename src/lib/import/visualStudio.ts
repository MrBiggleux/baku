// Visual Studio's exported or current settings (`.vssettings`: Tools › Import and Export
// Settings, or `CurrentSettings.vssettings` of the installation), read as Baku's settings
// (settingsImport.ts):
//
// - the keymap is Baku's Visual Studio preset, with the user's own shortcuts over it
//   (`<UserShortcuts>`: `<Shortcut Command="Edit.LineDelete">Ctrl+Shift+L</Shortcut>`, and
//   `<RemoveShortcut>` for a default taken away);
// - the font and size of the text editor (Fonts and Colors, in points);
// - tabs and indentation of all languages and per language (Text Editor › <language> › Tabs).
//
// The file is XML; only these few elements are read, with regular expressions (no DOM in the
// tests, and the file can be large). Pure functions, tested in visualStudio.test.ts.
import { comboId, presetShortcut } from '../keymaps';
import type { Combo, Shortcut, ShortcutId, ShortcutOverrides } from '../shortcuts';
import type { IndentLanguage, IndentOverride, IndentOverrides } from '../textRules';
import { parseVisualStudioKey } from './keys';
import { clampCodeSize, codeFontOf, emptyImport, type SettingsImport } from './settingsImport';

/** Visual Studio commands → Baku's shortcuts. */
export const VISUAL_STUDIO_COMMANDS: Record<string, ShortcutId> = {
  'Window.QuickLaunch': 'commandPalette',
  'Window.ActivateQuickLaunch': 'commandPalette',
  'Edit.GoToAll': 'searchEverywhere',
  'Edit.GoToFile': 'quickOpen',
  'Tools.Options': 'settings',
  'View.SolutionExplorer': 'toggleSidebar',
  'View.Output': 'togglePanel',
  'View.Terminal': 'newTerminal',
  'Edit.FindinFiles': 'findInFiles',
  'Edit.ReplaceinFiles': 'replaceInFiles',
  'Build.BuildSolution': 'build',
  'Debug.Start': 'debugStart',
  'Debug.StopDebugging': 'debugStop',
  'Debug.Restart': 'debugRestart',
  'Debug.BreakAll': 'debugPause',
  'Debug.StepOver': 'stepOver',
  'Debug.StepInto': 'stepInto',
  'Debug.StepOut': 'stepOut',
  'Debug.ToggleBreakpoint': 'toggleBreakpoint',
  'Debug.StartWithoutDebugging': 'runWithoutDebugging',
  'Debug.RunToCursor': 'runToCursor',
  'Debug.SetNextStatement': 'setNextStatement',
  'File.SaveSelectedItems': 'save',
  'Window.CloseDocumentWindow': 'closeTab',
  'File.NewProject': 'newWorkspaceTab',
  'Edit.CompleteWord': 'triggerSuggest',
  'Edit.ListMembers': 'triggerSuggest',
  'Edit.ParameterInfo': 'parameterHints',
  'Edit.GoToDefinition': 'goToDefinition',
  'Edit.PeekDefinition': 'peekDefinition',
  'Edit.GoToImplementation': 'goToImplementation',
  'Edit.FindAllReferences': 'findReferences',
  'Refactor.Rename': 'rename',
  'View.NextError': 'nextProblem',
  'Edit.GoTo': 'goToLine',
  'Edit.GoToMember': 'goToSymbol',
  'View.NavigateBackward': 'navigateBack',
  'View.NavigateForward': 'navigateForward',
  'Edit.Find': 'find',
  'Edit.Replace': 'replace',
  'Edit.ToggleLineComment': 'toggleLineComment',
  'Edit.CommentSelection': 'addLineComment',
  'Edit.UncommentSelection': 'removeLineComment',
  'Edit.ToggleBlockComment': 'blockComment',
  'Edit.Duplicate': 'duplicateLine',
  'Edit.LineDelete': 'deleteLine',
  'Edit.MoveSelectedLinesUp': 'moveLineUp',
  'Edit.MoveSelectedLinesDown': 'moveLineDown',
  'Edit.ExpandSelection': 'expandSelection',
  'Edit.ContractSelection': 'shrinkSelection',
  'Edit.InsertNextMatchingCaret': 'addNextOccurrence',
  'Edit.InsertAllMatchingCarets': 'selectAllOccurrences',
  'View.QuickActions': 'codeActions',
  'Edit.FormatDocument': 'formatDocument',
  'Edit.FormatSelection': 'formatSelection',
  'Edit.ViewWhiteSpace': 'toggleWhitespace',
  'Window.NewVerticalTabGroup': 'splitEditor',
  'Window.MovetoNextTabGroup': 'moveEditorToNextGroup',
  'Window.MovetoPreviousTabGroup': 'moveEditorToPreviousGroup',
  'Window.PinTab': 'pinTab',
};

/** Language categories of Text Editor (`TextEditor_<name>`) → Baku's groups. */
const EDITOR_CATEGORIES: Record<string, IndentLanguage> = {
  CSharp: 'csharp',
  TypeScript: 'typescript',
  JavaScript: 'typescript',
  'TypeScript JSX': 'typescript',
  JSON: 'json',
  XML: 'xml',
  XAML: 'xml',
  HTML: 'html',
  HTMLX: 'html',
  CSS: 'css',
  SCSS: 'css',
  LESS: 'css',
  Razor: 'razor',
  'Razor (ASP.NET Core)': 'razor',
  WebForms: 'html',
};

/** Text editor's entry of Fonts and Colors. */
const TEXT_EDITOR_GUID = 'A27B4E24-A735-4D1D-B8E7-9716E1E3D8E0';

const decode = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** Attribute of an element's opening tag. */
const attribute = (tag: string, name: string) => {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return match ? decode(match[1]) : null;
};

/** Content of every `<Category name="TextEditor_…">`, by its name. */
function editorCategories(xml: string): Map<string, string> {
  const out = new Map<string, string>();
  // Innermost categories only (`TextEditor_Group` holds the languages' own).
  const re =
    /<Category\b[^>]*\bname="TextEditor_([^"]+)"[^>]*>((?:(?!<Category\b)[\s\S])*?)<\/Category>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) out.set(decode(m[1]), m[2]);
  return out;
}

const property = (body: string, name: string) => {
  const match = new RegExp(
    `<PropertyValue\\s+name="${name}"\\s*>([^<]*)</PropertyValue>`,
    'i',
  ).exec(body);
  return match ? decode(match[1]).trim() : null;
};

/** Tabs of a Text Editor category. */
function tabsOf(body: string): IndentOverride {
  const out: IndentOverride = {};
  const tabSize = Number(property(body, 'TabSize'));
  if (Number.isInteger(tabSize) && tabSize >= 1 && tabSize <= 16) out.tabSize = tabSize;
  const indentSize = Number(property(body, 'IndentSize'));
  if (Number.isInteger(indentSize) && indentSize >= 1 && indentSize <= 16)
    out.indentSize = indentSize;
  const insertTabs = property(body, 'InsertTabs');
  if (insertTabs !== null) out.insertSpaces = !/^(true|1)$/i.test(insertTabs);
  return out;
}

const sameCombo = (a: Combo | null, b: Combo | null) =>
  !!a && !!b && comboId(a, false) === comboId(b, false);

/** A `.vssettings` → Baku's settings. */
export function readVisualStudioSettings(xml: string, mac = false): SettingsImport {
  const plan = emptyImport('visual-studio');
  plan.keymap = 'visual-studio';

  // Shortcuts: added ones win over removed ones; the last one of a command wins.
  const added = new Map<ShortcutId, Shortcut>();
  const removed = new Map<ShortcutId, Combo[]>();
  const ignored = new Set<string>();
  const scheme = /<UserShortcuts>([\s\S]*?)<\/UserShortcuts>/.exec(xml)?.[1] ?? '';
  const re = /<(Shortcut|RemoveShortcut)\b([^>]*)>([^<]*)<\/\1>/g;
  for (let m = re.exec(scheme); m; m = re.exec(scheme)) {
    const command = attribute(m[2], 'Command') ?? '';
    const keys = decode(m[3]).trim();
    const id = VISUAL_STUDIO_COMMANDS[command];
    if (!id) {
      if (m[1] === 'Shortcut') ignored.add(command);
      continue;
    }
    const combo = parseVisualStudioKey(keys, mac);
    if (!combo) {
      if (m[1] === 'Shortcut') ignored.add(`${command}: ${keys}`);
      continue;
    }
    if (m[1] === 'Shortcut') added.set(id, combo);
    else removed.set(id, [...(removed.get(id) ?? []), combo]);
  }
  const bindings: ShortcutOverrides = {};
  for (const [id, combos] of removed) {
    if (added.has(id)) continue;
    // Removing the preset's own keys unbinds it; removing another key changes nothing in Baku.
    const preset = presetShortcut('visual-studio', id);
    if (combos.some((combo) => sameCombo(combo, preset))) bindings[id] = null;
  }
  for (const [id, combo] of added) bindings[id] = combo;
  plan.bindings = bindings;

  // Font of the text editor: its name and its size in points (96 dpi: 4/3 px a point).
  const fontTag = new RegExp(`<Category\\b[^>]*GUID="\\{${TEXT_EDITOR_GUID}\\}"[^>]*>`, 'i').exec(
    xml,
  )?.[0];
  if (fontTag) {
    const name = attribute(fontTag, 'FontName');
    const size = Number(attribute(fontTag, 'FontSize'));
    if (name) {
      const font = codeFontOf(name);
      if (font) plan.values.codeFont = font;
      else ignored.add(`FontName: ${name}`);
    }
    if (size > 0) plan.values.codeSize = clampCodeSize((size * 4) / 3);
  }

  // Tabs: All Languages is the global setting, each language its own.
  const overrides: IndentOverrides = {};
  for (const [name, body] of editorCategories(xml)) {
    const tabs = tabsOf(body);
    if (!Object.keys(tabs).length) continue;
    if (name === 'AllLanguages') plan.values.indentation = { ...tabs };
    else {
      const language = EDITOR_CATEGORIES[name];
      if (language) overrides[language] = { ...overrides[language], ...tabs };
    }
  }
  if (Object.keys(overrides).length) plan.values.indentOverrides = overrides;
  plan.ignored = [...ignored];
  return plan;
}
