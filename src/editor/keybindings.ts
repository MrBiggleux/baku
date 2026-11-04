// Editor shortcuts of the keymap in force (issue #28) given to Monaco: the default keys of the
// commands Baku manages (`EDITOR_COMMANDS` of lib/keymaps.ts) removed, the preset's and the
// user's own keys added, again whenever the bindings change. One set of rules for every editor
// (Monaco's keybinding service is global).
import { EDITOR_COMMANDS, editorRules, type MonacoStroke } from '../lib/keymaps';
import { isMac, useShortcutBindings } from '../lib/shortcuts';
import { monaco } from './monaco';
import { RUN_TO_CURSOR_ACTION, SET_NEXT_STATEMENT_ACTION, TOGGLE_BREAKPOINT_ACTION } from './debug';
import { RENAME_ACTION } from './rename';
import { CODE_ACTIONS_ACTION } from './codeActions';
import { TOGGLE_WHITESPACE_ACTION } from './whitespace';

/**
 * Commands of `features/gotoSymbol` (monaco.ts), registered as workbench actions, and Baku's
 * rename, code actions and whitespace toggle (`addEditorAction`, rename.ts, codeActions.ts,
 * whitespace.ts): not editor contributions, so `getAction` does not see them.
 */
const GOTO_COMMANDS = [
  'editor.action.revealDefinition',
  'editor.action.peekDefinition',
  'editor.action.goToImplementation',
  'editor.action.goToReferences',
  RENAME_ACTION,
  TOGGLE_BREAKPOINT_ACTION,
  RUN_TO_CURSOR_ACTION,
  SET_NEXT_STATEMENT_ACTION,
  CODE_ACTIONS_ACTION,
  TOGGLE_WHITESPACE_ACTION,
];

let installed = false;
let rules: monaco.IDisposable | null = null;

const encode = (stroke: MonacoStroke): number =>
  (stroke.ctrlCmd ? monaco.KeyMod.CtrlCmd : 0) |
  (stroke.winCtrl ? monaco.KeyMod.WinCtrl : 0) |
  (stroke.shift ? monaco.KeyMod.Shift : 0) |
  (stroke.alt ? monaco.KeyMod.Alt : 0) |
  monaco.KeyCode[stroke.keyCode as keyof typeof monaco.KeyCode];

/**
 * Binds the editor shortcuts, once, from the first editor created: its actions tell which
 * commands the loaded editor features provide.
 */
export function installEditorKeymap(editor: monaco.editor.IStandaloneCodeEditor) {
  if (installed) return;
  installed = true;
  // Read once: the first editor may be disposed later (React's strict mode mounts twice).
  const loaded = new Set([
    ...GOTO_COMMANDS,
    ...Object.values(EDITOR_COMMANDS).filter((c) => !!editor.getAction(c)),
  ]);
  const available = (command: string) => loaded.has(command);
  const apply = () => {
    rules?.dispose();
    rules = monaco.editor.addKeybindingRules(
      editorRules(useShortcutBindings.getState().overrides, isMac, available).map((rule) => ({
        keybinding:
          rule.strokes.length === 0
            ? 0
            : rule.strokes.length === 1
              ? encode(rule.strokes[0])
              : monaco.KeyMod.chord(encode(rule.strokes[0]), encode(rule.strokes[1])),
        command: rule.command,
        // Removals apply to the defaults whatever their condition.
        when: rule.strokes.length === 0 ? undefined : 'editorTextFocus',
      })),
    );
  };
  apply();
  useShortcutBindings.subscribe(apply);
}
