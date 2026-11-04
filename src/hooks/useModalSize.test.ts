// From Inkoi d5ddf2a `src/bestiaire/useModalSize.test.ts`; differences: English, in-memory
// storage (no DOM in the tests), Baku storage key.
import { describe, expect, it } from 'vitest';
import { readModalSize, resizedTo } from './useModalSize';

const screen = { width: 1440, height: 900 };

/** In-memory storage with the given values. */
const storage = (values: Record<string, string> = {}) => ({
  getItem: (key: string) => values[key] ?? null,
});

describe('resizedTo', () => {
  it('grows by twice the movement (centred window)', () => {
    expect(resizedTo({ width: 860, height: 700 }, { x: 20, y: 10 }, screen)).toEqual({
      width: 900,
      height: 720,
    });
  });

  it('does not go below the minimum size', () => {
    expect(resizedTo({ width: 600, height: 500 }, { x: -200, y: -200 }, screen)).toEqual({
      width: 560,
      height: 420,
    });
  });

  it('does not exceed the screen, margin included', () => {
    expect(resizedTo({ width: 1300, height: 800 }, { x: 500, y: 500 }, screen)).toEqual({
      width: 1408,
      height: 868,
    });
  });

  it('on a small screen, the screen wins over the minimum size', () => {
    expect(
      resizedTo({ width: 400, height: 400 }, { x: 0, y: 0 }, { width: 420, height: 380 }),
    ).toEqual({ width: 388, height: 348 });
  });
});

describe('readModalSize', () => {
  it('without key, storage or value: default size', () => {
    expect(readModalSize(undefined, storage())).toEqual({ size: null, maximized: false });
    expect(readModalSize('settings', undefined)).toEqual({ size: null, maximized: false });
    expect(readModalSize('settings', storage())).toEqual({ size: null, maximized: false });
  });

  it('reads the saved size and maximised state back', () => {
    const saved = storage({
      'baku.modal.settings': JSON.stringify({ size: { width: 900, height: 640 }, maximized: true }),
    });
    expect(readModalSize('settings', saved)).toEqual({
      size: { width: 900, height: 640 },
      maximized: true,
    });
  });

  it('ignores an unreadable value', () => {
    expect(readModalSize('settings', storage({ 'baku.modal.settings': '{not json' }))).toEqual({
      size: null,
      maximized: false,
    });
    const invalid = storage({ 'baku.modal.settings': JSON.stringify({ size: { width: 'x' } }) });
    expect(readModalSize('settings', invalid)).toEqual({ size: null, maximized: false });
  });
});
