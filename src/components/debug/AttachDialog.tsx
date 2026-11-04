// "Attach to a process" (issues #42, #67): the processes of the machine in a table that fills
// the dialog (resized or maximised): name, PID, window title or command line, user, kind (.NET,
// Node.js, other) and session; columns sorted by a click on their header and resized by
// dragging their separators (as the Error List, ColumnResizer). "My processes" (default) or "All
// processes", the debuggable ones only (default) or every one, a filter on the text; Enter or a
// double click attaches the debugger of the active tab (netcoredbg for .NET, js-debug for
// Node.js). Virtualised: a machine runs hundreds of processes. The view is saved
// (store/debug.ts `attachView`).
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Plug, RefreshCw } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  clampProcessWidth,
  debuggable,
  fitProcessWidth,
  nextProcessSort,
  processCell,
  processRows,
  titleOf,
  MAX_PROCESS_COLUMN,
  MIN_PROCESS_COLUMNS,
  PROCESS_COLUMNS,
  type ProcessColumn,
  type SizedProcessColumn,
} from '../../lib/debug/processes';
import type { ProcessInfo } from '../../lib/types';
import { useDebug } from '../../store/debug';
import { ColumnResizer } from '../ColumnResizer';
import { Modal } from '../Modal';
import { Empty, Segmented, Switch } from '../ui';
import '../../styles/output.css';
import '../../styles/debug.css';

const ROW_HEIGHT = 26;

/** Separator side of each sized column: the title column, flexible, sits between them. */
const EDGES: Record<SizedProcessColumn, 'left' | 'right'> = {
  name: 'right',
  pid: 'right',
  user: 'left',
  kind: 'left',
  session: 'left',
};

/** Width of texts in the fonts of the table (fit a column to its content). */
function measurer(grid: HTMLElement | null) {
  const context = document.createElement('canvas').getContext('2d');
  const font = (selector: string) => {
    const element = grid?.querySelector(selector) ?? grid;
    return element ? getComputedStyle(element).font : '12px sans-serif';
  };
  const cellFont = font('.proc-row:not(.proc-head) > span');
  const headFont = font('.error-sort');
  return (text: string, header: boolean) => {
    if (!context) return text.length * 8;
    context.font = header ? headFont : cellFont;
    // The header also holds the sort arrow (12 px and its gap).
    return context.measureText(text).width + (header ? 20 : 0);
  };
}

