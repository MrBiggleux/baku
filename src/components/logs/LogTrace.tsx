// Trace view of a log view (issue #60): the waterfall of the trace of an event (its trace id in
// every source of the view: OpenTelemetry spans received by OTLP, or any event with a `spanId`
// and a `duration`), nested spans on a common timeline, coloured by operation (HTTP, SQL, RPC,
// messaging), errors and the critical path marked, the logs of the trace placed at their time on
// the row of their span. A click on a span or a log selects its event in the table. Read again
// while events arrive (a live trace grows).
// From Loginu 6e6cf01 `src/components/panels/TracePanel.tsx`; differences: English, a pane of
// Baku's log view (no dock panel, no store of views), Baku's engine (`logTrace`), keyboard-focusable
// rows, theme variables of Baku (`--ft-*`), a close button.
import { formatSpanDuration as formatDuration, levelTone } from '@bestiaire/log-render';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Filter,
  ChartGantt,
  Minus,
  Plus,
  Route,
  TriangleAlert,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  buildTree,
  criticalPath,
  isError,
  logsByRow,
  operationOf,
  spanKey,
  ticks,
  traceBounds,
  visibleRows,
} from '../../lib/logs/trace';
import type { LogTrace as Trace, TraceLog, TraceSpan } from '../../lib/types';

const ZOOMS = [1, 2, 4, 8, 16, 32];
const ROW_HEIGHT = 24;
/** Delay between two readings of a growing trace. */
const REFRESH_MS = 1_000;

export interface LogTraceProps {
  id: string;
  event: { source?: number; index: number };
  /** Events of the view: the trace is read again when it grows. */
  total: number;
  onReveal: (event: { source?: number; index: number }) => void;
  /** Keeps only the events of the trace in the table. */
  onFilter: (traceId: string) => void;
  onClose: () => void;
}

