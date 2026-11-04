// Search panel (issue #19): find in files of the workspace of the active main tab. Query field
// with its options (case, whole word, regex), include / exclude globs, and a virtualised tree
// of the results (files → matches) streamed by the engine.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CaseSensitive,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FolderOpen,
  ListFilter,
  Loader2,
  RefreshCw,
  Regex,
  ReplaceAll,
  SquareStop,
  WholeWord,
  X,
} from 'lucide-react';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { describeError, useT } from '../../i18n';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { displayPath } from '../../lib/locations';
import { openLocation } from '../../lib/navigation';
import { previewReplaceInFiles } from '../../lib/replaceActions';
import { previewParts, searchRows, type SearchRow } from '../../lib/searchResults';
import { useSearch, type SearchTabState } from '../../store/search';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useActiveTab } from '../../store/workspace';
import { openWorkspaceWithDialog } from '../shell/openWorkspace';
import '../../styles/search.css';
import '../../styles/editorGroups.css';

/** Focus requests already handled (`focusSearch`), shared by the panels of every tab. */
let handledFocus = 0;

export function SearchPanel() {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace)
    return (
      <div className="explorer-empty">
        <p className="faint">{t('explorer.empty')}</p>
        <button
          type="button"
          className="btn small"
          onClick={() => void openWorkspaceWithDialog('folder')}
        >
          <FolderOpen size={14} />
          {t('shell.start.openFolder')}
        </button>
      </div>
    );
  // React tip: `key` gives each tab its own search view (field, scroll position).
  return <SearchView key={tab.id} tabId={tab.id} />;
}

