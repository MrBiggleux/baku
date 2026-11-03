// "Show whitespace" as an editor action (issue #63): its shortcut (`toggleWhitespace`, Visual
// Studio's Ctrl+R Ctrl+W) is an editor binding given to Monaco (editor/keybindings.ts), so that a
// chord of the preset starting with the same key (Ctrl+R Ctrl+R, rename) stays the editor's.
// The palette has its own command (lib/appCommands.ts); both toggle the setting of every editor.
import { t } from '../i18n';
import { toggleWhitespace } from '../store/settings';
import { monaco } from './monaco';

/** Id of the action (keymaps: `EDITOR_COMMANDS.toggleWhitespace`). */
export const TOGGLE_WHITESPACE_ACTION = 'baku.toggleWhitespace';

monaco.editor.addEditorAction({
  id: TOGGLE_WHITESPACE_ACTION,
  label: t('editor.whitespace.toggle'),
  run: () => toggleWhitespace(),
});
