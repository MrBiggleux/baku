import { Check } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Minimal menu of the dock (tab menu, panels menu), local until the UI kit's `Menu` exists:
 * replace it then. Keyboard: arrows, Home / End, Enter or Space, Escape (focus goes back to
 * where it was), Tab closes; a click outside closes it.
 */

export interface DockMenuItem {
  label: string;
  icon?: ReactNode;
  /** Check box item (`menuitemcheckbox`), checked or not. */
  checked?: boolean;
  disabled?: boolean;
  /** Discreet text at the end of the line (zone of a panel…). */
  hint?: string;
  /** The menu stays open after the choice (toggle several panels in a row). */
  keepOpen?: boolean;
  onSelect: () => void;
}

export type DockMenuEntry = DockMenuItem | 'separator';

export function DockMenu({
  title,
  items,
  at,
  onClose,
}: {
  title?: string;
  items: DockMenuEntry[];
  /** Position of the top left corner (window coordinates), kept inside the window. */
  at: { x: number; y: number };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);
  // React tip: the element that had the focus, read once at the first render (lazy
  // `useState`), to give it back when the menu closes.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  // React tip: `useLayoutEffect` runs after the DOM is built but before the browser paints:
  // the menu is measured and moved inside the window without flickering.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    setPosition({
      x: Math.max(4, Math.min(at.x, window.innerWidth - rect.width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - rect.height - 4)),
    });
    menu.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus();
  }, [at]);

  useLayoutEffect(() => {
    // The opener toggles the menu itself (a click on it must not close then reopen it).
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !opener?.contains(target)) onClose();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, opener]);

  const close = () => {
    onClose();
    opener?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const enabled = [
      ...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? []),
    ];
    const index = enabled.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => enabled[(i + enabled.length) % enabled.length]?.focus();
    if (e.key === 'ArrowDown') focus(index + 1);
    else if (e.key === 'ArrowUp') focus(index - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(enabled.length - 1);
    else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') onClose();
    else return;
    if (e.key !== 'Tab') e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <div
      ref={ref}
      className="dock-menu"
      role="menu"
      aria-label={title}
      style={{ left: position.x, top: position.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {title && (
        <div className="dock-menu-title" aria-hidden>
          {title}
        </div>
      )}
      {items.map((item, i) =>
        item === 'separator' ? (
          <div key={`separator-${i}`} className="dock-menu-separator" role="separator" />
        ) : (
          <button
            key={item.label}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            className="dock-menu-item"
            disabled={item.disabled}
            tabIndex={-1}
            onClick={() => {
              item.onSelect();
              if (!item.keepOpen) close();
            }}
          >
            <span className="dock-menu-icon" aria-hidden>
              {item.checked ? <Check size={14} /> : item.icon}
            </span>
            <span className="dock-menu-label">{item.label}</span>
            {item.hint && <span className="dock-menu-hint">{item.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
