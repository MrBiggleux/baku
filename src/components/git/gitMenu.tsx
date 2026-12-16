// "Git" submenu of the explorer menus (issue #75): on the root and the solution, the branch
// picker and Gitsune (plus the solution file's history and comparison); on a file or a project,
// its history, its blame in the editor, a comparison with HEAD, its history in Gitsune. None
// outside a repository, with the integration off, or in an attached folder.
import { GitBranch, GitCompare, History, ScanLine } from 'lucide-react';
import type { Translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import { handOff } from '../../lib/git/handoff';
import { useEditors } from '../../store/editors';
import { gitTab, openBranchPicker, openFileHistory, toggleFileBlame } from '../../store/git';
import { compareWithHead } from './gitActions';

const ICON = 14;

/** Entries about one file of the repository (a file, a project or the solution file). */
function fileItems(tabId: string, path: string, t: Translate): MenuItem[] {
  return [
    {
      label: t('git.menu.history'),
      icon: <History size={ICON} />,
      onClick: () => void openFileHistory(tabId, path),
    },
    {
      label: t('git.menu.blame'),
      icon: <ScanLine size={ICON} />,
      // The file opens, its blame beside its lines.
      onClick: () => {
        useEditors.getState().open(tabId, path, { pin: true, focus: true });
        toggleFileBlame(tabId, path, true);
      },
    },
    {
      label: t('git.menu.compareHead'),
      icon: <GitCompare size={ICON} />,
      onClick: () => compareWithHead(tabId, path),
    },
  ];
}

export function gitMenuItems(
  tabId: string,
  target: { kind: 'root' } | { kind: 'solution' | 'file'; path: string },
  t: Translate,
): MenuItem[] {
  if (!gitTab(tabId)?.info) return [];
  if (target.kind !== 'root' && (!target.path || target.path.startsWith('@'))) return [];
  const branch: MenuItem = {
    label: t('git.commands.switchBranch'),
    icon: <GitBranch size={ICON} />,
    onClick: () => openBranchPicker(tabId),
  };
  const gitsune: MenuItem =
    target.kind === 'file'
      ? {
          label: t('git.gitsune.history'),
          icon: <History size={ICON} />,
          onClick: () => void handOff(tabId, { action: 'history', path: target.path }),
        }
      : {
          label: t('git.gitsune.open'),
          icon: <GitBranch size={ICON} />,
          onClick: () => void handOff(tabId, { action: 'open' }),
        };
  const children: MenuItem[] =
    target.kind === 'root'
      ? [branch, '-', gitsune]
      : target.kind === 'solution'
        ? [branch, '-', ...fileItems(tabId, target.path, t), '-', gitsune]
        : [...fileItems(tabId, target.path, t), '-', gitsune];
  return ['-', { label: t('git.menu.title'), icon: <GitBranch size={ICON} />, children }];
}
