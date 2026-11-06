// Demo engine: what the settings import finds (ide_import.rs) and the VS Code files of the demo
// workspaces (`.vscode/launch.json`, `.vscode/tasks.json`), for the import of settings, launch
// configurations and tasks in the browser.
import type { ImportSource } from '../types';

const VSCODE_ROOT = '/demo-ide/Code/User';
const RIDER_ROOT = '/demo-ide/JetBrains/Rider2025.2';
const VS_ROOT = '/demo-ide/VisualStudio/17.0_demo/Settings';

const VSCODE_SETTINGS = `{
  // Synchronised from another machine.
  "editor.fontFamily": "'Cascadia Code', Consolas, 'Courier New', monospace",
  "editor.fontSize": 14,
  "editor.renderWhitespace": "boundary",
  "editor.guides.bracketPairs": true,
  "editor.rulers": [120],
  "editor.minimap.enabled": false,
  "editor.formatOnSave": true,
  "files.trimTrailingWhitespace": true,
  "files.insertFinalNewline": true,
  "[csharp]": { "editor.tabSize": 4 },
  "[typescript]": { "editor.tabSize": 2 },
  "[json]": { "editor.tabSize": 2 },
  "workbench.colorTheme": "One Dark Pro",
  "explorer.fileNesting.enabled": true,
  "git.blame.editorDecoration.enabled": true,
  "telemetry.telemetryLevel": "off",
  "gitlens.codeLens.enabled": false,
}
`;

const VSCODE_KEYBINDINGS = `// Place your key bindings in this file to override the defaults
[
  { "key": "ctrl+shift+d", "command": "editor.action.duplicateSelection" },
  { "key": "ctrl+d", "command": "-editor.action.addSelectionToNextFindMatch" },
  { "key": "alt+d", "command": "editor.action.addSelectionToNextFindMatch" },
  { "key": "ctrl+alt+t", "command": "workbench.action.terminal.new" },
  { "key": "ctrl+alt+g", "command": "gitlens.showGraph" }
]
`;

const RIDER_KEYMAP = `<application>
  <component name="KeymapManager">
    <active_keymap name="Visual Studio copy" />
  </component>
</application>
`;

const RIDER_CUSTOM_KEYMAP = `<keymap version="1" name="Visual Studio copy" parent="Visual Studio">
  <action id="EditorDeleteLine">
    <keyboard-shortcut first-keystroke="control shift K" />
  </action>
  <action id="ReformatCode">
    <keyboard-shortcut first-keystroke="control alt L" />
  </action>
  <action id="Git.Branches">
    <keyboard-shortcut first-keystroke="control shift B" />
  </action>
</keymap>
`;

const RIDER_FONT = `<application>
  <component name="DefaultFont">
    <option name="VERSION" value="1" />
    <option name="FONT_SIZE" value="13" />
    <option name="FONT_SIZE_2D" value="13.5" />
    <option name="FONT_FAMILY" value="JetBrains Mono" />
  </component>
</application>
`;

const RIDER_LAF = `<application>
  <component name="LafManager" autodetect="false">
    <laf themeId="ExperimentalDark" />
  </component>
</application>
`;

const RIDER_COLORS = `<application>
  <component name="EditorColorsManagerImpl">
    <global_color_scheme name="Darcula" />
  </component>
</application>
`;

const VS_SETTINGS = `<UserSettings>
  <ApplicationIdentity version="17.0"/>
  <Category name="Environment_Group" RegisteredName="Environment_Group">
    <Category name="Environment_FontsAndColors" Category="{1EDA5DD4-927A-43a7-810E-7FD247D0DA1D}" Package="{DA9FB551-C724-11d0-AE1F-00A0C90FFFC3}" RegisteredName="Environment_FontsAndColors" PackageName="Visual Studio Environment Package">
      <PropertyValue name="Version">2</PropertyValue>
      <FontsAndColors Version="2.0">
        <Categories>
          <Category GUID="{A27B4E24-A735-4D1D-B8E7-9716E1E3D8E0}" FontName="Cascadia Mono" FontSize="11" CharSet="1" FontIsDefault="No" />
        </Categories>
      </FontsAndColors>
    </Category>
    <Category name="Environment_KeyBindings" Category="{F09035F1-80D2-4312-8EC4-4D354A4BCB4C}" Package="{DA9FB551-C724-11d0-AE1F-00A0C90FFFC3}" RegisteredName="Environment_KeyBindings" PackageName="Visual Studio Environment Package">
      <Version>17.0.0.0</Version>
      <KeyboardShortcuts>
        <ShortcutsScheme>Visual C# 2005</ShortcutsScheme>
        <UserShortcuts>
          <Shortcut Command="Edit.LineDelete" Scope="Text Editor">Ctrl+Shift+K</Shortcut>
          <Shortcut Command="Edit.GoToAll" Scope="Global">Ctrl+Comma</Shortcut>
          <RemoveShortcut Command="Edit.GoToAll" Scope="Global">Ctrl+T</RemoveShortcut>
          <Shortcut Command="ReSharper.ReSharper_GotoType" Scope="Global">Ctrl+T</Shortcut>
        </UserShortcuts>
      </KeyboardShortcuts>
    </Category>
  </Category>
  <Category name="TextEditor_Group" RegisteredName="TextEditor_Group">
    <Category name="TextEditor_CSharp" Category="{8D2C6EB8-F2B8-4A5C-8B89-2C0B3B8D8B4C}" RegisteredName="TextEditor_CSharp">
      <PropertyValue name="IndentSize">4</PropertyValue>
      <PropertyValue name="InsertTabs">false</PropertyValue>
      <PropertyValue name="TabSize">4</PropertyValue>
    </Category>
    <Category name="TextEditor_TypeScript" Category="{4A0DDDB5-7A95-4FBF-97CC-616D07737A77}" RegisteredName="TextEditor_TypeScript">
      <PropertyValue name="IndentSize">2</PropertyValue>
      <PropertyValue name="InsertTabs">false</PropertyValue>
      <PropertyValue name="TabSize">2</PropertyValue>
    </Category>
  </Category>
</UserSettings>
`;

