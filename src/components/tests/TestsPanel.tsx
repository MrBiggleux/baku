// Tests panel (issue #45): the tests of the active main tab, by project, then namespace or file,
// then class or suite, then test (and the cases of a parameterised test), as Visual Studio's
// Test Explorer. Virtualised (one list of rows, lib/tests/tree.ts), filtered, run all / failed /
// selection, debug, cancel; the selected test shows its message, stack (clickable locations)
// and output. Loaded with `React.lazy` when the panel is first shown.
import { findLocations } from '@bestiaire/log-render';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Bug,
  ChartPie,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Circle,
  CircleCheck,
  CircleMinus,
  CircleX,
  Clock,
  Copy,
  FileCode,
  FlaskConical,
  Loader2,
  Play,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Square,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { describeError, useT } from '../../i18n';
import { openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { toWorkspacePath } from '../../lib/diagnostics';
import { openLocation } from '../../lib/navigation';
import { joinPath } from '../../lib/tasks';
import { coverageBlocker } from '../../lib/coverage/collectors';
import { debugBlocker } from '../../lib/tests/debug';
import { debugUnavailableText, formatDuration } from '../../lib/tests/format';
import {
  expandableKeys,
  parseKey,
  selectionOf,
  totals,
  type ProjectView,
  type TestRow,
  type TestStatus,
  testRows,
} from '../../lib/tests/tree';
import type { Workspace } from '../../lib/types';
import type { Zone } from '../../lib/docking';
import { useLayout } from '../../store/layout';
import { useOutput } from '../../store/output';
import { testChannel, useTabTests, useTests, type TabTests } from '../../store/tests';
import { notify } from '../../store/toasts';
import { useActiveTab } from '../../store/workspace';
import { Empty } from '../ui';
import type { PanelProps } from '../dock/panels';
import '../../styles/output.css';
import '../../styles/tests.css';

const ROW_HEIGHT = 24;
const INDENT = 14;

const FRAMEWORKS: Record<string, string> = {
  xunit: 'xUnit',
  'xunit-v3': 'xUnit v3',
  nunit: 'NUnit',
  mstest: 'MSTest',
  dotnet: '.NET',
  vitest: 'Vitest',
  jest: 'Jest',
  karma: 'Karma',
  playwright: 'Playwright',
};

/** Icon of a status (React tip: a small component, so every row shares the same mapping). */
export function StatusIcon({ status, size = 14 }: { status: TestStatus | null; size?: number }) {
  switch (status) {
    case 'passed':
      return <CircleCheck size={size} className="test-icon passed" aria-hidden />;
    case 'failed':
      return <CircleX size={size} className="test-icon failed" aria-hidden />;
    case 'skipped':
      return <CircleMinus size={size} className="test-icon skipped" aria-hidden />;
    case 'running':
      return <Loader2 size={size} className="test-icon running spin" aria-hidden />;
    case 'queued':
      return <Clock size={size} className="test-icon queued" aria-hidden />;
    default:
      return <Circle size={size} className="test-icon none" aria-hidden />;
  }
}

export function TestsPanel({ zone }: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace)
    return <Empty icon={<FlaskConical size={28} />} title={t('tests.noWorkspace')} />;
  // React tip: `key` gives each main tab its own filter, collapsed groups and scrolling.
  return <TabTestsView key={tab.id} tabId={tab.id} workspace={tab.workspace} zone={zone} />;
}