function Picker({ tabId }: { tabId: string }) {
  const t = useT();
  const view = useDebug((s) => s.attachView);
  const [processes, setProcesses] = useState<ProcessInfo[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);
  const close = () => useDebug.getState().showAttach(null);
  const setView = useDebug.getState().setAttachView;

  const load = useCallback(() => {
    setProcesses(null);
    setError(null);
    backend.listProcesses().then(setProcesses, setError);
  }, []);
  useEffect(load, [load]);

  const rows = useMemo(() => processRows(processes ?? [], view, query), [processes, view, query]);
  const found = rows.findIndex((p) => p.pid === selected);
  const index = Math.max(0, found);
  const current = rows[index] ?? null;
  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const attach = useCallback(
    (process: ProcessInfo | null) => {
      if (!process || !debuggable(process)) return;
      useDebug.getState().showAttach(null);
      void useDebug.getState().attach(tabId, process);
    },
    [tabId],
  );
  // Keyboard, from the filter field or the table: ↑ ↓ Page Up/Down Home End move, Enter attaches.
  const onKeyDown = (e: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: 10,
      PageUp: -10,
      ...(e.target === filter.current ? {} : { Home: -Infinity, End: Infinity }),
    };
    const step = steps[e.key];
    if (step !== undefined) {
      const next = Math.max(0, Math.min(rows.length - 1, index + step));
      if (rows[next]) {
        setSelected(rows[next].pid);
        virtualizer.scrollToIndex(next);
      }
    } else if (e.key === 'Enter') attach(current);
    else return;
    e.preventDefault();
  };

  const kindLabel = (kind: ProcessInfo['kind']) => t(`debug.attach.kinds.${kind}`);
  const resize = (column: SizedProcessColumn, width: number) =>
    setView({
      columns: {
        ...useDebug.getState().attachView.columns,
        [column]: clampProcessWidth(column, width),
      },
    });
  const fit = (column: SizedProcessColumn) =>
    resize(
      column,
      fitProcessWidth(
        column,
        t(`debug.attach.columns.${column}`),
        rows.map((p) => processCell(column, p, kindLabel)),
        measurer(grid.current),
      ),
    );
  const sortBy = (column: ProcessColumn) =>
    setView({ sort: nextProcessSort(useDebug.getState().attachView.sort, column) });

  // Widths as CSS variables of the table: the rows keep their props when a column is resized.
  const widths = Object.fromEntries(
    Object.entries(view.columns).map(([column, width]) => [`--proc-${column}`, `${width}px`]),
  ) as CSSProperties;

  let body;
  if (error !== null)
    body = (
      <p className="output-notice error" role="alert">
        {describeError(error, t)}
      </p>
    );
  else if (processes === null) body = <Empty title={t('common.loading')} />;
  else if (!rows.length) body = <Empty title={t('debug.attach.none')} />;
  else
    body = (
      <div
        ref={scroller}
        className="error-grid-scroll proc-scroll"
        role="rowgroup"
        tabIndex={0}
        aria-activedescendant={current ? `proc-${current.pid}` : undefined}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const process = rows[item.index];
            return (
              <ProcessRow
                key={process.pid}
                process={process}
                index={item.index}
                top={item.start}
                selected={item.index === index}
                kind={kindLabel(process.kind)}
                onSelect={setSelected}
                onAttach={attach}
              />
            );
          })}
        </div>
      </div>
    );

  return (
    <Modal
      open
      onClose={close}
      title={t('debug.attach.title')}
      icon={<Plug size={16} />}
      className="attach-dialog"
      width={860}
      resizable="attach-process"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={load}>
            <RefreshCw size={13} /> {t('debug.attach.refresh')}
          </button>
          {processes && (
            <span className="faint attach-count" role="status">
              {t('debug.attach.count', { count: rows.length })}
            </span>
          )}
          <span className="grow" />
          {current && !debuggable(current) && (
            <span className="faint attach-hint">
              {t(current.kind === 'netfx' ? 'debug.attach.netfx' : 'debug.attach.notDebuggable')}
            </span>
          )}
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!current || !debuggable(current)}
            onClick={() => attach(current)}
          >
            {t('debug.attach.attach')}
          </button>
        </>
      }
    >
      <div className="attach-picker">
        <div className="attach-filters">
          <input
            ref={filter}
            className="input"
            type="search"
            placeholder={t('debug.attach.filter')}
            aria-label={t('debug.attach.filter')}
            value={query}
            data-autofocus
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <Segmented
            aria-label={t('debug.attach.scope')}
            value={view.scope}
            options={[
              { value: 'mine', label: t('debug.attach.mine') },
              { value: 'all', label: t('debug.attach.all') },
            ]}
            onChange={(scope) => setView({ scope })}
          />
          <label className="attach-debuggable">
            <Switch
              on={view.debuggable}
              onChange={(on) => setView({ debuggable: on })}
              label={t('debug.attach.debuggable')}
            />
            {t('debug.attach.debuggable')}
          </label>
        </div>
        <div
          ref={grid}
          className="error-grid attach-grid"
          role="grid"
          aria-label={t('debug.attach.processes')}
          aria-rowcount={rows.length + 1}
          style={widths}
        >
          <div className="proc-row proc-head error-head" role="row" aria-rowindex={1}>
            {PROCESS_COLUMNS.map((column) => {
              const active = view.sort.column === column;
              const name = t(`debug.attach.columns.${column}`);
              const Arrow = view.sort.direction === 'asc' ? ArrowUp : ArrowDown;
              return (
                <div
                  key={column}
                  role="columnheader"
                  aria-sort={
                    active ? (view.sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
                  }
                  className={`error-head-cell${column === 'pid' ? ' proc-number' : ''}`}
                >
                  {/* React tip: a real <button> gets Enter, Space and the focus for free. */}
                  <button
                    type="button"
                    className={`error-sort${active ? ' active' : ''}`}
                    onClick={() => sortBy(column)}
                  >
                    <span className="ellipsis">{name}</span>
                    {active && <Arrow size={12} className="error-sort-arrow" aria-hidden />}
                  </button>
                  {column !== 'title' && (
                    <ColumnResizer
                      label={t('debug.attach.resize', { column: name })}
                      edge={EDGES[column]}
                      width={view.columns[column]}
                      min={MIN_PROCESS_COLUMNS[column]}
                      max={MAX_PROCESS_COLUMN}
                      onResize={(width) => resize(column, width)}
                      onFit={() => fit(column)}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {body}
        </div>
      </div>
    </Modal>
  );
}

interface ProcessRowProps {
  process: ProcessInfo;
  index: number;
  top: number;
  selected: boolean;
  kind: string;
  onSelect: (pid: number) => void;
  onAttach: (process: ProcessInfo) => void;
}

// React tip: `memo` with stable props (the process objects keep their identity until a
// refresh, the callbacks are `useCallback` or state setters): scrolling renders only the rows
// that come into view.
const ProcessRow = memo(function ProcessRow({
  process,
  index,
  top,
  selected,
  kind,
  onSelect,
  onAttach,
}: ProcessRowProps) {
  const title = titleOf(process);
  return (
    <div
      id={`proc-${process.pid}`}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      className={`proc-row${selected ? ' selected' : ''}${debuggable(process) ? '' : ' proc-other'}`}
      style={{ transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
      onClick={() => onSelect(process.pid)}
      onDoubleClick={() => onAttach(process)}
    >
      <span role="gridcell" className="proc-name">
        {process.name}
      </span>
      <span role="gridcell" className="proc-number">
        {process.pid}
      </span>
      <span
        role="gridcell"
        className={process.title ? '' : 'proc-command'}
        data-tip={process.title ? `${process.title}\n${process.commandLine}` : title}
      >
        {title}
      </span>
      <span role="gridcell" data-tip={process.user || undefined}>
        {process.user}
      </span>
      <span role="gridcell" className={`proc-kind proc-kind-${process.kind}`}>
        {kind}
      </span>
      <span role="gridcell">{process.session}</span>
    </div>
  );
});

export default function AttachDialog() {
  const tabId = useDebug((s) => s.attachTab);
  return tabId ? <Picker tabId={tabId} /> : null;
}
