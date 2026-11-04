// From Gitsune ae9906a `src/lib/listbox.test.ts`; differences: English, IDE-flavoured samples.
import { describe, expect, it } from 'vitest';
import { edgeEnabled, filterSuggestions, fold, nextEnabled, typeAhead } from './listbox';

describe('fold', () => {
  it('ignores case and accents', () => {
    expect(fold('Développement')).toBe('developpement');
  });
});

describe('nextEnabled', () => {
  const enabled = [true, false, true, true];
  it('skips disabled entries', () => {
    expect(nextEnabled(enabled, 0, 1)).toBe(2);
    expect(nextEnabled(enabled, 2, -1)).toBe(0);
  });
  it('wraps around at the ends', () => {
    expect(nextEnabled(enabled, 3, 1)).toBe(0);
    expect(nextEnabled(enabled, 0, -1)).toBe(3);
  });
  it('starts from -1 or the length to reach the edges', () => {
    expect(nextEnabled(enabled, -1, 1)).toBe(0);
    expect(nextEnabled(enabled, 4, -1)).toBe(3);
    expect(edgeEnabled([false, true, true, false], 'first')).toBe(1);
    expect(edgeEnabled([false, true, true, false], 'last')).toBe(2);
  });
  it('returns -1 without an enabled entry', () => {
    expect(nextEnabled([false, false], 0, 1)).toBe(-1);
    expect(nextEnabled([], -1, 1)).toBe(-1);
  });
});

describe('typeAhead', () => {
  const labels = ['main', 'master', 'develop', 'Écriture', 'mobile'];
  const all = labels.map(() => true);
  it('finds the next entry starting with the letter', () => {
    expect(typeAhead(labels, all, 0, 'm')).toBe(1);
    expect(typeAhead(labels, all, 1, 'm')).toBe(4);
    expect(typeAhead(labels, all, 4, 'm')).toBe(0);
  });
  it('refines with a longer word without leaving a matching entry', () => {
    expect(typeAhead(labels, all, 1, 'ma')).toBe(1);
    expect(typeAhead(labels, all, 1, 'mai')).toBe(0);
  });
  it('cycles through the entries with a repeated letter', () => {
    expect(typeAhead(labels, all, 0, 'mm')).toBe(1);
  });
  it('ignores accents, case and disabled entries', () => {
    expect(typeAhead(labels, all, 0, 'ecr')).toBe(3);
    expect(typeAhead(labels, [true, false, true, true, true], 0, 'm')).toBe(4);
    expect(typeAhead(labels, all, 0, 'z')).toBe(-1);
  });
});

describe('filterSuggestions', () => {
  const targets = ['net8.0', 'net9.0', 'netstandard2.0', 'net48', 'net8.0'];
  it('returns everything (without duplicates) for an empty text', () => {
    expect(filterSuggestions(targets, '  ')).toEqual([
      'net8.0',
      'net9.0',
      'netstandard2.0',
      'net48',
    ]);
  });
  it('puts the starts before the contents', () => {
    expect(filterSuggestions(['main', 'develop', 'feature/main-menu', 'main'], 'MAIN')).toEqual([
      'main',
      'feature/main-menu',
    ]);
  });
  it('respects the limit', () => {
    const branches = ['main', 'develop', 'feature/main-menu', 'release/1.0'];
    expect(filterSuggestions(branches, 'r', 1)).toEqual(['release/1.0']);
    expect(filterSuggestions(branches, 'r', 2)).toEqual(['release/1.0', 'feature/main-menu']);
  });
});
