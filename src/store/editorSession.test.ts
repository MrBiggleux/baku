import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { clipboardSide, comparePath } from '../lib/compare/documents';
import { searchSettings, SETTINGS_INDEX } from '../lib/settingsIndex';
import { EMPTY_EDITORS, openDoc, setPinned, splitGroup } from './editors';
import { restoredState, snapshot, withNotes } from './editorSession';
import { extensionOf, languageOverride } from './languageOverrides';

describe('open editors restored', () => {
  it('keeps the comparisons of files and notes, not those of a copied text', () => {
    let s = openDoc(EMPTY_EDITORS, comparePath('a.cs', 'note:n-1'), { pin: true });
    s = openDoc(s, comparePath('a.cs', clipboardSide('x')), { pin: true });
    const restored = restoredState(JSON.parse(JSON.stringify(snapshot(s, {}, 1))));
    expect(restored.docs.map((d) => d.path)).toEqual([comparePath('a.cs', 'note:n-1')]);
  });

  it('keeps notes and pinned notes, and adds the notes of the start page', () => {
    let s = openDoc(EMPTY_EDITORS, 'a.cs', { pin: true });
    s = openDoc(s, 'note:n-1', { pin: true });
    s = setPinned(s, 'note:n-1', true);
    const restored = restoredState(JSON.parse(JSON.stringify(snapshot(s, {}, 1))));
    expect(restored.docs.map((d) => [d.path, !!d.pinned])).toEqual([
      ['note:n-1', true],
      ['a.cs', false],
    ]);
    const note = { path: 'note:n-2', preview: false, dirty: false };
    const merged = withNotes(restored, [note]);
    expect(merged.groups[0].paths).toEqual(['note:n-1', 'a.cs', 'note:n-2']);
    expect(merged.docs.map((d) => d.path)).toContain('note:n-2');
    expect(withNotes(merged, [note])).toBe(merged);
    const alone = withNotes(EMPTY_EDITORS, [note]);
    expect(alone.active).toBe('note:n-2');
    expect(alone.groups).toEqual([{ id: 'g1', paths: ['note:n-2'], active: 'note:n-2' }]);
  });

  it('keeps the groups, the active files, the pinned tabs and the view states', () => {
    let s = openDoc(EMPTY_EDITORS, 'a.cs', { pin: true });
    s = openDoc(s, 'b.cs', { pin: true });
    s = setPinned(s, 'b.cs', true);
    s = splitGroup(s, 'g1', 'column');
    s = openDoc(s, 'c.md');
    const saved = snapshot(s, { 'a.cs': { cursor: 1 }, 'gone.cs': { cursor: 2 } }, 42);
    expect(saved).toEqual({
      groups: [
        { paths: ['b.cs', 'a.cs'], active: 'b.cs' },
        { paths: ['b.cs', 'c.md'], active: 'c.md' },
      ],
      activeGroup: 1,
      split: 'column',
      weights: [0.5, 0.5],
      pinned: ['b.cs'],
      // Only the documents still open.
      views: { 'a.cs': { cursor: 1 } },
      savedAt: 42,
    });
    const restored = restoredState(JSON.parse(JSON.stringify(saved)));
    expect(restored.groups.map((g) => g.paths)).toEqual([
      ['b.cs', 'a.cs'],
      ['b.cs', 'c.md'],
    ]);
    expect(restored.active).toBe('c.md');
    expect(restored.activeGroup).toBe('g2');
    expect(restored.split).toBe('column');
    // Restored as kept tabs (a preview is kept too), nothing modified.
    expect(restored.docs).toEqual([
      { path: 'b.cs', preview: false, dirty: false, pinned: true },
      { path: 'a.cs', preview: false, dirty: false },
      { path: 'c.md', preview: false, dirty: false },
    ]);
    expect(snapshot(EMPTY_EDITORS, {})).toBeNull();
  });

  it('keeps the grid: a lane split the other way, with its share', () => {
    let s = openDoc(EMPTY_EDITORS, 'a.cs', { pin: true });
    s = splitGroup(splitGroup(s, 'g1', 'row'), 'g2', 'column');
    s = { ...s, weights: { ...s.weights, l1: 2 } };
    const saved = snapshot(s, {}, 1)!;
    expect(saved).toMatchObject({ lanes: [null, 'l1', 'l1'], laneWeights: { l1: 2 } });
    const restored = restoredState(JSON.parse(JSON.stringify(saved)));
    expect(restored.groups.map((g) => g.lane)).toEqual([undefined, 'l1', 'l1']);
    expect(restored.weights).toEqual({ g1: 0.5, g2: 0.5, g3: 0.5, l1: 2 });
    // A lane left with one group (the other one held nothing restorable) is undone.
    const one = restoredState({
      ...saved,
      groups: [...saved.groups.slice(0, 2), { paths: ['decompiled:x.cs'], active: null }],
    });
    expect(one.groups.map((g) => g.lane)).toEqual([undefined, undefined]);
    expect(one.weights).toEqual({ g1: 0.5, g2: 2 });
  });

  it('repairs a saved session edited by hand', () => {
    const restored = restoredState({
      groups: [
        { paths: [], active: null },
        { paths: ['x.ts'], active: 'missing.ts' },
      ],
      activeGroup: 9,
      split: 'diagonal' as 'row',
      weights: [-1],
      pinned: [],
      views: {},
      savedAt: 0,
    });
    expect(restored.groups).toEqual([{ id: 'g1', paths: ['x.ts'], active: 'x.ts' }]);
    expect(restored).toMatchObject({ activeGroup: 'g1', split: 'row', weights: { g1: 1 } });
  });
});

describe('language overrides', () => {
  it('chooses the file, then its extension', () => {
    expect(extensionOf('C:\\db\\Orders.PKB')).toBe('pkb');
    expect(extensionOf('/w/.env')).toBe('env');
    expect(extensionOf('/w/Dockerfile')).toBe('');
    const overrides = { files: { '/w/notes.txt': 'markdown' }, extensions: { txt: 'ini' } };
    expect(languageOverride(overrides, '/w/notes.txt')).toBe('markdown');
    expect(languageOverride(overrides, '/w/other.txt')).toBe('ini');
    expect(languageOverride(overrides, '/w/a.cs')).toBeUndefined();
  });
});

describe('settings in search everywhere', () => {
  it('finds a setting by its title, then by its section and description', () => {
    const minimap = searchSettings('minimap', t);
    expect(minimap[0].entry.title).toBe('groups.minimap.show');
    expect(minimap[0].labelMatches?.length).toBeGreaterThan(0);
    expect(minimap.every((m) => m.entry.section === 'editor')).toBe(true);
    expect(searchSettings('', t)).toEqual([]);
    // Every entry has a translated title.
    for (const entry of SETTINGS_INDEX) expect(t(entry.title)).not.toBe(entry.title);
  });
});
