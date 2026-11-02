// Tree of values of the Variables and Watch panels (issue #42): roots (scopes, watch
// expressions) expanded lazily, rows virtualised (an array of thousands of items stays fluid),
// keyboard as a tree (↑ ↓ Home End move, → expands or goes to the first child, ← collapses or
// goes to the parent), values changed since the previous stop in their own colour.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronRight, Loader2 } from 'lucide-react';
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
import {
  flatten,
  missing,
  type Children,
  type TreeRoot,
  type ValueRow,
} from '../../lib/debug/variables';
import { useDebug } from '../../store/debug';

const ROW_HEIGHT = 22;

interface RowProps {
  id: string;
  row: ValueRow;
  top: number;
  selected: boolean;
  changed: boolean;
  onToggle: (key: string) => void;
  onSelect: (key: string) => void;
  onMenu: (row: ValueRow, event: MouseEvent) => void;
  extra?: (row: ValueRow) => ReactNode;
}

// React tip: `memo` with stable props (the callbacks come from `useCallback`): scrolling or a
// new value elsewhere renders only the rows that changed.
const ValueLine = memo(function ValueLine({
  id,
  row,
  top,
  selected,
  changed,
  onToggle,
  onSelect,
  onMenu,
  extra,
}: RowProps) {
  const t = useT();
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={row.ref > 0 ? row.expanded : undefined}
      aria-selected={selected}
      className={`value-row${selected ? ' selected' : ''}${row.root ? ' root' : ''}`}
      style={{ top, height: ROW_HEIGHT, paddingLeft: 6 + row.depth * 14 }}
      onClick={() => {
        onSelect(row.key);
        if (row.ref > 0) onToggle(row.key);
      }}
      onContextMenu={(e) => {
        onSelect(row.key);
        onMenu(row, e);
      }}
    >
      <span className="value-chevron" aria-hidden>
        {row.ref > 0 &&
          (row.loading && row.expanded ? (
            <Loader2 size={12} className="spin" />
          ) : (
            <ChevronRight size={12} className={row.expanded ? 'open' : ''} />
          ))}
      </span>
      <span className="value-name">{row.name}</span>
      {row.error ? (
        <span className="value-error" data-tip={row.error}>
          {row.error}
        </span>
      ) : (
        <>
          <span className={`value-value${changed ? ' changed' : ''}`} data-tip={row.value}>
            {row.value}
          </span>
          {row.type && (
            <span className="value-type" data-tip={row.type}>
              {row.type}
            </span>
          )}
        </>
      )}
      {extra?.(row)}
      {changed && <span className="sr-only">{t('debug.variables.changed')}</span>}
    </div>
  );
});

interface ValueTreeProps {
  tabId: string;
  roots: readonly TreeRoot[];
  /** Stop of the program: values read before it are outdated. */
  generation: number;
  label: string;
  onMenu: (row: ValueRow, event: MouseEvent) => void;
  /** Key on a selected row (Delete of the Watch panel); true when handled. */
  onKey?: (row: ValueRow, event: KeyboardEvent) => boolean;
  /** Controls at the end of a row (remove a watch). */
  extra?: (row: ValueRow) => ReactNode;
}

export function ValueTree({
  tabId,
  roots,
  generation,
  label,
  onMenu,
  onKey,
  extra,
}: ValueTreeProps) {
  const t = useT();
  const [children, setChildren] = useState<ReadonlyMap<number, Children>>(new Map());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const loadedFor = useRef(generation);
  // Values of the previous stop, to show what changed (as Visual Studio, in another colour).
  const previous = useRef<{ generation: number; values: Map<string, string> }>({
    generation,
    values: new Map(),
  });
  const current = useRef<Map<string, string>>(new Map());

  // A new stop: the children are read again (the same nodes stay expanded).
  // React tip: state reset during render when an input changes, instead of an effect.
  const [seenGeneration, setSeenGeneration] = useState(generation);
  if (seenGeneration !== generation) {
    setSeenGeneration(generation);
    setChildren(new Map());
  }

  const rows = useMemo(
    () => flatten(roots, children, expanded, collapsed),
    [roots, children, expanded, collapsed],
  );

  useEffect(() => {
    if (previous.current.generation !== generation) {
      previous.current = { generation, values: current.current };
      current.current = new Map();
    }
    for (const row of rows) if (!row.error) current.current.set(row.key, row.value);
  }, [rows, generation]);

  useEffect(() => {
    loadedFor.current = generation;
    for (const ref of missing(rows, children)) {
      setChildren((map) => new Map(map).set(ref, 'loading'));
      useDebug
        .getState()
        .variables(tabId, ref)
        .then(
          (list) => {
            if (loadedFor.current === generation) setChildren((map) => new Map(map).set(ref, list));
          },
          (error: unknown) => {
            if (loadedFor.current === generation)
              setChildren((map) => new Map(map).set(ref, { error: describeError(error, t) }));
          },
        );
    }
  }, [rows, children, tabId, generation, t]);

  const toggle = useCallback(
    (key: string) => {
      const row = rows.find((r) => r.key === key);
      if (!row) return;
      if (row.root && !row.expanded && roots.find((r) => r.key === key)?.open)
        setCollapsed((set) => new Set([...set].filter((k) => k !== key)));
      if (row.expanded) {
        setExpanded((set) => new Set([...set].filter((k) => k !== key)));
        if (row.root) setCollapsed((set) => new Set(set).add(key));
      } else setExpanded((set) => new Set(set).add(key));
    },
    [rows, roots],
  );

  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const found = selectedKey === null ? -1 : rows.findIndex((r) => r.key === selectedKey);
  const index = found >= 0 ? found : 0;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[index];
    if (row && onKey?.(row, e)) return;
    const go = (next: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, next))];
      if (!target) return;
      setSelectedKey(target.key);
      virtualizer.scrollToIndex(rows.indexOf(target));
    };
    switch (e.key) {
      case 'ArrowDown':
        go(index + 1);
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
        if (!row || row.ref <= 0) return;
        if (row.expanded) go(index + 1);
        else toggle(row.key);
        break;
      case 'ArrowLeft':
        if (!row) return;
        if (row.expanded) toggle(row.key);
        else
          for (let i = index - 1; i >= 0; i--)
            if (rows[i].depth < row.depth) {
              go(i);
              break;
            }
        break;
      case 'Enter':
      case ' ':
        if (!row || row.ref <= 0) return;
        toggle(row.key);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div
      ref={scroller}
      className="value-tree"
      role="tree"
      aria-label={label}
      tabIndex={0}
      aria-activedescendant={rows.length ? `vt-${tabId}-${label}-${index}` : undefined}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          const before = previous.current.values.get(row.key);
          return (
            <ValueLine
              key={row.key}
              id={`vt-${tabId}-${label}-${item.index}`}
              row={row}
              top={item.start}
              selected={item.index === index}
              changed={before !== undefined && before !== row.value && !row.error}
              onToggle={toggle}
              onSelect={setSelectedKey}
              onMenu={onMenu}
              extra={extra}
            />
          );
        })}
      </div>
    </div>
  );
}