function TabTestsView({
  tabId,
  workspace,
  zone,
}: {
  tabId: string;
  workspace: Workspace;
  zone: Zone;
}) {
  const t = useT();
  const tests = useTabTests(tabId);
  const [query, setQuery] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const scroller = useRef<HTMLDivElement>(null);
  const store = useTests.getState();

  useEffect(() => {
    void useTests.getState().load(tabId);
  }, [tabId]);

  const rows = useMemo(
    () => testRows(tests.views, tests.states, { collapsed, filter: query, failedOnly }),
    [tests.views, tests.states, collapsed, query, failedOnly],
  );
  const counts = useMemo(() => totals(tests.views, tests.states), [tests.views, tests.states]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const found = tests.selected === null ? -1 : rows.findIndex((r) => r.key === tests.selected);
  const current = found >= 0 ? found : 0;
  const selectedRow = rows[current] ?? null;

  // React tip: stable callbacks, so the memoised rows do not render again for nothing.
  const select = useCallback((key: string) => useTests.getState().select(tabId, key), [tabId]);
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
  const runKey = useCallback(
    (key: string, debug = false, coverage = false) => {
      const selection = selectionOf(useTests.getState().tabs[tabId]?.views ?? [], key);
      if (selection) void useTests.getState().run(tabId, [selection], { debug, coverage });
    },
    [tabId],
  );
  const goTo = useCallback(
    (key: string) => {
      const views = useTests.getState().tabs[tabId]?.views ?? [];
      const selection = selectionOf(views, key);
      const test = selection?.tests?.[0];
      if (selection && test?.file && parseKey(key).kind !== 'group')
        openLocation(tabId, selection.view.prefix + test.file, Math.max(1, test.line), 1);
    },
    [tabId],
  );
  const menu = useCallback(
    (row: TestRow): MenuItem[] => {
      const views = useTests.getState().tabs[tabId]?.views ?? [];
      const view = views.find((v) => v.key === row.projectKey);
      const blocked = view ? debugUnavailableText(debugBlocker(view.project), t) : null;
      const uncovered = view ? coverageBlocker(view.project) : null;
      return [
        { label: t('tests.run'), icon: <Play size={14} />, onClick: () => runKey(row.key) },
        {
          label: t('tests.debug'),
          icon: <Bug size={14} />,
          disabled: !view || !!blocked,
          tip: blocked ?? undefined,
          onClick: () => runKey(row.key, true),
        },
        {
          label: t('coverage.runWith'),
          icon: <ChartPie size={14} />,
          disabled: !view || !!uncovered,
          tip: view ? coverageTip(view.project.name, uncovered, t) : undefined,
          onClick: () => runKey(row.key, false, true),
        },
        '-',
        (row.kind === 'test' || row.kind === 'case') && {
          label: t('tests.goTo'),
          icon: <FileCode size={14} />,
          onClick: () => goTo(row.key),
        },
        {
          label: t('tests.showOutput'),
          icon: <ScrollText size={14} />,
          onClick: () => {
            useOutput.getState().activate(tabId, testChannel(row.projectKey));
            useLayout.getState().show('output');
          },
        },
        row.testId && {
          label: t('tests.copyName'),
          icon: <Copy size={14} />,
          onClick: () => {
            void navigator.clipboard.writeText(row.testId ?? '');
            notify.flash(t('output.copied'));
          },
        },
      ];
    },
    [goTo, runKey, t, tabId],
  );

  // Keyboard, as a tree of an IDE: ↑ ↓ Home End move, → expands, ← collapses or goes to the
  // parent, Enter opens the test, Ctrl+Enter (⌘↩) runs the selection, Shift+F10 its menu.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[current];
    const go = (index: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (!next) return;
      select(next.key);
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
        if (!row?.expandable) return;
        if (row.expanded) go(current + 1);
        else toggle(row.key, true);
        break;
      case 'ArrowLeft':
        if (row?.expandable && row.expanded) toggle(row.key, false);
        else
          for (let i = current - 1; i >= 0; i--)
            if (rows[i].depth < (row?.depth ?? 0)) {
              go(i);
              break;
            }
        break;
      case 'Enter':
        if (!row) return;
        if (e.ctrlKey || e.metaKey) runKey(row.key);
        else if (row.kind === 'test' || row.kind === 'case') goTo(row.key);
        else toggle(row.key);
        break;
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) return;
        if (!row) return;
        openMenuFrom(
          (scroller.current?.querySelector('.test-row.selected') as HTMLElement | null) ??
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

  const running = tests.run;
  const view = selectedRow ? tests.views.find((v) => v.key === selectedRow.projectKey) : undefined;
  const canRunSelection = !!selectedRow && !running;
  const debugBlocked = view ? debugUnavailableText(debugBlocker(view.project), t) : null;
  const canDebugSelection = canRunSelection && !!view && !debugBlocked;
  const coverBlocked = view ? coverageBlocker(view.project) : null;
  const canCoverSelection = canRunSelection && !!view && !coverBlocked;

  let body: ReactNode;
  if (!tests.views.length)
    body =
      tests.loading || !tests.loaded ? (
        <Empty icon={<Loader2 size={24} className="spin" />} title={t('tests.loading')} />
      ) : (
        <Empty icon={<FlaskConical size={28} />} title={t('tests.empty')}>
          <p className="faint">{t('tests.emptyHint')}</p>
        </Empty>
      );
  else if (!rows.length) body = <Empty title={t('tests.noMatch')} />;
  else
    body = (
      <div
        ref={scroller}
        className="tests-scroll"
        tabIndex={0}
        role="tree"
        aria-label={t('dock.panels.tests')}
        aria-activedescendant={`test-${tabId}-${current}`}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <TestRowView
                key={row.key}
                id={`test-${tabId}-${item.index}`}
                top={item.start}
                row={row}
                selected={item.index === current}
                onSelect={select}
                onToggle={toggle}
                onRun={runKey}
                onOpen={goTo}
                menu={menu}
              />
            );
          })}
        </div>
      </div>
    );

  const narrow = zone === 'left' || zone === 'right';
  return (
    <div className={`tests-panel${narrow ? ' narrow' : ''}`}>
      <div className="tests-toolbar">
        <ToolButton
          label={t('tests.runAll')}
          disabled={!!running || !tests.views.length}
          onClick={() => void store.runAll(tabId)}
        >
          <PlayCircle size={15} />
        </ToolButton>
        <ToolButton
          label={t('tests.runFailed')}
          disabled={!!running || !counts.failed}
          onClick={() => void store.runFailed(tabId)}
        >
          <RotateCcw size={14} />
        </ToolButton>
        <ToolButton
          label={t('tests.run')}
          disabled={!canRunSelection}
          onClick={() => selectedRow && runKey(selectedRow.key)}
        >
          <Play size={14} />
        </ToolButton>
        <ToolButton
          label={debugBlocked ?? t('tests.debug')}
          disabled={!canDebugSelection}
          onClick={() => selectedRow && runKey(selectedRow.key, true)}
        >
          <Bug size={14} />
        </ToolButton>
        <ToolButton
          label={(view && coverageTip(view.project.name, coverBlocked, t)) || t('coverage.runWith')}
          disabled={!canCoverSelection}
          onClick={() => selectedRow && runKey(selectedRow.key, false, true)}
        >
          <ChartPie size={14} />
        </ToolButton>
        <ToolButton
          label={t('tests.cancel')}
          disabled={!running}
          onClick={() => store.cancel(tabId)}
        >
          <Square size={13} />
        </ToolButton>
        <span className="tests-separator" aria-hidden />
        <input
          className="input tests-filter"
          type="search"
          placeholder={t('tests.filter')}
          aria-label={t('tests.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          className="error-toggle"
          aria-pressed={failedOnly}
          onClick={() => setFailedOnly((v) => !v)}
        >
          <CircleX size={14} className="test-icon failed" aria-hidden />
          {t('tests.failedOnly')}
        </button>
        <span className="grow" />
        <ToolButton
          label={t('tests.expandAll')}
          disabled={!collapsed.size}
          onClick={() => setCollapsed(new Set())}
        >
          <ChevronsUpDown size={14} />
        </ToolButton>
        <ToolButton
          label={t('tests.collapseAll')}
          disabled={!tests.views.length}
          onClick={() => {
            const keys = expandableKeys(tests.views, tests.states).filter(
              (key) => parseKey(key).kind !== 'project',
            );
            setCollapsed(new Set(keys));
          }}
        >
          <ChevronsDownUp size={14} />
        </ToolButton>
        <ToolButton
          label={t('tests.refresh')}
          disabled={tests.loading}
          onClick={() => void store.load(tabId, true)}
        >
          <RefreshCw size={14} className={tests.loading ? 'spin' : undefined} />
        </ToolButton>
      </div>
      <Summary tests={tests} counts={counts} />
      {tests.error != null && (
        <p className="output-notice error" role="alert">
          {describeError(tests.error, t)}
        </p>
      )}
      <div className="tests-body">
        <div className="tests-tree">{body}</div>
        {tests.views.length > 0 && (
          <Details
            tabId={tabId}
            workspace={workspace}
            row={selectedRow}
            view={view}
            tests={tests}
          />
        )}
      </div>
    </div>
  );
}

/** Why a project has no coverage, as a tooltip. */
function coverageTip(
  name: string,
  why: ReturnType<typeof coverageBlocker>,
  t: ReturnType<typeof useT>,
): string | undefined {
  return why ? t(`coverage.unavailable.${why}`, { name }) : undefined;
}

function ToolButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-btn small"
      aria-label={label}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Summary({ tests, counts }: { tests: TabTests; counts: ReturnType<typeof totals> }) {
  const t = useT();
  const running = tests.run;
  const current = running?.current
    ? tests.views.find((v) => v.key === running.current)?.project.name
    : null;
  return (
    <div className="tests-summary" aria-live="polite">
      <span>{t('tests.summary.tests', { count: counts.total })}</span>
      {counts.passed > 0 && (
        <span className="test-count passed">
          <CircleCheck size={13} aria-hidden />
          {t('tests.summary.passed', { count: counts.passed })}
        </span>
      )}
      {counts.failed > 0 && (
        <span className="test-count failed">
          <CircleX size={13} aria-hidden />
          {t('tests.summary.failed', { count: counts.failed })}
        </span>
      )}
      {counts.skipped > 0 && (
        <span className="test-count skipped">
          <CircleMinus size={13} aria-hidden />
          {t('tests.summary.skipped', { count: counts.skipped })}
        </span>
      )}
      <span className="grow" />
      {running ? (
        <span className="test-count running">
          <Loader2 size={13} className="spin" aria-hidden />
          {current ? t('tests.running', { name: current }) : t('tests.building')}
        </span>
      ) : (
        tests.last && (
          <span className="faint">
            {tests.last.cancelled
              ? t('tests.lastCancelled')
              : t('tests.lastRun', { duration: formatDuration(tests.last.durationMs, t) })}
          </span>
        )
      )}
    </div>
  );
}

interface RowProps {
  id: string;
  top: number;
  row: TestRow;
  selected: boolean;
  onSelect: (key: string) => void;
  onToggle: (key: string, open?: boolean) => void;
  onRun: (key: string, debug?: boolean) => void;
  onOpen: (key: string) => void;
  menu: (row: TestRow) => MenuItem[];
}

// React tip: `memo` + stable callbacks: only the rows whose state changed render again when a
// result arrives, even with thousands of tests.
const TestRowView = memo(function TestRowView({
  id,
  top,
  row,
  selected,
  onSelect,
  onToggle,
  onRun,
  onOpen,
  menu,
}: RowProps) {
  const t = useT();
  const status = row.status === null && row.skip ? 'skipped' : row.status;
  const onContextMenu = (e: MouseEvent) => {
    onSelect(row.key);
    openMenu(e, menu(row));
  };
  const summary =
    row.kind === 'project' || row.kind === 'group'
      ? row.failed
        ? `${row.failed}/${row.total}`
        : String(row.total)
      : null;
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-expanded={row.expandable ? row.expanded : undefined}
      aria-label={`${row.label}, ${t(`tests.status.${status ?? 'none'}`)}`}
      className={`test-row ${row.kind}${selected ? ' selected' : ''}`}
      style={{ top, paddingLeft: 6 + row.depth * INDENT }}
      onClick={() => onSelect(row.key)}
      onDoubleClick={() =>
        row.expandable && row.kind !== 'test' ? onToggle(row.key) : onOpen(row.key)
      }
      onContextMenu={onContextMenu}
    >
      <span
        className={`test-chevron${row.expanded ? ' open' : ''}`}
        aria-hidden
        onClick={(e) => {
          if (!row.expandable) return;
          e.stopPropagation();
          onToggle(row.key);
        }}
      >
        {row.expandable && <ChevronRight size={13} />}
      </span>
      <StatusIcon status={status} />
      <span className="test-label ellipsis">{row.label}</span>
      {row.framework && (
        <span className="tasks-badge">
          {FRAMEWORKS[row.framework]}
          {row.ngTest ? ' · ng test' : ''}
        </span>
      )}
      {summary && <span className={`test-total${row.failed ? ' failed' : ''}`}>{summary}</span>}
      <span className="grow" />
      {row.durationMs !== undefined && status !== 'running' && status !== 'queued' && (
        <span className="test-duration">{formatDuration(row.durationMs, t)}</span>
      )}
      <button
        type="button"
        tabIndex={-1}
        className="icon-btn test-run"
        aria-label={t('tests.run')}
        data-tip={t('tests.run')}
        onClick={(e) => {
          e.stopPropagation();
          onRun(row.key);
        }}
      >
        <Play size={12} />
      </button>
    </div>
  );
});

