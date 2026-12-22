// Explorer panel: Solution and Files views of the workspace of the active main tab, with
// file-type icons (Material Icon Theme). Virtualised: a 100-project solution or a large
// folder stays fluid; directories are listed on demand when expanded. Projects come from the
// fast Rust stage at once; their Dependencies node and target frameworks are filled in by the
// MSBuild evaluation of the .NET workspace host afterwards (store/dotnet.ts, ADR 0008).
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownAZ,
  ChevronRight,
  ChevronsDownUp,
  CircleX,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  ListTree,
  Loader2,
  RefreshCw,
  TriangleAlert,
  FileCode2,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { isMenuKey, openMenu, openMenuFrom } from '../../lib/contextMenu';
import { countsByProject } from '../../lib/diagnostics';
import {
  explorerRows,
  neededDirs,
  type DependencyInfo,
  type ExplorerRow,
  type ExplorerView,
} from '../../lib/explorerTree';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { deleteEntry, moveEntry, paste, putInClipboard } from '../../lib/fileActions';
import { isInside, parentOf } from '../../lib/fileOps';
import { nestingChain } from '../../lib/nesting';
import { sameRoot } from '../../lib/locations';
import { moveItem } from '../../lib/solutionActions';
import { canMove, hasSolutionFile } from '../../lib/solutionEdit';
import { matches } from '../../lib/shortcuts';
import type { ProjectKind } from '../../lib/types';
import { useBuild } from '../../store/build';
import { beginDrag, useDropSurface, useDropTarget } from '../../store/drag';
import { useEditors } from '../../store/editors';
import { useDotnet } from '../../store/dotnet';
import { useExplorer } from '../../store/explorer';
import { nestFolder, useNesting } from '../../store/nesting';
import { useFileClipboard } from '../../store/fileClipboard';
import { isUnloaded, useProjectLoad, useUnloaded } from '../../store/projectLoad';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { recordNavigation } from '../../store/navigationHistory';
import { useActiveTab } from '../../store/workspace';
import { openWorkspaceWithDialog } from '../shell/openWorkspace';
import { Segmented } from '../ui';
import { RenameInput } from './RenameInput';
import { collapseAll, emptyMenu, refreshExplorer } from './emptyMenu';
import { canRenameSolution, isEditable, openRowProperties, rowMenu, targetDir } from './rowMenu';
import { PackageBadge } from '../nuget/PackageBadge';
import { GitBadge } from '../git/GitBadge';
import { rowGitState } from '../../lib/git/decorations';
import type { FileState } from '../../lib/git/types';
import { useGit } from '../../store/git';
import '../../styles/output.css';

/**
 * Opens the file of a row in the editor (issue #17): a preview tab on a single click, a pinned
 * tab with the focus on a double click or Enter.
 */
function openRow(tabId: string, row: ExplorerRow, pin: boolean) {
  if (row.kind === 'file' && row.path) {
    // Back (Alt+←) returns to the place left (issue #41).
    if (useEditors.getState().of(tabId).active !== row.path) recordNavigation(tabId);
    useEditors.getState().open(tabId, row.path, { pin, focus: pin });
  }
}

