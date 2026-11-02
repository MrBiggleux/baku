import { describe, expect, it } from 'vitest';
import { closeDocs, openDoc, useEditors, type EditorTabState } from './editors';

const empty: EditorTabState = { docs: [], active: null, focusRequest: 0 };
const paths = (s: EditorTabState) => s.docs.map((d) => `${d.path}${d.preview ? '*' : ''}`);

describe('editor tabs', () => {
  it('replaces the preview with the next preview, keeps pinned tabs', () => {
    let s: EditorTabState = { ...empty, ...openDoc(empty, 'a.cs', { pin: true }) };
    s = { ...s, ...openDoc(s, 'b.cs') };
    s = { ...s, ...openDoc(s, 'c.cs') };
    expect(paths(s)).toEqual(['a.cs', 'c.cs*']);
    expect(s.active).toBe('c.cs');
    // Opening a preview again with a pin keeps it.
    s = { ...s, ...openDoc(s, 'c.cs', { pin: true, focus: true }) };
    expect(paths(s)).toEqual(['a.cs', 'c.cs']);
    expect(s.focusRequest).toBe(1);
    // A new document comes after the active one.
    s = { ...s, active: 'a.cs' };
    s = { ...s, ...openDoc(s, 'd.cs', { pin: true }) };
    expect(paths(s)).toEqual(['a.cs', 'd.cs', 'c.cs']);
  });

  it('activates the neighbour of a closed active document', () => {
    const s: EditorTabState = {
      ...empty,
      docs: ['a', 'b', 'c', 'd'].map((path) => ({ path, preview: false, dirty: false })),
      active: 'c',
    };
    expect(closeDocs(s, ['c']).active).toBe('d');
    expect(closeDocs(s, ['c', 'd']).active).toBe('b');
    expect(closeDocs({ ...s, active: 'b' }, ['c']).active).toBe('b');
    expect(closeDocs(s, ['a', 'b', 'c', 'd']).active).toBeNull();
  });

  it('a modified preview is kept open and only flag changes write the store', () => {
    const { open, setDirty, of } = useEditors.getState();
    open('t1', 'x.ts');
    setDirty('t1', 'x.ts', true);
    expect(of('t1').docs[0]).toMatchObject({ preview: false, dirty: true });
    const before = useEditors.getState().tabs;
    setDirty('t1', 'x.ts', true);
    expect(useEditors.getState().tabs).toBe(before);
    open('t1', 'y.ts');
    expect(of('t1').docs.map((d) => d.path)).toEqual(['x.ts', 'y.ts']);
  });
});
