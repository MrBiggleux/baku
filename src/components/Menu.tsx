// From Inkoi d5ddf2a `src/bestiaire/Menu.tsx` (keyboard opening, focus given back on close,
// Escape kept from the editor, Tab closes, Home/End; itself from Gitsune ae9906a
// `src/components/Menu.tsx`, whose submenus, separators, titles and shortcuts it keeps);
// differences: English comments, Gitsune class names (`menu-label`, `menu-shortcut`), named
// shortcuts shown for the system, separators and titles hidden from screen readers' entries,
// `tip` of an entry (a disabled entry with a tip stays focusable), opening above an element.
import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useT, type Translate } from '../i18n';
import { useMenu, type MenuEntry, type MenuItem } from '../lib/contextMenu';
import { SHORTCUTS, shortcutText, useShortcutBindings, type ShortcutId } from '../lib/shortcuts';

type Shown = Exclude<MenuItem, false | null | undefined | ''>;
const shown = (items: MenuItem[]) => items.filter(Boolean) as Shown[];

/** Text of a shortcut: a named one for this system, or the text given. */
const shortcutLabel = (shortcut: string, t: Translate) =>
  shortcut in SHORTCUTS ? shortcutText(shortcut as ShortcutId, t) : shortcut;

/** Closes the menu and gives the focus back to its origin element (if still in the page). */
function hide(restoreFocus = true) {
  const target = useMenu.getState().menu?.returnFocus;
  useMenu.getState().hide();
  if (restoreFocus && target?.isConnected) target.focus({ preventScroll: true });
}

/** Enabled entries of a panel (without those of its submenus). */
const entriesOf = (panel: Element | null) =>
  panel ? [...panel.querySelectorAll<HTMLButtonElement>(':scope > .menu-item:not(:disabled)')] : [];

/**
 * The single context menu of the application (mounted once in App); opened by `openMenu`,
 * `openMenuBelow` or `openMenuFrom` (lib/contextMenu.ts).
 */
export function ContextMenu() {
  const menu = useMenu((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  // Keeps the menu in the window.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    // Above: the laid-out height, not the one of the opening animation (scaled down).
    const y = menu.above ? menu.y - ref.current.offsetHeight : menu.y;
    setPosition({
      x: Math.max(4, Math.min(menu.x, window.innerWidth - width - 6)),
      y: Math.max(4, Math.min(y, window.innerHeight - height - 6)),
    });
  }, [menu]);

  useEffect(() => {
    if (menu?.focusFirst) entriesOf(ref.current?.firstElementChild ?? null)[0]?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof globalThis.KeyboardEvent) {
        // Arrows without an active entry: enter the menu with the keyboard.
        if (
          (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
          !ref.current?.contains(document.activeElement)
        ) {
          const entries = entriesOf(ref.current?.firstElementChild ?? null);
          (e.key === 'ArrowDown' ? entries[0] : entries.at(-1))?.focus();
          e.preventDefault();
          return;
        }
        if (e.key === 'Tab') return hide(false);
        if (e.key !== 'Escape') return;
        // Escape closes the menu and nothing else (neither the editor nor a window below).
        e.preventDefault();
        e.stopPropagation();
        return hide();
      }
      // Submenus are inside the main panel: a click in them closes nothing.
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return;
      hide(false);
    };
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  return (
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={ref}
          className="menu context-menu"
          role="menu"
          style={{ left: position.x, top: position.y }}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.08 } }}
          transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <MenuEntries items={shown(menu.items)} hide={hide} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Entries of a panel (main menu or submenu) and, when one is open, its submenu. React tip: the
 * component calls itself for the submenus (recursive rendering), each level keeping its own
 * "which submenu is open" state.
 */
