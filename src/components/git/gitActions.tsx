// Git actions of the editor area (issue #75): comparisons with revisions (`git:` documents of
// lib/git/revisions.ts, opened in a comparison tab), the safe checkout of a branch, and the
// "Git" submenu of a file's tab. Only for the documents of the main root of a repository.
import { GitBranch, GitCompare, History, ScanLine } from 'lucide-react';
import { t as translate } from '../../i18n';
import type { MenuItem } from '../../lib/contextMenu';
import { gitSide, repoPathOf } from '../../lib/git/revisions';
import type { FileCommit } from '../../lib/git/types';
import { backend } from '../../lib/backend';
import { useEditors } from '../../store/editors';
import {
  gitTab,
  openFileHistory,
  refreshGit,
  toggleFileBlame,
  useGit,
  blameKey,
} from '../../store/git';
import { notify } from '../../store/toasts';
import { openCompare } from '../editor/compareActions';

/** Whether a document can have Git actions: in the main root of a repository, a real file. */
export function inRepository(tabId: string, path: string): boolean {
  return !!gitTab(tabId)?.info && !path.startsWith('@') && !/^[a-z][\w-]*:/i.test(path);
}

/** Repository path of a document of the main root. */
const repoPath = (tabId: string, path: string) =>
  repoPathOf(gitTab(tabId)?.info?.prefix ?? '', path);

/** Compares HEAD's version of a document (left) with the document (right). */
export function compareWithHead(tabId: string, path: string) {
  const left = gitSide({ revision: 'HEAD', location: path, path: repoPath(tabId, path) });
  openCompare(tabId, left, path);
}

/** Compares the change a commit made to the file: its parent's version, then its own. */
export function compareCommitChange(
  tabId: string,
  location: string,
  commit: string,
  path: string,
  oldPath?: string | null,
) {
  openCompare(
    tabId,
    gitSide({ revision: `${commit}^`, location, path: oldPath ?? path }),
    gitSide({ revision: commit, location, path }),
  );
}

/** Compares a commit's version of the file (left) with the document now (right). */
export function compareWithCurrent(tabId: string, location: string, entry: FileCommit) {
  openCompare(tabId, gitSide({ revision: entry.commit.id, location, path: entry.path }), location);
}

/**
 * Checks out a branch of a tab's repository. Refused while documents have unsaved edits (the
 * checkout rewrites files on disk); local changes on disk are never overwritten by the engine.
 */
export async function checkoutBranch(tabId: string, name: string): Promise<boolean> {
  const root = gitTab(tabId)?.root;
  if (!root) return false;
  if (
    useEditors
      .getState()
      .of(tabId)
      .docs.some((d) => d.dirty)
  ) {
    notify.warning(translate('git.branches.unsaved'));
    return false;
  }
  try {
    await backend.git.checkout(root, name);
  } catch (error) {
    notify.error(translate('git.branches.failed', { name }), error);
    return false;
  }
  notify.flash(translate('git.branches.switched', { name: name.replace(/^[^/]+\//, '') }));
  void refreshGit(tabId);
  return true;
}

/** "Git" submenu of a file's tab: its history, its blame, a comparison with HEAD. */
export function gitTabMenu(tabId: string, path: string): MenuItem[] {
  if (!inRepository(tabId, path)) return [];
  return [
    {
      label: translate('git.menu.title'),
      icon: <GitBranch size={14} />,
      children: [
        {
          label: translate('git.menu.history'),
          icon: <History size={14} />,
          onClick: () => void openFileHistory(tabId, path),
        },
        {
          // The blame beside the lines of the editor (a toggle, editor/git.ts).
          label: translate(
            useGit.getState().fileBlame[blameKey(tabId, path)]
              ? 'git.menu.hideBlame'
              : 'git.menu.blame',
          ),
          icon: <ScanLine size={14} />,
          onClick: () => toggleFileBlame(tabId, path),
        },
        {
          label: translate('git.menu.compareHead'),
          icon: <GitCompare size={14} />,
          onClick: () => compareWithHead(tabId, path),
        },
      ],
    },
  ];
}
