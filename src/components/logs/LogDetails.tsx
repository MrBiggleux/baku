// Expanded event of the structured log view (issue #57): the whole message, the exception with
// its framework frames folded and its own frames clickable (jump to source), the properties
// (`TraceId`, `RequestId`, State values…) and the actions on the event.
import { SyntaxText, type PathLocation } from '@bestiaire/log-render';
import { ChartGantt, ChevronRight, Copy, ListFilter, Waypoints } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { foldStack, parseException } from '../../lib/logs/exception';
import type { LogRow } from '../../lib/types';
import { onTextLinkClick, useTextLinkList } from '../../plugins/textLinks';

export interface DetailActions {
  onPath: (location: PathLocation) => void;
  onRequest: (correlation: string) => void;
  onCategory: (category: string) => void;
  onCopy: (row: LogRow) => void;
  /** Shows the trace of the event (its trace id in every source). */
  onTrace: (row: LogRow) => void;
}

/** Exception text: header lines, frames (own ones clickable), framework runs folded. */
export const ExceptionView = memo(function ExceptionView({
  text,
  onPath,
}: {
  text: string;
  onPath: (location: PathLocation) => void;
}) {
  const t = useT();
  const lines = useMemo(() => parseException(text), [text]);
  // Runs unfolded by the user, by index of their first line.
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const items = useMemo(() => foldStack(lines), [lines]);
  return (
    <div className="log-exception" role="group" aria-label={t('logs.exception')}>
      {items.map((item) => {
        if (item.kind === 'fold' && !open.has(item.start))
          return (
            <button
              key={`f${item.start}`}
              type="button"
              className="log-fold"
              aria-expanded={false}
              onClick={() => setOpen(new Set(open).add(item.start))}
            >
              <ChevronRight size={12} aria-hidden />
              {t('logs.frames', { count: item.count })}
            </button>
          );
        const shown =
          item.kind === 'fold'
            ? lines.slice(item.start, item.start + item.count).map((line, i) => ({
                line,
                index: item.start + i,
              }))
            : [{ line: item.line, index: item.index }];
        return shown.map(({ line, index }) => {
          const location = line.location;
          const className = `log-stack-line${line.frame ? ' frame' : ''}${line.external ? ' external' : ''}`;
          if (!line.frame || !location || line.external)
            return (
              <div key={index} className={className}>
                {line.text}
              </div>
            );
          return (
            <div key={index} className={className}>
              {line.text.slice(0, location.start)}
              <button
                type="button"
                className="log-frame-link"
                data-tip={t('logs.jump')}
                onClick={() => onPath(location)}
              >
                {line.text.slice(location.start, location.end)}
              </button>
              {line.text.slice(location.end)}
            </div>
          );
        });
      })}
    </div>
  );
});

/** Details of an expanded row. */
export const LogDetails = memo(function LogDetails({
  row,
  actions,
}: {
  row: LogRow;
  actions: DetailActions;
}) {
  const t = useT();
  const multiline = row.message.includes('\n');
  const links = useTextLinkList(multiline ? row.message : '');
  return (
    <div className="log-details">
      {multiline && (
        <div className="log-details-message">
          <SyntaxText
            text={row.message}
            ranges={row.highlights}
            onPathClick={actions.onPath}
            links={links}
            onLinkClick={onTextLinkClick}
          />
        </div>
      )}
      {row.exception && <ExceptionView text={row.exception} onPath={actions.onPath} />}
      {row.properties.length > 0 && (
        <dl className="log-properties">
          {row.properties.map((p) => (
            <div key={p.name} className="log-property">
              <dt>{p.name}</dt>
              <dd>
                <SyntaxText text={p.value} onPathClick={actions.onPath} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="log-details-actions">
        {row.correlation && (
          <button type="button" className="btn small" onClick={() => actions.onTrace(row)}>
            <ChartGantt size={13} aria-hidden />
            {t('logs.trace.show')}
          </button>
        )}
        {row.correlation && (
          <button
            type="button"
            className="btn small"
            onClick={() => actions.onRequest(row.correlation!)}
          >
            <Waypoints size={13} aria-hidden />
            {t('logs.onlyRequest')}
          </button>
        )}
        {row.category && (
          <button
            type="button"
            className="btn small"
            onClick={() => actions.onCategory(row.category)}
          >
            <ListFilter size={13} aria-hidden />
            {t('logs.onlyCategory')}
          </button>
        )}
        <button type="button" className="btn small" onClick={() => actions.onCopy(row)}>
          <Copy size={13} aria-hidden />
          {t('logs.copyEvent')}
        </button>
        <span className="faint log-details-line">
          {t('logs.lineOf', { line: row.line, count: row.lineCount })}
        </span>
      </div>
    </div>
  );
});
