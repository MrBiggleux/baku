import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { registerCommands, resolveKey, useCommandRegistry } from './commands';
import {
  bindingsOf,
  comboFor,
  EDITOR_COMMANDS,
  editorRules,
  findConflicts,
  KEYMAP_IDS,
  KEYMAPS,
  monacoStroke,
  presetShortcut,
  sameShortcut,
  SHORTCUT_SCOPES,
  strokeFromEvent,
  validOverrides,
} from './keymaps';
import { formatCombo, SHORTCUTS, useShortcutBindings, type ShortcutId } from './shortcuts';

const t = (key: MessageKey) => translate('en', key);
const IDS = Object.keys(SHORTCUTS) as ShortcutId[];
const keys = (keymap: (typeof KEYMAP_IDS)[number], id: ShortcutId, mac = false) => {
  const combo = comboFor(id, KEYMAPS[keymap], mac);
  return combo ? formatCombo(combo, t, mac) : '';
};
const event = (
  key: string,
  code: string,
  mods: Partial<Record<'ctrl' | 'meta' | 'shift' | 'alt', boolean>> = {},
) => ({
  key,
  code,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
});

describe('keymap presets', () => {
  it('have no conflicting keys, on Windows / Linux and on macOS', () => {
    for (const keymap of KEYMAP_IDS)
      for (const mac of [false, true])
        expect(findConflicts(KEYMAPS[keymap], mac), `${keymap} mac=${mac}`).toEqual({});
  });

  it('follow the default keymaps of Rider and Visual Studio', () => {
    expect(keys('rider', 'goToDefinition')).toBe('Ctrl+B');
    expect(keys('rider', 'goToDefinition', true)).toBe('⌘B');
    expect(keys('rider', 'goToImplementation')).toBe('Ctrl+Alt+B');
    expect(keys('rider', 'findReferences')).toBe('Alt+F7');
    expect(keys('rider', 'rename')).toBe('Shift+F6');
    expect(keys('rider', 'toggleLineComment')).toBe('Ctrl+/');
    expect(keys('rider', 'duplicateLine')).toBe('Ctrl+D');
    expect(keys('rider', 'build')).toBe('Ctrl+F9');
    expect(keys('rider', 'commandPalette')).toBe('Ctrl+Shift+A');
    expect(keys('rider', 'quickOpen', true)).toBe('⇧⌘O');
    expect(keys('rider', 'navigateBack', true)).toBe('⌘[');
    expect(keys('rider', 'addLineComment')).toBe('');
    expect(keys('visual-studio', 'build')).toBe('Ctrl+Shift+B');
    expect(keys('visual-studio', 'goToDefinition')).toBe('F12');
    expect(keys('visual-studio', 'goToImplementation')).toBe('Ctrl+F12');
    expect(keys('visual-studio', 'findReferences')).toBe('Shift+F12');
    expect(keys('visual-studio', 'addLineComment')).toBe('Ctrl+K, Ctrl+C');
    expect(keys('visual-studio', 'rename')).toBe('Ctrl+R, Ctrl+R');
    expect(keys('visual-studio', 'rename', true)).toBe('⌘R ⌘R');
    expect(keys('visual-studio', 'navigateBack')).toBe('Ctrl+-');
    expect(keys('visual-studio', 'goToLine')).toBe('Ctrl+G');
    // Baku: today's bindings.
    expect(KEYMAPS.baku).toEqual({});
    expect(keys('baku', 'build')).toBe('Ctrl+Shift+B');
  });

  it('give every editor shortcut a Monaco command and keys Monaco can bind', () => {
    for (const id of IDS) expect(!!EDITOR_COMMANDS[id], id).toBe(SHORTCUT_SCOPES[id] === 'editor');
    for (const keymap of KEYMAP_IDS)
      for (const mac of [false, true]) {
        const rules = editorRules(KEYMAPS[keymap], mac, () => true);
        const bound = rules.filter((r) => r.strokes.length > 0).map((r) => r.command);
        const expected = Object.keys(EDITOR_COMMANDS).filter(
          (id) => comboFor(id as ShortcutId, KEYMAPS[keymap], mac) !== null,
        );
        expect(bound.length, `${keymap} mac=${mac}`).toBe(expected.length);
      }
  });

  it('turn the bindings into Monaco rules', () => {
    const rules = editorRules(KEYMAPS['visual-studio'], false, (c) => c !== 'baku.rename');
    expect(rules.find((r) => r.command.includes('rename'))).toBeUndefined();
    expect(rules).toContainEqual({ command: '-editor.action.addCommentLine', strokes: [] });
    const comment = rules.find((r) => r.command === 'editor.action.addCommentLine');
    expect(comment?.strokes.map((s) => s.keyCode)).toEqual(['KeyK', 'KeyC']);
    const duplicate = rules.find((r) => r.command === 'editor.action.duplicateSelection');
    expect(duplicate?.strokes).toEqual([
      { ctrlCmd: true, winCtrl: false, shift: false, alt: false, keyCode: 'KeyD' },
    ]);
    // Back and forward are commands of the window, not of Monaco.
    expect(rules.some((r) => r.command.startsWith('cursorUndo'))).toBe(false);
    // An unbound shortcut only removes Monaco's own keys.
    const rider = editorRules(KEYMAPS.rider, false, () => true);
    expect(rider.filter((r) => r.command.endsWith('addCommentLine'))).toEqual([
      { command: '-editor.action.addCommentLine', strokes: [] },
    ]);
    // macOS: ⌘ is CtrlCmd, Control is WinCtrl.
    expect(monacoStroke({ ctrl: true, key: 'G' }, true)).toMatchObject({
      ctrlCmd: false,
      winCtrl: true,
      keyCode: 'KeyG',
    });
    expect(monacoStroke({ ctrl: true, key: 'Space' }, false)).toMatchObject({
      ctrlCmd: true,
      keyCode: 'Space',
    });
    expect(monacoStroke({ key: 'ArrowUp', alt: true }, false)?.keyCode).toBe('UpArrow');
    expect(monacoStroke({ key: 'F12' }, false)?.keyCode).toBe('F12');
    expect(monacoStroke({ key: '[', mod: true }, true)?.keyCode).toBe('BracketLeft');
    expect(monacoStroke({ key: 'MediaPlay' }, false)).toBeNull();
  });
});

