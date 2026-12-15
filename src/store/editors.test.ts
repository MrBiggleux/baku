import { describe, expect, it } from 'vitest';
import { flexShares } from '../lib/flexShares';
import {
  closeDocs,
  closeInGroup,
  directionTarget,
  EMPTY_EDITORS,
  joinGroups,
  moveInDirection,
  moveToGroup,
  normalizeGrid,
  openDoc,
  setPinned,
  splitGroup,
  useEditors,
  type EditorTabState,
} from './editors';

const empty = EMPTY_EDITORS;
const paths = (s: EditorTabState) => s.docs.map((d) => `${d.path}${d.preview ? '*' : ''}`);
const groups = (s: EditorTabState) => s.groups.map((g) => g.paths.join(' '));
const open = (s: EditorTabState, ...files: string[]) =>
  files.reduce((state, path) => openDoc(state, path, { pin: true }), s);

describe('editor tabs', () => {
  it('replaces the preview with the next preview, keeps the others', () => {
    let s = openDoc(empty, 'a.cs', { pin: true });
    s = openDoc(s, 'b.cs');
    s = openDoc(s, 'c.cs');
    expect(paths(s)).toEqual(['a.cs', 'c.cs*']);
    expect(s.active).toBe('c.cs');
    // Opening a preview again with a pin keeps it.
    s = openDoc(s, 'c.cs', { pin: true, focus: true });
    expect(paths(s)).toEqual(['a.cs', 'c.cs']);
    expect(s.focusRequest).toBe(1);
    // A new document comes after the active one.
    s = openDoc(s, 'a.cs');
    s = openDoc(s, 'd.cs', { pin: true });
    expect(paths(s)).toEqual(['a.cs', 'd.cs', 'c.cs']);
  });

  it('activates the neighbour of a closed active document', () => {
    const s = openDoc(open(empty, 'a', 'b', 'c', 'd'), 'c');
    expect(closeDocs(s, ['c']).active).toBe('d');
    expect(closeDocs(s, ['c', 'd']).active).toBe('b');
    expect(closeDocs(openDoc(s, 'b'), ['c']).active).toBe('b');
    expect(closeDocs(s, ['a', 'b', 'c', 'd']).active).toBeNull();
  });

  it('a modified preview is kept open and only flag changes write the store', () => {
    const { open: openIn, setDirty, of } = useEditors.getState();
    openIn('t1', 'x.ts');
    setDirty('t1', 'x.ts', true);
    expect(of('t1').docs[0]).toMatchObject({ preview: false, dirty: true });
    const before = useEditors.getState().tabs;
    setDirty('t1', 'x.ts', true);
    expect(useEditors.getState().tabs).toBe(before);
    openIn('t1', 'y.ts');
    expect(of('t1').docs.map((d) => d.path)).toEqual(['x.ts', 'y.ts']);
  });
});

describe('pinned tabs', () => {
  it('stay first, are never replaced and keep their order', () => {
    let s = open(empty, 'a', 'b', 'c');
    s = setPinned(s, 'c', true);
    expect(groups(s)).toEqual(['c a b']);
    s = setPinned(s, 'b', true);
    expect(groups(s)).toEqual(['c b a']);
    // A new tab goes after the pinned ones even when a pinned tab is active.
    s = openDoc(openDoc(s, 'c'), 'd', { pin: true });
    expect(groups(s)).toEqual(['c b d a']);
    // A preview never replaces a pinned tab, even one that was a preview.
    s = setPinned(openDoc(s, 'e'), 'e', true);
    s = openDoc(s, 'f');
    expect(groups(s)).toEqual(['c b e f d a']);
    expect(s.docs.find((d) => d.path === 'e')).toMatchObject({ pinned: true, preview: false });
    // Unpinned: first of the others.
    s = setPinned(s, 'c', false);
    expect(groups(s)).toEqual(['b e c f d a']);
  });
});

