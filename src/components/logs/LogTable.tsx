// Table of the structured log view (issue #57): one row per event (time, level, category, first
// line of the message), virtualised over the filtered view of the engine (only the visible rows
// are asked for, by blocks of 200: `useLogRows`), rows that expand to their details. Keyboard: ↑ ↓,
// Page Up / Page Down, Home / End move; Enter, Space, → / ← expand and fold; Menu key or
// Shift+F10 opens the actions of the event.
// Live (issue #60): the selection and the expanded rows belong to an event (its source and
// index), not to a position: when events arrive before it (a merged view of several sources,
// new filters), the engine says where it went (`locateLog`) and the selection, and the row at the
// top of the screen when the end is not followed, follow it.
import { levelTone, SyntaxText } from '@bestiaire/log-render';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type UIEvent,
} from 'react';
import { useLocale, useT } from '../../i18n';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { firstLine } from '../../lib/logs/exception';
import { rowKey } from '../../lib/logs/live';
import { backend } from '../../lib/backend';
import { onTextLinkClick, useTextLinkList } from '../../plugins/textLinks';
import type { LogRow } from '../../lib/types';
import { LogDetails, type DetailActions } from './LogDetails';
import { useLogRows } from './useLogRows';

/** Stable empty list (React tip: a new `[]` at each render would change the props). */
const NO_SOURCES: readonly string[] = [];

/** Height of a folded row (px): one line of the code font. */
const ROW_HEIGHT = 22;

