// Outline panel (issue #70): the symbols of the active document of the main tab, from its
// language server (C#, TypeScript, Angular), its Markdown headings or its JSON / XML structure
// (store/outline.ts, published by their producers off the keystroke path). One virtualised list
// of rows (lib/outline.ts) with a filter, three orders, collapse / expand all, and the symbol
// under the cursor highlighted and revealed ("Follow the cursor"). Click or Space goes to a
// symbol, Enter goes there and gives the editor the focus. Loaded with `React.lazy`.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree, LocateFixed } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { fileName } from '../../lib/editorActions';
import { isNote } from '../../lib/notes/documents';
import {
  countSymbols,
  expandableKeys,
  keyed,
  outlineRows,
  OUTLINE_SORTS,
  symbolAt,
  type DocumentOutline,
  type OutlineRow,
  type OutlineSort,
  type OutlineSymbol,
} from '../../lib/outline';
import { useCursorStatus, useEditors } from '../../store/editors';
import { recordNavigation } from '../../store/navigationHistory';
import { noteTitleOf } from '../../store/notes';
import { useOutline } from '../../store/outline';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useActiveTab } from '../../store/workspace';
import { Select } from '../Select';
import { SymbolIcon } from '../SymbolIcon';
import { Empty } from '../ui';
import '../../styles/outline.css';

const INDENT = 12;

/** Name of a document as its tab shows it ("Note 2" rather than its `note:` id). */
const documentName = (path: string) => (isNote(path) ? noteTitleOf(path) : fileName(path));
const NO_KEYS: ReadonlySet<string> = new Set();

export default function OutlinePanel() {
  const t = useT();
  const tab = useActiveTab();
  // React tip: narrow selectors (a string, the outline of one tab): typing elsewhere, or in the
  // document, renders nothing here until its producer publishes a new outline.
  const path = useEditors((s) => s.tabs[tab.id]?.active ?? null);
  const outline = useOutline((s) => s.byTab[tab.id]);
  if (!path)
    return (
      <Empty icon={<ListTree size={28} />} title={t('outline.noDocument')}>
        <p className="faint">{t('outline.noDocumentHint')}</p>
      </Empty>
    );
  if (outline?.path !== path)
    return (
      <Empty
        icon={<ListTree size={28} />}
        title={t('outline.waiting', { name: documentName(path) })}
      >
        <p className="faint">{t('outline.waitingHint')}</p>
      </Empty>
    );
  // React tip: `key` gives each main tab its own filter, collapsed nodes and scrolling.
  return <OutlineView key={tab.id} tabId={tab.id} outline={outline} />;
}

