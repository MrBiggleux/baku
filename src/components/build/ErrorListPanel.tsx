// Error List panel (issues #23 and #40): errors, warnings and messages of the last .NET build of
// the active main tab, as in Visual Studio: toggles with their counts, columns code,
// description, project, file and line, sorted by a click on their header and resized by
// dragging their separators; groups by project, file, code or severity, expandable. A click (or
// Enter) opens the place in the editor. Virtualised: groups and diagnostics are the rows of one
// list (lib/errorList.ts), so a solution with thousands of warnings stays fluid.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  CircleX,
  Hammer,
  Info,
  Loader2,
  TriangleAlert,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { useT, type Translate } from '../../i18n';
import type { Diagnostic, Severity } from '../../lib/diagnostics';
import {
  baseName,
  clampWidth,
  collapseAll,
  errorListRows,
  fileOf,
  fitWidth,
  nextSort,
  toggleGroup,
  GROUP_BY,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTHS,
  type DiagnosticRow,
  type GroupBy,
  type GroupRow,
  type SizedColumn,
  type SortColumn,
} from '../../lib/errorList';
import { openLocation } from '../../lib/navigation';
import { shortcutText } from '../../lib/shortcuts';
import { useTabBuild } from '../../store/build';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { ColumnResizer } from '../ColumnResizer';
import { Select } from '../Select';
import { Empty } from '../ui';
import { BuildResultText } from './BuildResultText';
import '../../styles/output.css';

const ROW_HEIGHT = 24;

const SEVERITY_ICONS: Record<Severity, typeof CircleX> = {
  error: CircleX,
  warning: TriangleAlert,
  message: Info,
};

/** Header cells, in order; a sized column has its separator on the edge next to the description. */
const HEADERS: { column: SortColumn; sized?: SizedColumn; edge?: 'left' | 'right' }[] = [
  { column: 'severity' },
  { column: 'code', sized: 'code', edge: 'right' },
  { column: 'description' },
  { column: 'project', sized: 'project', edge: 'left' },
  { column: 'file', sized: 'file', edge: 'left' },
  { column: 'line', sized: 'line', edge: 'left' },
];

/** Opens the place of a diagnostic, or says why it cannot be opened. */
function open(tabId: string, d: Diagnostic, t: Translate) {
  if (d.file) openLocation(tabId, d.file, Math.max(1, d.line), Math.max(1, d.column));
  else if (d.printedFile) notify.info(t('output.outside', { path: d.printedFile }));
}

/** Width of texts in the font of an element of the list (fit to content). */
function measurer(grid: HTMLElement | null) {
  const context = document.createElement('canvas').getContext('2d');
  const font = (selector: string) => {
    const element = grid?.querySelector(selector) ?? grid;
    return element ? getComputedStyle(element).font : '12px sans-serif';
  };
  const cellFont = (column: SizedColumn) =>
    font(column === 'code' ? '.error-grid-scroll .error-code' : '.error-grid-scroll .error-file');
  const headFont = font('.error-sort');
  return (column: SizedColumn) => (text: string, header: boolean) => {
    if (!context) return text.length * 8;
    context.font = header ? headFont : cellFont(column);
    // The header also holds the sort arrow (14 px and its gap).
    return context.measureText(text).width + (header ? 20 : 0);
  };
}

export function ErrorListPanel() {
  const tab = useActiveTab();
  // React tip: `key` gives each main tab its own filters, groups, selection and scrolling.
  return <TabErrorList key={tab.id} tabId={tab.id} />;
}

