// From Inkoi d5ddf2a `src/bestiaire/contextMenu.ts` (itself from Gitsune ae9906a
// `src/components/Menu.tsx`); differences: English comments, `shortcut` can name a shortcut of
// lib/shortcuts.ts (shown for the system and the active preset), `tip` on an entry, focus given
// back to another element than the anchor (`openMenuFrom`).
import type { ReactNode } from 'react';
import { create } from 'zustand';
import type { ShortcutId } from './shortcuts';

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  /**
   * Shortcut shown at the right: a named shortcut (`'save'`, shown as ⌘S or Ctrl+S) or a text.
   * Shown only: the shortcut itself is handled elsewhere (commands, editor).
   */
  shortcut?: ShortcutId | (string & {});
  danger?: boolean;
  disabled?: boolean;
  /**
   * Tooltip of the entry (why it is disabled, "coming in v1"). A disabled entry with a tip
   * stays focusable (`aria-disabled`), so the tip shows on hover and with the keyboard.
   */
  tip?: string;
  /** Optional for an entry that opens a submenu (`children`). */
  onClick?: () => void;
  /** Submenu: opened on hover, on click or with →; closed with ←. */
  children?: MenuItem[];
}

/** `'-'`: separator; a string starting with `#`: section title; falsy values are skipped. */
export type MenuItem = MenuEntry | '-' | `#${string}` | false | null | undefined | '';

interface OpenMenu {
  x: number;
  y: number;
  items: MenuItem[];
  /** Opened with the keyboard: the focus goes directly to the first entry. */
  focusFirst: boolean;
  /** Element that gets the focus back on close. */
  returnFocus: HTMLElement | null;
  /** `y` is the bottom of the menu (opened above a status bar item). */
  above?: boolean;
}

interface MenuState {
  menu: OpenMenu | null;
  show: (menu: OpenMenu) => void;
  hide: () => void;
}

/** The single context menu of the application (shown by `ContextMenu`, components/Menu.tsx). */
export const useMenu = create<MenuState>()((set) => ({
  menu: null,
  show: (menu) => set({ menu }),
  hide: () => set({ menu: null }),
}));

const activeElement = () =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;

/** Opens a context menu at the position of the event (right click). */
export function openMenu(
  event: { clientX: number; clientY: number; preventDefault: () => void },
  items: MenuItem[],
) {
  event.preventDefault();
  useMenu.getState().show({
    x: event.clientX,
    y: event.clientY,
    items,
    focusFirst: false,
    returnFocus: activeElement(),
  });
}

/** Opens a menu below a button. With `focusFirst` (opened with the keyboard), focus on the first entry. */
export function openMenuBelow(element: HTMLElement, items: MenuItem[], focusFirst = false) {
  const rect = element.getBoundingClientRect();
  useMenu.getState().show({
    x: rect.left,
    y: rect.bottom + 4,
    items,
    focusFirst,
    returnFocus: element,
  });
}

/**
 * Opens a menu above an element (status bar items, issue #63). With `focusFirst` (opened with
 * the keyboard), focus on the first entry.
 */
export function openMenuAbove(element: HTMLElement, items: MenuItem[], focusFirst = false) {
  const rect = element.getBoundingClientRect();
  useMenu.getState().show({
    x: rect.left,
    y: rect.top - 4,
    items,
    focusFirst,
    returnFocus: element,
    above: true,
  });
}

/**
 * Opens a menu with the keyboard on an element (Menu key, Shift+F10): at the top left of the
 * element, focus on the first entry, given back to the element on close (or to `returnFocus`:
 * the tree of a row that is not focusable itself, `aria-activedescendant`).
 */
export function openMenuFrom(element: HTMLElement, items: MenuItem[], returnFocus = element) {
  const rect = element.getBoundingClientRect();
  useMenu.getState().show({
    x: rect.left + 12,
    y: rect.top + 12,
    items,
    focusFirst: true,
    returnFocus,
  });
}

/** Key that opens a context menu with the keyboard: Menu key or Shift+F10. */
export const isMenuKey = (e: { key: string; shiftKey: boolean }) =>
  e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10');
