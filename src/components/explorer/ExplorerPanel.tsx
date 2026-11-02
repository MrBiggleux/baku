// Explorer panel: Solution and Files views of the workspace of the active main tab, with
// file-type icons (Material Icon Theme). Virtualised: a 100-project solution or a large
// folder stays fluid; directories are listed on demand when expanded. Projects come from the
// fast Rust stage at once; their Dependencies node and target frameworks are filled in by the
// MSBuild evaluation of the .NET workspace host afterwards (store/dotnet.ts, ADR 0008).
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownAZ,
  Brush,
  ChevronRight,
  ChevronsDownUp,
  CircleX,
  Eye,
  EyeOff,
  FolderOpen,
  Hammer,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
  TriangleAlert,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { useT, type Translate } from '../../i18n';
import { openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { countsByProject } from '../../lib/diagnostics';
import {
  explorerRows,
  isEvaluable,
  neededDirs,
  type DependencyInfo,
  type ExplorerRow,
  type ExplorerView,
} from '../../lib/explorerTree';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import type { BuildAction, ProjectKind } from '../../lib/types';
import { useBuild } from '../../store/build';
import { useEditors } from '../../store/editors';
import { useDotnet } from '../../store/dotnet';
import { useExplorer } from '../../store/explorer';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useActiveTab } from '../../store/workspace';
import { openWorkspaceWithDialog } from '../shell/openWorkspace';
import { Segmented } from '../ui';
import '../../styles/output.css';

/**
 * Opens the file of a row in the editor (issue #17): a preview tab on a single click, a pinned
 * tab with the focus on a double click or Enter.
 */
function openRow(tabId: string, row: ExplorerRow, pin: boolean) {
  if (row.kind === 'file' && row.path)
    useEditors.getState().open(tabId, row.path, { pin, focus: pin });
}

const BUILD_ICONS: Record<BuildAction, typeof Hammer> = {
  build: Hammer,
  rebuild: RotateCw,
  clean: Brush,
};

/**
 * Context menu of a row (issue #23): build, rebuild or clean the solution or a .NET project;
 * nothing for the other rows yet.
 */
function rowMenu(tabId: string, row: ExplorerRow, t: Translate): MenuItem[] {
  const project = row.kind === 'project' && row.projectKind && isEvaluable(row.projectKind);
  if (row.kind !== 'solution' && !project) return [];
  const scope = row.kind === 'solution' ? 'solution' : 'project';
  return (['build', 'rebuild', 'clean'] as const).map((action) => {
    const Icon = BUILD_ICONS[action];
    return {
      label: t(`build.${scope}.${action}`),
      icon: <Icon size={14} />,
      shortcut: action === 'build' && scope === 'solution' ? 'build' : undefined,
      onClick: () =>
        void useBuild.getState().build(tabId, action, scope === 'project' ? row.path : undefined),
    };
  });
}

const PROJECT_ICONS: Record<ProjectKind, string> = {
  // Project tiles (scripts/file-icons/), distinct from the source files of the language.
  'c-sharp': 'project-csharp',
  'f-sharp': 'project-fsharp',
  'visual-basic': 'project-vb',
  other: 'project-generic',
};

/** Icon of a row (name of a Material Icon Theme icon). */
function rowIcon(row: ExplorerRow): string {
  switch (row.kind) {
    case 'solution':
      return fileIconName(row.path ?? 'a.sln', false);
    case 'solution-folder':
      return fileIconName('', true, row.expanded);
    case 'project':
      return (
        (row.projectKind && PROJECT_ICONS[row.projectKind]) || fileIconName(row.path ?? '', false)
      );
    case 'folder':
      return fileIconName(row.label, true, row.expanded);
    case 'dependencies':
      return row.expanded ? 'folder-lib-open' : 'folder-lib';
    case 'dep-group':
      return row.group === 'packages' ? 'nuget' : row.group === 'projects' ? 'visualstudio' : 'dll';
    case 'dep-framework':
      return 'dll';
    case 'dep-package':
      return 'nuget';
    case 'dep-project':
      return fileIconName(row.path ?? '', false);
    default:
      return fileIconName(row.label, false);
  }
}

export function ExplorerPanel() {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace;
  if (!workspace)
    return (
      <div className="explorer-empty">
        <p className="faint">{t('explorer.empty')}</p>
        <button
          type="button"
          className="btn small"
          onClick={() => void openWorkspaceWithDialog('solution')}
        >
          <FolderOpen size={14} />
          {t('shell.start.openSolution')}
        </button>
      </div>
    );
  // React tip: `key` gives each tab its own tree component (scroll position, focus).
  return <ExplorerTree key={tab.id} tabId={tab.id} />;
}

