import { describe, expect, it } from 'vitest';
import { TEXT_SCALES } from '../../store/settings';
import { DEFAULT_INDENT } from '../textRules';
import { parseJetBrainsKey, parseVisualStudioKey, parseVscodeKey } from './keys';
import { readRiderSettings } from './rider';
import {
  applyImport,
  codeFontOf,
  emptyImport,
  importItems,
  themeOf,
  type ImportItemId,
} from './settingsImport';
import { readVisualStudioSettings } from './visualStudio';
import { readVscodeKeybindings, readVscodeSettings, SCALES } from './vscodeSettings';

describe('key formats', () => {
  it('reads VS Code keys', () => {
    expect(parseVscodeKey('ctrl+shift+p', false)).toEqual({ mod: true, shift: true, key: 'P' });
    expect(parseVscodeKey('ctrl+k ctrl+c', false)).toEqual({
      mod: true,
      key: 'K',
      chord: { mod: true, key: 'C' },
    });
    expect(parseVscodeKey('cmd+[', true)).toEqual({ mod: true, key: '[', code: 'BracketLeft' });
    expect(parseVscodeKey('ctrl+`', true)).toEqual({ ctrl: true, key: '`', code: 'Backquote' });
    expect(parseVscodeKey('alt+up', false)).toEqual({ alt: true, key: 'ArrowUp' });
    expect(parseVscodeKey('shift+f12', false)).toEqual({ shift: true, key: 'F12' });
    expect(parseVscodeKey('win+e', false)).toBeNull();
    expect(parseVscodeKey('numpad_add', false)).toBeNull();
  });

  it('reads Visual Studio keys', () => {
    expect(parseVisualStudioKey('Ctrl+Shift+L')).toEqual({ mod: true, shift: true, key: 'L' });
    expect(parseVisualStudioKey('Ctrl+E, Ctrl+D')).toEqual({
      mod: true,
      key: 'E',
      chord: { mod: true, key: 'D' },
    });
    expect(parseVisualStudioKey('Shift+Alt+Up Arrow')).toEqual({
      shift: true,
      alt: true,
      key: 'ArrowUp',
    });
    expect(parseVisualStudioKey('Ctrl+Bkspce')).toEqual({ mod: true, key: 'Backspace' });
  });

  it('reads JetBrains keys', () => {
    expect(parseJetBrainsKey('control shift L', undefined, false)).toEqual({
      mod: true,
      shift: true,
      key: 'L',
    });
    expect(parseJetBrainsKey('meta alt OPEN_BRACKET', undefined, true)).toEqual({
      mod: true,
      alt: true,
      key: '[',
      code: 'BracketLeft',
    });
    expect(parseJetBrainsKey('control K', 'control C', false)).toEqual({
      mod: true,
      key: 'K',
      chord: { mod: true, key: 'C' },
    });
  });
});

describe('shared helpers', () => {
  it('keeps the scales in step with the settings', () => {
    expect(SCALES).toEqual(TEXT_SCALES);
  });

  it('maps fonts and themes', () => {
    expect(codeFontOf("'Cascadia Code', Consolas, monospace")).toBe('cascadia');
    expect(codeFontOf('JetBrains Mono')).toBe('jetbrains');
    expect(codeFontOf('Consolas')).toBe('system');
    expect(codeFontOf('Comic Code')).toBeNull();
    expect(themeOf('Default Dark Modern')).toEqual({ kind: 'dark', id: 'vs-dark' });
    expect(themeOf('Light+')).toEqual({ kind: 'light', id: 'vs-light' });
    expect(themeOf('One Dark Pro')).toEqual({ kind: 'dark', id: 'one-dark' });
    expect(themeOf('GitHub Light Default')).toEqual({ kind: 'light', id: 'github-light' });
    expect(themeOf('Default High Contrast')).toEqual({ kind: 'dark', id: 'high-contrast-dark' });
    expect(themeOf('Catppuccin Latte')).toEqual({ kind: 'light', id: null });
  });
});

