// From Gitsune ae9906a `src/components/help/helpText.ts`; differences: English comments, Baku
// shortcut ids and key names (`ui.keys`), follows the shortcut presets (`useShortcutBindings`).
import { useCallback } from 'react';
import { useT } from '../../i18n';
import {
  comboOf,
  formatCombo,
  isMac,
  SHORTCUTS,
  useShortcutBindings,
  type ShortcutId,
} from '../../lib/shortcuts';

/**
 * Shortcuts quoted in the help texts (`{key:commandPalette}` → Ctrl+Maj+P, or ⇧⌘P on macOS), and
 * `{key:mod}` for the command key alone, `{key:inlayHold}` for the keys that show the inlay hints. An unbound shortcut leaves an empty text.
 *
 * React tip: `useCallback` keeps the same function while the language and the key bindings do
 * not change; the components that receive it do not re-render for nothing.
 */
export function useShortcutNames() {
  const t = useT();
  const overrides = useShortcutBindings((s) => s.overrides);
  return useCallback(
    (name: string) => {
      if (name === 'mod') return isMac ? '⌘' : t('ui.keys.ctrl');
      // Monaco's keys that show the inlay hints while held.
      if (name === 'inlayHold') return isMac ? '⌃⌥' : `${t('ui.keys.ctrl')}+${t('ui.keys.alt')}`;
      if (!(name in SHORTCUTS)) return undefined;
      const combo = comboOf(name as ShortcutId, isMac, overrides);
      return combo ? formatCombo(combo, t) : '';
    },
    [t, overrides],
  );
}