function TabErrorList({ tabId }: { tabId: string }) {
  const t = useT();
  const build = useTabBuild(tabId);
  // React tip: one narrow selector per field: changing the theme does not render the list.
  const sort = useSettings((s) => s.errorListSort);
  const groupBy = useSettings((s) => s.errorListGroup);
  const columns = useSettings((s) => s.errorListColumns);
  const [shown, setShown] = useState<Record<Severity, boolean>>({
    error: true,
    warning: true,
    message: false,
  });
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const out: Record<Severity, number> = { error: 0, warning: 0, message: 0 };
    for (const d of build.diagnostics) out[d.severity]++;
    return out;
  }, [build.diagnostics]);
  const rows = useMemo(
    () => errorListRows(build.diagnostics, { shown, query, sort, groupBy, collapsed }),
    [build.diagnostics, shown, query, sort, groupBy, collapsed],
  );
  const grouped = groupBy !== 'none';

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  // The selection is a row key: it stays on its row when sorting or collapsing moves it.
  const found = selectedKey === null ? -1 : rows.findIndex((r) => r.key === selectedKey);
  const current = found >= 0 ? found : 0;

  // React tip: `useCallback` keeps these functions the same between renders, so the `memo`
  // rows that receive them do not render again.
  const toggle = useCallback(
    (key: string, openIt?: boolean) => setCollapsed((c) => toggleGroup(c, key, openIt)),
    [],
  );

  // Keyboard, as a grid of an IDE: ↑ ↓ Home End move, Enter opens; on a group, → expands (or
  // goes to its first diagnostic), ← collapses; on a grouped diagnostic, ← goes to its group.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current];
    const go = (index: number) => {
      const next = Math.max(0, Math.min(rows.length - 1, index));
      if (!rows[next]) return;
      setSelectedKey(rows[next].key);
      virtualizer.scrollToIndex(next);
    };
    switch (e.key) {
      case 'ArrowDown':
        go(current + 1);
        break;
      case 'ArrowUp':
        go(current - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'ArrowRight':
        if (row?.kind !== 'group') return;
        if (row.expanded) go(current + 1);
        else toggle(row.key, true);
        break;
      case 'ArrowLeft':
        if (row?.kind === 'group') toggle(row.key, false);
        else if (row?.grouped)
          for (let i = current - 1; i >= 0; i--)
            if (rows[i].kind === 'group') {
              go(i);
              break;
            }
        break;
      case 'Enter':
      case ' ':
        if (row?.kind === 'group') toggle(row.key);
        else if (row && e.key === 'Enter') open(tabId, row.diagnostic, t);
        else return;
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const settings = useSettings.getState();
  const resize = (column: SizedColumn, width: number) =>
    settings.set({
      errorListColumns: {
        ...useSettings.getState().errorListColumns,
        [column]: clampWidth(column, width),
      },
    });
  const fit = (column: SizedColumn) => {
    const measure = measurer(grid.current)(column);
    resize(
      column,
      fitWidth(column, t(`build.errors.columns.${column}`), build.diagnostics, measure),
    );
  };
  const sortBy = (column: SortColumn) =>
    settings.set({ errorListSort: nextSort(useSettings.getState().errorListSort, column) });

  const toggleSeverity = (severity: Severity) =>
    setShown((s) => ({ ...s, [severity]: !s[severity] }));
  const toggles: [Severity, string][] = [
    ['error', t('build.errors.errors', { count: counts.error })],
    ['warning', t('build.errors.warnings', { count: counts.warning })],
    ['message', t('build.errors.messages', { count: counts.message })],
  ];

  let body;
  if (!build.diagnostics.length)
    body = build.running ? (
      <Empty icon={<Loader2 size={24} className="spin" />} title={t('build.errors.running')} />
    ) : (
      <Empty icon={<CircleAlert size={28} />} title={t('build.errors.empty')}>
        <p className="faint">{t('build.errors.emptyHint', { key: shortcutText('build', t) })}</p>
      </Empty>
    );
  else if (!rows.length) body = <Empty title={t('build.errors.hidden')} />;
  else
    body = (
      <div
        ref={scroller}
        className="error-grid-scroll"
        tabIndex={0}
        role="rowgroup"
        aria-activedescendant={`err-${tabId}-${current}`}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            const common = {
              id: `err-${tabId}-${item.index}`,
              index: item.index,
              top: item.start,
              selected: item.index === current,
              onSelect: setSelectedKey,
            };
            return row.kind === 'group' ? (
              <GroupLine key={row.key} {...common} row={row} groupBy={groupBy} onToggle={toggle} />
            ) : (
              <ErrorRow key={row.key} {...common} row={row} tabId={tabId} />
            );
          })}
        </div>
      </div>
    );

  // Widths as CSS variables of the grid: the rows keep their props when a column is resized.
  const widths = {
    '--err-code': `${columns.code}px`,
    '--err-project': `${columns.project}px`,
    '--err-file': `${columns.file}px`,
    '--err-line': `${columns.line}px`,
  } as CSSProperties;

  return (
    <div className="error-list">
      <div className="error-list-toolbar">
        {toggles.map(([severity, label]) => {
          const Icon = SEVERITY_ICONS[severity];
          return (
            <button
              key={severity}
              type="button"
              className="error-toggle"
              aria-pressed={shown[severity]}
              onClick={() => toggleSeverity(severity)}
            >
              <Icon size={14} className={`sev-${severity}`} aria-hidden />
              {label}
            </button>
          );
        })}
        <input
          className="input error-list-filter"
          type="search"
          placeholder={t('build.errors.filter')}
          aria-label={t('build.errors.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select<GroupBy>
          className="error-list-group"
          aria-label={t('build.errors.groupBy')}
          title={t('build.errors.groupBy')}
          value={groupBy}
          options={GROUP_BY.map((value) => ({
            value,
            label: t(`build.errors.groups.${value}`),
          }))}
          onChange={(value) => settings.set({ errorListGroup: value })}
        />
        {grouped && (
          <>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('build.errors.expandAll')}
              data-tip={t('build.errors.expandAll')}
              disabled={!collapsed.size}
              onClick={() => setCollapsed(new Set())}
            >
              <ChevronsUpDown size={14} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('build.errors.collapseAll')}
              data-tip={t('build.errors.collapseAll')}
              disabled={!rows.some((r) => r.kind === 'group' && r.expanded)}
              onClick={() => {
                setCollapsed(collapseAll(rows));
                // The selection goes to its group, which stays visible.
                const index = rows.findIndex((r) => r.key === selectedKey);
                for (let i = index; i >= 0; i--)
                  if (rows[i].kind === 'group') {
                    setSelectedKey(rows[i].key);
                    break;
                  }
              }}
            >
              <ChevronsDownUp size={14} />
            </button>
          </>
        )}
        <span className="grow" />
        <span className="error-list-result">
          {build.running ? (
            <>
              <Loader2 size={13} className="spin" aria-hidden />
              {t('build.running', {
                action: t(`build.actions.${build.running.action}`),
                target: build.running.target,
              })}
            </>
          ) : (
            build.result && (
              <>
                <Hammer size={13} aria-hidden />
                <BuildResultText result={build.result} />
              </>
            )
          )}
        </span>
      </div>
      <div
        ref={grid}
        className="error-grid"
        role={grouped ? 'treegrid' : 'grid'}
        aria-label={t('build.errors.list')}
        aria-rowcount={rows.length + 1}
        style={widths}
      >
        <div className="error-row error-head" role="row" aria-rowindex={1}>
          {HEADERS.map(({ column, sized, edge }) => {
            const active = sort.column === column;
            const name = t(`build.errors.columns.${column}`);
            const Arrow = sort.direction === 'asc' ? ArrowUp : ArrowDown;
            return (
              <div
                key={column}
                role="columnheader"
                aria-sort={
                  active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
                }
                className={`error-head-cell${column === 'line' ? ' error-line' : ''}`}
              >
                {/* React tip: a real <button> gets Enter, Space and the focus for free. */}
                <button
                  type="button"
                  className={`error-sort${active ? ' active' : ''}`}
                  aria-label={column === 'severity' ? name : undefined}
                  data-tip={column === 'severity' ? name : undefined}
                  onClick={() => sortBy(column)}
                >
                  {column === 'severity' ? (
                    <CircleAlert size={13} aria-hidden />
                  ) : (
                    <span className="ellipsis">{name}</span>
                  )}
                  {active && <Arrow size={12} className="error-sort-arrow" aria-hidden />}
                </button>
                {sized && edge && (
                  <ColumnResizer
                    label={t('build.errors.resize', { column: name })}
                    edge={edge}
                    width={columns[sized]}
                    min={MIN_COLUMN_WIDTHS[sized]}
                    max={MAX_COLUMN_WIDTH}
                    onResize={(width) => resize(sized, width)}
                    onFit={() => fit(sized)}
                  />
                )}
              </div>
            );
          })}
        </div>
        {body}
      </div>
    </div>
  );
}