export default function LogTrace({ id, event, total, onReveal, onFilter, onClose }: LogTraceProps) {
  const t = useT();
  // `undefined`: not read yet; `null`: the event has no trace id.
  const [trace, setTrace] = useState<Trace | null | undefined>(undefined);
  const [readAt, setReadAt] = useState(0);
  const { source, index } = event;

  useEffect(() => {
    let alive = true;
    // A growing trace is read again at most once a second.
    const wait = Math.max(0, REFRESH_MS - (Date.now() - readAt));
    const timer = setTimeout(() => {
      backend
        .logTrace(id, source ?? 0, index)
        .then((value) => alive && (setTrace(value), setReadAt(Date.now())))
        .catch(() => alive && setTrace(null));
    }, wait);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // `readAt` is the previous reading, not a reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, source, index, total]);

  return (
    <section className="log-trace" aria-label={t('logs.trace.title')}>
      {trace === null ? (
        <p className="log-trace-empty faint">
          <ChartGantt size={16} aria-hidden />
          {t('logs.trace.none')}
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('logs.trace.close')}
            onClick={onClose}
          >
            <X size={13} />
          </button>
        </p>
      ) : trace ? (
        <Waterfall
          key={trace.traceId}
          trace={trace}
          selected={`${source ?? 0}:${index}`}
          onReveal={onReveal}
          onFilter={onFilter}
          onClose={onClose}
        />
      ) : null}
    </section>
  );
}

interface Hover {
  span?: TraceSpan;
  log?: TraceLog;
  x: number;
  y: number;
}

const Waterfall = memo(function Waterfall({
  trace,
  selected,
  onReveal,
  onFilter,
  onClose,
}: {
  trace: Trace;
  selected: string;
  onReveal: (event: { source?: number; index: number }) => void;
  onFilter: (traceId: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [showCritical, setShowCritical] = useState(true);
  const [hover, setHover] = useState<Hover | null>(null);
  const [width, setWidth] = useState(0);

  const roots = useMemo(() => buildTree(trace.spans), [trace.spans]);
  const rows = useMemo(() => visibleRows(roots, collapsed), [roots, collapsed]);
  const critical = useMemo(() => criticalPath(roots), [roots]);
  const { byRow, loose } = useMemo(() => logsByRow(trace, rows), [trace, rows]);
  const { start, total } = useMemo(() => traceBounds(trace), [trace]);
  const services = useMemo(
    () => [...new Set(trace.spans.map((s) => s.service).filter(Boolean))],
    [trace.spans],
  );
  const errors = trace.spans.filter(isError).length;

  // Width available, followed by a ResizeObserver (callback ref with a cleanup, React 19).
  const measure = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const labelWidth = Math.round(Math.min(Math.max(width * 0.34, 180), 380));
  const timeline = Math.max(200, (width - labelWidth - 12) * zoom);
  const x = (ms: number) => ((ms - start) / total) * timeline;
  const duration = (ms: number) => formatDuration(String(ms), locale) ?? '';

  const toggle = (span: TraceSpan) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      const key = spanKey(span);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const zoomBy = (delta: number) =>
    setZoom((z) => ZOOMS[Math.min(Math.max(ZOOMS.indexOf(z) + delta, 0), ZOOMS.length - 1)]);

  const dots = (logs: TraceLog[] | undefined) =>
    logs?.map((log) =>
      log.ts === undefined ? null : (
        <button
          key={spanKey(log)}
          type="button"
          className={`trace-log tone-${levelTone(log.level ?? 'INFO') ?? 'info'}${spanKey(log) === selected ? ' selected' : ''}`}
          style={{ left: x(log.ts) }}
          aria-label={log.message}
          onMouseEnter={(e) => setHover({ log, x: e.clientX, y: e.clientY })}
          onMouseLeave={() => setHover(null)}
          onFocus={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover({ log, x: r.right, y: r.bottom });
          }}
          onBlur={() => setHover(null)}
          onClick={() => onReveal(log)}
        />
      ),
    );

  return (
    <div className="trace-panel">
      <header className="trace-header">
        <ChartGantt size={14} aria-hidden />
        <code className="trace-id" data-tip={trace.traceId}>
          {trace.traceId}
        </code>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('logs.trace.copyId')}
          data-tip={t('logs.trace.copyId')}
          onClick={() => void navigator.clipboard?.writeText(trace.traceId)}
        >
          <Copy size={12} />
        </button>
        <span className="trace-stat strong">{duration(total)}</span>
        <span className="trace-stat">{t('logs.trace.spans', { count: trace.spans.length })}</span>
        {services.length > 0 && (
          <span className="trace-stat" data-tip={services.join(', ')}>
            {t('logs.trace.services', { count: services.length })}
          </span>
        )}
        {errors > 0 && (
          <span className="trace-stat error">
            <TriangleAlert size={12} aria-hidden />
            {t('logs.trace.errors', { count: errors })}
          </span>
        )}
        <span className="grow" />
        <label className="trace-toggle" data-tip={t('logs.trace.criticalHint')}>
          <input
            type="checkbox"
            checked={showCritical}
            onChange={(e) => setShowCritical(e.target.checked)}
          />
          <Route size={12} aria-hidden />
          {t('logs.trace.critical')}
        </label>
        <div className="trace-zoom" role="group" aria-label={t('logs.trace.zoom')}>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('logs.trace.zoomOut')}
            disabled={zoom === 1}
            onClick={() => zoomBy(-1)}
          >
            <Minus size={12} />
          </button>
          <button
            type="button"
            className="zoom-value"
            aria-label={t('logs.trace.zoomReset')}
            onClick={() => setZoom(1)}
          >
            ×{zoom}
          </button>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('logs.trace.zoomIn')}
            disabled={zoom === ZOOMS[ZOOMS.length - 1]}
            onClick={() => zoomBy(1)}
          >
            <Plus size={12} />
          </button>
        </div>
        <button
          type="button"
          className="btn small"
          data-tip={t('logs.trace.filterHint')}
          onClick={() => onFilter(trace.traceId)}
        >
          <Filter size={12} aria-hidden />
          {t('logs.trace.filter')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('logs.trace.close')}
          data-tip={t('logs.trace.close')}
          onClick={onClose}
        >
          <X size={13} />
        </button>
      </header>

      {trace.spans.length === 0 && <p className="trace-note">{t('logs.trace.noSpans')}</p>}
      {trace.truncated && <p className="trace-note">{t('logs.trace.truncated')}</p>}

      <div
        className="trace-scroll"
        ref={measure}
        onWheel={(e) => {
          // Ctrl + wheel: horizontal zoom, as in the profilers.
          if (!e.ctrlKey) return;
          e.preventDefault();
          zoomBy(e.deltaY < 0 ? 1 : -1);
        }}
      >
        <div
          className="trace-grid"
          style={
            {
              width: labelWidth + timeline + 12,
              '--label-width': `${labelWidth}px`,
              '--row-height': `${ROW_HEIGHT}px`,
            } as CSSProperties
          }
        >
          <div className="trace-axis" aria-hidden>
            <div className="trace-label" />
            <div className="trace-track">
              {ticks(total, Math.max(2, Math.round(timeline / 110))).map((tick) => (
                <span key={tick} className="tick" style={{ left: x(start + tick) }}>
                  {tick === 0 ? '0' : duration(tick)}
                </span>
              ))}
            </div>
          </div>

          {loose.length > 0 && (
            <div className="trace-row logs-row">
              <div className="trace-label">
                <span className="name faint">{t('logs.trace.logs')}</span>
              </div>
              <div className="trace-track">{dots(loose)}</div>
            </div>
          )}

          {rows.map((row) => {
            const { span } = row;
            const key = spanKey(span);
            const left = x(span.start);
            const barWidth = Math.max(2, (span.duration / total) * timeline);
            const labelOutside = left + barWidth + 70 < timeline;
            const onPath = showCritical && critical.has(key);
            const error = isError(span);
            return (
              <div key={key} className={`trace-row${key === selected ? ' selected' : ''}`}>
                <div className="trace-label" style={{ paddingLeft: 6 + row.depth * 14 }}>
                  {row.hasChildren ? (
                    <button
                      type="button"
                      className="caret"
                      aria-expanded={!row.collapsed}
                      aria-label={t(row.collapsed ? 'logs.trace.expand' : 'logs.trace.collapse')}
                      onClick={() => toggle(span)}
                    >
                      {row.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                    </button>
                  ) : (
                    <span className="caret" />
                  )}
                  <span className={`op-dot op-${operationOf(span)}`} aria-hidden />
                  <button
                    type="button"
                    className={`name${error ? ' error' : ''}`}
                    data-tip={span.name}
                    onClick={() => onReveal(span)}
                  >
                    {span.name}
                  </button>
                  {services.length > 1 && <span className="service">{span.service}</span>}
                </div>
                <div className="trace-track">
                  <button
                    type="button"
                    className={`trace-bar op-${operationOf(span)}${error ? ' error' : ''}${onPath ? ' critical' : ''}`}
                    style={{ left, width: barWidth }}
                    aria-label={`${span.name} — ${duration(span.duration)}`}
                    onMouseEnter={(e) => setHover({ span, x: e.clientX, y: e.clientY })}
                    onMouseMove={(e) => setHover({ span, x: e.clientX, y: e.clientY })}
                    onMouseLeave={() => setHover(null)}
                    onFocus={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setHover({ span, x: r.left, y: r.bottom });
                    }}
                    onBlur={() => setHover(null)}
                    onClick={() => onReveal(span)}
                  />
                  {/* Duration after the bar, or inside its end when the right lacks room. */}
                  <span
                    className={`trace-duration${labelOutside ? '' : ' inside'}`}
                    style={
                      labelOutside
                        ? { left: left + barWidth + 6 }
                        : { right: timeline - (left + barWidth) + 4 }
                    }
                  >
                    {duration(span.duration)}
                  </span>
                  {dots(byRow.get(span.spanId))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {hover && <HoverCard hover={hover} start={start} duration={duration} />}

      <footer className="trace-legend">
        {(['http', 'db', 'rpc', 'messaging', 'internal'] as const).map((op) => (
          <span key={op}>
            <span className={`op-dot op-${op}`} aria-hidden />
            {t(`logs.trace.operation.${op}`)}
          </span>
        ))}
        <span>
          <span className="op-dot error" aria-hidden />
          {t('logs.trace.error')}
        </span>
        <span className="faint">{t('logs.trace.zoomHint')}</span>
      </footer>
    </div>
  );
});

/** Details of a span or a log under the pointer (or the keyboard focus). */
function HoverCard({
  hover,
  start,
  duration,
}: {
  hover: Hover;
  start: number;
  duration: (ms: number) => string;
}) {
  const t = useT();
  const style: CSSProperties = {
    left: Math.min(hover.x + 14, window.innerWidth - 380),
    top: Math.min(hover.y + 14, window.innerHeight - 260),
  };
  if (hover.log) {
    const { log } = hover;
    return (
      <div className="trace-card" style={style} role="tooltip">
        <div className="card-title">
          {log.level && (
            <span className={`log-level tone-${levelTone(log.level) ?? 'info'}`}>{log.level}</span>
          )}
          <span>{log.message}</span>
        </div>
        {log.ts !== undefined && (
          <div className="card-meta">
            {t('logs.trace.at', { offset: duration(log.ts - start) })}
          </div>
        )}
      </div>
    );
  }
  const span = hover.span!;
  return (
    <div className="trace-card" style={style} role="tooltip">
      <div className="card-title">
        <span className={`op-dot op-${operationOf(span)}`} aria-hidden />
        <span>{span.name}</span>
      </div>
      <div className="card-meta">
        <strong>{duration(span.duration)}</strong>
        <span>{t('logs.trace.at', { offset: duration(span.start - start) })}</span>
        {[span.service, span.kind, span.status].filter(Boolean).map((v) => (
          <span key={v}>{v}</span>
        ))}
      </div>
      {span.attributes.length > 0 && (
        <dl>
          {span.attributes.slice(0, 14).map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