function SearchView({ tabId }: { tabId: string }) {
  const t = useT();
  // React tip: a narrow selector on this tab's state only; other tabs never re-render it.
  const state = useSearch((s) => s.tabs[tabId]) ?? useSearch.getState().of(tabId);
  const focusToken = useSearch((s) => s.focusToken);
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const s = useSearch.getState();

  // Ctrl+Shift+F: the field gets the focus, its text selected to type over it. The pane may
  // just have been shown: focus on the next frame.
  useEffect(() => {
    if (focusToken === handledFocus) return;
    handledFocus = focusToken;
    const frame = requestAnimationFrame(() => {
      // The replace field when asked for it (`replaceInFiles`, issue #71).
      const field = (useSearch.getState().focusReplace && replaceInput.current) || input.current;
      field?.focus();
      field?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusToken]);

  const onQueryKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') s.run(tabId);
    else if (e.key === 'Escape' && state.status === 'running') s.cancel(tabId);
    else if (e.key === 'ArrowDown' && state.files.length) {
      if (!state.selected) s.select(tabId, `f:${state.files[0].path}`);
      tree.current?.focus();
    } else return;
    e.preventDefault();
  };

  const toggle = (key: 'caseSensitive' | 'wholeWord' | 'regex', icon: ReactNode, label: string) => (
    <button
      type="button"
      className={`icon-btn search-toggle${state.filters[key] ? ' active' : ''}`}
      aria-pressed={state.filters[key]}
      aria-label={label}
      data-tip={label}
      onClick={() => s.setFilters(tabId, { [key]: !state.filters[key] })}
    >
      {icon}
    </button>
  );

  const canReplace = !!state.query && state.files.length > 0 && state.status !== 'running';
  return (
    <div className="search">
      <div className="search-form">
        <div className="search-row">
          <button
            type="button"
            className="icon-btn small search-replace-toggle"
            aria-expanded={state.showReplace}
            aria-controls={`search-replace-${tabId}`}
            aria-label={t('search.replace.toggle')}
            data-tip={t('search.replace.toggle')}
            onClick={() => s.setShowReplace(tabId, !state.showReplace)}
          >
            <ChevronRight size={14} className={state.showReplace ? 'open' : undefined} />
          </button>
          <div className="search-field">
            <input
              ref={input}
              className="input search-input"
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder={t('search.placeholder')}
              aria-label={t('search.query')}
              aria-invalid={state.status === 'error'}
              value={state.query}
              onChange={(e) => s.setQuery(tabId, e.target.value)}
              onKeyDown={onQueryKey}
            />
            <div className="search-toggles">
              {toggle('caseSensitive', <CaseSensitive size={15} />, t('search.caseSensitive'))}
              {toggle('wholeWord', <WholeWord size={15} />, t('search.wholeWord'))}
              {toggle('regex', <Regex size={15} />, t('search.regex'))}
            </div>
          </div>
          <button
            type="button"
            className={`icon-btn small${state.showFilters ? ' active' : ''}`}
            aria-expanded={state.showFilters}
            aria-controls={`search-filters-${tabId}`}
            aria-label={t('search.filters')}
            data-tip={t('search.filters')}
            onClick={() => s.setShowFilters(tabId, !state.showFilters)}
          >
            <ListFilter size={14} />
          </button>
        </div>
        {state.showReplace && (
          // Replace in files (issue #71): previewed, then applied as one undoable operation.
          <div className="search-row search-replace" id={`search-replace-${tabId}`}>
            <div className="search-field">
              <input
                ref={replaceInput}
                className="input search-input"
                type="text"
                spellCheck={false}
                autoComplete="off"
                placeholder={t('search.replace.placeholder')}
                aria-label={t('search.replace.field')}
                aria-describedby={state.filters.regex ? `search-replace-hint-${tabId}` : undefined}
                value={state.replace}
                onChange={(e) => s.setReplace(tabId, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !canReplace) return;
                  e.preventDefault();
                  void previewReplaceInFiles(tabId);
                }}
              />
            </div>
            <button
              type="button"
              className="icon-btn small"
              disabled={!canReplace}
              aria-label={t('search.replace.preview')}
              data-tip={t('search.replace.previewTip')}
              onClick={() => void previewReplaceInFiles(tabId)}
            >
              <ReplaceAll size={14} />
            </button>
          </div>
        )}
        {state.showReplace && state.filters.regex && (
          <p className="search-replace-hint faint" id={`search-replace-hint-${tabId}`}>
            {t('search.replace.regexHint')}
          </p>
        )}
        {state.showFilters && (
          <div className="search-filters" id={`search-filters-${tabId}`}>
            <GlobField tabId={tabId} field="include" label={t('search.include')} />
            <div className="search-row">
              <GlobField tabId={tabId} field="exclude" label={t('search.exclude')} />
              <button
                type="button"
                className={`icon-btn small search-ignored${state.filters.includeIgnored ? ' active' : ''}`}
                aria-pressed={state.filters.includeIgnored}
                aria-label={t('search.includeIgnored')}
                data-tip={t('search.includeIgnored')}
                onClick={() =>
                  s.setFilters(tabId, { includeIgnored: !state.filters.includeIgnored })
                }
              >
                {state.filters.includeIgnored ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>
          </div>
        )}
      </div>
      <Summary tabId={tabId} state={state} />
      {state.files.length > 0 && <ResultsTree tabId={tabId} state={state} treeRef={tree} />}
    </div>
  );
}

/** Include or exclude globs, comma-separated (searched after the debounce delay). */
function GlobField({
  tabId,
  field,
  label,
}: {
  tabId: string;
  field: 'include' | 'exclude';
  label: string;
}) {
  const t = useT();
  const value = useSearch((s) => s.tabs[tabId]?.filters[field] ?? '');
  const id = `search-${field}-${tabId}`;
  return (
    <div className="search-glob">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input search-input"
        type="text"
        spellCheck={false}
        autoComplete="off"
        placeholder={t('search.globsPlaceholder')}
        value={value}
        onChange={(e) => useSearch.getState().setFilters(tabId, { [field]: e.target.value }, true)}
      />
    </div>
  );
}

/** Count of the results, state of the search, and the actions on the results. */
function Summary({ tabId, state }: { tabId: string; state: SearchTabState }) {
  const t = useT();
  const s = useSearch.getState();
  const files = state.files.length;
  let text: ReactNode;
  if (state.status === 'error')
    text = <span className="search-error">{describeError(state.error, t)}</span>;
  else if (state.status === 'idle') text = !state.query && t('search.hint');
  else if (state.status === 'done' && !files)
    text = state.stats?.cancelled ? t('search.cancelled') : t('search.none');
  else
    text = t('search.summary', {
      results: t('search.results', { count: state.matchCount }),
      files: t('common.files', { count: files }),
    });
  const running = state.status === 'running';
  return (
    <div className="search-summary">
      {running && <Loader2 size={13} className="spin faint" aria-hidden />}
      <p className="grow search-summary-text" role="status" aria-live="polite">
        {text}
        {state.status === 'done' && files > 0 && state.stats?.cancelled && (
          <span className="faint"> · {t('search.cancelled')}</span>
        )}
        {state.stats?.limitHit && (
          <span className="search-limit">{t('search.limit', { count: state.matchCount })}</span>
        )}
        {state.outdated && (
          // Files changed on disk since the search (file watcher): a hint, never an automatic
          // search that would move the results under the user's eyes.
          <button
            type="button"
            className="search-outdated"
            data-tip={t('search.outdatedTip')}
            onClick={() => s.run(tabId)}
          >
            <RefreshCw size={12} aria-hidden /> {t('search.outdated')}
          </button>
        )}
      </p>
      {running ? (
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('search.stop')}
          data-tip={t('search.stop')}
          onClick={() => s.cancel(tabId)}
        >
          <SquareStop size={14} />
        </button>
      ) : (
        state.query && (
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('search.rerun')}
            data-tip={t('search.rerun')}
            onClick={() => s.run(tabId)}
          >
            <RefreshCw size={14} />
          </button>
        )
      )}
      {files > 0 && (
        <button
          type="button"
          className="icon-btn small"
          aria-label={t(state.collapsed.size ? 'search.expandAll' : 'search.collapseAll')}
          data-tip={t(state.collapsed.size ? 'search.expandAll' : 'search.collapseAll')}
          onClick={() => s.collapseAll(tabId, state.collapsed.size > 0)}
        >
          {state.collapsed.size ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
        </button>
      )}
      {state.query && (
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('search.clear')}
          data-tip={t('search.clear')}
          onClick={() => s.clear(tabId)}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function ResultsTree({
  tabId,
  state,
  treeRef,
}: {
  tabId: string;
  state: SearchTabState;
  treeRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useT();
  const light = useThemeKind() === 'light';
  const rowHeight = ROW_HEIGHTS[useSettings((st) => st.density)];
  const rows = useMemo(
    () => searchRows(state.files, state.collapsed),
    [state.files, state.collapsed],
  );
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => treeRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const s = useSearch.getState();
  const selectedIndex = state.selected ? rows.findIndex((r) => r.key === state.selected) : -1;

  // Keyboard, as in the explorer: ↑ ↓ Home End move, → expands a file or goes to its first
  // match, ← collapses it or goes back to the file, Enter opens a match or toggles a file.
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
        if (row?.kind === 'file' && !row.expanded) s.toggleFile(tabId, row.path, true);
        else if (row?.kind === 'file') go(index + 1);
        break;
      case 'ArrowLeft':
        if (row?.kind === 'file' && row.expanded) s.toggleFile(tabId, row.path, false);
        else if (row?.kind === 'match') go(rows.findIndex((r) => r.key === `f:${row.path}`));
        break;
      case 'Enter':
        if (row) activate(tabId, row);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div
      ref={treeRef}
      className="explorer-tree search-results"
      role="tree"
      aria-label={t('search.resultsLabel')}
      tabIndex={0}
      aria-activedescendant={selectedIndex >= 0 ? `se-${tabId}-${selectedIndex}` : undefined}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <ResultRow
              key={row.key}
              id={`se-${tabId}-${item.index}`}
              row={row}
              top={item.start}
              height={rowHeight}
              selected={row.key === state.selected}
              icon={row.kind === 'file' ? fileIconUrl(fileIconName(row.name, false), light) : ''}
              tabId={tabId}
            />
          );
        })}
      </div>
    </div>
  );
}

