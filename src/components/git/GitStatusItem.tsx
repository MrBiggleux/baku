// Branch of the active workspace in the status bar (issue #75): name, commits to push and to pull,
// an operation in progress. A click opens the repository in Gitsune (or copies the branch name
// when Gitsune is not installed). Nothing for a folder outside a repository.
import { ArrowDown, ArrowUp, GitBranch, TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { handOff, useGitsune } from '../../lib/git/handoff';
import { ensureGitsune, useGit } from '../../store/git';
import '../../styles/git.css';

const OPERATIONS = {
  merge: 'git.status.operation.merge',
  rebase: 'git.status.operation.rebase',
  'cherry-pick': 'git.status.operation.cherryPick',
  revert: 'git.status.operation.revert',
  bisect: 'git.status.operation.bisect',
} as const;

export function GitStatusItem({ tabId }: { tabId: string }) {
  const t = useT();
  // React tip: narrow selectors: a status batch (new decorations) does not re-render the item.
  const info = useGit((s) => s.tabs[tabId]?.info);
  const truncated = useGit((s) => s.tabs[tabId]?.truncated ?? false);
  const gitsune = useGitsune();
  const inRepository = !!info;
  // Asked once, when a repository is first shown: the tooltip says what a click will do.
  useEffect(() => {
    if (inRepository) void ensureGitsune();
  }, [inRepository]);
  if (!info) return null;
  const name = info.branch ?? (info.head ? info.head.slice(0, 8) : '');
  const label = info.branch
    ? t('git.status.branch', { branch: info.branch })
    : info.head
      ? t('git.status.detached', { sha: info.head.slice(0, 8) })
      : t('git.status.unborn');
  const parts = [
    label,
    info.ahead ? t('git.status.ahead', { count: info.ahead }) : '',
    info.behind ? t('git.status.behind', { count: info.behind }) : '',
    info.operation ? t(OPERATIONS[info.operation]) : '',
    truncated ? t('git.status.partial') : '',
    gitsune === false ? t('git.status.copyTip') : t('git.status.openTip'),
  ].filter(Boolean);
  const tip = parts.join('\n');
  return (
    <button
      type="button"
      className="status-item status-button git-status"
      data-tip={tip}
      aria-label={tip}
      onClick={() =>
        void handOff(
          tabId,
          info.branch && gitsune === false
            ? { action: 'branch', name: info.branch }
            : { action: 'open' },
        )
      }
    >
      <GitBranch size={13} aria-hidden />
      <span className="ellipsis git-status-branch">{name || t('git.status.unborn')}</span>
      {info.ahead > 0 && (
        <span className="git-status-count">
          <ArrowUp size={11} aria-hidden />
          {info.ahead}
        </span>
      )}
      {info.behind > 0 && (
        <span className="git-status-count">
          <ArrowDown size={11} aria-hidden />
          {info.behind}
        </span>
      )}
      {(info.operation || truncated) && <TriangleAlert size={12} aria-hidden className="warn" />}
    </button>
  );
}
