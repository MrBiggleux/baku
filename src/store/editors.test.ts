import { describe, expect, it } from 'vitest';
import {
  closeDocs,
  closeInGroup,
  EMPTY_EDITORS,
  joinGroups,
  moveToGroup,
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
