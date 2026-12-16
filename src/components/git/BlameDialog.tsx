// Blame view of a document (issue #75): each line of the text with the commit that last changed
// it (short SHA, author, date, message), a commit's first line marking where its block starts.
// A SHA compares the change of that commit to the file (in a comparison tab; Gitsune stays in
// the file history); a line number goes to the line in the editor. Virtualised:
// a 100 000-line file stays fluid. Loaded on the first opening (GitHost, `React.lazy`).
import { useVirtualizer } from '@tanstack/react-virtual';
import { GitCommitHorizontal } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import type { BlameCommit, FileBlame } from '../../lib/git/types';
import { relativeTime } from '../../lib/notifications';
import { useEditors } from '../../store/editors';
import { closeBlameView, useGit } from '../../store/git';
import { Modal } from '../Modal';
import { compareCommitChange } from './gitActions';
import '../../styles/git.css';

const ROW = 22;

/** A row: its line, and the commit when the line starts a block (`null`: not committed). */
interface Row {
  line: number;
  text: string;
  /** The line starts a block of the blame. */
  first: boolean;
  commit: BlameCommit | null | undefined;
  /** Path of the file in that commit (it may have been renamed since). */
  origPath: string;
}

function rowsOf(lines: string[], blame: FileBlame | null): Row[] {
  const commits = new Map(blame?.commits.map((c) => [c.id, c]));
  const rows: Row[] = lines.map((text, i) => ({
    line: i + 1,
    text,
    first: false,
    commit: undefined,
    origPath: '',
  }));
  for (const hunk of blame?.hunks ?? [])
    for (let k = 0; k < hunk.lines; k++) {
      const row = rows[hunk.start - 1 + k];
      if (!row) break;
      row.first = k === 0;
      row.commit = hunk.commit ? (commits.get(hunk.commit) ?? undefined) : null;
      row.origPath = hunk.origPath;
    }
  return rows;
}

export default function BlameDialog() {
  const t = useT();
  const view = useGit((s) => s.blameView);
  const rows = useMemo(() => (view ? rowsOf(view.lines, view.blame) : []), [view]);
  const scroller = useRef<HTMLDivElement>(null);
  // React tip: the time of the opening, read once (a render must not depend on the clock).
  const [now] = useState(Date.now);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 20,
  });
  const loaded = !!view?.blame;
  // The cursor's line in view once the blame is there.
  useEffect(() => {
    if (loaded && view) virtualizer.scrollToIndex(Math.max(0, view.line - 1), { align: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  if (!view) return null;
  const name = view.path.split('/').pop() ?? view.path;
  const commits = view.blame?.commits.length ?? 0;
  const goTo = (line: number) => {
    closeBlameView();
    useEditors.getState().open(view.tabId, view.path, {
      pin: true,
      focus: true,
      at: { line, column: 1 },
    });
  };
  const compare = (commit: string, path: string) => {
    closeBlameView();
    compareCommitChange(view.tabId, view.path, commit, path);
  };
  return (
    <Modal
      open
      onClose={closeBlameView}
      title={t('git.blame.title', { name })}
      icon={<GitCommitHorizontal size={16} />}
      width={980}
      resizable="git-blame"
      className="git-blame-dialog"
    >
      <p className="faint git-blame-summary">
        {!view.blame
          ? t('git.blame.loading')
          : view.blame.unavailable
            ? t('git.blame.unavailable')
            : `${t('git.blame.lines', { count: rows.length })} · ${t('git.blame.commits', { count: commits })}`}
      </p>
      <div
        ref={scroller}
        className="git-blame-list"
        role="table"
        aria-label={t('git.blame.list', { name })}
        aria-rowcount={rows.length}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => (
            <BlameRow
              key={item.index}
              row={rows[item.index]}
              top={item.start}
              current={rows[item.index].line === view.line}
              onGoTo={goTo}
              onCompare={compare}
              now={now}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}

// React tip: `memo` with a row object that keeps its identity until the blame changes, and
// stable callbacks: scrolling renders only the rows that enter the view.
const BlameRow = memo(function BlameRow({
  row,
  top,
  current,
  onGoTo,
  onCompare,
  now,
}: {
  row: Row;
  top: number;
  current: boolean;
  onGoTo: (line: number) => void;
  onCompare: (commit: string, path: string) => void;
  now: number;
}) {
  const t = useT();
  const locale = useLocale();
  const commit = row.commit;
  return (
    <div
      role="row"
      aria-rowindex={row.line}
      className={`git-blame-row${row.first ? ' first' : ''}${current ? ' current' : ''}${commit === null ? ' uncommitted' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW }}
    >
      <span role="cell" className="git-blame-meta">
        {row.first && commit && (
          <>
            <button
              type="button"
              className="mono git-blame-sha"
              data-tip={t('git.blame.compareCommit', { sha: commit.id.slice(0, 8) })}
              aria-label={t('git.blame.compareCommit', { sha: commit.id.slice(0, 8) })}
              onClick={() => onCompare(commit.id, row.origPath)}
            >
              {commit.id.slice(0, 8)}
            </button>
            <span className="git-blame-author ellipsis">{commit.author}</span>
            <span className="git-blame-date faint">
              {relativeTime(commit.time * 1000, now, locale)}
            </span>
            <span className="git-blame-message ellipsis" data-tip={commit.summary}>
              {commit.summary}
            </span>
          </>
        )}
        {row.first && commit === null && (
          <span className="git-blame-message faint">{t('git.blame.uncommitted')}</span>
        )}
      </span>
      <button
        type="button"
        role="cell"
        className="git-blame-line mono"
        aria-label={t('git.blame.goToLine', { line: row.line })}
        onClick={() => onGoTo(row.line)}
      >
        {row.line}
      </button>
      <span role="cell" className="git-blame-code mono">
        {row.text}
      </span>
    </div>
  );
});
