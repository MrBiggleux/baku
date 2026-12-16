// Main tabs of the title bar: one per workspace (ADR 0009, like Rider on macOS). Inspired by
// Gitsune ae9906a `src/components/TabStrip.tsx` (repositories in tabs); differences: no tab
// groups yet, pointer-event drag to reorder, workspace kinds as icons, a workspace named in
// Baku (double click, F2 or the menu: an alias, never written to disk).
import {
  FileCode2,
  Folder,
  Home,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react';
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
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

/**
 * Own name of a tab: workspace name, file name of the path while opening, or "Start". The alias
 * given in Baku, if any, replaces it (`aliases`).
 */
function ownName(tab: WorkspaceTab, start: string) {
  if (tab.workspace) return tab.workspace.name;
  if (!tab.path) return start;
  const file = tab.path.split(/[\\/]/).filter(Boolean).pop() ?? tab.path;
  return file.replace(/\.(slnx?|[cfv]sproj|vbproj)$/i, '');
}

/** Key of a tab's alias: its workspace's path (the path it opens while opening). */
const aliasKey = (tab: WorkspaceTab) => tab.workspace?.path ?? tab.path;

/** Menu entries naming a workspace in Baku (main tab, single title). */
function nameItems(tab: WorkspaceTab, t: ReturnType<typeof useT>) {
  const key = aliasKey(tab);
  if (!key) return [];
  const s = useWorkspace.getState();
  return [
    {
      label: t('shell.tabs.rename'),
      icon: <Pencil size={14} />,
      onClick: () => s.setRenaming(tab.id),
    },
    key in s.aliases && {
      label: t('shell.tabs.resetName', { name: ownName(tab, '') }),
      icon: <RotateCcw size={14} />,
      onClick: () => s.setAlias(key, null),
    },
  ];
}

/** Tooltip of a tab: its path, and its own name when it is named in Baku. */
function tipOf(tab: WorkspaceTab, alias: string | undefined, t: ReturnType<typeof useT>) {
  if (!tab.path) return undefined;
  return alias ? t('shell.tabs.aliasTip', { path: tab.path, name: ownName(tab, '') }) : tab.path;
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
  const key = aliasKey(tab);
  const alias = useWorkspace((s) => (key ? s.aliases[key] : undefined));
  const renaming = useWorkspace((s) => s.renamingId === tab.id);
  const name = alias ?? ownName(tab, 'Baku');
  return (
    <div className="ws-tabs">
      {renaming && key ? (
        <NameInput tab={tab} name={name} />
      ) : (
        <span
          className="ws-single ellipsis"
          title={tipOf(tab, alias, t)}
          onDoubleClick={() => key && useWorkspace.getState().setRenaming(tab.id)}
          onContextMenu={(e) => {
            const items = nameItems(tab, t);
            if (items.length) openMenu(e, items);
          }}
        >
          {name}
        </span>
      )}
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
  const aliases = useWorkspace((s) => s.aliases);
  const renamingId = useWorkspace((s) => s.renamingId);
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
      ...nameItems(tab, t),
      !!aliasKey(tab) && ('-' as const),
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
    else if (e.key === 'F2' && aliasKey(tab)) useWorkspace.getState().setRenaming(tab.id);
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
        {tabs.map((tab, index) => {
          const key = aliasKey(tab);
          const alias = key ? aliases[key] : undefined;
          return (
            <WorkspaceTabItem
              key={tab.id}
              tab={tab}
              active={tab.id === activeId}
              name={alias ?? ownName(tab, t('shell.tabs.start'))}
              tip={tipOf(tab, alias, t)}
              renaming={tab.id === renamingId && !!key}
              dropBefore={drag?.target === index}
              dropAfter={drag?.target === tabs.length && index === tabs.length - 1}
              dragging={drag?.id === tab.id && drag.target !== null}
              closeLabel={t('shell.tabs.close')}
              onPointerDown={onPointerDown}
              onKeyDown={(e) => onKeyDown(e, tab, index)}
              onContextMenu={(e) => openMenu(e, menuItems(tab))}
            />
          );
        })}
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
  tip: string | undefined;
  /** The name is being edited in place. */
  renaming: boolean;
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
      title={props.tip}
      onClick={() => useWorkspace.getState().activate(tab.id)}
      onDoubleClick={() => {
        if (aliasKey(tab)) useWorkspace.getState().setRenaming(tab.id);
      }}
      onPointerDown={(e) => props.onPointerDown(e, tab.id)}
      // Middle click closes, as in browsers and IDEs.
      onAuxClick={(e) => {
        if (e.button === 1) useWorkspace.getState().close(tab.id);
      }}
      onKeyDown={props.onKeyDown}
      onContextMenu={props.onContextMenu}
    >
      <Icon size={14} className={tab.opening ? 'ws-tab-icon spin' : 'ws-tab-icon'} />
      {props.renaming ? (
        <NameInput tab={tab} name={name} />
      ) : (
        <span className="ws-tab-name ellipsis">{name}</span>
      )}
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

/**
 * The name of a workspace edited in place: Enter or leaving the field keeps it, Escape cancels,
 * an empty name gives the workspace its own name back. Focus returns to the tab.
 */
function NameInput({ tab, name }: { tab: WorkspaceTab; name: string }) {
  const t = useT();
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  // Set once the edition ends: the blur that follows does nothing.
  const finished = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const end = (keep: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const s = useWorkspace.getState();
    const key = aliasKey(tab);
    if (keep && key) {
      const clean = value.trim();
      // The workspace's own name is not an alias: it would hide a later rename of the file.
      s.setAlias(key, clean === ownName(tab, '') ? null : clean);
    }
    s.setRenaming(null);
    const owner = input.current?.closest<HTMLElement>('[role="tab"]');
    requestAnimationFrame(() => owner?.focus());
  };

  return (
    <input
      ref={input}
      className="ws-tab-input"
      value={value}
      aria-label={t('shell.tabs.renameLabel')}
      spellCheck={false}
      maxLength={80}
      onChange={(e) => setValue(e.target.value)}
      // React tip: the tab also listens to these events (activation, drag, arrows); stopping
      // them here keeps the clicks, the selection and the keys in the field.
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          end(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          end(false);
        }
      }}
      onBlur={() => end(true)}
    />
  );
}
