// Search everywhere (issue #50), as in Rider: one field over the files, types, symbols, actions
// and text of the workspace, in tabs (All first). Opened by Shift twice (or the preset's
// shortcut: Ctrl+T in Visual Studio), loaded on first use (SearchEverywhereHost.tsx). Rows come
// from everywhereSources.tsx, the list is virtualised; recent items come first and are shown
// alone before anything is typed. Keyboard: arrows, Page Up / Down, Enter, Tab / Shift+Tab
// for the tabs, Esc.
import { useVirtualizer } from '@tanstack/react-virtual';
import { AnimatePresence, motion } from 'motion/react';
import { Search } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useT } from '../../i18n';
import { highlightRuns } from '../../lib/quickOpen';
import { useShortcutBindings } from '../../lib/shortcuts';
import { EVERYWHERE_TABS, useEverywhere, type EverywhereTab } from '../../store/searchEverywhere';
import { useWorkspace } from '../../store/workspace';
import { Kbd, Spinner } from '../ui';
import { useEverywhereRows, type EverywhereItem, type EverywhereRow } from './everywhereSources';
import '../../styles/everywhere.css';

const ROW_HEIGHT = 34;
const HEADER_HEIGHT = 28;
/** Rows moved by Page Up / Page Down. */
const PAGE = 10;

export default function SearchEverywhere() {
  const open = useEverywhere((s) => s.open);
  const serial = useEverywhere((s) => s.serial);
  return <AnimatePresence>{open && <Popup key={serial} />}</AnimatePresence>;
}

function Highlighted({ text, matches }: { text: string; matches?: readonly number[] }) {
  if (!matches?.length) return <>{text}</>;
  return (
    <>
      {highlightRuns(text, matches).map((run, i) =>
        run.match ? (
          <mark key={i} className="palette-match">
            {run.text}
          </mark>
        ) : (
          run.text
        ),
      )}
    </>
  );
}

/** One result. React tip: `memo` with stable props: moving the selection re-renders two rows. */
const Row = memo(function Row({
  item,
  index,
  active,
  id,
  onPick,
  onHover,
}: {
  item: EverywhereItem;
  index: number;
  active: boolean;
  id: string;
  onPick: (index: number) => void;
  onHover: (index: number) => void;
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      className={`palette-item everywhere-item${active ? ' active' : ''}`}
      onMouseMove={() => !active && onHover(index)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(index)}
    >
      {active && <span className="palette-active" />}
      <span className="palette-icon" aria-hidden>
        {item.icon}
      </span>
      <span className={`palette-label ellipsis${item.kind === 'text' ? ' mono' : ''}`}>
        <Highlighted text={item.label} matches={item.labelMatches} />
      </span>
      {item.hint && (
        <span className="palette-hint ellipsis">
          <Highlighted text={item.hint} matches={item.hintMatches} />
        </span>
      )}
      {item.shortcut && <span className="palette-shortcut">{item.shortcut}</span>}
    </div>
  );
});