describe('editor groups', () => {
  it('splits a group, the document shown by both, and closes it per group', () => {
    let s = open(empty, 'a', 'b');
    s = splitGroup(s, 'g1', 'row');
    expect(groups(s)).toEqual(['a b', 'b']);
    expect(s.activeGroup).toBe('g2');
    expect(s.weights).toEqual({ g1: 0.5, g2: 0.5 });
    // A document already shown by the other group opens there, a new one in the active group.
    s = openDoc(s, 'a');
    expect(s.activeGroup).toBe('g1');
    s = openDoc(openDoc(s, 'b', { group: 'g2' }), 'c', { pin: true });
    expect(groups(s)).toEqual(['a b', 'b c']);
    // Closed in one group only: still open in the other one.
    s = closeInGroup(s, 'g1', ['b']);
    expect(paths(s)).toEqual(['a', 'b', 'c']);
    // The last tab of a group closes the group.
    s = closeInGroup(s, 'g1', ['a']);
    expect(groups(s)).toEqual(['b c']);
    expect(s.activeGroup).toBe('g2');
    expect(s.weights).toEqual({ g2: 0.5 });
  });

  it('moves tabs between groups, to a new group, and joins them', () => {
    let s = open(empty, 'a', 'b', 'c');
    s = moveToGroup(s, 'c', 'g1', { beside: 'g1', direction: 'column' });
    expect(groups(s)).toEqual(['a b', 'c']);
    expect(s.split).toBe('column');
    expect(s.active).toBe('c');
    s = moveToGroup(s, 'a', 'g1', { group: 'g2', index: 0 });
    expect(groups(s)).toEqual(['b', 'a c']);
    expect(s.groups[0].active).toBe('b');
    // Reordered in its own group.
    s = moveToGroup(s, 'a', 'g2', { group: 'g2', index: 5 });
    expect(groups(s)).toEqual(['b', 'c a']);
    // Moving the last tab of a group away closes the group.
    s = moveToGroup(s, 'b', 'g1', { group: 'g2' });
    expect(groups(s)).toEqual(['c a b']);
    s = splitGroup(s, 'g2', 'row');
    expect(groups(joinGroups(s))).toEqual(['c a b']);
  });
});

