import { beforeEach, describe, expect, it } from 'vitest';
import { colorOfKey } from '../lib/tabGroups';
import { groupInfo, useTabGroups } from './tabGroups';

describe('tab groups store', () => {
  beforeEach(() => useTabGroups.setState({ auto: 'none', byRoot: {}, editor: null }));

  it('makes groups by hand, moves documents between them and drops the empty ones', () => {
    const s = useTabGroups.getState();
    const a = s.create('/w', ['a.cs', 'b.cs'], 'Review');
    const b = s.create('/w', ['c.cs']);
    expect(s.of('/w').manual.map((m) => m.color)).toEqual(['grey', 'blue']);
    s.add('/w', b, 'a.cs');
    expect(s.of('/w').manual.map((m) => m.paths)).toEqual([['b.cs'], ['c.cs', 'a.cs']]);
    s.remove('/w', 'b.cs');
    expect(s.of('/w').manual.map((m) => m.id)).toEqual([b]);
    expect(a).not.toBe(b);
  });

  it('shows a document in its group made by hand before its automatic one', () => {
    const s = useTabGroups.getState();
    const id = s.create('/w', ['a.cs'], 'Review');
    const auto = { key: 'ext:.cs', name: '.cs' };
    expect(groupInfo(s.of('/w'), 'a.cs', auto)).toMatchObject({ key: id, manual: true });
    expect(groupInfo(s.of('/w'), 'b.cs', auto)).toMatchObject({
      key: 'ext:.cs',
      color: colorOfKey('ext:.cs'),
    });
    s.setColor('/w', 'ext:.cs', 'red');
    s.toggle('/w', 'ext:.cs');
    expect(groupInfo(s.of('/w'), 'b.cs', auto)?.color).toBe('red');
    expect(s.of('/w').collapsed).toEqual(['ext:.cs']);
    expect(s.of('/other').manual).toEqual([]);
  });
});