function Popup() {
  const t = useT();
  const id = useId();
  useShortcutBindings((s) => s.overrides);
  const tab = useEverywhere((s) => s.tab);
  // Choosing a file for another feature (compare): files only, no tabs.
  const pick = useEverywhere((s) => s.pick);
  const root = useWorkspace((s) => s.tabs.find((x) => x.id === s.activeId)?.workspace?.root);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const before = useRef(document.activeElement as HTMLElement | null);
  const { rows, pending, filesMs } = useEverywhereRows(tab, query, t);

  // Positions of the selectable rows (headers are skipped).
  const selectable = useMemo(
    () => rows.flatMap((row, i) => (row.type === 'item' ? [i] : [])),
    [rows],
  );
  const active = Math.min(index, Math.max(0, selectable.length - 1));
  const activeRow = selectable[active];

  useEffect(() => {
    const previous = before.current;
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  // Focus again at the next frame: Monaco's edit context takes it back once the key is handled.
  useEffect(() => {
    inputRef.current?.focus();
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  // TanStack Virtual, as the other lists: its functions are read at each render (no memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (rows[i]?.type === 'header' ? HEADER_HEIGHT : ROW_HEIGHT),
    overscan: 8,
  });
  useEffect(() => {
    if (activeRow !== undefined) virtualizer.scrollToIndex(activeRow, { align: 'auto' });
  }, [activeRow, virtualizer]);

  const close = () => useEverywhere.getState().hide();
  // React tip: `useCallback` keeps the same function while the rows stay the same, so moving the
  // selection does not re-render every row (`memo`).
  const onPick = useCallback(
    (at: number) => {
      const row = rows[selectable[at]];
      if (row?.type !== 'item') return;
      const { item } = row;
      if (pick) {
        if (item.kind !== 'file') return;
        useEverywhere.getState().hide();
        requestAnimationFrame(() => pick.onPick(item.recent.path ?? item.key));
        return;
      }
      if (root) useEverywhere.getState().remember(root, item.recent);
      useEverywhere.getState().hide();
      // After the closing: the item may open a file or a window, which takes the focus.
      requestAnimationFrame(() => item.run());
    },
    [rows, selectable, root, pick],
  );

  const switchTab = (next: EverywhereTab) => {
    if (pick) return;
    useEverywhere.getState().setTab(next);
    setIndex(0);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const count = Math.max(1, selectable.length);
    const moves: Record<string, number> = {
      ArrowDown: (active + 1) % count,
      ArrowUp: (active - 1 + count) % count,
      PageDown: Math.min(count - 1, active + PAGE),
      PageUp: Math.max(0, active - PAGE),
    };
    if (e.key in moves) setIndex(moves[e.key]);
    else if (e.key === 'Enter') onPick(active);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const at = EVERYWHERE_TABS.indexOf(tab);
      const step = e.shiftKey ? EVERYWHERE_TABS.length - 1 : 1;
      switchTab(EVERYWHERE_TABS[(at + step) % EVERYWHERE_TABS.length]);
    } else return;
    e.preventDefault();
  };

  const busy = pending.files || pending.symbols || pending.text;
  const message = !root
    ? t('search.everywhere.noWorkspace')
    : !query.trim()
      ? rows.length
        ? ''
        : t('search.everywhere.type')
      : !rows.length
        ? busy
          ? t('search.everywhere.searching')
          : t('search.everywhere.noMatch')
        : '';
  const label = pick?.title ?? t('search.everywhere.title');

  return (
    <motion.div
      className="palette-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        className="palette everywhere"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-files-ms={filesMs === null ? undefined : Math.round(filesMs)}
        initial={{ opacity: 0, y: -12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 500, damping: 36 }}
      >
        <div className="everywhere-tabs" role="tablist" aria-label={label} hidden={!!pick}>
          {EVERYWHERE_TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              tabIndex={-1}
              aria-selected={name === tab}
              aria-controls={`${id}-list`}
              className={`everywhere-tab${name === tab ? ' active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => switchTab(name)}
            >
              {t(`search.everywhere.tabs.${name}`)}
            </button>
          ))}
          <span className="everywhere-tabs-hint faint" aria-hidden>
            <Kbd>{t('ui.keys.tab')}</Kbd>
          </span>
        </div>
        <div className="palette-search">
          <Search size={17} aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKey}
            onBlur={(e) => {
              if (e.relatedTarget === null) e.currentTarget.focus();
            }}
            placeholder={pick?.title ?? t(`search.everywhere.placeholders.${tab}`)}
            spellCheck={false}
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={activeRow !== undefined ? `${id}-${activeRow}` : undefined}
            aria-label={label}
          />
          {busy && <Spinner />}
          <Kbd>{t('ui.keys.escape')}</Kbd>
        </div>
        <div
          className="palette-list everywhere-list"
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
        >
          {message && (
            <div className="palette-empty" role="status">
              {message}
            </div>
          )}
          {!query.trim() && rows.length > 0 && (
            <div className="palette-section" role="presentation">
              {t('search.everywhere.recent')}
            </div>
          )}
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => {
              const row: EverywhereRow = rows[v.index];
              return (
                <div
                  key={row.key}
                  role="presentation"
                  className="everywhere-row"
                  style={{ height: v.size, transform: `translateY(${v.start}px)` }}
                >
                  {row.type === 'header' ? (
                    <div className="palette-section" role="presentation">
                      {t(`search.everywhere.tabs.${row.tab}`)}
                    </div>
                  ) : (
                    <Row
                      item={row.item}
                      index={selectable.indexOf(v.index)}
                      active={v.index === activeRow}
                      id={`${id}-${v.index}`}
                      onPick={onPick}
                      onHover={setIndex}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="palette-footer faint" aria-hidden>
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('ui.palette.navigate')}
          </span>
          <span>
            <Kbd>{t('ui.keys.enter')}</Kbd> {t('ui.palette.go')}
          </span>
          <span>
            <Kbd>{t('ui.keys.tab')}</Kbd> {t('search.everywhere.nextTab')}
          </span>
          {pending.symbols && (
            <span className="palette-modes">{t('search.everywhere.servers')}</span>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