function MenuEntries({
  items,
  hide,
  onBack,
}: {
  items: Shown[];
  hide: () => void;
  /** Submenu: ← closes it and gives the focus back to the parent entry. */
  onBack?: () => void;
}) {
  const t = useT();
  // Re-render when a preset changes the keys shown.
  useShortcutBindings((s) => s.overrides);
  // Open submenu: index of the entry, its button (placement reference) and whether it was
  // opened with the keyboard (the focus then goes to its first entry).
  const [open, setOpen] = useState<{
    index: number;
    anchor: HTMLButtonElement;
    byKey: boolean;
  } | null>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const panel = e.currentTarget;
    // The keys of an open submenu are handled by it (it is lower in the tree).
    if (!(e.target instanceof HTMLElement) || e.target.parentElement !== panel) return;
    const entries = entriesOf(panel);
    const current = entries.indexOf(e.target as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      entries[(current + step + entries.length) % entries.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      (e.key === 'Home' ? entries[0] : entries.at(-1))?.focus();
    } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
      const button = e.target as HTMLButtonElement;
      const index = Number(button.dataset.index);
      const item = items[index];
      if (typeof item !== 'object' || !item.children) return;
      setOpen({ index, anchor: button, byKey: true });
    } else if (e.key === 'ArrowLeft' && onBack) {
      onBack();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="menu-entries" onKeyDown={onKeyDown}>
      {items.map((item, i) => {
        if (item === '-') return <div key={i} className="menu-sep" role="separator" />;
        if (typeof item === 'string') {
          return (
            <div key={i} className="menu-title" role="presentation">
              {item.slice(1)}
            </div>
          );
        }
        const sub = !!item.children;
        const isOpen = open?.index === i;
        const shortcut = item.shortcut ? shortcutLabel(item.shortcut, t) : '';
        return (
          <button
            key={i}
            data-index={i}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-haspopup={sub || undefined}
            aria-expanded={sub ? isOpen : undefined}
            className={`menu-item${item.danger ? ' danger' : ''}${isOpen ? ' open' : ''}`}
            // With a tip, a disabled entry stays reachable (hover, keyboard) to explain itself.
            disabled={item.disabled && !item.tip}
            aria-disabled={item.disabled || undefined}
            data-tip={item.tip}
            onMouseEnter={(e) => {
              // Hovering also moves the focus: the keyboard resumes where the mouse is.
              e.currentTarget.focus({ preventScroll: true });
              setOpen(sub ? { index: i, anchor: e.currentTarget, byKey: false } : null);
            }}
            onClick={(e) => {
              if (item.disabled) return;
              if (sub) return setOpen({ index: i, anchor: e.currentTarget, byKey: false });
              hide();
              item.onClick?.();
            }}
          >
            <span className="menu-icon" aria-hidden>
              {item.icon}
            </span>
            <span className="menu-label" title={item.label}>
              {item.label}
            </span>
            {shortcut && <span className="menu-shortcut">{shortcut}</span>}
            {sub && <ChevronRight size={14} className="menu-sub-arrow" aria-hidden />}
          </button>
        );
      })}
      <AnimatePresence>
        {open && typeof items[open.index] === 'object' && (
          <SubMenu
            key={open.index}
            anchor={open.anchor}
            items={shown((items[open.index] as MenuEntry).children ?? [])}
            focusFirst={open.byKey}
            hide={hide}
            onBack={() => {
              setOpen(null);
              open.anchor.focus();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Submenu, placed right of its entry (left when there is no room) and kept in the window. It is
 * inside the parent panel (absolutely positioned relative to it), so a click in it counts as a
 * click in the menu.
 */
function SubMenu({
  anchor,
  items,
  focusFirst,
  hide,
  onBack,
}: {
  anchor: HTMLButtonElement;
  items: Shown[];
  focusFirst: boolean;
  hide: () => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; flip: boolean } | null>(
    null,
  );

  useLayoutEffect(() => {
    const panel = ref.current;
    const parent = panel?.offsetParent as HTMLElement | null;
    if (!panel || !parent) return;
    const item = anchor.getBoundingClientRect();
    const box = parent.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel;
    const flip = item.right + width + 6 > window.innerWidth;
    const x = flip ? item.left - width - 2 : item.right + 2;
    const y = Math.max(4, Math.min(item.top - 6, window.innerHeight - height - 6));
    setPosition({
      left: x - box.left - parent.clientLeft,
      top: y - box.top - parent.clientTop,
      flip,
    });
  }, [anchor, items]);

  useEffect(() => {
    if (focusFirst && position) entriesOf(ref.current?.firstElementChild ?? null)[0]?.focus();
  }, [focusFirst, position]);

  return (
    <motion.div
      ref={ref}
      className="menu context-menu submenu"
      role="menu"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
        transformOrigin: position?.flip ? 'top right' : 'top left',
      }}
      initial={{ opacity: 0, x: -4 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.06 } }}
      transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <MenuEntries items={items} hide={hide} onBack={onBack} />
    </motion.div>
  );
}