describe('user bindings', () => {
  it('go over the preset and show their conflicts', () => {
    const bindings = bindingsOf('rider', { save: { mod: true, key: 'B' } });
    expect(comboFor('save', bindings, false)).toEqual({ mod: true, key: 'B' });
    // Ctrl+B is also Rider's go to definition: the editor would take it.
    const conflicts = findConflicts(bindings, false);
    expect(conflicts.save).toEqual(['goToDefinition']);
    expect(conflicts.goToDefinition).toEqual(['save']);
    // Different scopes (explorer, editor): no conflict.
    expect(findConflicts(bindingsOf('baku', { renameFile: { key: 'F8' } }), false)).toEqual({});
    // A single stroke that starts a chord of the same scope.
    const chord = findConflicts(bindingsOf('baku', { find: { mod: true, key: 'K' } }), false);
    expect(chord.find).toEqual([
      'addLineComment',
      'removeLineComment',
      'formatSelection',
      'pinTab',
    ]);
  });

  it('are recorded from the keyboard', () => {
    expect(strokeFromEvent(event('Control', 'ControlLeft', { ctrl: true }), false)).toBeNull();
    expect(strokeFromEvent(event('b', 'KeyB', { ctrl: true }), false)).toEqual({
      mod: true,
      key: 'B',
    });
    // macOS: ⌘ and Control are two keys; Option changes the character, not the key.
    expect(strokeFromEvent(event('∆', 'KeyJ', { alt: true, ctrl: true }), true)).toEqual({
      ctrl: true,
      alt: true,
      key: 'J',
    });
    expect(strokeFromEvent(event('b', 'KeyB', { meta: true }), true)).toEqual({
      mod: true,
      key: 'B',
    });
    // French keyboard: the dead key of `` ` `` keeps its physical key.
    expect(strokeFromEvent(event('Dead', 'Backquote', { ctrl: true }), false)).toEqual({
      mod: true,
      key: '`',
      code: 'Backquote',
    });
    expect(strokeFromEvent(event(' ', 'Space', { ctrl: true }), false)).toEqual({
      mod: true,
      key: 'Space',
    });
    expect(strokeFromEvent(event('F6', 'F6', { shift: true }), false)).toEqual({
      shift: true,
      key: 'F6',
    });
  });

  it('are read back safely and compared with the preset', () => {
    expect(
      validOverrides({
        save: { mod: true, key: 'S' },
        nope: { key: 'A' },
        build: null,
        find: { key: '' },
        rename: { key: 'F2', mac: { key: 3 } },
      }),
    ).toEqual({ save: { mod: true, key: 'S' }, build: null });
    expect(validOverrides('x')).toEqual({});
    expect(sameShortcut(presetShortcut('rider', 'rename'), { shift: true, key: 'F6' })).toBe(true);
    expect(sameShortcut(presetShortcut('rider', 'rename'), { key: 'F2' })).toBe(false);
    expect(sameShortcut(presetShortcut('rider', 'addLineComment'), null)).toBe(true);
  });
});

describe('chords', () => {
  it('wait for their second stroke', () => {
    const before = useCommandRegistry.getState().commands;
    let ran = 0;
    const unregister = registerCommands({
      id: 'test.chord',
      label: 'Chord',
      // Visual Studio's rename: Ctrl+R, Ctrl+R (a global command for the test).
      shortcut: 'rename',
      run: () => void ran++,
    });
    const ctrlR = event('r', 'KeyR', { ctrl: true });
    const { setOverrides } = useShortcutBindings.getState();
    setOverrides(KEYMAPS['visual-studio']);
    try {
      expect(resolveKey(ctrlR, null, undefined, false)).toBe('prefix');
      expect((resolveKey(ctrlR, ctrlR, undefined, false) as { id: string }).id).toBe('test.chord');
      expect(resolveKey(event('x', 'KeyX', { ctrl: true }), ctrlR, undefined, false)).toBe(
        undefined,
      );
    } finally {
      setOverrides({});
      unregister();
    }
    expect(useCommandRegistry.getState().commands).toEqual(before);
    expect(ran).toBe(0);
  });
});
