// Windows Jump List (jumpList.ts): entries sent to the engine, identical updates skipped, the
// entries removed by the user forgotten from the recents.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { jumpListEntries, updateJumpList } from './jumpList';
import { useWorkspace, type RecentWorkspace } from './workspace';

const recent = (path: string, kind: RecentWorkspace['kind']): RecentWorkspace => ({
  path,
  name: path.split(/[\\/]/).pop()!,
  kind,
  openedAt: '2026-12-01T10:00:00.000Z',
});

const SHOP = recent('C:\\src\\Shop\\Shop.sln', 'sln');
const WEB = recent('C:\\src\\web', 'folder');

afterEach(() => vi.restoreAllMocks());

describe('Jump List', () => {
  it('maps the recents, folders apart', () => {
    expect(jumpListEntries([SHOP, WEB])).toEqual([
      { path: SHOP.path, name: 'Shop.sln', isFolder: false },
      { path: WEB.path, name: 'web', isFolder: true },
    ]);
  });

  it('sends the recents once, and forgets what the user removed', async () => {
    const set = vi.spyOn(backend, 'setJumpList').mockResolvedValueOnce([WEB.path]);
    useWorkspace.setState({ recent: [SHOP, WEB] });
    await updateJumpList();
    expect(set).toHaveBeenCalledWith(t('shell.start.jumpList'), jumpListEntries([SHOP, WEB]));
    expect(useWorkspace.getState().recent).toEqual([SHOP]);

    set.mockResolvedValue([]);
    await updateJumpList();
    expect(set).toHaveBeenLastCalledWith(t('shell.start.jumpList'), jumpListEntries([SHOP]));
    await updateJumpList();
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('tries again after a failure', async () => {
    const set = vi.spyOn(backend, 'setJumpList').mockRejectedValueOnce(new Error('explorer'));
    useWorkspace.setState({ recent: [WEB] });
    await updateJumpList();
    set.mockResolvedValue([]);
    await updateJumpList();
    expect(set).toHaveBeenCalledTimes(2);
  });
});