const pad = (n: number, size = 2) => String(n).padStart(size, '0');
/** Time of an event in the table: `HH:mm:ss.SSS` (local), or the text of the format. */
function shortTime(row: LogRow) {
  if (row.ts === undefined) return row.time;
  const d = new Date(row.ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export interface LogTableProps {
  id: string | null;
  /** Names of the sources of a view of several (a badge on each row); empty: one source. */
  sources?: readonly string[];
  matched: number;
  generation: number;
  follow: boolean;
  onFollowChange: (follow: boolean) => void;
  actions: DetailActions;
  /** Rows of new data are to be read again from this position (set by the caller). */
  invalidateRef: { current: ((from: number) => void) | null };
  /** Selects an event and shows it (set by the caller: the Trace view). */
  revealRef?: { current: ((event: { source?: number; index: number }) => void) | null };
  /** The selected event changed. */
  onSelect?: (row: LogRow | null) => void;
  label: string;
}

interface RowProps {
  row: LogRow | undefined;
  position: number;
  top: number;
  selected: boolean;
  expanded: boolean;
  locale: string;
  actions: DetailActions;
  onToggle: (position: number, row: LogRow) => void;
  onMenu: (event: MouseEvent, row: LogRow) => void;
  measure: (element: HTMLElement | null) => void;
  domId: string;
  sourceName?: string;
}

/**
 * One event. React tip: `memo` draws it again only when its props change, hence stable props
 * (the same `actions`, `onToggle` and `onMenu` functions from one render to the next).
 */
const Row = memo(function Row({
  row,
  position,
  top,
  selected,
  expanded,
  locale,
  actions,
  onToggle,
  onMenu,
  measure,
  domId,
  sourceName,
}: RowProps) {
  const t = useT();
  // Issue keys and references of the plugins (#74), before any early return (rules of hooks).
  const links = useTextLinkList(row ? firstLine(row.message) : '');
  if (!row)
    return (
      <div
        ref={measure}
        data-index={position}
        role="row"
        aria-rowindex={position + 2}
        className="log-row loading"
        style={{ transform: `translateY(${top}px)` }}
      >
        <div className="log-row-main" role="gridcell">
          <span className="faint">…</span>
        </div>
      </div>
    );
  const tone = row.level ? levelTone(row.level) : null;
  const message = firstLine(row.message);
  const more = row.message.length > message.length || !!row.exception || row.properties.length > 0;
  const fullTime = row.ts !== undefined ? new Date(row.ts).toLocaleString(locale) : row.time;
  const className = [
    'log-row',
    tone && `tone-${tone}`,
    selected && 'selected',
    expanded && 'expanded',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      ref={measure}
      id={domId}
      data-index={position}
      role="row"
      aria-rowindex={position + 2}
      aria-selected={selected}
      aria-expanded={more ? expanded : undefined}
      className={className}
      style={{ transform: `translateY(${top}px)` }}
      onContextMenu={(e) => onMenu(e, row)}
    >
      <div
        className="log-row-main"
        onClick={(e) => {
          // A link of the message (file:line) opens the file instead.
          if ((e.target as HTMLElement).closest('.log-path, button')) return;
          onToggle(position, row);
        }}
      >
        <span className="log-cell log-chevron" aria-hidden>
          {more && (expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
        </span>
        <span className="log-cell log-time" role="gridcell" data-tip={fullTime || undefined}>
          {shortTime(row)}
        </span>
        <span className="log-cell log-level-cell" role="gridcell">
          {row.level && <span className={`log-level tone-${tone ?? 'info'}`}>{row.level}</span>}
        </span>
        {sourceName !== undefined && (
          <span className="log-cell log-source" role="gridcell" data-tip={sourceName}>
            {sourceName}
          </span>
        )}
        <span
          className="log-cell log-category"
          role="gridcell"
          data-tip={row.category || undefined}
        >
          {row.category}
        </span>
        <span className="log-cell log-message" role="gridcell">
          <span className="log-text">
            <SyntaxText
              text={message}
              ranges={row.highlights?.filter(([start]) => start < message.length)}
              onPathClick={actions.onPath}
              links={links}
              onLinkClick={onTextLinkClick}
            />
          </span>
          {row.exception && <span className="log-exception-hint">{firstLine(row.exception)}</span>}
          {row.correlation && (
            <button
              type="button"
              className="log-correlation"
              data-tip={t('logs.onlyRequestTip', { id: row.correlation })}
              onClick={() => actions.onRequest(row.correlation!)}
            >
              {row.correlation.length > 12 ? `${row.correlation.slice(0, 8)}…` : row.correlation}
            </button>
          )}
        </span>
      </div>
      {expanded && <LogDetails row={row} actions={actions} />}
    </div>
  );
});

export function LogTable({
  id,
  sources = NO_SOURCES,
  matched,
  generation,
  follow,
  onFollowChange,
  actions,
  invalidateRef,
  revealRef,
  onSelect,
  label,
}: LogTableProps) {
  const t = useT();
  const locale = useLocale();
  const scroller = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  /** The selected event (it keeps the selection when its position changes). */
  const selectedEvent = useRef<{ source?: number; index: number } | null>(null);
  /** Expanded events, by key (they stay expanded when the filters change or events arrive). */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const multi = sources.length > 1;

  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: matched,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });
  const items = virtualizer.getVirtualItems();
  const { getRow, invalidate } = useLogRows({
    id,
    matched,
    generation,
    start: items[0]?.index ?? 0,
    end: items.at(-1)?.index ?? 0,
  });
  /**
   * Where the selected event (and, without following, the event at the top of the screen) went
   * after new data or new filters: asked to the engine; `null`: filtered out.
   */
  const relocate = useCallback(
    (anchor: { source?: number; index: number } | null) => {
      const event = selectedEvent.current;
      if (!id || (!event && !anchor)) return;
      const ask = (e: { source?: number; index: number }) =>
        backend.locateLog(id, e.source ?? 0, e.index).catch(() => null);
      void Promise.all([event && ask(event), anchor && ask(anchor)]).then(([to, top]) => {
        if (event && selectedEvent.current === event) {
          setSelected(to ?? null);
          if (to === null || to === undefined) selectedEvent.current = null;
        }
        if (top !== null && top !== undefined) virtualizer.scrollToIndex(top, { align: 'start' });
      });
    },
    [id, virtualizer],
  );
  const followRef = useRef(follow);
  followRef.current = follow;
  /** Event at the top of the screen, when the end is not followed. */
  const topEvent = () => {
    if (followRef.current || !scroller.current) return null;
    const top = virtualizer
      .getVirtualItems()
      .find((item) => item.end > (scroller.current?.scrollTop ?? 0));
    const row = top ? getRow(top.index) : undefined;
    return row ? { position: top!.index, event: { source: row.source, index: row.index } } : null;
  };
  const topRef = useRef(topEvent);
  topRef.current = topEvent;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    invalidateRef.current = (from: number) => {
      const top = topRef.current();
      invalidate(from);
      const moved = selectedRef.current !== null && from <= selectedRef.current;
      const anchor = top && from <= top.position ? top.event : null;
      if (moved || anchor) relocate(anchor);
    };
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef, relocate]);

  // New filters or everything changed: other events at the same positions, measured again;
  // the selected event is found again.
  const shownId = useRef(id);
  useEffect(() => {
    virtualizer.measure();
    if (shownId.current !== id) {
      shownId.current = id;
      selectedEvent.current = null;
      setSelected(null);
    } else relocate(null);
  }, [generation, id, virtualizer, relocate]);

  useEffect(() => {
    if (!revealRef) return;
    revealRef.current = (event) => {
      selectedEvent.current = event;
      if (followRef.current) onFollowChange(false);
      if (!id) return;
      void backend
        .locateLog(id, event.source ?? 0, event.index)
        .then((to) => {
          if (to === null || selectedEvent.current !== event) return;
          setSelected(to);
          virtualizer.scrollToIndex(to, { align: 'center' });
        })
        .catch(() => {});
    };
    return () => {
      revealRef.current = null;
    };
  }, [revealRef, id, virtualizer, onFollowChange]);

  const selectedRow = selected !== null ? getRow(selected) : undefined;
  useEffect(() => {
    onSelect?.(selectedRow ?? null);
  }, [selectedRow, onSelect]);

  // Following the end: the last event stays visible as events arrive.
  useEffect(() => {
    if (follow && matched > 0) virtualizer.scrollToIndex(matched - 1, { align: 'end' });
  }, [follow, matched, virtualizer]);

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    if (atBottom !== follow) onFollowChange(atBottom);
  };

  const toggle = useCallback((position: number, row: LogRow) => {
    setSelected(position);
    selectedEvent.current = { source: row.source, index: row.index };
    setExpanded((current) => {
      const next = new Set(current);
      const key = rowKey(row);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);

  const menuItems = useCallback(
    (row: LogRow): MenuItem[] => [
      row.correlation && {
        label: t('logs.trace.show'),
        onClick: () => actions.onTrace(row),
      },
      row.correlation && {
        label: t('logs.onlyRequest'),
        onClick: () => actions.onRequest(row.correlation!),
      },
      row.category && {
        label: t('logs.onlyCategory'),
        onClick: () => actions.onCategory(row.category),
      },
      { label: t('logs.copyEvent'), onClick: () => actions.onCopy(row) },
    ],
    [actions, t],
  );
  const onMenu = useCallback(
    (event: MouseEvent, row: LogRow) => openMenu(event, menuItems(row)),
    [menuItems],
  );

  const rowId = (position: number) => `log-row-${id ?? 'none'}-${position}`;
  const move = (to: number) => {
    if (!matched) return;
    const position = Math.max(0, Math.min(matched - 1, to));
    setSelected(position);
    const row = getRow(position);
    selectedEvent.current = row ? { source: row.source, index: row.index } : null;
    virtualizer.scrollToIndex(position, { align: 'auto' });
    if (position < matched - 1 && follow) onFollowChange(false);
  };
  const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / ROW_HEIGHT) - 1);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const current = selected ?? -1;
    const row = selected !== null ? getRow(selected) : undefined;
    const steps: Record<string, number> = {
      ArrowDown: current + 1,
      ArrowUp: Math.max(0, current - 1),
      PageDown: current + page,
      PageUp: current - page,
      Home: 0,
      End: matched - 1,
    };
    if (e.key in steps) {
      e.preventDefault();
      move(steps[e.key]);
    } else if (row && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      toggle(selected!, row);
    } else if (row && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const open = expanded.has(rowKey(row));
      if (open !== (e.key === 'ArrowRight')) toggle(selected!, row);
    } else if (row && isMenuKey(e)) {
      e.preventDefault();
      const element = document.getElementById(rowId(selected!));
      if (element) openMenuFrom(element, menuItems(row), e.currentTarget);
    }
  };

  return (
    <div
      ref={scroller}
      className={`log-table bl-log${multi ? ' multi' : ''}`}
      role="grid"
      aria-label={label}
      aria-rowcount={matched + 1}
      aria-activedescendant={selected !== null ? rowId(selected) : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onScroll={onScroll}
    >
      <div className="log-head" role="row" aria-rowindex={1}>
        <span className="log-cell log-chevron" />
        <span className="log-cell log-time" role="columnheader">
          {t('logs.columns.time')}
        </span>
        <span className="log-cell log-level-cell" role="columnheader">
          {t('logs.columns.level')}
        </span>
        {multi && (
          <span className="log-cell log-source" role="columnheader">
            {t('logs.columns.source')}
          </span>
        )}
        <span className="log-cell log-category" role="columnheader">
          {t('logs.columns.category')}
        </span>
        <span className="log-cell log-message" role="columnheader">
          {t('logs.columns.message')}
        </span>
      </div>
      <div className="log-body" style={{ height: virtualizer.getTotalSize() }}>
        {items.map((item) => {
          const row = getRow(item.index);
          return (
            <Row
              key={item.key}
              row={row}
              position={item.index}
              top={item.start}
              selected={selected === item.index}
              expanded={!!row && expanded.has(rowKey(row))}
              locale={locale}
              actions={actions}
              onToggle={toggle}
              onMenu={onMenu}
              measure={virtualizer.measureElement}
              domId={rowId(item.index)}
              sourceName={multi && row ? (sources[row.source ?? 0] ?? '') : undefined}
            />
          );
        })}
      </div>
    </div>
  );
}
