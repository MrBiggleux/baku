// "Open in Gitsune" entries of the explorer menus (issue #75): the repository on the root and the
// solution, the history of a file; none outside a repository or in an attached folder.
import { GitBranch, History } from 'lucide-react';
import type { Translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import { handOff } from '../../lib/git/handoff';
import { gitTab } from '../../store/git';

const ICON = 14;

export function gitMenuItems(
  tabId: string,
  target: { kind: 'root' } | { kind: 'file'; path: string },
  t: Translate,
): MenuItem[] {
  if (!gitTab(tabId)?.info) return [];
  if (target.kind === 'root')
    return [
      '-',
      {
        label: t('git.gitsune.open'),
        icon: <GitBranch size={ICON} />,
        onClick: () => void handOff(tabId, { action: 'open' }),
      },
    ];
  if (target.path.startsWith('@')) return [];
  return [
    '-',
    {
      label: t('git.gitsune.history'),
      icon: <History size={ICON} />,
      onClick: () => void handOff(tabId, { action: 'history', path: target.path }),
    },
  ];
}
