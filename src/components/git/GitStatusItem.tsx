// Branch of the active workspace in the status bar (issue #75): name, commits to push and to pull,
// an operation in progress. A click opens the branch picker (Gitsune stays a button away in it).
// Nothing for a folder outside a repository, nor when the integration is off.
import { ArrowDown, ArrowUp, GitBranch, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { openBranchPicker, useGit } from '../../store/git';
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
    t('git.status.branchTip'),
  ].filter(Boolean);
  const tip = parts.join('\n');
  return (
    <button
      type="button"
      className="status-item status-button git-status"
      data-tip={tip}
      aria-label={tip}
      onClick={() => openBranchPicker(tabId)}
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
