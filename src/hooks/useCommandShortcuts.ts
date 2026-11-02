import { useEffect } from 'react';
import { commandForKey } from '../lib/commands';

/**
 * Runs the registered command whose shortcut matches a key press (lib/commands.ts), anywhere in
 * the window. Called once in App. A key already handled (`defaultPrevented`: an open list, the
 * editor) or typed during an input method composition is left alone.
 *
 * React tip: a single listener for the whole application, read from the store when a key is
 * pressed (`getState()` in `commandForKey`), so nothing re-renders when commands are registered.
 */
export function useCommandShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      const command = commandForKey(e);
      if (!command) return;
      e.preventDefault();
      void command.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
