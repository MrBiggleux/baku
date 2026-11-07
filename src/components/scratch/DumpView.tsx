// A value of the scratch results, drawn as LINQPad draws it: a sequence of objects as a grid
// under a header with its type and count, an object as a two-column table, nested values in
// their cell (collapsed beyond the first levels, opened by a click), an Entity Framework query
// with its SQL, an exception with its stack frames linked to the code.
import { Bug, ChevronRight, Copy, Database } from 'lucide-react';
import { memo, useState } from 'react';
import { useT } from '../../i18n';
import { gridText, isNumeric, stackFrames, summary } from '../../lib/scratch/dump';
import type { DumpNode } from '../../lib/types';
import { useStackTrace } from '../../store/stackTrace';
import { notify } from '../../store/toasts';

export interface DumpContext {
  /** Opens a file of a stack frame (absolute or relative to the project). */
  openFrame(file: string, line: number): void;
}

/** Levels drawn open; deeper values start collapsed. */
const OPEN_DEPTH = 2;

export const DumpView = memo(function DumpView({
  node,
  context,
  depth = 0,
}: {
  node: DumpNode;
  context: DumpContext;
  depth?: number;
}) {
  switch (node.k) {
    case 'null':
      return <span className="dump-null">null</span>;
    case 's':
      return <span className={`dump-scalar${isNumeric(node) ? ' numeric' : ''}`}>{node.v}</span>;
    case 'cycle':
    case 'deep':
      return (
        <span className="dump-null" title={node.k}>
          {node.t} …
        </span>
      );
    case 'x':
      return <ExceptionView node={node} context={context} />;
    case 'o':
      return <Collapsible node={node} depth={depth} context={context} />;
    case 'l':
      return <Collapsible node={node} depth={depth} context={context} />;
  }
});

function Collapsible({
  node,
  depth,
  context,
}: {
  node: Extract<DumpNode, { k: 'o' | 'l' }>;
  depth: number;
  context: DumpContext;
}) {
  const t = useT();
  const [open, setOpen] = useState(depth < OPEN_DEPTH);
  const count = node.k === 'l' ? node.count : node.props.length;
  return (
    <div className="dump-block">
      <button
        type="button"
        className={`dump-header${open ? ' open' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={12} aria-hidden className="dump-chevron" />
        <span className="dump-type">{node.t}</span>
        {node.k === 'l' && (
          <span className="dump-count">
            {t('scratch.items', { count })}
            {node.more ? ` · ${t('scratch.more')}` : ''}
          </span>
        )}
        {node.k === 'l' && node.cols && open && (
          <span
            role="button"
            tabIndex={0}
            className="dump-copy"
            aria-label={t('scratch.copyGrid')}
            data-tip={t('scratch.copyGrid')}
            onClick={(e) => {
              e.stopPropagation();
              void navigator.clipboard.writeText(gridText(node, 'tsv'));
              notify.flash(t('scratch.copied'));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                void navigator.clipboard.writeText(gridText(node, 'tsv'));
                notify.flash(t('scratch.copied'));
              }
            }}
          >
            <Copy size={11} />
          </span>
        )}
      </button>
      {open && node.k === 'l' && node.sql && <SqlBlock sql={node.sql} />}
      {open &&
        (node.k === 'o' ? (
          <table className="dump-table dump-object">
            <tbody>
              {node.props.map((p) => (
                <tr key={p.n}>
                  <th scope="row">{p.n}</th>
                  <td>
                    <DumpView node={p.v} context={context} depth={depth + 1} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : node.cols && node.rows ? (
          <table className="dump-table dump-grid">
            <thead>
              <tr>
                {node.cols.map((c, i) => (
                  <th key={i} scope="col" title={node.colTypes?.[i]}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {node.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className={isNumeric(cell) ? 'numeric' : undefined}>
                      <DumpView node={cell} context={context} depth={depth + 1} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ol className="dump-items">
            {(node.items ?? []).map((item, i) => (
              <li key={i}>
                <DumpView node={item} context={context} depth={depth + 1} />
              </li>
            ))}
          </ol>
        ))}
      {!open && <span className="dump-collapsed faint">{summary(node)}</span>}
    </div>
  );
}

function SqlBlock({ sql }: { sql: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="dump-sql">
      <button
        type="button"
        className="dump-sql-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Database size={12} aria-hidden /> {t('scratch.sql')}
      </button>
      {open && (
        <div className="dump-sql-body">
          <pre>{sql}</pre>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('scratch.copySql')}
            data-tip={t('scratch.copySql')}
            onClick={() => {
              void navigator.clipboard.writeText(sql);
              notify.flash(t('scratch.copied'));
            }}
          >
            <Copy size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function ExceptionView({
  node,
  context,
}: {
  node: Extract<DumpNode, { k: 'x' }>;
  context: DumpContext;
}) {
  const t = useT();
  return (
    <div className="dump-exception" role="alert">
      <div className="dump-exception-title">
        <strong>{node.t}</strong> {node.message}
        <button
          type="button"
          className="link-button dump-analyse"
          onClick={() => useStackTrace.getState().show(node.stack)}
        >
          <Bug size={12} aria-hidden /> {t('stack.analyse')}
        </button>
      </div>
      <pre className="dump-stack">
        {stackFrames(node.stack)
          .slice(1)
          .map((frame, i) =>
            frame.file && !/scratch\.csx$/.test(frame.file) ? (
              <button
                key={i}
                type="button"
                className="dump-frame linked"
                onClick={() => context.openFrame(frame.file!, frame.line!)}
              >
                {frame.text}
              </button>
            ) : (
              <span key={i} className="dump-frame">
                {frame.text}
              </span>
            ),
          )}
      </pre>
    </div>
  );
}
