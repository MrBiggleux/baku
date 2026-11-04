// Coverage panel (issue #77, ADR 0014): the coverage of the last run with coverage of the active
// main tab, by test project then file, with line and branch percentages and the lines never
// run; sortable columns, filter, virtualised rows (lib/coverage/rows.ts). Its toolbar runs all
// the tests with coverage, shows or hides the coverage in the editor, shows the coverage of the
// lines changed on the branch, exports Cobertura or an HTML summary, and clears. Loaded with
// `React.lazy` when the panel is first shown.
import { branchRate, lineRate, type CoverageSortKey, type Totals } from '@bestiaire/coverage';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChartPie,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  FileCode,
  FileDown,
  GitBranch,
  Loader2,
  PlayCircle,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useLocale, useT } from '../../i18n';
import { openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { formatPercent, lineRanges } from '../../lib/coverage/format';
import { coverageRows, diffRows, type CoverageRowView } from '../../lib/coverage/rows';
import { openLocation } from '../../lib/navigation';
import { useCoverage, useTabCoverage, type TabCoverage } from '../../store/coverage';
import { useTests } from '../../store/tests';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import type { PanelProps } from '../dock/panels';
import '../../styles/coverage.css';

const ROW_HEIGHT = 24;
const INDENT = 16;

export default function CoveragePanel({ zone }: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace)
    return <Empty icon={<ChartPie size={28} />} title={t('coverage.noWorkspace')} />;
  // React tip: `key` gives each main tab its own sort, filter, folded projects and scroll.
  return (
    <TabCoverageView key={tab.id} tabId={tab.id} narrow={zone === 'left' || zone === 'right'} />
  );
}

interface Sort {
  key: CoverageSortKey;
  descending: boolean;
}