function ExplorerTree({ tabId }: { tabId: string }) {
  const t = useT();
  const tab = useActiveTab();
  const workspace = tab.workspace!;
  const isFolder = workspace.kind === 'folder';
  // React tip: a narrow selector on this tab's state only; other tabs never re-render this tree.
  const state = useExplorer((s) => s.tabs[tabId]) ?? useExplorer.getState().of(tabId);
  const view: ExplorerView = isFolder ? 'files' : state.view;
  const light = useThemeKind() === 'light';
  const rowHeight = ROW_HEIGHTS[useSettings((s) => s.density)];
  const solutionSort = useSettings((s) => s.solutionSort);

  // Second stage: MSBuild evaluations of this tab's projects (narrow selector, as above).
  const dotnet = useDotnet((s) => s.tabs[tabId]);
  useEffect(() => {
    useDotnet.getState().evaluate(tabId, workspace);
  }, [tabId, workspace]);
  const evaluated = dotnet?.projects;
  const pending = dotnet?.running !== false ? 'loading' : 'unavailable';
  const deps = useMemo<DependencyInfo | undefined>(
    () =>
      isFolder
        ? undefined
        : {
            projects: evaluated ?? {},
            pending,
            labels: {
              dependencies: t('explorer.dependencies.dependencies'),
              frameworks: t('explorer.dependencies.frameworks'),
              packages: t('explorer.dependencies.packages'),
              projects: t('explorer.dependencies.projects'),
              unavailable: t('explorer.dependencies.unavailable'),
            },
          },
    [isFolder, evaluated, pending, t],
  );

  const rows = useMemo(
    () => explorerRows(workspace, view, state.dirs, state.expanded, deps, solutionSort),
    [workspace, view, state.dirs, state.expanded, deps, solutionSort],
  );

  // Errors and warnings of the last build on the projects (narrow selector: this tab's list).
  const diagnostics = useBuild((st) => st.tabs[tabId]?.diagnostics);
  const counts = useMemo(() => countsByProject(diagnostics ?? []), [diagnostics]);

  // Listings needed by the visible rows (expanded projects and folders), loaded on demand.
  useEffect(() => {
    useExplorer.getState().load(tabId, workspace.root, neededDirs(rows, view, isFolder));
  }, [tabId, workspace.root, rows, view, isFolder]);

  const scroller = useRef<HTMLDivElement>(null);
  // The React Compiler skips components using TanStack Virtual (mutable API); Baku does not use
  // the compiler, rows are memoised by hand.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const selectedIndex = rows.findIndex((r) => r.key === state.selected);
  const s = useExplorer.getState();
  const activate = (row: ExplorerRow) => {
    s.select(tabId, row.key);
    if (row.expandable) s.toggle(tabId, row.key);
  };

  // Keyboard, as in tree views of IDEs: ↑ ↓ move, → expands or goes to the first child,
  // ← collapses or goes to the parent, Home / End, Enter toggles.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = selectedIndex < 0 ? 0 : selectedIndex;
    const row = rows[index];
    const go = (i: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (!target) return;
      s.select(tabId, target.key);
      virtualizer.scrollToIndex(rows.indexOf(target));
    };
    switch (e.key) {
      case 'ArrowDown':
        go(selectedIndex < 0 ? 0 : index + 1);
        break;
      case 'ArrowUp':
        go(index - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'ArrowRight':
        if (row?.expandable && !row.expanded) s.toggle(tabId, row.key, true);
        else if (row?.expanded) go(index + 1);
        break;
      case 'ArrowLeft':
        if (row?.expanded) s.toggle(tabId, row.key, false);
        else if (row) {
          for (let i = index - 1; i >= 0; i--)
            if (rows[i].depth < row.depth) {
              go(i);
              break;
            }
        }
        break;
      case 'Enter':
        if (row) {
          activate(row);
          openRow(tabId, row, true);
        }
        break;
      case 'ContextMenu':
      case 'F10': {
        if (e.key === 'F10' && !e.shiftKey) return;
        const element = document.getElementById(`ex-${tabId}-${index}`);
        const items = row ? rowMenu(tabId, row, t) : [];
        if (element && items.length) openMenuFrom(element, items);
        break;
      }
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div className="explorer">
      <div className="explorer-toolbar">
        {!isFolder && (
          <Segmented<ExplorerView>
            value={view}
            onChange={(v) => s.setView(tabId, v)}
            options={[
              { value: 'solution', label: t('explorer.solution') },
              { value: 'files', label: t('explorer.files') },
            ]}
          />
        )}
        <span className="grow" />
        {view === 'solution' && (
          <button
            type="button"
            className={`icon-btn small${solutionSort === 'name' ? ' active' : ''}`}
            aria-pressed={solutionSort === 'name'}
            aria-label={t('explorer.sortByName')}
            data-tip={t(
              solutionSort === 'name' ? 'explorer.sortedByName' : 'explorer.sortedAsFile',
            )}
            onClick={() =>
              useSettings
                .getState()
                .set({ solutionSort: solutionSort === 'name' ? 'file' : 'name' })
            }
          >
            <ArrowDownAZ size={14} />
          </button>
        )}
        <button
          type="button"
          className={`icon-btn small${state.showIgnored ? ' active' : ''}`}
          aria-pressed={state.showIgnored}
          aria-label={t(state.showIgnored ? 'explorer.hideIgnored' : 'explorer.showIgnored')}
          data-tip={t(state.showIgnored ? 'explorer.hideIgnored' : 'explorer.showIgnored')}
          onClick={() => s.setShowIgnored(tabId, !state.showIgnored)}
        >
          {state.showIgnored ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('explorer.collapseAll')}
          data-tip={t('explorer.collapseAll')}
          onClick={() =>
            useExplorer.setState((st) => ({
              tabs: { ...st.tabs, [tabId]: { ...st.of(tabId), expanded: new Set(['sln:']) } },
            }))
          }
        >
          <ChevronsDownUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('explorer.refresh')}
          data-tip={t('explorer.refresh')}
          onClick={() => {
            s.refresh(tabId);
            useDotnet.getState().evaluate(tabId, workspace, true);
          }}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div
        ref={scroller}
        className="explorer-tree"
        role="tree"
        aria-label={t('dock.panels.explorer')}
        tabIndex={0}
        aria-activedescendant={state.selected ? `ex-${tabId}-${selectedIndex}` : undefined}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            const count = row.kind === 'project' && row.path ? counts.get(row.path) : undefined;
            return (
              <TreeRow
                key={row.key}
                id={`ex-${tabId}-${item.index}`}
                row={row}
                top={item.start}
                height={rowHeight}
                selected={row.key === state.selected}
                icon={fileIconUrl(rowIcon(row), light)}
                tabId={tabId}
                errors={count?.errors ?? 0}
                warnings={count?.warnings ?? 0}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface TreeRowProps {
  id: string;
  row: ExplorerRow;
  top: number;
  height: number;
  selected: boolean;
  icon: string;
  tabId: string;
  /** Errors and warnings of the last build (project rows). */
  errors: number;
  warnings: number;
}

// React tip: `memo` with primitive props and a row object that keeps its identity while the
// tree does not change: scrolling re-renders only the rows that enter the view.
const TreeRow = memo(function TreeRow({
  id,
  row,
  top,
  height,
  selected,
  icon,
  tabId,
  errors,
  warnings,
}: TreeRowProps) {
  const t = useT();
  const onClick = () => {
    const s = useExplorer.getState();
    s.select(tabId, row.key);
    if (row.expandable) s.toggle(tabId, row.key);
    openRow(tabId, row, false);
  };
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.expandable ? row.expanded : undefined}
      aria-selected={selected}
      // The name is the label alone; the detail (framework, version, count) is its description.
      aria-label={row.label || undefined}
      aria-description={row.detail}
      className={`tree-row${selected ? ' selected' : ''}${row.ignored ? ' ignored' : ''}`}
      style={{ transform: `translateY(${top}px)`, height, paddingLeft: 6 + row.depth * 14 }}
      title={row.kind === 'dep-note' ? row.label : row.path}
      onClick={onClick}
      onDoubleClick={() => openRow(tabId, row, true)}
      onContextMenu={(e) => {
        const items = rowMenu(tabId, row, t);
        if (!items.length) return;
        useExplorer.getState().select(tabId, row.key);
        openMenu(e, items);
      }}
    >
      <span className={`tree-twisty${row.expanded ? ' open' : ''}`} aria-hidden>
        {row.expandable && <ChevronRight size={13} />}
      </span>
      {row.kind === 'loading' ? (
        <Loader2 size={14} className="spin tree-loading" />
      ) : row.kind === 'dep-note' ? (
        <Info size={14} className="tree-loading" />
      ) : (
        <img className="tree-icon" src={icon} alt="" width={16} height={16} draggable={false} />
      )}
      <span
        className={`tree-label ellipsis${row.kind === 'project' || row.kind === 'solution' ? ' strong' : ''}`}
      >
        {row.label}
      </span>
      {row.detail && <span className="tree-detail">{row.detail}</span>}
      {(errors > 0 || warnings > 0) && (
        <span className="tree-badges" data-tip={t('build.errors.badge', { errors, warnings })}>
          {errors > 0 && (
            <span className="tree-badge error">
              <CircleX size={11} aria-hidden />
              {errors}
            </span>
          )}
          {warnings > 0 && (
            <span className="tree-badge warn">
              <TriangleAlert size={11} aria-hidden />
              {warnings}
            </span>
          )}
        </span>
      )}
    </div>
  );
});
