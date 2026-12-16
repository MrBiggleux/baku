// From Gitsune ae9906a `src/components/CommandPalette.tsx`; differences: English comments,
// generic: the commands come from the registry (lib/commands.ts, scoring tested there) instead of
// Gitsune's built-in Git actions, groups as section titles, named shortcuts shown for the system,
// listbox semantics on the input (`aria-activedescendant`), Home/End/PageUp/PageDown, the
// "Show all commands" command registered by the host; "Go to file" and "go to symbol" (issue
// #41) as modes chosen by the first character of the query, as in VS Code (lib/quickOpen.ts).
import { AnimatePresence, motion } from 'motion/react';
import { Command as CommandIcon, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../i18n';
import { registerCommands, usePalette } from '../lib/commands';
import { highlightRuns, parseQuickQuery, type Run } from '../lib/quickOpen';
import { useShortcutBindings } from '../lib/shortcuts';
import { useQuickItems, type PaletteItem } from './paletteItems';
import { Kbd } from './ui';

/** Rows moved by PageUp / PageDown. */
const PAGE = 8;

/**
 * Command palette (Ctrl+Shift+P, ⇧⌘P) and "Go to file" (Ctrl+P, ⌘P): fuzzy search among the
 * registered commands (`>`), the files of the workspace, the symbols of the active file (`@`)
 * or of the workspace (`#`). Mounted once in App; opened by `usePalette.getState().show()` or
 * the commands it registers.
 */
export function CommandPalette() {
  const open = usePalette((s) => s.open);

  // React tip: `registerCommands` returns the unregistering function, which is the cleanup of
  // the effect.
  useEffect(() => {
    // A shortcut toggles its mode, as in VS Code: pressed again, the palette closes.
    const toggle = (initial: string) => () => {
      const palette = usePalette.getState();
      if (palette.open && palette.initial === initial) palette.hide();
      else palette.show(initial);
    };
    return registerCommands(
      {
        id: 'workbench.commandPalette',
        label: (t) => t('ui.palette.open'),
        icon: <CommandIcon size={15} />,
        shortcut: 'commandPalette',
        run: toggle('>'),
      },
      {
        id: 'workbench.quickOpen',
        label: (t) => t('ui.palette.goToFile'),
        icon: <Search size={15} />,
        shortcut: 'quickOpen',
        run: toggle(''),
      },
      {
        id: 'workbench.workspaceSymbol',
        label: (t) => t('ui.palette.goToWorkspaceSymbol'),
        run: toggle('#'),
      },
    );
  }, []);

  // One key per opening: reopening during the exit animation starts from an empty palette
  // (otherwise AnimatePresence revives the leaving instance, with its query).
  const [serial, setSerial] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    // React tip: adjusting a state during rendering, from a changed prop or store value, is the
    // documented alternative to an effect (no extra render with the outdated value).
    setWasOpen(open);
    if (open) setSerial(serial + 1);
  }
  return (
    <AnimatePresence>
      {open && (
        <Palette
          key={serial}
          initial={usePalette.getState().initial}
          onClose={usePalette.getState().hide}
        />
      )}
    </AnimatePresence>
  );
}