function TabCoverageView({ tabId, narrow }: { tabId: string; narrow: boolean }) {
  const t = useT();
  const locale = useLocale();
  const coverage = useTabCoverage(tabId);
  // React tip: narrow selectors (a boolean each), not the whole tests state.
  const running = useTests((s) => !!s.tabs[tabId]?.run);
  const covering = useTests((s) => !!s.tabs[tabId]?.run?.coverage);
  const hasTests = useTests((s) => !!s.tabs[tabId]?.views.length);
  const [sort, setSort] = useState<Sort>({ key: 'name', descending: false });
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () =>
      coverage.diff
        ? diffRows(coverage.diff.result, query)
        : coverageRows(coverage.projects, {
            sort: sort.key,
            descending: sort.descending,
            collapsed,
            filter: query,
          }),
    [coverage.diff, coverage.projects, sort, collapsed, query],
  );
  const totals = useMemo(
    () =>
      coverage.projects.reduce<Totals>(
        (sum, p) => ({
          lines: sum.lines + p.totals.lines,
          coveredLines: sum.coveredLines + p.totals.coveredLines,
          branches: sum.branches + p.totals.branches,
          coveredBranches: sum.coveredBranches + p.totals.coveredBranches,
        }),
        { lines: 0, coveredLines: 0, branches: 0, coveredBranches: 0 },
      ),
    [coverage.projects],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const found = selected === null ? -1 : rows.findIndex((r) => r.key === selected);
  const current = found >= 0 ? found : 0;

  // React tip: stable callbacks, so the memoised rows do not render again for nothing.
  const toggle = useCallback(
    (key: string, open?: boolean) =>
      setCollapsed((c) => {
        const next = new Set(c);
        const isOpen = !c.has(key);
        if (open ?? !isOpen) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  const open = useCallback(
    (row: CoverageRowView, line?: number) => {
      if (row.location) openLocation(tabId, row.location, line ?? row.firstUncovered ?? 1, 1);
    },
    [tabId],
  );
  const menu = useCallback(
    (row: CoverageRowView): MenuItem[] => [
      row.location && {
        label: t('coverage.openFile'),
        icon: <FileCode size={14} />,
        onClick: () => open(row),
      },
      row.firstUncovered !== null && {
        label: t('coverage.firstUncovered'),
        icon: <ChevronRight size={14} />,
        onClick: () => open(row, row.firstUncovered ?? 1),
      },
    ],
    [open, t],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current];
    const go = (index: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (!next) return;
      setSelected(next.key);
      virtualizer.scrollToIndex(rows.indexOf(next));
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
        if (row?.kind !== 'project') return;
        if (row.expanded) go(current + 1);
        else toggle(row.key, true);
        break;
      case 'ArrowLeft':
        if (row?.kind === 'project' && row.expanded) toggle(row.key, false);
        else
          for (let i = current - 1; i >= 0; i--)
            if (rows[i].depth < (row?.depth ?? 0)) {
              go(i);
              break;
            }
        break;
      case 'Enter':
        if (!row) return;
        if (row.kind === 'project') toggle(row.key);
        else open(row);
        break;
      case 'ContextMenu':
      case 'F10':
        if ((e.key === 'F10' && !e.shiftKey) || !row) return;
        openMenuFrom(
          (scroller.current?.querySelector('.cov-row.selected') as HTMLElement | null) ??
            e.currentTarget,
          menu(row),
          e.currentTarget,
        );
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const store = useCoverage.getState();
  const hasCoverage = coverage.projects.length > 0;
  const sortBy = (key: CoverageSortKey) =>
    // A new column: names A to Z, rates worst first, most lines never run first.
    setSort((s) =>
      s.key === key ? { key, descending: !s.descending } : { key, descending: key === 'uncovered' },
    );

  let body: ReactNode;
  if (!hasCoverage)
    body = covering ? (
      <Empty icon={<Loader2 size={24} className="spin" />} title={t('coverage.running')} />
    ) : (
      <Empty icon={<ChartPie size={28} />} title={t('coverage.empty')}>
        <p className="faint">{t('coverage.emptyHint')}</p>
      </Empty>
    );
  else if (!rows.length)
    body = <Empty title={coverage.diff ? t('coverage.diff.none') : t('coverage.noMatch')} />;
  else
    body = (
      <div
        ref={scroller}
        className="cov-scroll"
        tabIndex={0}
        role="treegrid"
        aria-label={t('dock.panels.coverage')}
        aria-activedescendant={`cov-${tabId}-${current}`}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <CoverageRow
                key={row.key}
                id={`cov-${tabId}-${item.index}`}
                top={item.start}
                row={row}
                locale={locale}
                selected={item.index === current}
                onSelect={setSelected}
                onToggle={toggle}
                onOpen={open}
                menu={menu}
              />
            );
          })}
        </div>
      </div>
    );

  return (
    <div className={`cov-panel${narrow ? ' narrow' : ''}`}>
      <div className="tests-toolbar">
        <ToolButton
          label={t('coverage.runAll')}
          disabled={running || !hasTests}
          onClick={() => void useTests.getState().runAll(tabId, { coverage: true })}
        >
          <PlayCircle size={15} />
        </ToolButton>
        <span className="tests-separator" aria-hidden />
        <ToolButton
          label={coverage.show ? t('coverage.hideInEditor') : t('coverage.showInEditor')}
          pressed={coverage.show}
          disabled={!hasCoverage}
          onClick={() => store.setShow(tabId, !coverage.show)}
        >
          {coverage.show ? <Eye size={14} /> : <EyeOff size={14} />}
        </ToolButton>
        <ToolButton
          label={t('coverage.diff.toggle')}
          pressed={!!coverage.diff}
          disabled={!hasCoverage || coverage.diffLoading}
          onClick={() => (coverage.diff ? store.closeDiff(tabId) : void store.loadDiff(tabId))}
        >
          {coverage.diffLoading ? <Loader2 size={14} className="spin" /> : <GitBranch size={14} />}
        </ToolButton>
        <ToolButton
          label={t('coverage.export.menu')}
          disabled={!hasCoverage}
          onClick={(e) =>
            openMenu(e, [
              {
                label: t('coverage.export.cobertura'),
                onClick: () => void store.exportCobertura(tabId),
              },
              { label: t('coverage.export.html'), onClick: () => void store.exportHtml(tabId) },
            ])
          }
        >
          <FileDown size={14} />
        </ToolButton>
        <ToolButton
          label={t('coverage.clear')}
          disabled={!hasCoverage}
          onClick={() => store.clear(tabId)}
        >
          <Eraser size={14} />
        </ToolButton>
        <span className="tests-separator" aria-hidden />
        <input
          className="input tests-filter"
          type="search"
          placeholder={t('coverage.filter')}
          aria-label={t('coverage.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Summary coverage={coverage} totals={totals} locale={locale} />
      {hasCoverage && !coverage.diff && (
        <div className="cov-header" role="row">
          <SortHeader
            label={t('coverage.columns.file')}
            sortKey="name"
            sort={sort}
            onSort={sortBy}
          />
          <SortHeader
            label={t('coverage.columns.lines')}
            sortKey="lines"
            sort={sort}
            onSort={sortBy}
          />
          <SortHeader
            label={t('coverage.columns.branches')}
            sortKey="branches"
            sort={sort}
            onSort={sortBy}
          />
          <SortHeader
            label={t('coverage.columns.uncovered')}
            sortKey="uncovered"
            sort={sort}
            onSort={sortBy}
          />
        </div>
      )}
      {coverage.diff && (
        <div className="cov-header diff" role="row">
          <span role="columnheader">{t('coverage.columns.file')}</span>
          <span role="columnheader">{t('coverage.diff.changed')}</span>
          <span role="columnheader">{t('coverage.diff.uncoveredLines')}</span>
        </div>
      )}
      <div className="cov-body">{body}</div>
    </div>
  );
}

function ToolButton({
  label,
  disabled,
  pressed,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-btn small"
      aria-label={label}
      aria-pressed={pressed}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: CoverageSortKey;
  sort: Sort;
  onSort: (key: CoverageSortKey) => void;
}) {
  const active = sort.key === sortKey;
  return (
    <span
      role="columnheader"
      aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : 'none'}
    >
      <button type="button" className="cov-sort" onClick={() => onSort(sortKey)}>
        {label}
        {active && <span aria-hidden>{sort.descending ? ' ▾' : ' ▴'}</span>}
      </button>
    </span>
  );
}

function Summary({
  coverage,
  totals,
  locale,
}: {
  coverage: TabCoverage;
  totals: Totals;
  locale: string;
}) {
  const t = useT();
  const download = coverage.download;
  const progress = download?.progress;
  return (
    <div className="tests-summary" aria-live="polite">
      {coverage.projects.length > 0 && (
        <>
          <span>
            {t('coverage.summary.lines', {
              percent: formatPercent(lineRate(totals), locale),
              covered: totals.coveredLines,
              total: totals.lines,
            })}
          </span>
          <span>
            {t('coverage.summary.branches', {
              percent: formatPercent(branchRate(totals), locale),
              covered: totals.coveredBranches,
              total: totals.branches,
            })}
          </span>
        </>
      )}
      {coverage.diff && (
        <span className="cov-diff-summary">
          {coverage.diff.result.coverable
            ? t('coverage.diff.summary', {
                percent: formatPercent(
                  coverage.diff.result.covered / coverage.diff.result.coverable,
                  locale,
                ),
                covered: coverage.diff.result.covered,
                total: coverage.diff.result.coverable,
                base: coverage.diff.base,
              })
            : t('coverage.diff.nothing', { base: coverage.diff.base })}
        </span>
      )}
      <span className="grow" />
      {download && (
        <span className="test-count running">
          <Loader2 size={13} className="spin" aria-hidden />
          {progress?.total
            ? t('coverage.downloadProgress', {
                tool: download.tool,
                percent: Math.round((progress.received / progress.total) * 100),
              })
            : t('coverage.download', { tool: download.tool })}
        </span>
      )}
    </div>
  );
}

interface RowProps {
  id: string;
  top: number;
  row: CoverageRowView;
  locale: string;
  selected: boolean;
  onSelect: (key: string) => void;
  onToggle: (key: string, open?: boolean) => void;
  onOpen: (row: CoverageRowView, line?: number) => void;
  menu: (row: CoverageRowView) => MenuItem[];
}

/** A rate as a bar and its text (never the colour alone). */
function Rate({ rate, locale }: { rate: number | null; locale: string }) {
  return (
    <span className="cov-rate">
      <span className="cov-bar" aria-hidden>
        <span style={{ width: `${Math.round((rate ?? 0) * 100)}%` }} />
      </span>
      <span className="cov-percent">{formatPercent(rate, locale)}</span>
    </span>
  );
}

// React tip: `memo` + stable callbacks: only the rows whose data changed render again.
const CoverageRow = memo(function CoverageRow({
  id,
  top,
  row,
  locale,
  selected,
  onSelect,
  onToggle,
  onOpen,
  menu,
}: RowProps) {
  const t = useT();
  const className = `cov-row ${row.kind}${selected ? ' selected' : ''}`;
  const name = (
    <span className="cov-name" style={{ paddingLeft: 6 + row.depth * INDENT }}>
      {row.kind === 'project' ? (
        <button
          type="button"
          tabIndex={-1}
          className={`test-chevron${row.expanded ? ' open' : ''}`}
          aria-label={row.expanded ? t('tests.collapseAll') : t('tests.expandAll')}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(row.key);
          }}
        >
          <ChevronRight size={13} aria-hidden />
        </button>
      ) : (
        <FileCode size={13} className="cov-file-icon" aria-hidden />
      )}
      <span className="cov-label">{row.name}</span>
      {row.folder && <span className="cov-folder">{row.folder}</span>}
    </span>
  );
  return (
    <div
      id={id}
      role="row"
      aria-level={row.depth + 1}
      aria-expanded={row.kind === 'project' ? row.expanded : undefined}
      aria-selected={selected}
      className={className}
      style={{ top, height: ROW_HEIGHT }}
      onClick={() => onSelect(row.key)}
      onDoubleClick={() => (row.kind === 'project' ? onToggle(row.key) : onOpen(row))}
      onContextMenu={(e) => {
        onSelect(row.key);
        openMenu(e, menu(row));
      }}
    >
      <span role="gridcell">{name}</span>
      {row.kind === 'diff' ? (
        <>
          <span role="gridcell" className="cov-count">
            {t('coverage.diff.lines', { covered: row.covered, total: row.coverable })}
          </span>
          <span role="gridcell" className="cov-lines">
            {row.uncoveredLines.slice(0, 40).map((line) => (
              <button
                key={line}
                type="button"
                tabIndex={-1}
                className="cov-line-chip"
                aria-label={t('coverage.goToLine', { line })}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(row, line);
                }}
              >
                {line}
              </button>
            ))}
          </span>
        </>
      ) : (
        <>
          <span role="gridcell">
            <Rate rate={lineRate(row.totals)} locale={locale} />
          </span>
          <span role="gridcell" className="cov-percent-cell">
            {formatPercent(branchRate(row.totals), locale)}
          </span>
          <span
            role="gridcell"
            className="cov-count"
            data-tip={row.uncoveredLines.length ? lineRanges(row.uncoveredLines) : undefined}
          >
            {row.totals.lines - row.totals.coveredLines}
          </span>
        </>
      )}
    </div>
  );
});
