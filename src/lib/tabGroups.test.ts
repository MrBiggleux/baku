import { afterEach, describe, expect, it } from 'vitest';
import { setKnownFolders } from './locations';
import {
  arrangeTabs,
  autoGroupOf,
  colorOfKey,
  nextColor,
  type TabGroupInfo,
  type TabSlot,
} from './tabGroups';
import type { SolutionNode } from './types';

const NODES: SolutionNode[] = [
  {
    type: 'folder',
    name: 'src',
    children: [
      { type: 'project', name: 'Api', path: 'src/Api/Api.csproj', kind: 'c-sharp' },
      {
        type: 'project',
        name: 'Api.Tests',
        path: 'src/Api/Tests/Api.Tests.csproj',
        kind: 'c-sharp',
      },
    ],
  },
];

describe('autoGroupOf', () => {
  afterEach(() => setKnownFolders([]));

  it('groups by the deepest project, or by the attached folder', () => {
    setKnownFolders([{ id: 'ui', name: 'Front', path: '/work/front' }]);
    expect(autoGroupOf('src/Api/Program.cs', 'project', NODES)).toEqual({
      key: 'project:src/Api/Api.csproj',
      name: 'Api',
    });
    expect(autoGroupOf('src/Api/Tests/OrderTests.cs', 'project', NODES)?.name).toBe('Api.Tests');
    expect(autoGroupOf('@ui/src/main.ts', 'project', NODES)).toEqual({
      key: 'project:@ui',
      name: 'Front',
    });
    expect(autoGroupOf('README.md', 'project', NODES)).toBeNull();
  });

  it('groups by extension, in lower case', () => {
    expect(autoGroupOf('src/A.CS', 'extension', NODES)).toEqual({ key: 'ext:.cs', name: '.cs' });
    expect(autoGroupOf('Dockerfile', 'extension', NODES)).toBeNull();
    expect(autoGroupOf('.gitignore', 'extension', NODES)).toBeNull();
  });

  it('groups by folder, named as shown', () => {
    setKnownFolders([{ id: 'ui', name: 'Front', path: '/work/front' }]);
    expect(autoGroupOf('src/Api/Program.cs', 'folder', NODES)).toEqual({
      key: 'folder:src/Api',
      name: 'Api',
    });
    expect(autoGroupOf('@ui/main.ts', 'folder', NODES)).toEqual({
      key: 'folder:@ui',
      name: 'Front',
    });
    expect(autoGroupOf('README.md', 'folder', NODES)).toBeNull();
  });

  it('leaves notes and comparisons out, and everything when off', () => {
    expect(autoGroupOf('note:3', 'extension', NODES)).toBeNull();
    expect(autoGroupOf('src/Api/Program.cs', 'none', NODES)).toBeNull();
  });
});

describe('colours', () => {
  it('takes the first free colour', () => {
    expect(nextColor([])).toBe('grey');
    expect(nextColor(['grey', 'blue'])).toBe('red');
  });

  it('gives a key always the same colour, never grey', () => {
    expect(colorOfKey('ext:.cs')).toBe(colorOfKey('ext:.cs'));
    for (const key of ['a', 'b', 'project:x', 'ext:.ts', 'folder:src'])
      expect(colorOfKey(key)).not.toBe('grey');
  });
});

describe('arrangeTabs', () => {
  const group = (key: string, manual = false): TabGroupInfo => ({
    key,
    name: key,
    color: 'blue',
    manual,
  });
  const groups: Record<string, TabGroupInfo> = {
    'a.cs': group('cs'),
    'b.ts': group('ts'),
    'c.cs': group('cs'),
    'd.ts': group('ts'),
    'p.cs': group('cs'),
    'n.md': group('m1', true),
  };
  const show = (slots: TabSlot[]) =>
    slots.map((s) => (s.kind === 'chip' ? `[${s.group.key}${s.collapsed ? '+' : ''}]` : s.path));
  const arrange = (paths: string[], collapsed: string[] = [], active: string | null = null) =>
    arrangeTabs(paths, {
      pinned: (p) => p === 'p.cs',
      groupOf: (p) => groups[p] ?? null,
      collapsed: (k) => collapsed.includes(k),
      active,
    });

  it('gathers the tabs of a group at the place of the first one, pinned tabs first', () => {
    expect(show(arrange(['p.cs', 'a.cs', 'x.txt', 'b.ts', 'c.cs', 'd.ts']))).toEqual([
      'p.cs',
      '[cs]',
      'a.cs',
      'c.cs',
      'x.txt',
      '[ts]',
      'b.ts',
      'd.ts',
    ]);
  });

  it('labels a single automatic tab only by its colour, a manual group always', () => {
    const slots = arrange(['a.cs', 'n.md']);
    expect(show(slots)).toEqual(['a.cs', '[m1]', 'n.md']);
    expect(slots[0]).toMatchObject({ kind: 'tab', group: { key: 'cs' } });
  });

  it('keeps the index of each tab in the group, and the active tab of a collapsed group', () => {
    const slots = arrange(['a.cs', 'b.ts', 'c.cs'], ['cs'], 'c.cs');
    expect(show(slots)).toEqual(['[cs+]', 'c.cs', 'b.ts']);
    expect(slots.flatMap((s) => (s.kind === 'tab' ? [s.index] : []))).toEqual([2, 1]);
  });
});