/** A label with its matched characters highlighted. */
function Highlighted({ text, matches }: { text: string; matches?: readonly number[] }) {
  if (!matches?.length) return <>{text}</>;
  return (
    <>
      {highlightRuns(text, matches).map((run: Run, i) =>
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

function Palette({ initial, onClose }: { initial: string; onClose: () => void }) {
  const t = useT();
  const listId = useId();
  // Re-render when a preset changes the keys shown.
  useShortcutBindings((s) => s.overrides);
  const [query, setQuery] = useState(initial);
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Focus given back to where it was when the palette closes.
  const before = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const previous = before.current;
    return () => {
      // A command that opened a window keeps the focus there (the palette leaves after its
      // exit animation, once the window took the focus).
      if (document.activeElement?.closest('.modal')) return;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  // The prefix typed by a shortcut (`>`) stays before the caret, not selected. The focus is
  // given again at the next frame: opened from the editor, Monaco's edit context takes it back
  // once the key is handled.
  useEffect(() => {
    const focus = () => {
      const input = inputRef.current;
      if (!input) return;
      if (document.activeElement !== input) input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    focus();
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, []);

  const { kind, text } = useMemo(() => parseQuickQuery(query), [query]);
  const { items, status } = useQuickItems(kind, text, t);
  const active = Math.min(index, Math.max(0, items.length - 1));
  const grouped = kind === 'commands' && !text;

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    // After the closing: the command may open a window or move the focus.
    requestAnimationFrame(() => void item.run());
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const count = Math.max(1, items.length);
    const moves: Record<string, number> = {
      ArrowDown: (active + 1) % count,
      ArrowUp: (active - 1 + count) % count,
      PageDown: Math.min(count - 1, active + PAGE),
      PageUp: Math.max(0, active - PAGE),
    };
    if (e.key in moves) setIndex(moves[e.key]);
    else if ((e.key === 'Home' || e.key === 'End') && e.ctrlKey)
      setIndex(e.key === 'Home' ? 0 : count - 1);
    else if (e.key === 'Enter') run(items[active]);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      // The palette is a single field: Tab stays in it.
    } else return;
    e.preventDefault();
  };

  const label = t(kind === 'commands' ? 'ui.palette.label' : 'ui.palette.quickLabel');
  const message =
    status === 'ready' && !items.length
      ? t(kind === 'commands' ? 'ui.palette.empty' : 'ui.palette.noMatch')
      : status === 'ready'
        ? ''
        : t(`ui.palette.status.${status}`);

  return (
    <motion.div
      className="palette-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        initial={{ opacity: 0, y: -12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 500, damping: 36 }}
      >
        <div className="palette-search">
          <Search size={17} aria-hidden />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKey}
            onBlur={(e) => {
              // A click elsewhere in the palette keeps the focus in the field.
              if (e.relatedTarget === null) e.currentTarget.focus();
            }}
            placeholder={t(`ui.palette.placeholders.${kind}`)}
            spellCheck={false}
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? `${listId}-${active}` : undefined}
            aria-label={label}
          />
          <Kbd>{t('ui.keys.escape')}</Kbd>
        </div>
        <div className="palette-list" ref={listRef} id={listId} role="listbox">
          {message && (
            <div className="palette-empty" role="status">
              {message}
            </div>
          )}
          {items.map((item, i) => {
            // Group title when the group changes; with a query, results are sorted by
            // relevance: no titles.
            const showHeader = grouped && !!item.group && item.group !== items[i - 1]?.group;
            return (
              <div key={item.key} role="presentation">
                {showHeader && (
                  <div className="palette-section" role="presentation">
                    {item.group}
                  </div>
                )}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className={`palette-item${i === active ? ' active' : ''}`}
                  onMouseMove={() => i !== active && setIndex(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => run(item)}
                >
                  {/* React tip: one shared highlight (`layoutId`) slides from one row to the next. */}
                  {i === active && (
                    <motion.span
                      layoutId="palette-active"
                      className="palette-active"
                      transition={{ type: 'spring', stiffness: 700, damping: 45 }}
                    />
                  )}
                  <span className="palette-icon" aria-hidden>
                    {item.icon}
                  </span>
                  <span className="palette-label ellipsis">
                    <Highlighted text={item.label} matches={item.labelMatches} />
                  </span>
                  {item.hint && (
                    <span className="palette-hint ellipsis">
                      <Highlighted text={item.hint} matches={item.hintMatches} />
                    </span>
                  )}
                  {item.shortcut && <span className="palette-shortcut">{item.shortcut}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="palette-footer faint" aria-hidden>
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('ui.palette.navigate')}
          </span>
          <span>
            <Kbd>{t('ui.keys.enter')}</Kbd>{' '}
            {t(kind === 'commands' ? 'ui.palette.run' : 'ui.palette.go')}
          </span>
          <span>
            <Kbd>{t('ui.keys.escape')}</Kbd> {t('ui.palette.dismiss')}
          </span>
          {kind !== 'commands' && <span className="palette-modes">{t('ui.palette.modes')}</span>}
        </div>
      </motion.div>
    </motion.div>
  );
}