/** The configurations a teammate on VS Code committed to the shop. */
const SHOP_LAUNCH = `{
  // Use IntelliSense to learn about possible attributes.
  "version": "0.2.0",
  "configurations": [
    {
      "name": ".NET Core Launch (web)",
      "type": "coreclr",
      "request": "launch",
      "preLaunchTask": "build",
      "program": "\${workspaceFolder}/src/Contoso.Shop.Api/bin/Debug/net9.0/Contoso.Shop.Api.dll",
      "args": [],
      "cwd": "\${workspaceFolder}/src/Contoso.Shop.Api",
      "stopAtEntry": false,
      "serverReadyAction": { "action": "openExternally", "pattern": "\\\\bNow listening on:\\\\s+(https?://\\\\S+)" },
      "env": { "ASPNETCORE_ENVIRONMENT": "Development" }
    },
    {
      "name": "Launch Edge (shop UI)",
      "type": "msedge",
      "request": "launch",
      "url": "http://localhost:4200",
      "webRoot": "\${workspaceFolder}/../contoso-ui"
    },
    {
      "name": ".NET Core Attach",
      "type": "coreclr",
      "request": "attach"
    },
    {
      "name": "Python: script",
      "type": "debugpy",
      "request": "launch",
      "program": "\${workspaceFolder}/tools/seed.py"
    }
  ],
  "compounds": [
    { "name": "API + UI", "configurations": [".NET Core Launch (web)", "Launch Edge (shop UI)"] }
  ]
}
`;

const SHOP_TASKS = `{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "build",
      "command": "dotnet",
      "type": "process",
      "args": ["build", "\${workspaceFolder}/Contoso.Shop.sln", "/property:GenerateFullPaths=true", "/consoleloggerparameters:NoSummary"],
      "problemMatcher": "$msCompile"
    },
    {
      "label": "watch",
      "command": "dotnet",
      "type": "process",
      "args": ["watch", "run", "--project", "\${workspaceFolder}/src/Contoso.Shop.Api/Contoso.Shop.Api.csproj"],
      "problemMatcher": "$msCompile"
    },
    {
      "label": "database",
      "type": "shell",
      "command": "docker compose up -d db",
      "options": { "cwd": "\${workspaceFolder}/deploy" }
    },
    { "type": "npm", "script": "start", "path": "../contoso-ui", "label": "npm: start" }
  ]
}
`;

/** The Fabrikam library's tests, run from VS Code. */
const FABRIKAM_TASKS = `{
  "version": "2.0.0",
  "tasks": [
    { "label": "test", "type": "shell", "command": "dotnet test", "problemMatcher": "$msCompile", "group": "test" },
    { "label": "pack", "type": "shell", "command": "dotnet pack -c Release -o artifacts" }
  ]
}
`;

/** Contents of the demo files, by root and relative path. */
export const DEMO_IMPORT_CONTENTS: Record<string, Record<string, string>> = {
  [VSCODE_ROOT]: { 'settings.json': VSCODE_SETTINGS, 'keybindings.json': VSCODE_KEYBINDINGS },
  [RIDER_ROOT]: {
    'options/keymap.xml': RIDER_KEYMAP,
    'options/editor-font.xml': RIDER_FONT,
    'options/laf.xml': RIDER_LAF,
    'options/colors.scheme.xml': RIDER_COLORS,
    'keymaps/Visual Studio copy.xml': RIDER_CUSTOM_KEYMAP,
  },
  [VS_ROOT]: { 'CurrentSettings.vssettings': VS_SETTINGS },
  '/demo/contoso-shop': { '.vscode/launch.json': SHOP_LAUNCH, '.vscode/tasks.json': SHOP_TASKS },
  '/demo/fabrikam-logging': { '.vscode/tasks.json': FABRIKAM_TASKS },
};

/** The VS Code files of the demo workspaces, for their file lists (demoData.ts). */
export const DEMO_VSCODE_FILES: Record<string, string[]> = {
  '/demo/contoso-shop': ['.vscode/launch.json', '.vscode/tasks.json'],
  '/demo/fabrikam-logging': ['.vscode/tasks.json'],
};

/** What `import_sources` finds on the demo machine. */
export const demoImportSources = async (): Promise<ImportSource[]> => [
  {
    ide: 'vscode',
    name: 'Visual Studio Code',
    root: VSCODE_ROOT,
    files: ['settings.json', 'keybindings.json'],
  },
  {
    ide: 'rider',
    name: 'Rider 2025.2',
    root: RIDER_ROOT,
    files: [
      'options/keymap.xml',
      'options/editor-font.xml',
      'options/laf.xml',
      'options/colors.scheme.xml',
      'keymaps/Visual Studio copy.xml',
    ],
  },
  {
    ide: 'visual-studio',
    name: 'Visual Studio 17.0',
    root: VS_ROOT,
    files: ['CurrentSettings.vssettings'],
  },
];