describe('grid of groups', () => {
  /** Lanes as `a b | c` with the groups of a lane joined by `/`. */
  const grid = (s: EditorTabState) => {
    const lanes: string[][] = [];
    let key: string | undefined;
    for (const g of s.groups) {
      const lane = g.lane ?? g.id;
      if (lane !== key) lanes.push([]);
      key = lane;
      lanes[lanes.length - 1].push(g.paths.join(' '));
    }
    return `${s.split}: ${lanes.map((l) => l.join(' / ')).join(' | ')}`;
  };

  it('splits across the lanes without changing the other groups', () => {
    let s = splitGroup(open(empty, 'a', 'b'), 'g1', 'row');
    expect(grid(s)).toBe('row: a b | b');
    // Down from the right group: the right lane is cut in two, the left one stays whole.
    s = splitGroup(s, 'g2', 'column');
    expect(grid(s)).toBe('row: a b | b / b');
    expect(s.groups.map((g) => g.lane)).toEqual([undefined, 'l1', 'l1']);
    expect(s.weights).toEqual({ g1: 0.5, l1: 0.5, g2: 0.5, g3: 0.5 });
    // Along the lanes from a group of the lane: a new lane after it.
    s = splitGroup(s, 'g2', 'row');
    expect(grid(s)).toBe('row: a b | b / b | b');
    // A lane left with one group is a plain group again, with the lane's share.
    s = closeInGroup(closeInGroup(s, 'g3', ['b']), 'g4', ['b']);
    expect(grid(s)).toBe('row: a b | b');
    expect(s.groups[1].lane).toBeUndefined();
    // The right lane was shared with the closed one: it keeps its half of it.
    expect(s.weights).toEqual({ g1: 0.5, g2: 0.25 });
  });

  it('turns a single lane of several groups into plain groups the other way', () => {
    let s = splitGroup(splitGroup(open(empty, 'a', 'b'), 'g1', 'row'), 'g2', 'column');
    s = closeInGroup(s, 'g1', ['a', 'b']);
    expect(grid(s)).toBe('column: b | b');
    expect(s.groups.every((g) => !g.lane)).toBe(true);
    expect(s.weights).toEqual({ g2: 0.5, g3: 0.5 });
  });

  it('keeps the groups of a lane together and the weights of existing keys', () => {
    const result = normalizeGrid(
      [
        { id: 'g1', paths: ['a'], active: 'a', lane: 'l1' },
        { id: 'g2', paths: ['b'], active: 'b' },
        { id: 'g3', paths: ['c'], active: 'c', lane: 'l1' },
      ],
      'row',
      { l1: 2, g1: 1, g3: 3, g9: 4, l7: 1 },
    );
    expect(result.groups.map((g) => g.id)).toEqual(['g1', 'g3', 'g2']);
    expect(result.weights).toEqual({ l1: 2, g1: 1, g3: 3 });
  });

  it('moves a tab left, right, up and down', () => {
    // a b c in one group: down makes a group below, up brings it back (the lower one closes).
    let s = moveInDirection(open(empty, 'a', 'b', 'c'), 'c', 'g1', 'down');
    expect(grid(s)).toBe('column: a b | c');
    expect(grid(moveInDirection(s, 'c', 'g2', 'up'))).toBe('column: a b c');
    // Right from the lower group: only that row is cut in two.
    s = moveInDirection(open(s, 'd'), 'd', 'g2', 'right');
    expect(grid(s)).toBe('column: a b | c / d');
    expect(grid(moveInDirection(s, 'd', 'g3', 'left'))).toBe('column: a b | c d');
    // The same the other way round.
    s = moveInDirection(open(empty, 'a', 'b', 'c'), 'c', 'g1', 'right');
    s = moveInDirection(open(s, 'd'), 'd', 'g2', 'down');
    expect(grid(s)).toBe('row: a b | c / d');
    s = moveInDirection(s, 'b', 'g1', 'down');
    expect(grid(s)).toBe('row: a / b | c / d');
    // Left from the lower right group: the lower left one (the same place in the lane).
    expect(grid(moveInDirection(s, 'd', 'g3', 'left'))).toBe('row: a / b d | c');
    expect(grid(moveInDirection(s, 'c', 'g2', 'left'))).toBe('row: a c / b | d');
  });

  it('does nothing when a move would give the same layout back', () => {
    const one = open(empty, 'a');
    expect(directionTarget(one, 'g1', 'left')).toBeNull();
    expect(directionTarget(one, 'g1', 'down')).toBeNull();
    let s = moveInDirection(open(empty, 'a', 'b'), 'b', 'g1', 'right');
    expect(grid(s)).toBe('row: a | b');
    expect(directionTarget(s, 'g2', 'right')).toBeNull();
    expect(directionTarget(s, 'g2', 'down')).toBeNull();
    expect(directionTarget(s, 'g2', 'left')).toEqual({ group: 'g1' });
    // A tab alone in a group of a lane can still leave the lane.
    s = moveInDirection(open(s, 'c'), 'c', 'g2', 'down');
    expect(grid(s)).toBe('row: a | b / c');
    expect(directionTarget(s, 'g3', 'right')).toEqual({
      beside: 'g3',
      direction: 'row',
      before: false,
    });
    expect(grid(moveInDirection(s, 'c', 'g3', 'right'))).toBe('row: a | b | c');
  });
});

describe('flex shares', () => {
  it('fill the line whatever the weights left by closed groups', () => {
    // A split then the new group closed: the group left keeps 0.5, and still fills the area.
    const s = closeInGroup(splitGroup(open(empty, 'a'), 'g1', 'row'), 'g2', ['a']);
    expect(s.weights).toEqual({ g1: 0.5 });
    expect(flexShares(['g1'], s.weights)).toEqual([1]);
    expect(flexShares(['a', 'b'], { a: 0.125, b: 0.375 })).toEqual([0.5, 1.5]);
    // Missing or invalid weights count as 1.
    expect(flexShares(['a', 'b', 'c'], { a: 2, b: -1 })).toEqual([1.5, 0.75, 0.75]);
  });
});