interface LineProps {
  id: string;
  index: number;
  top: number;
  selected: boolean;
  onSelect: (key: string) => void;
}

interface GroupLineProps extends LineProps {
  row: GroupRow;
  groupBy: GroupBy;
  onToggle: (key: string, open?: boolean) => void;
}

/** Group row: chevron, what the diagnostics share, their count and their severities. */
const GroupLine = memo(function GroupLine({
  id,
  index,
  top,
  selected,
  onSelect,
  row,
  groupBy,
  onToggle,
}: GroupLineProps) {
  const t = useT();
  let label = row.value;
  let hint = '';
  if (groupBy === 'project') {
    label = row.first.projectName || t('build.errors.noProject');
    hint = row.value;
  } else if (groupBy === 'file') {
    label = row.value ? baseName(row.value) : t('build.errors.noFile');
    hint = row.value.slice(0, row.value.length - label.length).replace(/[\\/]$/, '');
  } else if (groupBy === 'severity') label = t(`build.errors.severity.${row.first.severity}`);
  const summary: [Severity, number][] = [
    ['error', row.errors],
    ['warning', row.warnings],
    ['message', row.messages],
  ];
  return (
    <div
      id={id}
      role="row"
      aria-rowindex={index + 2}
      aria-level={1}
      aria-expanded={row.expanded}
      aria-selected={selected}
      className={`error-row error-group${selected ? ' selected' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
      onClick={() => {
        onSelect(row.key);
        onToggle(row.key);
      }}
    >
      <span role="gridcell" aria-colspan={6} className="error-group-cell">
        <span className={`tree-twisty${row.expanded ? ' open' : ''}`} aria-hidden>
          <ChevronRight size={13} />
        </span>
        <span className="error-group-label">{label}</span>
        <span className="error-group-count">({row.count})</span>
        {hint && <span className="error-group-hint ellipsis">{hint}</span>}
        <span className="error-group-summary">
          {summary.map(([severity, count]) => {
            if (!count) return null;
            const Icon = SEVERITY_ICONS[severity];
            return (
              <span key={severity} aria-label={t(`build.errors.${severity}s`, { count })}>
                <Icon size={12} className={`sev-${severity}`} aria-hidden />
                {count}
              </span>
            );
          })}
        </span>
      </span>
    </div>
  );
});

interface ErrorRowProps extends LineProps {
  row: DiagnosticRow;
  tabId: string;
}

// React tip: `memo` with a row object that keeps its identity while the list does not change:
// scrolling only renders the rows that come into view.
const ErrorRow = memo(function ErrorRow({
  id,
  index,
  top,
  selected,
  onSelect,
  row,
  tabId,
}: ErrorRowProps) {
  const t = useT();
  const d = row.diagnostic;
  const Icon = SEVERITY_ICONS[d.severity];
  const file = fileOf(d);
  return (
    <div
      id={id}
      role="row"
      aria-rowindex={index + 2}
      aria-level={row.grouped ? 2 : undefined}
      aria-selected={selected}
      className={`error-row${row.grouped ? ' grouped' : ''}${selected ? ' selected' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW_HEIGHT }}
      onClick={() => {
        onSelect(row.key);
        open(tabId, d, t);
      }}
    >
      <span role="gridcell">
        <Icon
          size={14}
          className={`sev-${d.severity}`}
          aria-label={t(`build.errors.severity.${d.severity}`)}
        />
      </span>
      <span role="gridcell" className="error-code">
        {d.code}
      </span>
      <span role="gridcell" data-tip={d.message}>
        {d.message}
      </span>
      <span role="gridcell" className="error-project" data-tip={d.project ?? undefined}>
        {d.projectName}
      </span>
      <span role="gridcell" className="error-file" data-tip={file || undefined}>
        {baseName(file)}
      </span>
      <span role="gridcell" className="error-line">
        {d.line || ''}
      </span>
    </div>
  );
});
