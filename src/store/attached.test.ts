// Folders attached to a workspace (issue #38) through the stores and the demo engine: saved per
// workspace, listed by the explorer, watched, searched and scanned for npm tasks.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_UI_FOLDER } from '../lib/backend/demoData';
import { demoWatch, emitDemoFsEvent } from '../lib/backend/demoWatch';
import { absolutePath } from '../lib/editorActions';
import { useExplorer } from './explorer';
import { onFilesChanged, parseWatchKey, startFsWatch, watchKey } from './fsWatch';
import { mergeStats, useSearch } from './search';
import { useTasks } from './tasks';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const UI_ROOT = '/demo/contoso-ui';

/** Lets the asynchronous demo engine answer. */
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const workspace = (tabId: string) =>
  useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace;

describe('attached folders', () => {
  let tabId: string;

  beforeEach(async () => {
    startFsWatch();
    const { tabs } = useWorkspace.getState();
    useWorkspace.getState().closeOthers(tabs[0].id);
    useWorkspace.getState().close(tabs[0].id);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
  });

  afterEach(async () => {
    // The demo default again for the next test.
    await useWorkspace.getState().setAttached(tabId, [DEMO_UI_FOLDER]);
  });

  it('come with the workspace and are saved per workspace', async () => {
    expect(workspace(tabId)?.attached).toEqual([DEMO_UI_FOLDER]);
    const renamed = { ...DEMO_UI_FOLDER, name: 'Back-office' };
    await useWorkspace.getState().setAttached(tabId, [renamed]);
    expect(workspace(tabId)?.attached).toEqual([renamed]);

    // Reopened (next start): the saved list, not the default.
    useWorkspace.getState().close(tabId);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
    expect(workspace(tabId)?.attached).toEqual([renamed]);

    await useWorkspace.getState().setAttached(tabId, []);
    useWorkspace.getState().close(tabId);
    await useWorkspace.getState().open(SHOP);
    tabId = useWorkspace.getState().activeId;
    expect(workspace(tabId)?.attached).toEqual([]);
  });

  it('are listed, resolved and watched as locations', async () => {
    useExplorer.getState().load(tabId, '/demo/contoso-shop', ['@ui', '@ui/src']);
    await settle();
    const dirs = useExplorer.getState().of(tabId).dirs;
    expect(Array.isArray(dirs['@ui']) && dirs['@ui'].map((e) => e.path)).toContain(
      '@ui/package.json',
    );
    expect(Array.isArray(dirs['@ui/src']) && dirs['@ui/src'].map((e) => e.path)).toContain(
      '@ui/src/app',
    );
    expect(absolutePath('/demo/contoso-shop', '@ui/src/main.ts')).toBe(`${UI_ROOT}/src/main.ts`);
    expect(absolutePath('/demo/contoso-shop', '@ui')).toBe(UI_ROOT);

    // One watch per root, keyed `<tab>@<folder>`; its batches come back as locations.
    expect(demoWatch.watchers(UI_ROOT)).toEqual([watchKey(tabId, 'ui')]);
    expect(parseWatchKey(watchKey(tabId, 'ui'))).toEqual({ tabId, folderId: 'ui' });
    const files: (string[] | null)[] = [];
    const stop = onFilesChanged((id, _root, changed) => id === tabId && files.push(changed));
    emitDemoFsEvent({ tabId: watchKey(tabId, 'ui'), dirs: ['src'], files: ['src/main.ts'] });
    await settle();
    expect(files).toEqual([['@ui/src/main.ts']]);
    stop();

    // Detached: no longer watched.
    await useWorkspace.getState().setAttached(tabId, []);
    expect(demoWatch.watchers(UI_ROOT)).toEqual([]);
  });

  it('are searched after the workspace root, and scanned for npm scripts', async () => {
    const search = useSearch.getState();
    search.setQuery(tabId, 'Injectable');
    search.run(tabId);
    for (let i = 0; i < 50 && search.of(tabId).status === 'running'; i++) await settle(20);
    const state = useSearch.getState().of(tabId);
    expect(state.status).toBe('done');
    const paths = state.files.map((f) => f.path);
    expect(paths).toContain('@ui/src/app/products/products.service.ts');
    // The workspace root first, then the attached folder.
    const firstAttached = paths.findIndex((p) => p.startsWith('@ui/'));
    expect(firstAttached).toBeGreaterThan(0);
    expect(paths.slice(firstAttached).every((p) => p.startsWith('@ui/'))).toBe(true);
    expect(state.stats?.matches).toBe(state.matchCount);

    // "Find in folder" on the attached folder: that folder only.
    search.setFilters(tabId, { include: '@ui/**' });
    for (let i = 0; i < 50 && search.of(tabId).status === 'running'; i++) await settle(20);
    await settle(20);
    expect(
      useSearch
        .getState()
        .of(tabId)
        .files.every((f) => f.path.startsWith('@ui/')),
    ).toBe(true);
    search.clear(tabId);

    await useTasks.getState().load(tabId, true);
    const ui = useTasks.getState().tabs[tabId]?.packages.find((p) => p.name === 'contoso-ui');
    expect(ui).toMatchObject({ path: '@ui/package.json', dir: '@ui' });
  });

  it('merges the summaries of the roots', () => {
    const stats = (files: number, limitHit = false) => ({
      files,
      matches: files * 2,
      searched: files * 10,
      limitHit,
      cancelled: false,
      elapsedMs: files,
    });
    expect(mergeStats([stats(3), stats(2, true)])).toEqual({
      files: 5,
      matches: 10,
      searched: 50,
      limitHit: true,
      cancelled: false,
      elapsedMs: 3,
    });
  });
});
