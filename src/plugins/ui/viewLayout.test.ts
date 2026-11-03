import { describe, expect, it } from 'vitest';
import { detailSize, MIN_LIST, neighbour, useViewLayout } from './viewLayout';

describe('layout of a plugin view', () => {
  it('sizes the detail: remembered, bounded, else the default', () => {
    // Beside the list: 380 px at most by default, 45 % of a narrower body.
    expect(detailSize(1000, false, undefined)).toEqual({
      size: 380,
      min: 200,
      max: 1000 - MIN_LIST,
    });
    expect(detailSize(600, false, undefined).size).toBe(270);
    // Remembered, but the list keeps its minimum; never below the detail's minimum.
    expect(detailSize(1000, false, 950).size).toBe(880);
    expect(detailSize(1000, false, 50).size).toBe(200);
    // Under the list (a narrow panel): a height.
    expect(detailSize(500, true, undefined)).toEqual({ size: 290, min: 100, max: 380 });
    expect(detailSize(150, true, 400)).toEqual({ size: 100, min: 100, max: 100 });
  });

  it('moves to the previous or next item from the detail', () => {
    const ids = ['SHOP-142', 'SHOP-147', 'SHOP-150'];
    expect(neighbour(ids, 'SHOP-147', 1)).toBe('SHOP-150');
    expect(neighbour(ids, 'SHOP-147', -1)).toBe('SHOP-142');
    expect(neighbour(ids, 'SHOP-150', 1)).toBeNull();
    expect(neighbour(ids, null, 1)).toBe('SHOP-142');
    expect(neighbour(ids, 'gone', -1)).toBe('SHOP-150');
    expect(neighbour([], null, 1)).toBeNull();
  });

  it('remembers the size and the hidden list per view', () => {
    const { set } = useViewLayout.getState();
    set('baku.jira\nissues', { width: 420 });
    set('baku.jira\nissues', { listHidden: true });
    set('baku.github\ngithub', { height: 200 });
    expect(useViewLayout.getState().views).toMatchObject({
      'baku.jira\nissues': { width: 420, listHidden: true },
      'baku.github\ngithub': { height: 200 },
    });
  });
});
