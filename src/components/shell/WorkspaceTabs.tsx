// Main tabs of the title bar: one per workspace (ADR 0009, like Rider on macOS). Inspired by
// Gitsune ae9906a `src/components/TabStrip.tsx` (repositories in tabs); differences: no tab
// groups yet, pointer-event drag to reorder, workspace kinds as icons.
import { FileCode2, Folder, Home, Layers, Loader2, Plus, TriangleAlert, X } from 'lucide-react';
import { memo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '../../i18n';
import { openMenu, openMenuFrom } from '../../lib/contextMenu';
import type { WorkspaceKind } from '../../lib/types';
import { useSettings } from '../../store/settings';
import { useActiveTab, useWorkspace, type WorkspaceTab } from '../../store/workspace';

const KIND_ICONS: Record<WorkspaceKind, typeof Folder> = {
  folder: Folder,
  sln: Layers,
  slnx: Layers,
  project: FileCode2,
};

/** Name shown for a tab: workspace name, file name of the path while opening, or "Start". */
function tabName(tab: WorkspaceTab, start: string) {
  if (tab.workspace) return tab.workspace.name;
  if (!tab.path) return start;
  const file = tab.path.split(/[\\/]/).filter(Boolean).pop() ?? tab.path;
  return file.replace(/\.(slnx?|[cfv]sproj|vbproj)$/i, '');
}

export function WorkspaceTabs() {
  const enabled = useSettings((s) => s.workspaceTabs);
  // React tip: two components rather than an early return before hooks: the hooks of a
  // component must run in the same order on every render.
  return enabled ? <TabStrip /> : <SingleWorkspace />;
}

/** Main tabs switched off: the name of the only workspace, as a single window title. */
function SingleWorkspace() {
  const t = useT();
  const tab = useActiveTab();
  return (
    <div className="ws-tabs">
      <span className="ws-single ellipsis" title={tab.path ?? undefined}>
        {tabName(tab, 'Baku')}
      </span>
      {tab.path && (
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('shell.title.closeWorkspace')}
          data-tip={t('shell.title.closeWorkspace')}
          onClick={() => useWorkspace.getState().close(tab.id)}
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

function TabStrip() {
  const t = useT();
  const tabs = useWorkspace((s) => s.tabs);
  const activeId = useWorkspace((s) => s.activeId);
  const strip = useRef<HTMLDivElement>(null);
  // Tab being dragged and its target index (drop marker); pointer events only, never HTML5
  // drag and drop (intercepted by the Tauri window on Windows and macOS).
  const [drag, setDrag] = useState<{ id: string; x: number; target: number | null } | null>(null);

  const targetIndex = (clientX: number) => {
    const items = [...(strip.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const index = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return clientX < r.left + r.width / 2;
    });
    return index < 0 ? items.length : index;
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>, id: string) => {
    if (e.button !== 0) return;
    setDrag({ id, x: e.clientX, target: null });
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!drag) return;
    if (drag.target === null && Math.abs(e.clientX - drag.x) < 6) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ ...drag, target: targetIndex(e.clientX) });
  };
  const onPointerUp = () => {
    if (drag && drag.target !== null) {
      const from = tabs.findIndex((tab) => tab.id === drag.id);
      useWorkspace.getState().move(drag.id, drag.target > from ? drag.target - 1 : drag.target);
    }
    setDrag(null);
  };

  const menuItems = (tab: WorkspaceTab) => {
    const s = useWorkspace.getState();
    return [
      { label: t('shell.tabs.newTab'), shortcut: 'newWorkspaceTab', onClick: s.newTab },
      '-' as const,
      {
        label: t('shell.tabs.close'),
        shortcut: 'closeWorkspaceTab',
        onClick: () => s.close(tab.id),
      },
      {
        label: t('shell.tabs.closeOthers'),
        disabled: tabs.length < 2,
        onClick: () => s.closeOthers(tab.id),
      },
    ];
  };

  // Keyboard: arrows move between tabs (roving focus), Delete closes, Shift+F10 opens the menu.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, tab: WorkspaceTab, index: number) => {
    const focusTab = (i: number) => {
      const items = strip.current?.querySelectorAll<HTMLElement>('[role="tab"]');
      const next = items?.[(i + tabs.length) % tabs.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') focusTab(index + 1);
    else if (e.key === 'ArrowLeft') focusTab(index - 1);
    else if (e.key === 'Delete') useWorkspace.getState().close(tab.id);
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
      openMenuFrom(e.currentTarget, menuItems(tab));
    else return;
    e.preventDefault();
  };

  return (
    <div className="ws-tabs">
      <div
        ref={strip}
        className="ws-tabs-strip"
        role="tablist"
        aria-label={t('shell.tabs.label')}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        {tabs.map((tab, index) => (
          <WorkspaceTabItem
            key={tab.id}
            tab={tab}
            active={tab.id === activeId}
            name={tabName(tab, t('shell.tabs.start'))}
            dropBefore={drag?.target === index}
            dropAfter={drag?.target === tabs.length && index === tabs.length - 1}
            dragging={drag?.id === tab.id && drag.target !== null}
            closeLabel={t('shell.tabs.close')}
            onPointerDown={onPointerDown}
            onKeyDown={(e) => onKeyDown(e, tab, index)}
            onContextMenu={(e) => openMenu(e, menuItems(tab))}
          />
        ))}
      </div>
      <button
        type="button"
        className="icon-btn small ws-tabs-new"
        aria-label={t('shell.tabs.newTab')}
        data-tip={t('shell.tabs.newTab')}
        onClick={() => useWorkspace.getState().newTab()}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

interface ItemProps {
  tab: WorkspaceTab;
  active: boolean;
  name: string;
  dropBefore: boolean;
  dropAfter: boolean;
  dragging: boolean;
  closeLabel: string;
  onPointerDown: (e: PointerEvent<HTMLElement>, id: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
}

// React tip: `memo` + props compared one by one: a tab re-renders only when its own data,
// its active state or the drop marker next to it changes.
const WorkspaceTabItem = memo(function WorkspaceTabItem(props: ItemProps) {
  const { tab, active, name } = props;
  const Icon = tab.opening
    ? Loader2
    : tab.error
      ? TriangleAlert
      : tab.workspace
        ? KIND_ICONS[tab.workspace.kind]
        : Home;
  const classes = [
    'ws-tab',
    active && 'active',
    props.dropBefore && 'drop-before',
    props.dropAfter && 'drop-after',
    props.dragging && 'dragging',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      role="tab"
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      className={classes}
      title={tab.path ?? undefined}
      onClick={() => useWorkspace.getState().activate(tab.id)}
      onPointerDown={(e) => props.onPointerDown(e, tab.id)}
      // Middle click closes, as in browsers and IDEs.
      onAuxClick={(e) => {
        if (e.button === 1) useWorkspace.getState().close(tab.id);
      }}
      onKeyDown={props.onKeyDown}
      onContextMenu={props.onContextMenu}
    >
      <Icon size={14} className={tab.opening ? 'ws-tab-icon spin' : 'ws-tab-icon'} />
      <span className="ws-tab-name ellipsis">{name}</span>
      <button
        type="button"
        className="ws-tab-close"
        tabIndex={-1}
        aria-label={props.closeLabel}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          useWorkspace.getState().close(tab.id);
        }}
      >
        <X size={12} />
      </button>
    </div>
  );
});
