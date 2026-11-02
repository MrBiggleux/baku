// From Gitsune ae9906a `src/components/CommandPalette.tsx`; differences: English comments,
// generic: the commands come from the registry (lib/commands.ts, scoring tested there) instead of
// Gitsune's built-in Git actions, groups as section titles, named shortcuts shown for the system,
// listbox semantics on the input (`aria-activedescendant`), Home/End/PageUp/PageDown, the
// "Show all commands" command registered by the host.
import { AnimatePresence, motion } from 'motion/react';
import { Command as CommandIcon, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../i18n';
import {
  rankCommands,
  registerCommands,
  textOf,
  useCommandRegistry,
  usePalette,
  type Command,
} from '../lib/commands';
import { shortcutText, useShortcutBindings } from '../lib/shortcuts';
import { Kbd } from './ui';

/** Rows moved by PageUp / PageDown. */
const PAGE = 8;

/**
 * Command palette (Ctrl+Shift+P, ⇧⌘P): fuzzy search among the registered commands. Mounted once
 * in App; opened by `usePalette.getState().show()` or the `commandPalette` command it registers.
 */
export function CommandPalette() {
  const open = usePalette((s) => s.open);

  // React tip: `registerCommands` returns the unregistering function, which is the cleanup of
  // the effect.
  useEffect(() => {
    return registerCommands({
      id: 'workbench.commandPalette',
      label: (t) => t('ui.palette.open'),
      icon: <CommandIcon size={15} />,
      shortcut: 'commandPalette',
      // The shortcut toggles the palette, as in VS Code.
      run: () => {
        const palette = usePalette.getState();
        if (palette.open) palette.hide();
        else palette.show();
      },
    });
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
      {open && <Palette key={serial} onClose={usePalette.getState().hide} />}
    </AnimatePresence>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const listId = useId();
  const commands = useCommandRegistry((s) => s.commands);
  // Re-render when a preset changes the keys shown.
  useShortcutBindings((s) => s.overrides);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // Focus given back to where it was when the palette closes.
  const before = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const previous = before.current;
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const results = useMemo(() => rankCommands(commands, query, t), [commands, query, t]);
  const active = Math.min(index, Math.max(0, results.length - 1));
  const grouped = !query.trim();

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    // After the closing: the command may open a window or move the focus.
    requestAnimationFrame(() => void command.run());
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const count = Math.max(1, results.length);
    const moves: Record<string, number> = {
      ArrowDown: (active + 1) % count,
      ArrowUp: (active - 1 + count) % count,
      PageDown: Math.min(count - 1, active + PAGE),
      PageUp: Math.max(0, active - PAGE),
    };
    if (e.key in moves) setIndex(moves[e.key]);
    else if ((e.key === 'Home' || e.key === 'End') && e.ctrlKey)
      setIndex(e.key === 'Home' ? 0 : count - 1);
    else if (e.key === 'Enter') run(results[active]);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      // The palette is a single field: Tab stays in it.
    } else return;
    e.preventDefault();
  };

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
        aria-label={t('ui.palette.label')}
        initial={{ opacity: 0, y: -12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 500, damping: 36 }}
      >
        <div className="palette-search">
          <Search size={17} aria-hidden />
          <input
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
            placeholder={t('ui.palette.placeholder')}
            spellCheck={false}
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
            aria-label={t('ui.palette.label')}
          />
          <Kbd>{t('ui.keys.escape')}</Kbd>
        </div>
        <div className="palette-list" ref={listRef} id={listId} role="listbox">
          {results.length === 0 && (
            <div className="palette-empty" role="status">
              {t('ui.palette.empty')}
            </div>
          )}
          {results.map((c, i) => {
            // Group title when the group changes; with a query, results are sorted by
            // relevance: no titles.
            const group = textOf(c.group, t);
            const showHeader = grouped && !!group && group !== textOf(results[i - 1]?.group, t);
            const hint = textOf(c.hint, t);
            const shortcut = c.shortcut ? shortcutText(c.shortcut, t) : '';
            return (
              <div key={c.id} role="presentation">
                {showHeader && (
                  <div className="palette-section" role="presentation">
                    {group}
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
                  onClick={() => run(c)}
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
                    {c.icon}
                  </span>
                  <span className="palette-label ellipsis">{textOf(c.label, t)}</span>
                  {hint && <span className="palette-hint ellipsis">{hint}</span>}
                  {shortcut && <span className="palette-shortcut">{shortcut}</span>}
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
            <Kbd>{t('ui.keys.enter')}</Kbd> {t('ui.palette.run')}
          </span>
          <span>
            <Kbd>{t('ui.keys.escape')}</Kbd> {t('ui.palette.dismiss')}
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}