describe('readVscodeSettings', () => {
  it('reads the editor, the theme and the languages', () => {
    const plan = readVscodeSettings(`{
      // Fonts
      "editor.fontFamily": "'Fira Code', monospace",
      "editor.fontSize": 14,
      "editor.renderWhitespace": "boundary",
      "editor.guides.bracketPairs": true,
      "editor.rulers": [100, { "column": 120, "color": "#f00" }],
      "editor.minimap.enabled": false,
      "editor.formatOnSave": true,
      "editor.tabSize": 2,
      "files.trimTrailingWhitespace": true,
      "[csharp]": { "editor.tabSize": 4, "editor.insertSpaces": true },
      "[javascript][typescript]": { "editor.tabSize": 2 },
      "[python]": { "editor.tabSize": 4 },
      "workbench.colorTheme": "Solarized Light",
      "window.zoomLevel": 1,
      "explorer.fileNesting.enabled": true,
      "telemetry.telemetryLevel": "off",
    }`);
    expect(plan.values).toEqual({
      codeFont: 'fira',
      codeSize: 14,
      whitespace: 'boundary',
      indentGuides: 'brackets',
      rulers: [100, 120],
      minimap: { enabled: false },
      formatOnSave: true,
      indentation: { tabSize: 2, indentSize: 2, trimTrailingWhitespace: true },
      indentOverrides: {
        csharp: { tabSize: 4, indentSize: 4, insertSpaces: true },
        typescript: { tabSize: 2, indentSize: 2 },
      },
      theme: 'light',
      lightTheme: 'solarized-light',
      textScale: 1.15,
      fileNesting: true,
    });
    expect(plan.ignored).toEqual(['[python]', 'telemetry.telemetryLevel']);
    expect(importItems(plan)).toEqual([
      'theme',
      'textScale',
      'codeFont',
      'codeSize',
      'whitespace',
      'indentGuides',
      'rulers',
      'minimap',
      'indentation',
      'indentOverrides',
      'formatOnSave',
      'fileNesting',
    ]);
  });

  it('follows the system theme with the preferred pair', () => {
    const plan = readVscodeSettings(`{
      "window.autoDetectColorScheme": true,
      "workbench.preferredDarkColorTheme": "Nord",
      "workbench.preferredLightColorTheme": "GitHub Light"
    }`);
    expect(plan.values).toEqual({ theme: 'system', darkTheme: 'nord', lightTheme: 'github-light' });
  });
});

describe('readVscodeKeybindings', () => {
  it('keeps the last binding of each command and the removed defaults', () => {
    const plan = readVscodeKeybindings(
      `[
        { "key": "ctrl+d", "command": "editor.action.copyLinesDownAction", "when": "editorTextFocus" },
        { "key": "ctrl+shift+d", "command": "editor.action.duplicateSelection" },
        { "key": "ctrl+shift+k", "command": "-editor.action.deleteLines" },
        { "key": "ctrl+alt+t", "command": "workbench.action.terminal.new" },
        { "key": "ctrl+alt+g", "command": "gitlens.showGraph" },
      ]`,
      false,
    );
    expect(plan.keymap).toBe('baku');
    expect(plan.bindings).toEqual({
      duplicateLine: { mod: true, shift: true, key: 'D' },
      deleteLine: null,
      newTerminal: { mod: true, alt: true, key: 'T' },
    });
    expect(plan.ignored).toEqual(['gitlens.showGraph']);
  });
});

describe('readVisualStudioSettings', () => {
  const xml = `<UserSettings>
    <Category name="Environment_Group">
      <Category name="Environment_FontsAndColors" Category="{1EDA5DD4-927A-43a7-810E-7FD247D0DA1D}">
        <FontsAndColors Version="2.0"><Categories>
          <Category GUID="{A27B4E24-A735-4D1D-B8E7-9716E1E3D8E0}" FontName="Cascadia Mono" FontSize="12" CharSet="1" FontIsDefault="No">
          </Category>
        </Categories></FontsAndColors>
      </Category>
      <Category name="Environment_KeyBindings">
        <KeyboardShortcuts><ShortcutsScheme>Visual C# 2005</ShortcutsScheme>
          <UserShortcuts>
            <Shortcut Command="Edit.LineDelete" Scope="Text Editor">Ctrl+Shift+K</Shortcut>
            <RemoveShortcut Command="Edit.Duplicate" Scope="Text Editor">Ctrl+D</RemoveShortcut>
            <RemoveShortcut Command="Edit.FindAllReferences" Scope="Text Editor">Ctrl+K, R</RemoveShortcut>
            <Shortcut Command="ReSharper.ReSharper_GotoType" Scope="Global">Ctrl+T</Shortcut>
            <Shortcut Command="Edit.GoToAll" Scope="Global">Ctrl+Comma</Shortcut>
          </UserShortcuts>
        </KeyboardShortcuts>
      </Category>
    </Category>
    <Category name="TextEditor_Group">
      <Category name="TextEditor_AllLanguages" Category="{x}">
        <PropertyValue name="TabSize">4</PropertyValue>
        <PropertyValue name="InsertTabs">false</PropertyValue>
      </Category>
      <Category name="TextEditor_CSharp" Category="{y}">
        <PropertyValue name="IndentSize">4</PropertyValue>
        <PropertyValue name="TabSize">4</PropertyValue>
      </Category>
      <Category name="TextEditor_TypeScript" Category="{z}">
        <PropertyValue name="IndentSize">2</PropertyValue>
        <PropertyValue name="TabSize">2</PropertyValue>
        <PropertyValue name="InsertTabs">false</PropertyValue>
      </Category>
    </Category>
  </UserSettings>`;

  it('reads the keymap, the font and the tabs', () => {
    const plan = readVisualStudioSettings(xml);
    expect(plan.keymap).toBe('visual-studio');
    // Ctrl+D is the preset's Duplicate: unbound; Ctrl+K, R is not the preset's references key.
    expect(plan.bindings).toEqual({
      deleteLine: { mod: true, shift: true, key: 'K' },
      duplicateLine: null,
      searchEverywhere: { mod: true, key: ',', code: 'Comma' },
    });
    expect(plan.values).toEqual({
      codeFont: 'cascadia',
      codeSize: 16,
      indentation: { tabSize: 4, insertSpaces: true },
      indentOverrides: {
        csharp: { indentSize: 4, tabSize: 4 },
        typescript: { indentSize: 2, tabSize: 2, insertSpaces: true },
      },
    });
    expect(plan.ignored).toEqual(['ReSharper.ReSharper_GotoType']);
  });
});