/** Details of the selected row: the result of a test (or case), or the counts of a group. */
function Details({
  tabId,
  workspace,
  row,
  view,
  tests,
}: {
  tabId: string;
  workspace: Workspace;
  row: TestRow | null;
  view: ProjectView | undefined;
  tests: TabTests;
}) {
  const t = useT();
  if (!row || !view || !row.testId)
    return (
      <aside className="test-details empty" aria-label={t('tests.details.none')}>
        {row && row.kind !== 'test' ? (
          <div className="test-details-head">
            <StatusIcon status={row.status} size={16} />
            <strong className="ellipsis">{row.label}</strong>
            <span className="faint">
              {t('tests.summary.tests', { count: row.total })}
              {row.failed > 0 && ` · ${t('tests.summary.failed', { count: row.failed })}`}
            </span>
          </div>
        ) : (
          <p className="faint">{t('tests.details.none')}</p>
        )}
      </aside>
    );
  const test = view.project.tests.find((x) => x.id === row.testId);
  const state = tests.states[view.key]?.[row.testId];
  const results = state?.results ?? [];
  const result =
    row.caseIndex !== undefined
      ? results[row.caseIndex]
      : (results.find((r) => r.outcome === 'failed') ?? results[0]);
  const status = result?.outcome ?? state?.status ?? (test?.skip ? 'skipped' : null);
  const cwd = joinPath(view.root, view.project.dir);
  const open = () =>
    test?.file && openLocation(tabId, view.prefix + test.file, Math.max(1, test.line), 1);
  return (
    <aside className="test-details" aria-label={row.label}>
      <div className="test-details-head">
        <StatusIcon status={status} size={16} />
        <strong className="ellipsis" data-tip={row.testId}>
          {result?.name ?? row.label}
        </strong>
        <span className={`test-status ${status ?? 'none'}`}>
          {t(`tests.status.${status ?? 'none'}`)}
        </span>
        {result && <span className="faint">{formatDuration(result.durationMs, t)}</span>}
      </div>
      <dl className="test-facts">
        <dt>{t('tests.details.project')}</dt>
        <dd>{view.project.name}</dd>
        {test?.file && (
          <>
            <dt>{t('tests.details.location')}</dt>
            <dd>
              <button type="button" className="test-link" onClick={open}>
                {`${view.prefix}${test.file}:${test.line}`}
              </button>
            </dd>
          </>
        )}
      </dl>
      {!state && <p className="faint">{t('tests.details.noResult')}</p>}
      {results.length > 1 && row.caseIndex === undefined && (
        <section>
          <h4>{t('tests.details.cases')}</h4>
          <ul className="test-cases">
            {results.map((r, i) => (
              <li key={i}>
                <StatusIcon status={r.outcome} size={13} />
                <span className="ellipsis">{r.name}</span>
                <span className="faint">{formatDuration(r.durationMs, t)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {result?.message && (
        <section>
          <h4>{t('tests.details.message')}</h4>
          <pre className={`test-message ${result.outcome}`}>{result.message}</pre>
        </section>
      )}
      {result?.stack && (
        <section>
          <h4>{t('tests.details.stack')}</h4>
          <StackText tabId={tabId} workspace={workspace} cwd={cwd} text={result.stack} />
        </section>
      )}
      {result?.output && (
        <section>
          <h4>{t('tests.details.output')}</h4>
          <pre className="test-output">{result.output}</pre>
        </section>
      )}
    </aside>
  );
}

/** A stack trace whose locations (`File.cs:line 15`, `a.spec.ts:10:21`) open the editor. */
function StackText({
  tabId,
  workspace,
  cwd,
  text,
}: {
  tabId: string;
  workspace: Workspace;
  cwd: string;
  text: string;
}) {
  const pieces = useMemo(() => {
    const out: ReactNode[] = [];
    let last = 0;
    findLocations(text).forEach((found, index) => {
      const location = toWorkspacePath(workspace.root, cwd, found.path, workspace.attached);
      if (!location) return;
      out.push(text.slice(last, found.start));
      out.push(
        <button
          key={index}
          type="button"
          className="test-link test-location"
          onClick={() => openLocation(tabId, location, found.line, found.column ?? 1)}
        >
          {text.slice(found.start, found.end)}
        </button>,
      );
      last = found.end;
    });
    out.push(text.slice(last));
    return out;
  }, [tabId, workspace, cwd, text]);
  return <pre className="test-stack">{pieces}</pre>;
}