const PROJECT_ICONS: Record<ProjectKind, string> = {
  // Project tiles (scripts/file-icons/), distinct from the source files of the language.
  'c-sharp': 'project-csharp',
  'f-sharp': 'project-fsharp',
  'visual-basic': 'project-vb',
  // A web site is a folder served by IIS (WCF `.svc`, ASP.NET pages).
  'web-site': 'folder-server',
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
    case 'root':
      return fileIconName('', true, row.expanded);
    // Attached folder (issue #38): the "shared" folder, unlike any folder of the solution.
    case 'attached':
      return row.expanded ? 'folder-shared-open' : 'folder-shared';
    case 'folder':
      return fileIconName(row.label, true, row.expanded);
    case 'dependencies':
      return row.expanded ? 'folder-lib-open' : 'folder-lib';
    case 'dep-group':
      return row.group === 'packages' ? 'nuget' : row.group === 'projects' ? 'visualstudio' : 'dll';
    case 'dep-framework':
    case 'dep-assembly':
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
        {/* A folder (an Angular or React application, any files) or a .NET solution. */}
        <button
          type="button"
          className="btn small"
          onClick={() => void openWorkspaceWithDialog('folder')}
        >
          <FolderOpen size={14} />
          {t('shell.start.openFolder')}
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => void openWorkspaceWithDialog('solution')}
        >
          <FileCode2 size={14} />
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
              assemblies: t('explorer.dependencies.assemblies'),
              unavailable: t('explorer.dependencies.unavailable'),
            },
          },
    [isFolder, evaluated, pending, t],
  );

  // File nesting (issue #61): sources read once per workspace; the nesting of each listed folder
  // is computed once and cached by `nest` (the same function while its sources do not change).
  const fileNesting = useSettings((s) => s.fileNesting);
  const nestingTab = useNesting((s) => s.tabs[tabId]);
  useEffect(() => {
    if (fileNesting) useNesting.getState().load(tabId, workspace);
  }, [tabId, workspace, fileNesting]);
  const nest = useMemo(
    () => nestFolder(fileNesting, nestingTab, evaluated),
    [fileNesting, nestingTab, evaluated],
  );

  const rows = useMemo(
    () => explorerRows(workspace, view, state.dirs, state.expanded, deps, solutionSort, nest),
    [workspace, view, state.dirs, state.expanded, deps, solutionSort, nest],
  );

  // A selected file hidden under its nesting parent (reveal, search, a new file): the parents are
  // expanded once for that selection, so that collapsing them later is not undone.
  const selectedPath = state.selected?.startsWith('f:') ? state.selected.slice(2) : null;
  const selectedListing = selectedPath ? state.dirs[parentOf(selectedPath)] : undefined;
  const revealedNesting = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedPath || !nest || !Array.isArray(selectedListing)) return;
    if (revealedNesting.current === selectedPath) return;
    revealedNesting.current = selectedPath;
    const chain = nestingChain(nest(parentOf(selectedPath), selectedListing), selectedPath);
    for (const parent of chain) useExplorer.getState().toggle(tabId, `f:${parent}`, true);
  }, [tabId, selectedPath, selectedListing, nest]);

  // Errors and warnings of the last build on the projects (narrow selector: this tab's list).
  const diagnostics = useBuild((st) => st.tabs[tabId]?.diagnostics);
  const counts = useMemo(() => countsByProject(diagnostics ?? []), [diagnostics]);
  // Git state of the rows (issue #75): decorations rebuilt once per batch of changes.
  const gitDeco = useGit((st) => st.tabs[tabId]?.deco ?? null);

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
    // A file with nested files opens; its twisty or → / ← expand it (issue #61).
    if (row.expandable && row.kind !== 'file') s.toggle(tabId, row.key);
  };

  const filesView = view === 'files';
  const tree = `explorer-tree-${tabId}`;

  /** Context menu with the keyboard: the selected row, else the empty area's (issue #66). */
  const menuFromKeyboard = (current: ExplorerRow | undefined) => {
    const element = current
      ? document.getElementById(`ex-${tabId}-${selectedIndex}`)
      : document.getElementById(tree);
    const items = current ? rowMenu(tabId, current, t) : emptyMenu(tabId, view, t);
    const treeElement = document.getElementById(tree);
    if (element && items.length) openMenuFrom(element, items, treeElement ?? element);
  };

  /** File operation shortcuts of the selected row (F2, Delete, cut / copy / paste). */
  const fileShortcut = (e: KeyboardEvent, current: ExplorerRow | undefined): boolean => {
    // F2 on an attached folder renames its label; on the solution, its file.
    if (
      (current?.kind === 'attached' ||
        (current?.kind === 'solution' && canRenameSolution(tabId))) &&
      matches(e, 'renameFile')
    ) {
      s.setRenaming(tabId, current.key);
      return true;
    }
    // Before the keys of the tree: Alt+Enter would open the file.
    if (matches(e, 'itemProperties')) return !!current && openRowProperties(tabId, current);
    if (current && isEditable(current) && current.path) {
      if (matches(e, 'renameFile')) s.setRenaming(tabId, current.key);
      else if (matches(e, 'deleteFile'))
        void deleteEntry(tabId, current.path, current.kind === 'folder');
      else if (matches(e, 'cutFile')) putInClipboard(tabId, current.path, true);
      else if (matches(e, 'copyFile')) putInClipboard(tabId, current.path, false);
      else if (!matches(e, 'pasteFile')) return false;
    }
    if (matches(e, 'pasteFile')) {
      const dir = current ? targetDir(current) : filesView ? '' : null;
      if (dir === null) return false;
      void paste(tabId, dir);
    } else if (!current || !isEditable(current)) return false;
    return true;
  };

  // Keyboard, as in tree views of IDEs: ↑ ↓ move, → expands or goes to the first child,
  // ← collapses or goes to the parent, Home / End, Enter toggles; Menu key or Shift+F10 open
  // the context menu, F2 renames, Delete moves to the trash, cut / copy / paste.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = selectedIndex < 0 ? 0 : selectedIndex;
    const row = rows[index];
    const current = selectedIndex < 0 ? undefined : row;
    if (isMenuKey(e)) {
      e.preventDefault();
      menuFromKeyboard(current);
      return;
    }
    if (fileShortcut(e, current)) {
      e.preventDefault();
      return;
    }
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
      // No selection: Shift+F10 then opens the menu of the empty area (issue #66).
      case 'Escape':
        if (!current) return;
        s.select(tabId, null);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  // Drag to move (pointer events, store/drag.ts). Files view: onto a folder, onto a file (its
  // folder) or onto the empty area (the root). Solution view (issue #34): a project or a
  // solution folder onto a solution folder or the solution (its root); the target is then
  // `sf:<folder path>`.
  const surface = `explorer:${tabId}`;
  const solutionEditable = !filesView && hasSolutionFile(workspace);
  useDropSurface<string>(surface, {
    accepts: (data) =>
      (data.kind === 'files' && data.tabId === tabId && filesView) ||
      (data.kind === 'solution' && data.tabId === tabId && solutionEditable),
    over: (x, y, data) => {
      if (data.kind === 'solution') {
        const element = document
          .elementFromPoint(x, y)
          ?.closest<HTMLElement>('[data-solution-folder]');
        const folder = element?.dataset.solutionFolder ?? '';
        return canMove(workspace.solution.nodes, data.item, folder) ? `sf:${folder}` : null;
      }
      if (data.kind !== 'files') return null;
      const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-row-path]');
      const dir = !element
        ? ''
        : element.dataset.rowDir
          ? element.dataset.rowPath!
          : parentOf(element.dataset.rowPath!);
      // Nowhere to go: its own folder, inside itself, or another root (attached folder).
      const useless = data.paths.every(
        (p) => parentOf(p) === dir || isInside(dir, p) || !sameRoot(p, dir),
      );
      return useless ? null : dir;
    },
    drop: (data, target) => {
      if (data.kind === 'solution') {
        void moveItem(tabId, data.item, target.slice('sf:'.length));
        return;
      }
      if (data.kind !== 'files') return;
      const [path] = data.paths;
      const isDir = rows.some((r) => r.path === path && r.kind === 'folder');
      void moveEntry(tabId, path, target, isDir);
    },
  });
  const dropTarget = useDropTarget<string>(surface);
  const dropFolder = dropTarget?.startsWith('sf:') ? dropTarget.slice(3) : null;
  const dropDir = dropFolder === null ? dropTarget : null;

  // Projects unloaded in the explorer (issue #73): greyed, "(unloaded)".
  const unloaded = useUnloaded(workspace.root);
  useEffect(() => {
    void useProjectLoad.getState().load(workspace.root);
  }, [workspace.root]);

  // Clipboard of the explorer: cut entries of this workspace are shown dimmed.
  const clipboard = useFileClipboard((st) => st.entry);
  const cutPaths = useMemo(
    () =>
      clipboard?.cut && clipboard.root === workspace.root ? new Set(clipboard.paths) : undefined,
    [clipboard, workspace.root],
  );

  /** Right click on the empty area (issue #66): the menu of the view, no row selected. */
  const onTreeContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('[role="treeitem"]')) return;
    const items = emptyMenu(tabId, view, t);
    if (!items.length) return;
    s.select(tabId, null);
    openMenu(e, items);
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
          className={`icon-btn small${fileNesting ? ' active' : ''}`}
          aria-pressed={fileNesting}
          aria-label={t('explorer.nesting.label')}
          data-tip={t(fileNesting ? 'explorer.nesting.on' : 'explorer.nesting.off')}
          onClick={() => useSettings.getState().set({ fileNesting: !fileNesting })}
        >
          <ListTree size={14} />
        </button>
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
          onClick={() => collapseAll(tabId)}
        >
          <ChevronsDownUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('explorer.refresh')}
          data-tip={t('explorer.refresh')}
          onClick={() => refreshExplorer(tabId, workspace)}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div
        ref={scroller}
        id={tree}
        className={`explorer-tree${dropDir === '' ? ' drop-root' : ''}`}
        role="tree"
        data-drop-surface={surface}
        data-autoscroll
        aria-label={t('dock.panels.explorer')}
        tabIndex={0}
        aria-activedescendant={state.selected ? `ex-${tabId}-${selectedIndex}` : undefined}
        onKeyDown={onKeyDown}
        onContextMenu={onTreeContextMenu}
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
                git={gitDeco ? rowGitState(gitDeco, row) : undefined}
                renaming={row.key === state.renaming}
                cut={!!row.path && !!cutPaths?.has(row.path)}
                unloaded={row.kind === 'project' && !!row.path && isUnloaded(unloaded, row.path)}
                dropTarget={
                  (dropDir !== null &&
                    (row.kind === 'folder' || row.kind === 'attached' || row.kind === 'root') &&
                    row.path === dropDir) ||
                  (dropFolder !== null &&
                    ((row.kind === 'solution-folder' && row.solutionFolder === dropFolder) ||
                      (row.kind === 'solution' && dropFolder === '')))
                }
                drag={
                  filesView && isEditable(row)
                    ? 'files'
                    : solutionEditable && (row.kind === 'project' || row.kind === 'solution-folder')
                      ? 'solution'
                      : null
                }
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
  /** Git state of the file or folder (issue #75). */
  git?: FileState;
  /** Renamed in place (an input instead of the label). */
  renaming: boolean;
  /** Cut to the clipboard of the explorer (dimmed until pasted). */
  cut: boolean;
  /** A project unloaded in the explorer (issue #73). */
  unloaded: boolean;
  /** Folder under the pointer while an entry is dragged. */
  dropTarget: boolean;
  /** Can be dragged: to another folder (Files view), to another solution folder (Solution view). */
  drag: 'files' | 'solution' | null;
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
  git,
  renaming,
  cut,
  unloaded,
  dropTarget,
  drag,
}: TreeRowProps) {
  const t = useT();
  const attachedTip =
    row.kind === 'attached' ? t('explorer.attached.tip', { path: row.absolute ?? '' }) : undefined;
  const onClick = () => {
    const s = useExplorer.getState();
    s.select(tabId, row.key);
    if (row.expandable && row.kind !== 'file') s.toggle(tabId, row.key);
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
      aria-description={unloaded ? t('explorer.projectLoad.unloaded') : (attachedTip ?? row.detail)}
      className={`tree-row${selected ? ' selected' : ''}${row.ignored || cut || unloaded ? ' ignored' : ''}${dropTarget ? ' drop-target' : ''}${renaming ? ' renaming' : ''}${git ? ` git-${git}` : ''}`}
      // Read by the drop surface of the tree (folder under the pointer).
      data-row-path={row.path}
      data-row-dir={
        row.kind === 'folder' || row.kind === 'attached' || row.kind === 'root' || undefined
      }
      // Read by the drop surface in the Solution view (solution folder under the pointer).
      data-solution-folder={
        row.kind === 'solution-folder'
          ? row.solutionFolder
          : row.kind === 'solution'
            ? ''
            : undefined
      }
      style={{ transform: `translateY(${top}px)`, height, paddingLeft: 6 + row.depth * 14 }}
      title={
        row.kind === 'dep-note'
          ? row.label
          : row.kind === 'attached'
            ? undefined
            : (row.absolute ?? row.path)
      }
      // An attached folder says what it is, and where it is on the disk.
      data-tip={attachedTip}
      onClick={onClick}
      onDoubleClick={() => openRow(tabId, row, true)}
      onContextMenu={(e) => {
        const items = rowMenu(tabId, row, t);
        if (!items.length) return;
        useExplorer.getState().select(tabId, row.key);
        openMenu(e, items);
      }}
      onPointerDown={
        drag && !renaming
          ? (e) =>
              beginDrag(
                e,
                drag === 'files'
                  ? { kind: 'files', tabId, paths: [row.path!] }
                  : {
                      kind: 'solution',
                      tabId,
                      item:
                        row.kind === 'project'
                          ? { type: 'project', path: row.path! }
                          : { type: 'folder', path: row.solutionFolder! },
                    },
                () => ({
                  label: row.label,
                  icon: <img src={icon} alt="" width={16} height={16} />,
                }),
              )
          : undefined
      }
    >
      <span
        className={`tree-twisty${row.expanded ? ' open' : ''}`}
        aria-hidden
        // A file with nested files (issue #61): its twisty expands it, a click elsewhere opens it.
        onClick={
          row.kind === 'file' && row.expandable
            ? (e) => {
                e.stopPropagation();
                useExplorer.getState().select(tabId, row.key);
                useExplorer.getState().toggle(tabId, row.key);
              }
            : undefined
        }
      >
        {row.expandable && <ChevronRight size={13} />}
      </span>
      {row.kind === 'loading' ? (
        <Loader2 size={14} className="spin tree-loading" />
      ) : row.kind === 'dep-note' ? (
        <Info size={14} className="tree-loading" />
      ) : (
        <img className="tree-icon" src={icon} alt="" width={16} height={16} draggable={false} />
      )}
      {renaming && row.path ? (
        <RenameInput
          tabId={tabId}
          path={row.path}
          // The solution row shows the workspace's name; its file is renamed.
          name={row.kind === 'solution' ? row.path : row.label}
          isDir={row.kind === 'folder' || row.kind === 'attached'}
          label={row.kind === 'attached'}
          solution={row.kind === 'solution'}
        />
      ) : (
        <span
          className={`tree-label ellipsis${row.kind === 'project' || row.kind === 'solution' || row.kind === 'root' ? ' strong' : ''}`}
        >
          {row.label}
        </span>
      )}
      {unloaded ? (
        <span className="tree-detail">({t('explorer.projectLoad.unloaded')})</span>
      ) : (
        row.detail && <span className="tree-detail">{row.detail}</span>
      )}
      {git && <GitBadge state={git} folder={row.kind !== 'file'} />}
      {row.kind === 'dep-package' && !row.ignored && (
        <PackageBadge tabId={tabId} id={row.label} version={row.detail} />
      )}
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