describe('readRiderSettings', () => {
  it('follows a custom keymap to its parent and reads the font and theme', () => {
    const plan = readRiderSettings(
      {
        keymap:
          '<application><component name="KeymapManager"><active_keymap name="Mine" /></component></application>',
        keymaps: [
          `<keymap version="1" name="Mine" parent="Visual Studio">
            <action id="EditorDeleteLine"><keyboard-shortcut first-keystroke="control shift K" /></action>
            <action id="ReformatCode"><keyboard-shortcut first-keystroke="control K" second-keystroke="control D" /></action>
            <action id="FindUsages" />
            <action id="Git.Commit.Stage"><keyboard-shortcut first-keystroke="control alt K" /></action>
          </keymap>`,
        ],
        font: '<application><component name="DefaultFont"><option name="VERSION" value="1" /><option name="FONT_SIZE" value="13" /><option name="FONT_SIZE_2D" value="14.0" /><option name="FONT_FAMILY" value="JetBrains Mono" /></component></application>',
        laf: '<application><component name="LafManager"><laf themeId="ExperimentalDark" /></component></application>',
        editor:
          '<application><component name="EditorSettings"><option name="IS_WHITESPACES_SHOWN" value="true" /></component></application>',
      },
      false,
    );
    expect(plan.keymap).toBe('visual-studio');
    expect(plan.bindings).toEqual({
      deleteLine: { mod: true, shift: true, key: 'K' },
      formatDocument: { mod: true, key: 'K', chord: { mod: true, key: 'D' } },
      findReferences: null,
    });
    expect(plan.values).toEqual({
      codeFont: 'jetbrains',
      codeSize: 14,
      theme: 'dark',
      darkTheme: 'darcula',
      whitespace: 'all',
    });
    expect(plan.ignored).toEqual(['Git.Commit.Stage']);
  });

  it('maps built-in keymaps and the light theme', () => {
    const plan = readRiderSettings(
      {
        keymap: '<active_keymap name="VSCode" />',
        keymaps: [],
        colors: '<global_color_scheme name="IntelliJ Light" />',
      },
      false,
    );
    expect(plan.keymap).toBe('baku');
    expect(plan.values).toEqual({ theme: 'light', lightTheme: 'intellij-light' });
    expect(readRiderSettings({ keymaps: [] }, false).keymap).toBe('rider');
  });
});

describe('applyImport', () => {
  const current = {
    minimap: { enabled: true, side: 'right' as const, size: 'proportional' as const },
    indentation: DEFAULT_INDENT,
    indentOverrides: { json: { tabSize: 2, indentSize: 2 } },
    keyOverrides: { save: { mod: true, alt: true, key: 'S' } },
    keymap: 'baku' as const,
  };

  it('merges the chosen lines over the current settings', () => {
    const plan = {
      ...emptyImport('vscode'),
      values: {
        codeSize: 15,
        theme: 'light' as const,
        lightTheme: 'github-light',
        minimap: { side: 'left' as const },
        indentation: { tabSize: 2 },
        indentOverrides: { csharp: { tabSize: 4 } },
      },
      keymap: 'rider' as const,
      bindings: {
        duplicateLine: { mod: true, key: 'D' },
        deleteLine: { mod: true, shift: true, key: 'K' },
      },
    };
    const chosen = new Set<ImportItemId>([
      'theme',
      'minimap',
      'indentation',
      'indentOverrides',
      'keymap',
      'bindings',
    ]);
    expect(applyImport(plan, chosen, current)).toEqual({
      theme: 'light',
      lightTheme: 'github-light',
      minimap: { enabled: true, side: 'left', size: 'proportional' },
      indentation: { ...DEFAULT_INDENT, tabSize: 2 },
      indentOverrides: { json: { tabSize: 2, indentSize: 2 }, csharp: { tabSize: 4 } },
      keymap: 'rider',
      // Ctrl+D is Rider's own Duplicate: nothing to override.
      keyOverrides: {
        save: { mod: true, alt: true, key: 'S' },
        deleteLine: { mod: true, shift: true, key: 'K' },
      },
    });
  });

  it('leaves out the lines not chosen', () => {
    const plan = { ...emptyImport('vscode'), values: { codeSize: 15, formatOnSave: true } };
    expect(applyImport(plan, new Set(['formatOnSave']), current)).toEqual({ formatOnSave: true });
  });
});
