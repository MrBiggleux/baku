import { afterEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import {
  commandForKey,
  fuzzyScore,
  rankCommands,
  registerCommands,
  runCommand,
  useCommandRegistry,
  type Command,
} from './commands';

const t = (key: MessageKey) => translate('en', key);
const command = (id: string, label: Command['label'], extra: Partial<Command> = {}): Command => ({
  id,
  label,
  run: () => {},
  ...extra,
});

afterEach(() => useCommandRegistry.setState({ commands: [] }));

describe('fuzzyScore', () => {
  it('needs the letters in order', () => {
    expect(fuzzyScore('tsb', 'Toggle Sidebar')).toBeGreaterThan(0);
    expect(fuzzyScore('bst', 'Toggle Sidebar')).toBe(-1);
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('prefers a substring, all the more at the start', () => {
    const start = fuzzyScore('toggle', 'Toggle Sidebar');
    const inside = fuzzyScore('side', 'Toggle Sidebar');
    const scattered = fuzzyScore('tgsd', 'Toggle Sidebar');
    expect(start).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(scattered);
  });

  it('prefers word starts and contiguous runs', () => {
    // "Toggle Sidebar": two word starts, then "si" contiguous; "Tests in": scattered letters.
    expect(fuzzyScore('tsi', 'Toggle Sidebar')).toBeGreaterThan(fuzzyScore('tsi', 'Tests in'));
    // camelCase humps count as word starts.
    expect(fuzzyScore('fif', 'findInFiles')).toBeGreaterThan(fuzzyScore('fif', 'fixif'));
  });

  it('ignores case, accents and spaces in the query', () => {
    expect(fuzzyScore('PARAMETRES', 'Paramètres')).toBeGreaterThan(1000);
    expect(fuzzyScore('tog side', 'Toggle Sidebar')).toBeGreaterThan(0);
  });
});

describe('rankCommands', () => {
  const commands = [
    command('view.sidebar', 'Toggle Sidebar', { group: 'View' }),
    command('file.save', 'Save', { group: 'File' }),
    command('view.panel', 'Toggle Panel', { group: 'View' }),
    command('file.close', 'Close Editor', { group: 'File', enabled: () => false }),
    command('help.open', (t) => t('ui.palette.open'), { group: 'Help' }),
  ];

  it('without a query: the enabled commands grouped', () => {
    expect(rankCommands(commands, ' ', t).map((c) => c.id)).toEqual([
      'view.sidebar',
      'view.panel',
      'file.save',
      'help.open',
    ]);
  });

  it('with a query: by score, labels translated, group and hint searched too', () => {
    expect(rankCommands(commands, 'panel', t).map((c) => c.id)).toEqual(['view.panel']);
    expect(rankCommands(commands, 'show all', t).map((c) => c.id)).toEqual(['help.open']);
    expect(rankCommands(commands, 'file', t).map((c) => c.id)).toEqual(['file.save']);
    expect(rankCommands(commands, 'toggle', t, 1)).toHaveLength(1);
  });
});

describe('registry', () => {
  it('registers, replaces and unregisters commands', () => {
    const first = command('a', 'First');
    const unregister = registerCommands(first, command('b', 'Second'));
    const replacement = command('a', 'Replaced');
    registerCommands(replacement);
    expect(useCommandRegistry.getState().commands.map((c) => c.label)).toEqual([
      'Second',
      'Replaced',
    ]);
    // Unregistering the first registration keeps the newer `a`.
    unregister();
    expect(useCommandRegistry.getState().commands).toEqual([replacement]);
  });

  it('runs a command by id or by its shortcut, unless it is disabled', () => {
    const run = vi.fn();
    let enabled = true;
    registerCommands(
      command('file.save', 'Save', { shortcut: 'save', run, enabled: () => enabled }),
    );
    expect(runCommand('file.save')).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    const ctrlS = { key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false };
    expect(commandForKey(ctrlS, undefined, false)?.id).toBe('file.save');
    enabled = false;
    expect(runCommand('file.save')).toBe(false);
    expect(commandForKey(ctrlS, undefined, false)).toBeUndefined();
    expect(runCommand('nope')).toBe(false);
  });
});
