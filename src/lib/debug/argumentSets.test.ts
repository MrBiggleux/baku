import { describe, expect, it } from 'vitest';
import {
  argumentsKey,
  chosenArgs,
  chosenSet,
  moved,
  newSetId,
  runName,
  savedArguments,
  setChoice,
  setProblems,
  uniqueSetName,
  type ArgumentSet,
} from './argumentSets';

const sets: ArgumentSet[] = [
  { id: 'a', name: 'Import', args: 'import --file "C:\\data\\two words.csv" --dry-run' },
  { id: 'b', name: 'Help', args: '--help' },
];

describe('argument sets', () => {
  it('keeps the profile arguments by default', () => {
    expect(chosenArgs({ sets, choice: 'profile' })).toBeNull();
  });

  it('starts without arguments', () => {
    expect(chosenArgs({ sets, choice: 'none' })).toEqual([]);
  });

  it('splits the chosen set as a command line', () => {
    expect(chosenArgs({ sets, choice: setChoice('a') })).toEqual([
      'import',
      '--file',
      'C:\\data\\two words.csv',
      '--dry-run',
    ]);
    expect(chosenSet({ sets, choice: setChoice('b') })?.name).toBe('Help');
  });

  it('falls back to the profile when the chosen set is gone', () => {
    expect(chosenArgs({ sets, choice: setChoice('zz') })).toBeNull();
    expect(chosenSet({ sets, choice: setChoice('zz') })).toBeNull();
  });

  it('an empty set starts without arguments', () => {
    expect(chosenArgs({ sets: [{ id: 'e', name: 'Empty', args: '  ' }], choice: 'set:e' })).toEqual(
      [],
    );
  });

  it('reports missing and duplicate names', () => {
    expect(
      setProblems([
        { id: '1', name: ' ', args: '' },
        { id: '2', name: 'Run', args: '' },
        { id: '3', name: 'run ', args: '' },
      ]),
    ).toEqual([
      { kind: 'noName', id: '1' },
      { kind: 'duplicate', id: '3' },
    ]);
    expect(setProblems(sets)).toEqual([]);
  });

  it('saves trimmed names and a choice that still exists', () => {
    const saved = savedArguments([{ id: 'a', name: ' Import ', args: 'x' }], setChoice('a'));
    expect(saved).toEqual({ sets: [{ id: 'a', name: 'Import', args: 'x' }], choice: 'set:a' });
    expect(savedArguments([], setChoice('a')).choice).toBe('profile');
    expect(savedArguments([], 'none').choice).toBe('none');
  });

  it('names new sets uniquely', () => {
    expect(uniqueSetName('Set', [])).toBe('Set');
    expect(uniqueSetName('Set', ['set', 'Set 2'])).toBe('Set 3');
  });

  it('moves a set up and down', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moved(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moved(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('gives distinct ids, keys and channel names', () => {
    expect(newSetId()).not.toBe(newSetId());
    expect(argumentsKey('/w/App.sln', 'src/App/App.csproj')).toBe('/w/App.sln\nsrc/App/App.csproj');
    expect(runName('App', null)).toBe('App');
    expect(runName('App', sets[1])).toBe('App · Help');
  });
});