function OutlineView({ tabId, outline }: { tabId: string; outline: DocumentOutline }) {
  const t = useT();
  const { path } = outline;
  const sort = useSettings((s) => s.outlineSort);
  const follow = useSettings((s) => s.outlineFollowCursor);
  const rowHeight = ROW_HEIGHTS[useSettings((s) => s.density)];
  const [filter, setFilter] = useState('');
  // Collapsed nodes per document: switching back to a file finds its tree as it was left.
  const [collapsedByPath, setCollapsedByPath] = useState<Record<string, ReadonlySet<string>>>({});
  const collapsed = collapsedByPath[path] ?? NO_KEYS;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const nodes = useMemo(() => keyed(outline.symbols), [outline.symbols]);
  const total = useMemo(() => countSymbols(outline.symbols), [outline.symbols]);
  const rows = useMemo(
    () => outlineRows(nodes, { collapsed, filter, sort }),
    [nodes, collapsed, filter, sort],
  );

  // The symbol under the cursor. React tip: the selector returns a string, so moving the cursor
  // inside the same symbol renders nothing; it runs at most once a frame (the editor publishes
  // its cursor that way).
  const current = useCursorStatus((s) => {
    const status = s.status;
    if (!follow || !status || status.tabId !== tabId || status.path !== path) return null;
    const found = symbolAt(nodes, { line: status.line, column: status.column });
    return found ? `${found.key}\n${found.ancestors.join('\n')}` : null;
  });
  const [currentKey, ...ancestors] = current?.split('\n') ?? [];

  const setCollapsed = useCallback(
    (update: (keys: ReadonlySet<string>) => ReadonlySet<string>) =>
      setCollapsedByPath((all) => ({ ...all, [path]: update(all[path] ?? NO_KEYS) })),
    [path],
  );

  // Follow the cursor: its symbol revealed (its ancestors expanded), selected and scrolled to.
  const pendingReveal = useRef<string | null>(null);
  useEffect(() => {
    if (!current) return;
    const [key, ...parents] = current.split('\n').filter(Boolean);
    pendingReveal.current = key;
    setSelectedKey(key);
    setCollapsed((keys) =>
      parents.some((k) => keys.has(k))
        ? new Set([...keys].filter((k) => !parents.includes(k)))
        : keys,
    );
  }, [current, setCollapsed]);

  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });

  // Scrolled once its row is there: now, or after its ancestors were expanded (new rows).
  useEffect(() => {
    const key = pendingReveal.current;
    if (!key) return;
    const index = rows.findIndex((r) => r.key === key);
    if (index < 0) return;
    pendingReveal.current = null;
    virtualizer.scrollToIndex(index, { align: 'auto' });
  }, [rows, current, virtualizer]);

  const found = selectedKey === null ? -1 : rows.findIndex((r) => r.key === selectedKey);
  const index = found >= 0 ? found : 0;

  const toggle = useCallback(
    (key: string, open?: boolean) =>
      setCollapsed((keys) => {
        const isOpen = !keys.has(key);
        if ((open ?? !isOpen) === isOpen) return keys;
        const next = new Set(keys);
        if (isOpen) next.add(key);
        else next.delete(key);
        return next;
      }),
    [setCollapsed],
  );

  /** Goes to a symbol: the editor selects its name (and the preview shows a heading). */
  const goTo = useCallback(
    (symbol: OutlineSymbol, focus: boolean) => {
      recordNavigation(tabId);
      useEditors.getState().open(tabId, path, {
        focus,
        at: { line: symbol.at.line, column: symbol.at.column, length: symbol.length },
      });
      if (symbol.anchor) useOutline.getState().revealAnchor(tabId, path, symbol.anchor);
    },
    [tabId, path],
  );

  const onPick = useCallback(
    (row: OutlineRow) => {
      setSelectedKey(row.key);
      goTo(row.symbol, false);
    },
    [goTo],
  );

  // Keyboard, as a tree of an IDE: ↑ ↓ Home End PageUp PageDown move, → expands or goes to the
  // first child, ← collapses or goes to the parent, Space goes to the symbol, Enter too and
  // puts the cursor in the editor.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[index];
    const go = (next: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, next))];
      if (!target) return;
      setSelectedKey(target.key);
      virtualizer.scrollToIndex(rows.indexOf(target));
    };
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / rowHeight) - 1);
    switch (e.key) {
      // Nothing selected yet: the first row.
      case 'ArrowDown':
        go(found + 1);
        break;
      case 'ArrowUp':
        go(Math.max(found, 1) - 1);
        break;
      case 'PageDown':
        go(index + page);
        break;
      case 'PageUp':
        go(index - page);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'ArrowRight':
        if (!row?.expandable) return;
        if (row.expanded) go(index + 1);
        else toggle(row.key, true);
        break;
      case 'ArrowLeft':
        if (!row) return;
        if (row.expandable && row.expanded) toggle(row.key, false);
        else
          for (let i = index - 1; i >= 0; i--)
            if (rows[i].depth < row.depth) {
              go(i);
              break;
            }
        break;
      case 'Enter':
      case ' ':
        if (!row) return;
        setSelectedKey(row.key);
        goTo(row.symbol, e.key === 'Enter');
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const sortOptions = useMemo(
    () => OUTLINE_SORTS.map((value) => ({ value, label: t(`outline.sorts.${value}` as const) })),
    [t],
  );
  const expandable = useMemo(() => expandableKeys(nodes), [nodes]);
  const name = documentName(path);
  const treeId = `outline-${tabId}`;

  return (
    <div className="outline-panel">
      <div className="outline-toolbar">
        <input
          className="input outline-filter"
          type="search"
          placeholder={t('outline.filterPlaceholder')}
          aria-label={t('outline.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            // ↓ from the filter: into the list.
            if (e.key === 'ArrowDown' && rows.length) {
              e.preventDefault();
              scroller.current?.focus();
            }
          }}
        />
        <Select<OutlineSort>
          className="outline-sort"
          value={sort}
          options={sortOptions}
          aria-label={t('outline.sort')}
          title={t('outline.sort')}
          onChange={(value) => useSettings.getState().set({ outlineSort: value })}
        />
        <button
          type="button"
          className={`icon-btn small${follow ? ' active' : ''}`}
          aria-label={t('outline.follow')}
          data-tip={t('outline.follow')}
          aria-pressed={follow}
          onClick={() => useSettings.getState().set({ outlineFollowCursor: !follow })}
        >
          <LocateFixed size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('outline.expandAll')}
          data-tip={t('outline.expandAll')}
          disabled={!collapsed.size || !!filter}
          onClick={() => setCollapsed(() => NO_KEYS)}
        >
          <ChevronsUpDown size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('outline.collapseAll')}
          data-tip={t('outline.collapseAll')}
          disabled={!expandable.length || !!filter}
          onClick={() => setCollapsed(() => new Set(expandable))}
        >
          <ChevronsDownUp size={14} />
        </button>
      </div>
      <div className="outline-summary" aria-live="polite">
        <span className="outline-file" data-tip={path}>
          {name}
        </span>
        <span className="faint">
          {t(`outline.sources.${outline.source}` as const)} · {t('outline.count', { count: total })}
        </span>
      </div>
      {outline.truncated && <p className="outline-notice">{t('outline.truncated')}</p>}
      {!total ? (
        outline.source === 'text' ? (
          // A text without titles: what counts as one.
          <Empty icon={<ListTree size={28} />} title={t('outline.emptyText', { name })}>
            <p className="faint">{t('outline.emptyTextHint')}</p>
          </Empty>
        ) : (
          <Empty title={t('outline.empty', { name })} />
        )
      ) : !rows.length ? (
        <Empty title={t('outline.noMatch', { filter: filter.trim() })} />
      ) : (
        <div
          ref={scroller}
          className="outline-scroll"
          role="tree"
          aria-label={t('outline.tree', { name })}
          tabIndex={0}
          aria-activedescendant={`${treeId}-${index}`}
          onKeyDown={onKeyDown}
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              return (
                <OutlineLine
                  key={row.key}
                  id={`${treeId}-${item.index}`}
                  row={row}
                  top={item.start}
                  height={rowHeight}
                  selected={item.index === found}
                  current={row.key === currentKey}
                  holdsCurrent={!!currentKey && !row.expanded && ancestors.includes(row.key)}
                  onPick={onPick}
                  onToggle={toggle}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface LineProps {
  id: string;
  row: OutlineRow;
  top: number;
  height: number;
  selected: boolean;
  /** The symbol under the cursor. */
  current: boolean;
  /** A collapsed node that holds the symbol under the cursor. */
  holdsCurrent: boolean;
  onPick: (row: OutlineRow) => void;
  onToggle: (key: string) => void;
}

// React tip: `memo` with stable props (the callbacks come from `useCallback`): scrolling or the
// cursor moving to another symbol renders only the rows whose state changed.
const OutlineLine = memo(function OutlineLine({
  id,
  row,
  top,
  height,
  selected,
  current,
  holdsCurrent,
  onPick,
  onToggle,
}: LineProps) {
  const { symbol } = row;
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.expandable ? row.expanded : undefined}
      aria-selected={selected}
      aria-current={current ? 'location' : undefined}
      className={`outline-row${selected ? ' selected' : ''}${current ? ' current' : ''}${
        holdsCurrent ? ' holds-current' : ''
      }${row.match ? '' : ' context'}`}
      style={{ top, height, paddingLeft: 4 + row.depth * INDENT }}
      onClick={() => onPick(row)}
    >
      <span
        className="outline-chevron"
        aria-hidden
        onClick={(e) => {
          if (!row.expandable) return;
          // The chevron only expands or collapses (the row itself goes to the symbol).
          e.stopPropagation();
          onToggle(row.key);
        }}
      >
        {row.expandable && <ChevronRight size={12} className={row.expanded ? 'open' : ''} />}
      </span>
      <span className="outline-icon" aria-hidden>
        <SymbolIcon kind={symbol.kind} />
      </span>
      <span className={`outline-name${symbol.deprecated ? ' deprecated' : ''}`}>{symbol.name}</span>
      {symbol.detail && <span className="outline-detail">{symbol.detail}</span>}
    </div>
  );
});
