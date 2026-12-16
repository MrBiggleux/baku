// History of a file (issue #75): the commits that changed it, newest first, renames followed.
// Enter or a double click compares the chosen commit's change (its parent's version against its
// own) in a comparison tab; the other buttons compare that version with the file now, or open
// the commit in Gitsune. Loaded on the first opening (GitHost).
import { History } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { describeError, useLocale, useT } from '../../i18n';
import { handOff } from '../../lib/git/handoff';
import type { FileCommit } from '../../lib/git/types';
import { relativeTime } from '../../lib/notifications';
import { closeFileHistory, HISTORY_LIMIT, useGit } from '../../store/git';
import { Modal } from '../Modal';
import { compareCommitChange, compareWithCurrent } from './gitActions';
import '../../styles/git.css';

const CHANGE_MARK = { added: 'A', modified: 'M', renamed: 'R', deleted: 'D' } as const;

export default function FileHistoryDialog() {
  const t = useT();
  const locale = useLocale();
  const view = useGit((s) => s.historyView);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [now] = useState(Date.now);
  const commits = view?.history?.commits ?? [];
  const index = Math.min(active, Math.max(0, commits.length - 1));

  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!view) return null;
  const name = view.path.split('/').pop() ?? view.path;
  const selected: FileCommit | undefined = commits[index];
  const comparePrevious = (entry = selected) => {
    if (!entry) return;
    closeFileHistory();
    compareCommitChange(view.tabId, view.path, entry.commit.id, entry.path, entry.oldPath);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (step) setActive(Math.max(0, Math.min(commits.length - 1, index + step)));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(commits.length - 1);
    else if (e.key === 'Enter') comparePrevious();
    else return;
    e.preventDefault();
  };
  const summary = !view.history
    ? t('git.history.loading')
    : view.error
      ? `${t('git.history.failed')} — ${describeError(view.error, t)}`
      : !commits.length
        ? t('git.history.empty')
        : view.history.truncated
          ? t('git.history.truncated', { count: Math.min(commits.length, HISTORY_LIMIT) })
          : t('git.history.count', { count: commits.length });

  return (
    <Modal
      open
      onClose={closeFileHistory}
      title={t('git.history.title', { name })}
      icon={<History size={16} />}
      width={860}
      resizable="git-history"
      className="git-history-dialog"
      footer={
        <>
          <span className="faint git-branch-hint">{t('git.history.hint')}</span>
          <button
            type="button"
            className="btn"
            disabled={!selected}
            onClick={() => {
              if (!selected) return;
              closeFileHistory();
              void handOff(view.tabId, { action: 'commit', sha: selected.commit.id });
            }}
          >
            {t('git.history.gitsune')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!selected || selected.change === 'deleted'}
            onClick={() => {
              if (!selected) return;
              closeFileHistory();
              compareWithCurrent(view.tabId, view.path, selected);
            }}
          >
            {t('git.history.compareCurrent')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!selected}
            onClick={() => comparePrevious()}
          >
            {t('git.history.comparePrevious')}
          </button>
        </>
      }
    >
      <p className="faint git-blame-summary" role="status">
        {summary}
      </p>
      <div
        ref={list}
        id={listId}
        className="git-history-list"
        role="listbox"
        tabIndex={0}
        // The window's first focus (Modal): the arrows and Enter work at once.
        data-autofocus
        aria-label={t('git.history.list', { name })}
        aria-activedescendant={selected ? `${listId}-${index}` : undefined}
        aria-busy={!view.history}
        onKeyDown={onKeyDown}
      >
        {commits.map((entry, i) => (
          <div
            key={entry.commit.id}
            id={`${listId}-${i}`}
            data-index={i}
            role="option"
            aria-selected={i === index}
            className={`git-history-row${i === index ? ' active' : ''}`}
            onClick={() => setActive(i)}
            onDoubleClick={() => comparePrevious(entry)}
          >
            <span
              className={`git-history-change git-badge git-${entry.change}`}
              data-tip={t(`git.history.changes.${entry.change}`)}
              aria-label={t(`git.history.changes.${entry.change}`)}
            >
              {CHANGE_MARK[entry.change]}
            </span>
            <span className="git-history-message">
              <span className="ellipsis">{entry.commit.summary}</span>
              {entry.oldPath && (
                <span className="faint git-history-renamed ellipsis">
                  {t('git.history.renamed', { path: entry.oldPath })}
                </span>
              )}
            </span>
            <span className="git-history-author ellipsis">{entry.commit.author}</span>
            <span className="git-history-date faint">
              {relativeTime(entry.commit.time * 1000, now, locale)}
            </span>
            <span className="git-history-sha mono faint">{entry.commit.id.slice(0, 8)}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