/** Click or Enter on a row: a match opens its place, a file is expanded or collapsed. */
function activate(tabId: string, row: SearchRow) {
  const s = useSearch.getState();
  s.select(tabId, row.key);
  if (row.kind === 'file') s.toggleFile(tabId, row.path);
  else openLocation(tabId, row.path, row.match.line, row.match.column, row.match.length);
}

interface ResultRowProps {
  id: string;
  row: SearchRow;
  top: number;
  height: number;
  selected: boolean;
  icon: string;
  tabId: string;
}

// React tip: `memo` with primitive props and a row object cached per file
// (lib/searchResults.ts): while results stream in, only the new rows render.
const ResultRow = memo(function ResultRow({
  id,
  row,
  top,
  height,
  selected,
  icon,
  tabId,
}: ResultRowProps) {
  const t = useT();
  const style = { transform: `translateY(${top}px)`, height };
  if (row.kind === 'file')
    return (
      <div
        id={id}
        role="treeitem"
        aria-level={1}
        aria-expanded={row.expanded}
        aria-selected={selected}
        className={`tree-row${selected ? ' selected' : ''}`}
        style={{ ...style, paddingLeft: 6 }}
        title={displayPath(row.path)}
        onClick={() => activate(tabId, row)}
      >
        <span className={`tree-twisty${row.expanded ? ' open' : ''}`} aria-hidden>
          <ChevronRight size={13} />
        </span>
        <img className="tree-icon" src={icon} alt="" width={16} height={16} draggable={false} />
        <span className="tree-label search-file ellipsis">
          {row.name}
          {row.dir && <span className="faint search-dir"> {row.dir}</span>}
        </span>
        <span className="search-count">{row.count}</span>
      </div>
    );
  const [before, hit, after] = previewParts(row.match);
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={2}
      aria-selected={selected}
      className={`tree-row search-match${selected ? ' selected' : ''}`}
      style={{ ...style, paddingLeft: 30 }}
      title={t('search.location', { line: row.match.line, column: row.match.column })}
      onClick={() => activate(tabId, row)}
    >
      <span className="search-line faint">{row.match.line}</span>
      <span className="search-preview ellipsis">
        {before}
        <mark className="search-hit">{hit}</mark>
        {after}
      </span>
    </div>
  );
});
