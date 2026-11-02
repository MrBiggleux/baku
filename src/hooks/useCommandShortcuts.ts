import { useEffect } from 'react';
import { resolveKey } from '../lib/commands';
import { isModifierKey, type KeyEventLike } from '../lib/shortcuts';

/**
 * Runs the registered command whose shortcut matches a key press (lib/commands.ts), anywhere in
 * the window. Called once in App. A key already handled (`defaultPrevented`: an open list, the
 * editor) or typed during an input method composition is left alone.
 *
 * A chord (Ctrl+K Ctrl+C) keeps its first stroke for the next key press, at most 2 s.
 *
 * React tip: a single listener for the whole application, read from the store when a key is
 * pressed (`getState()` in `resolveKey`), so nothing re-renders when commands are registered.
 */
export function useCommandShortcuts() {
  useEffect(() => {
    let pending: (KeyEventLike & { at: number }) | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || isModifierKey(e.key)) return;
      const first = pending && e.timeStamp - pending.at < 2000 ? pending : null;
      pending = null;
      const found = resolveKey(e, first);
      if (found === 'prefix') {
        const { key, code, ctrlKey, metaKey, shiftKey, altKey } = e;
        pending = { key, code, ctrlKey, metaKey, shiftKey, altKey, at: e.timeStamp };
        e.preventDefault();
        return;
      }
      // The second stroke of a chord is consumed even when it completes nothing.
      if (found || first) e.preventDefault();
      if (found) void found.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
