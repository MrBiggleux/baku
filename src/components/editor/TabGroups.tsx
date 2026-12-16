// Tab groups of the editor area (lib/tabGroups.ts, store/tabGroups.ts): the coloured label of a
// group in a tab strip, the bubble that edits it (name, colour), the "Tab group" submenu of a
// tab and the palette commands (tabGroupActions.tsx).
//
// The bubble comes from Gitsune 261099d `src/components/TabStrip.tsx` (`GroupEditor`);
// differences: English comments, opened from Baku's tabs and menus, colours as a radio group
// navigated with the arrows, the focus given back on close, read-only name of automatic groups.
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Ungroup } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { openMenu } from '../../lib/contextMenu';
import {
  TAB_GROUP_COLORS,
  colorOfKey,
  type TabGroupColor,
  type TabGroupInfo,
} from '../../lib/tabGroups';
import { useTabGroups } from '../../store/tabGroups';
import { chipKey, editTabGroup, groupActions } from './tabGroupActions';

const nameOf = (group: TabGroupInfo, unnamed: string) => group.name || unnamed;

interface ChipProps {
  tabId: string;
  root: string;
  groupId: string;
  group: TabGroupInfo;
  count: number;
  collapsed: boolean;
}

/**
 * Label of a group in a tab strip: its colour and name, its count when collapsed. Click
 * collapses or expands, double click edits, right click opens its menu. Out of the keyboard
 * order (a tab strip holds only tabs): the same actions are in the tabs' "Tab group" submenu.
 */
export function TabGroupChip({ tabId, root, groupId, group, count, collapsed }: ChipProps) {
  const t = useT();
  const name = group.name || (collapsed ? '' : null);
  return (
    <motion.div
      layout="position"
      className={`tab-group-chip${collapsed ? ' collapsed' : ''}${group.manual ? '' : ' auto'}`}
      style={{ '--group': `var(--tg-${group.color})` } as CSSProperties}
      data-tab-group={chipKey(tabId, groupId, group.key)}
      aria-hidden
      title={[
        nameOf(group, t('groups.tabs.unnamed')),
        t('groups.tabs.count', { count }),
        t('groups.tabs.chipTip'),
      ].join(' · ')}
      onClick={() => useTabGroups.getState().toggle(root, group.key)}
      onDoubleClick={(e) => {
        // The first click of the double click collapsed it: back as it was.
        useTabGroups.getState().toggle(root, group.key);
        editTabGroup(tabId, root, groupId, group, e.currentTarget);
      }}
      onContextMenu={(e) =>
        openMenu(e, groupActions(tabId, root, groupId, group, e.currentTarget as HTMLElement))
      }
      // Pointer down on the label: not a drag of the strip, no focus taken from the editor.
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.preventDefault()}
    >
      {name !== null && <span className="tab-group-name ellipsis">{name}</span>}
      {collapsed && <span className="tab-group-count">{count}</span>}
    </motion.div>
  );
}

/**
 * Bubble of a group (one for the editor area): name (made by hand) and colour, collapse,
 * ungroup. Closed by Escape, Enter or a click outside; the focus goes back to the tab.
 */
export function TabGroupEditor() {
  const t = useT();
  const editor = useTabGroups((s) => s.editor);
  const groups = useTabGroups((s) => (editor ? s.byRoot[editor.root] : undefined));
  const auto = useTabGroups((s) => s.auto);
  const ref = useRef<HTMLDivElement>(null);
  const manual = groups?.manual.find((m) => m.id === editor?.key);
  const current: TabGroupColor = editor
    ? (manual?.color ?? groups?.colors[editor.key] ?? colorOfKey(editor.key))
    : 'grey';

  useEffect(() => {
    if (!editor) return;
    const close = (back: boolean) => {
      useTabGroups.getState().closeEditor();
      if (back) editor.returnFocus?.focus();
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close(true);
    };
    const onResize = () => close(false);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [editor]);

  // A group made by hand removed meanwhile (automatic keys have a `:`).
  if (editor && !manual && !editor.key.includes(':')) return null;
  const s = useTabGroups.getState();
  const close = () => {
    s.closeEditor();
    editor?.returnFocus?.focus();
  };
  const collapsed = !!editor && !!groups?.collapsed.includes(editor.key);

  const onColorsKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || !editor) return;
    e.preventDefault();
    const index = TAB_GROUP_COLORS.indexOf(current);
    const next = (index + step + TAB_GROUP_COLORS.length) % TAB_GROUP_COLORS.length;
    s.setColor(editor.root, editor.key, TAB_GROUP_COLORS[next]);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  const left = editor ? Math.max(8, Math.min(editor.anchor.left, window.innerWidth - 268)) : 0;
  return (
    <AnimatePresence>
      {editor && (
        <motion.div
          ref={ref}
          key={editor.key}
          className="popover tab-group-editor"
          role="dialog"
          aria-label={manual ? t('groups.tabs.name') : t('groups.tabs.automatic')}
          style={{ left, top: editor.anchor.bottom + 6 }}
          onKeyDown={(e) => {
            // Enter validates, even from a colour (its click is already done).
            if (e.key === 'Enter') {
              e.preventDefault();
              close();
            }
          }}
          initial={{ opacity: 0, y: -6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {manual ? (
            <input
              className="input"
              autoFocus
              aria-label={t('groups.tabs.name')}
              value={manual.name}
              placeholder={t('groups.tabs.namePlaceholder')}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => s.rename(editor.root, manual.id, e.target.value)}
              onBlur={(e) => s.rename(editor.root, manual.id, e.target.value.trim())}
            />
          ) : (
            <div className="tab-group-editor-title">
              <span className="tab-group-editor-kind">
                {t('groups.tabs.automatic')} · {t(`groups.tabs.modes.${auto}`)}
              </span>
              <strong className="ellipsis">{editor.name}</strong>
            </div>
          )}
          <div
            className="tab-group-colors"
            role="radiogroup"
            aria-label={t('groups.tabs.color')}
            onKeyDown={onColorsKey}
          >
            {TAB_GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === current}
                aria-label={t(`groups.tabs.colors.${c}`)}
                // React tip: a "roving tabindex": only the chosen colour is in the Tab order.
                tabIndex={c === current ? 0 : -1}
                autoFocus={!manual && c === current}
                className={`tab-group-color${c === current ? ' selected' : ''}`}
                style={{ '--swatch': `var(--tg-${c})` } as CSSProperties}
                data-tip={t(`groups.tabs.colors.${c}`)}
                onClick={() => s.setColor(editor.root, editor.key, c)}
              >
                {c === current && <Check size={12} strokeWidth={3} aria-hidden />}
              </button>
            ))}
          </div>
          <div className="tab-group-editor-actions">
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                s.toggle(editor.root, editor.key);
                close();
              }}
            >
              <ChevronDown size={15} className={collapsed ? 'rotate-up' : undefined} aria-hidden />
              {t(collapsed ? 'groups.tabs.expand' : 'groups.tabs.collapse')}
            </button>
            {manual && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  s.ungroup(editor.root, manual.id);
                  close();
                }}
              >
                <Ungroup size={15} aria-hidden />
                {t('groups.tabs.ungroup')}
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
