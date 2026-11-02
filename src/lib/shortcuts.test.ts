// From Makeneko 08ae795 `src/lib/shortcuts.test.ts`; differences: English, Baku shortcuts,
// physical keys, presets and unbound shortcuts.
import { afterEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import {
  formatCombo,
  matches,
  SHORTCUTS,
  shortcutText,
  useShortcutBindings,
  withShortcut,
} from './shortcuts';

const t = (key: MessageKey) => translate('fr', key);
const key = (
  k: string,
  mods: Partial<Record<'ctrl' | 'meta' | 'shift' | 'alt', boolean>> = {},
  code?: string,
) => ({
  key: k,
  code,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
});

afterEach(() => useShortcutBindings.getState().setOverrides({}));

describe('shortcuts', () => {
  it('are shown for the system', () => {
    expect(formatCombo(SHORTCUTS.commandPalette, t, false)).toBe('Ctrl+Maj+P');
    expect(formatCombo(SHORTCUTS.commandPalette, t, true)).toBe('⇧⌘P');
    expect(formatCombo(SHORTCUTS.newTerminal, t, true)).toBe('⌃⇧`');
    expect(shortcutText('help', t, false)).toBe('F1');
    expect(shortcutText('help', t, true)).toBe('⇧⌘?');
    expect(formatCombo({ key: 'PageDown' }, t, false)).toBe('Pg suiv');
  });

  it('match the keyboard events', () => {
    expect(matches(key('p', { ctrl: true }), 'quickOpen', false)).toBe(true);
    expect(matches(key('P', { ctrl: true, shift: true }), 'quickOpen', false)).toBe(false);
    expect(matches(key('P', { ctrl: true, shift: true }), 'commandPalette', false)).toBe(true);
    expect(matches(key('p', { meta: true, shift: true }), 'commandPalette', true)).toBe(true);
    // macOS: Ctrl is not ⌘.
    expect(matches(key('p', { ctrl: true, shift: true }), 'commandPalette', true)).toBe(false);
    expect(matches(key('F1'), 'help', false)).toBe(true);
    expect(matches(key('?', { meta: true, shift: true }), 'help', true)).toBe(true);
    expect(matches(key(',', { ctrl: true }), 'settings', false)).toBe(true);
  });

  it('match a physical key whatever the character', () => {
    // US keyboard: Shift+` gives `~`; French keyboard: a dead key.
    const terminal = (k: string) => key(k, { ctrl: true, shift: true }, 'Backquote');
    expect(matches(terminal('~'), 'newTerminal', false)).toBe(true);
    expect(matches(terminal('Dead'), 'newTerminal', false)).toBe(true);
    expect(matches(terminal('~'), 'newTerminal', true)).toBe(true);
    expect(matches(key('~', { ctrl: true, shift: true }, 'Digit2'), 'newTerminal', false)).toBe(
      false,
    );
  });

  it('follow the overrides of a preset', () => {
    useShortcutBindings.getState().setOverrides({
      quickOpen: { mod: true, shift: true, key: 'N' },
      togglePanel: null,
    });
    expect(matches(key('N', { ctrl: true, shift: true }), 'quickOpen', false)).toBe(true);
    expect(matches(key('p', { ctrl: true }), 'quickOpen', false)).toBe(false);
    expect(matches(key('j', { ctrl: true }), 'togglePanel', false)).toBe(false);
    expect(shortcutText('togglePanel', t, false)).toBe('');
    expect(withShortcut('Panneau', 'togglePanel', t)).toBe('Panneau');
    // Untouched shortcuts keep their default keys.
    expect(matches(key('s', { ctrl: true }), 'save', false)).toBe(true);
  });
});
