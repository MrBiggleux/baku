// Commands of the built-in help (new for Baku): offered by the command palette, F1 (⇧⌘? on
// macOS) for the help itself. Only the store is imported here: the dialog and the texts are
// loaded with the help, on its first opening.
import { BookOpen, Keyboard, ScrollText } from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../i18n';
import { registerCommands } from '../lib/commands';
import { greetAfterUpdate, useHelp } from '../store/help';

const icon = (component: typeof BookOpen) => createElement(component, { size: 15 });

/**
 * Registers the help commands, then shows the release notes if Baku was just updated. Returns
 * the function that unregisters the commands (React tip: so it is the whole body of an effect,
 * `useEffect(startHelp, [])`).
 */
export function startHelp(): () => void {
  const group = (t: Translate) => t('help.group');
  const unregister = registerCommands(
    {
      id: 'help.open',
      label: (t) => t('help.open'),
      group,
      icon: icon(BookOpen),
      shortcut: 'help',
      run: () => useHelp.getState().show(),
    },
    {
      id: 'help.shortcuts',
      label: (t) => t('help.shortcuts'),
      group,
      icon: icon(Keyboard),
      run: () => useHelp.getState().show('shortcuts'),
    },
    {
      id: 'help.releaseNotes',
      label: (t) => t('help.releaseNotes'),
      group,
      icon: icon(ScrollText),
      run: () => useHelp.getState().show('releases'),
    },
  );
  greetAfterUpdate();
  return unregister;
}
