// "Requests" view of the profiler (ADR 0012): each request of an ASP.NET Core process with
// what it did, traced by the diagnostics host without changing the application: its SQL
// commands (the N+1 pattern flagged), outgoing HTTP calls, exceptions (the caught ones too)
// and logs, on a timeline. The logic is in lib/requests.ts (pure, tested).
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Copy,
  Database,
  Globe,
  Pause,
  Play,
  ScrollText,
  Sparkles,
  Trash2,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { describeError, useLocale, useT } from '../../i18n';
import {
  filterRequests,
  formatDuration,
  normalizeSql,
  repeatedSql,
  requestFlags,
  timeline,
  type TimelineItem,
} from '../../lib/requests';
import type { TracedRequest } from '../../lib/types';
import { useAiSettings } from '../../store/aiSettings';
import { useProfiler } from '../../store/profiler';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Empty, Segmented, Spinner } from '../ui';

const ROW = 28;

type DetailTab = 'timeline' | 'sql' | 'http' | 'exceptions' | 'logs';

const LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'critical'] as const;

/** `canRun`: the tab has a startup project to run traced. */
export function RequestsView({ canRun }: { canRun: boolean }) {
  const t = useT();
  const requests = useProfiler((s) => s.requests);
  const selected = useProfiler((s) => s.selectedRequest);
  const pid = useProfiler((s) => s.pid);
  const [filter, setFilter] = useState('');
  const list = useMemo(
    () => filterRequests(requests?.list ?? [], filter).reverse(),
    [requests?.list, filter],
  );
  const scroller = useRef<HTMLDivElement>(null);
  // React tip: the virtualiser renders only the rows in view (500 requests at most here).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: list.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 8,
  });
  const store = useProfiler.getState();
  const current = list.find((r) => r.seq === selected) ?? null;

  if (!requests)
    return pid !== null ? (
      <Spinner size={16} />
    ) : (
      <Empty icon={<Globe size={28} />} title={t('profiler.requests.traceTitle')}>
        <p className="faint">{t('profiler.requests.traceHint')}</p>
        {canRun && (
          <button
            type="button"
            className="btn"
            onClick={() => void store.traceRun(useWorkspace.getState().activeId)}
          >
            <Play size={14} aria-hidden /> {t('profiler.requests.traceRun')}
          </button>
        )}
      </Empty>
    );
  if (requests.error != null && !requests.list.length)
    return (
      <p className="profiler-error" role="alert">
        {describeError(requests.error, t)}
      </p>
    );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !list.length) return;
    e.preventDefault();
    const index = list.findIndex((r) => r.seq === selected);
    const next = Math.max(0, Math.min(list.length - 1, index < 0 ? 0 : index + step));
    store.selectRequest(list[next].seq);
    virtualizer.scrollToIndex(next);
  };

  return (
    <div className="requests">
      <div className="requests-toolbar">
        <input
          type="search"
          className="input small requests-filter"
          placeholder={t('profiler.requests.filter')}
          aria-label={t('profiler.requests.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {requests.source === 'traced' && requests.name && (
          <span className="req-badge">
            {t('profiler.requests.traced', { name: requests.name })}
          </span>
        )}
        <span className={`requests-live${requests.paused ? ' paused' : ''}`} role="status">
          {requests.paused
            ? t('profiler.requests.paused')
            : t('profiler.requests.live', { count: String(requests.list.length) })}
        </span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small"
          aria-label={
            requests.paused ? t('profiler.requests.resume') : t('profiler.requests.pause')
          }
          data-tip={requests.paused ? t('profiler.requests.resume') : t('profiler.requests.pause')}
          onClick={() => store.pauseRequests(!requests.paused)}
        >
          {requests.paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('profiler.requests.clear')}
          data-tip={t('profiler.requests.clear')}
          onClick={() => store.clearRequests()}
        >
          <Trash2 size={14} />
        </button>
      </div>
      {!requests.list.length ? (
        <Empty icon={<Globe size={28} />} title={t('profiler.requests.waiting')}>
          <p className="faint">{t('profiler.requests.waitingHint')}</p>
        </Empty>
      ) : (
        <div className="requests-body">
          <div
            ref={scroller}
            className="requests-list"
            role="listbox"
            tabIndex={0}
            aria-label={t('profiler.requests.list')}
            aria-activedescendant={current ? `request-${current.seq}` : undefined}
            onKeyDown={onKeyDown}
          >
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((item) => {
                const request = list[item.index];
                return (
                  <RequestRow
                    key={request.seq}
                    request={request}
                    top={item.start}
                    selected={request.seq === selected}
                  />
                );
              })}
            </div>
          </div>
          <div className="requests-detail">
            {current ? (
              <RequestDetail key={current.seq} request={current} />
            ) : (
              <p className="faint profiler-hint">{t('profiler.requests.choose')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A row of the list (React tip: `memo` with stable props, so only the changed rows render). */
const RequestRow = memo(function RequestRow({
  request,
  top,
  selected,
}: {
  request: TracedRequest;
  top: number;
  selected: boolean;
}) {
  const t = useT();
  const flags = requestFlags(request);
  const exceptions = flags.hidden + flags.unhandled;
  return (
    <div
      id={`request-${request.seq}`}
      role="option"
      aria-selected={selected}
      className={`request-row${selected ? ' selected' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW }}
      onClick={() => useProfiler.getState().selectRequest(request.seq)}
    >
      <span className={`req-status ${flags.outcome}`}>{request.status ?? '…'}</span>
      <span className="req-method">{request.method}</span>
      <span className="req-path ellipsis" title={`${request.path}${request.query}`}>
        {request.path}
        <span className="faint">{request.query}</span>
      </span>
      {flags.sqlCount > 0 && (
        <span
          className={`req-chip${flags.nPlusOne ? ' warn' : ''}`}
          title={
            flags.nPlusOne ? t('profiler.requests.nPlusOneTip') : t('profiler.requests.sqlTip')
          }
        >
          {flags.nPlusOne ? (
            <TriangleAlert size={11} aria-hidden />
          ) : (
            <Database size={11} aria-hidden />
          )}
          {flags.sqlCount}
        </span>
      )}
      {exceptions > 0 && (
        <span className="req-chip error" title={t('profiler.requests.exceptionsTip')}>
          <Zap size={11} aria-hidden />
          {exceptions}
        </span>
      )}
      <span className="req-duration">{formatDuration(request.duration)}</span>
    </div>
  );
});

function RequestDetail({ request }: { request: TracedRequest }) {
  const t = useT();
  const locale = useLocale();
  const tabId = useWorkspace((s) => s.activeId);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const flags = requestFlags(request);
  const repeated = repeatedSql(request.sql);
  const [tab, setTab] = useState<DetailTab>('timeline');
  const time = new Date(request.start).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const count = (n: number) => (n ? ` ${n}` : '');
  return (
    <div className="request-detail">
      <div className="request-head">
        <span className={`req-status ${flags.outcome}`}>{request.status ?? '…'}</span>
        <strong className="req-method">{request.method}</strong>
        <span className="request-url ellipsis">
          {request.path}
          {request.query}
        </span>
        <span className="grow" />
        <button
          type="button"
          className="btn small"
          disabled={!aiEnabled}
          data-tip={aiEnabled ? t('profiler.requests.aiTip') : t('profiler.aiOff')}
          onClick={() => void useProfiler.getState().analyseRequest(tabId, request.seq)}
        >
          <Sparkles size={13} aria-hidden /> {t('profiler.analyse')}
        </button>
      </div>
      <p className="request-facts faint">
        {t('profiler.requests.facts', {
          time,
          duration: formatDuration(request.duration),
          sql: String(flags.sqlCount),
          sqlTime: formatDuration(flags.sqlTime),
          http: String(flags.httpCount),
        })}
        {request.traceId && <span className="request-trace"> · trace {request.traceId}</span>}
      </p>
      {repeated.length > 0 && (
        <p className="request-alert" role="note">
          <TriangleAlert size={14} aria-hidden />
          {t('profiler.requests.nPlusOne', {
            count: String(repeated[0].count),
            total: formatDuration(repeated[0].total),
          })}
        </p>
      )}
      {request.dropped > 0 && (
        <p className="faint">
          {t('profiler.requests.dropped', { count: String(request.dropped) })}
        </p>
      )}
      <Segmented<DetailTab>
        value={tab}
        aria-label={t('profiler.requests.detail')}
        onChange={setTab}
        options={[
          { value: 'timeline', label: t('profiler.requests.tabs.timeline') },
          { value: 'sql', label: `${t('profiler.requests.tabs.sql')}${count(request.sql.length)}` },
          {
            value: 'http',
            label: `${t('profiler.requests.tabs.http')}${count(request.http.length)}`,
          },
          {
            value: 'exceptions',
            label: `${t('profiler.requests.tabs.exceptions')}${count(request.exceptions.length)}`,
          },
          {
            value: 'logs',
            label: `${t('profiler.requests.tabs.logs')}${count(request.logs.length)}`,
          },
        ]}
      />
      <div className="request-tab">
        {tab === 'timeline' ? (
          <Timeline request={request} />
        ) : tab === 'sql' ? (
          <SqlList request={request} />
        ) : tab === 'http' ? (
          <ul className="request-items">
            {request.http.map((h, i) => (
              <li key={i}>
                <span className="req-method">{h.method}</span>
                <span className="ellipsis grow" title={h.uri}>
                  {h.uri}
                </span>
                <span className={h.status && h.status !== 'OK' ? 'req-bad' : 'faint'}>
                  {h.status ?? '…'}
                </span>
                <span className="req-duration">{formatDuration(h.duration)}</span>
              </li>
            ))}
            {!request.http.length && <li className="faint">{t('profiler.requests.none')}</li>}
          </ul>
        ) : tab === 'exceptions' ? (
          <ul className="request-items column">
            {request.exceptions.map((e, i) => (
              <li key={i}>
                <span className={`req-badge ${e.unhandled ? 'error' : 'warn'}`}>
                  {e.unhandled ? t('profiler.requests.unhandled') : t('profiler.requests.caught')}
                </span>
                <strong>{e.type}</strong>
                <span className="request-message">{e.message}</span>
                <span className="faint">+{formatDuration(e.offset)}</span>
              </li>
            ))}
            {!request.exceptions.length && <li className="faint">{t('profiler.requests.none')}</li>}
          </ul>
        ) : (
          <ul className="request-items column">
            {request.logs.map((l, i) => (
              <li key={i}>
                <span className={`req-badge level-${LEVELS[l.level] ?? 'info'}`}>
                  {LEVELS[l.level] ?? l.level}
                </span>
                <span className="faint ellipsis">{l.category}</span>
                <span className="request-message">{l.message}</span>
              </li>
            ))}
            {!request.logs.length && <li className="faint">{t('profiler.requests.none')}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

const KIND_ICONS = { sql: Database, http: Globe, exception: Zap, log: ScrollText } as const;

/** The calls of a request on a bar of its duration (instants as marks). */
function Timeline({ request }: { request: TracedRequest }) {
  const t = useT();
  const [withLogs, setWithLogs] = useState(false);
  const items = timeline(request, withLogs);
  const total = Math.max(request.duration, ...items.map((i) => i.offset + i.duration), 0.001);
  const place = (item: TimelineItem) => ({
    left: `${(item.offset / total) * 100}%`,
    width: item.duration ? `${Math.max((item.duration / total) * 100, 0.4)}%` : undefined,
  });
  return (
    <div className="request-timeline">
      <label className="check small">
        <input type="checkbox" checked={withLogs} onChange={(e) => setWithLogs(e.target.checked)} />
        {t('profiler.requests.withLogs')}
      </label>
      {!items.length && <p className="faint">{t('profiler.requests.nothing')}</p>}
      <ul>
        {items.map((item, i) => {
          const Icon = KIND_ICONS[item.kind];
          return (
            <li key={i} className={`tl-row tl-${item.kind}`}>
              <span className="tl-label ellipsis" title={item.label}>
                <Icon size={12} aria-hidden /> {item.label}
              </span>
              <span className="tl-track">
                <span
                  className={item.duration ? 'tl-bar' : 'tl-mark'}
                  style={place(item)}
                  aria-label={formatDuration(item.duration)}
                />
              </span>
              <span className="req-duration">
                {item.duration ? formatDuration(item.duration) : `+${formatDuration(item.offset)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The SQL commands, the repeated ones first (×count), each copyable. */
function SqlList({ request }: { request: TracedRequest }) {
  const t = useT();
  const repeated = new Map(repeatedSql(request.sql, 2).map((r) => [normalizeSql(r.text), r]));
  const shown = new Set<string>();
  const copy = (text: string) =>
    void navigator.clipboard
      .writeText(text)
      .then(() => notify.flash(t('profiler.requests.copied')));
  if (!request.sql.length) return <p className="faint">{t('profiler.requests.none')}</p>;
  return (
    <ul className="request-sql">
      {request.sql.map((s, i) => {
        const key = normalizeSql(s.text);
        const group = repeated.get(key);
        if (group && shown.has(key)) return null;
        shown.add(key);
        return (
          <li key={i} className={s.error ? 'failed' : undefined}>
            <div className="request-sql-head">
              {group && (
                <span className={`req-badge ${group.count >= 3 ? 'warn' : ''}`}>
                  ×{group.count}
                </span>
              )}
              <span className="req-badge">{s.source === 'ef' ? 'EF Core' : 'SqlClient'}</span>
              <span className="faint">
                {group
                  ? t('profiler.requests.sqlGroup', { total: formatDuration(group.total) })
                  : formatDuration(s.duration)}
                {s.rows != null && ` · ${t('profiler.requests.rows', { count: String(s.rows) })}`}
              </span>
              <span className="grow" />
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('profiler.requests.copy')}
                data-tip={t('profiler.requests.copy')}
                onClick={() => copy(s.text)}
              >
                <Copy size={13} />
              </button>
            </div>
            <pre className="request-sql-text">{s.text}</pre>
            {s.error && <p className="req-bad">{s.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}
