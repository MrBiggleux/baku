// Tab groups of the editor area: what the tab strip shows (`useTabSlots`), the "Tab group"
// submenu of a tab, the actions on a group and the palette commands (TabGroups.tsx draws them).
import { Check, ChevronDown, Group, Ungroup, X } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import { t as translate } from '../../i18n';
import type { Command } from '../../lib/commands';
import type { MenuItem } from '../../lib/contextMenu';
import { closeGroupDocuments } from '../../lib/editorActions';
import {
  AUTO_GROUPINGS,
  arrangeTabs,
  autoGroupOf,
  type TabGroupColor,
  type TabGroupInfo,
} from '../../lib/tabGroups';
import type { SolutionNode } from '../../lib/types';
import { useEditors } from '../../store/editors';
import { groupInfo, useTabGroups, type RootTabGroups } from '../../store/tabGroups';
import { useWorkspace } from '../../store/workspace';

const NO_NODES: readonly SolutionNode[] = [];

const nodesOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((t) => t.id === tabId)?.workspace?.solution.nodes ?? NO_NODES;

/** Group of a document as shown now (menus, commands: outside of React). */
export function currentGroup(tabId: string, root: string, path: string): TabGroupInfo | null {
  const s = useTabGroups.getState();
  return groupInfo(s.of(root), path, autoGroupOf(path, s.auto, nodesOf(tabId)));
}

const nameOf = (group: TabGroupInfo) => group.name || translate('groups.tabs.unnamed');

/**
 * Slots of a tab strip (labels and tabs), recomputed when the groups, the grouping, the solution
 * or the attached folders change.
 */
export function useTabSlots(
  tabId: string,
  root: string,
  paths: readonly string[],
  pinned: (path: string) => boolean,
  active: string | null,
) {
  const auto = useTabGroups((s) => s.auto);
  const groups = useTabGroups((s) => s.byRoot[root]);
  const workspace = useWorkspace((s) => s.tabs.find((t) => t.id === tabId)?.workspace);
  const nodes = workspace?.solution.nodes ?? NO_NODES;
  const attached = workspace?.attached;
  return useMemo(() => {
    const own: RootTabGroups = groups ?? { manual: [], colors: {}, collapsed: [] };
    // `attached` is read by `autoGroupOf` through lib/locations.ts: a dependency all the same.
    void attached;
    return arrangeTabs(paths, {
      pinned,
      groupOf: (path) => groupInfo(own, path, autoGroupOf(path, auto, nodes)),
      collapsed: (key) => own.collapsed.includes(key),
      active,
    });
  }, [paths, pinned, active, auto, groups, nodes, attached]);
}

/** `data-tab-group` of a label: its strip and its group, to anchor the bubble on it. */
export const chipKey = (tabId: string, groupId: string, key: string) =>
  `${tabId}|${groupId}|${key}`;

/**
 * Opens the bubble of a group on its label in the strip of `groupId` (or on `fallback`, a tab
 * whose automatic group has no label). Waits a frame for a group just made.
 */
export function editTabGroup(
  tabId: string,
  root: string,
  groupId: string,
  group: { key: string; name: string },
  fallback: HTMLElement | null,
) {
  const { key, name } = group;
  const returnFocus = fallback ?? (document.activeElement as HTMLElement | null);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const chip = document.querySelector<HTMLElement>(
        `[data-tab-group="${CSS.escape(chipKey(tabId, groupId, key))}"]`,
      );
      const at = (chip ?? fallback)?.getBoundingClientRect();
      if (!at) return;
      useTabGroups.getState().openEditor({
        root,
        key,
        name,
        anchor: { left: at.left, top: at.top, bottom: at.bottom },
        returnFocus,
      });
    }),
  );
}

/** Documents of an editor group in a group of tabs (not the pinned ones). */
function membersOf(tabId: string, root: string, groupId: string, key: string): string[] {
  const state = useEditors.getState().of(tabId);
  const paths = state.groups.find((g) => g.id === groupId)?.paths ?? [];
  const pinned = new Set(state.docs.filter((d) => d.pinned).map((d) => d.path));
  return paths.filter((p) => !pinned.has(p) && currentGroup(tabId, root, p)?.key === key);
}

/** Actions on a group as a whole (its label's menu, the end of a tab's submenu). */
export function groupActions(
  tabId: string,
  root: string,
  groupId: string,
  group: TabGroupInfo,
  anchor: HTMLElement | null,
): MenuItem[] {
  const s = useTabGroups.getState();
  const collapsed = s.of(root).collapsed.includes(group.key);
  return [
    {
      label: translate('groups.tabs.edit'),
      onClick: () => editTabGroup(tabId, root, groupId, group, anchor),
    },
    {
      label: translate(collapsed ? 'groups.tabs.expand' : 'groups.tabs.collapse'),
      icon: <ChevronDown size={14} className={collapsed ? 'rotate-up' : undefined} />,
      onClick: () => s.toggle(root, group.key),
    },
    group.manual && {
      label: translate('groups.tabs.ungroup'),
      icon: <Ungroup size={14} />,
      onClick: () => s.ungroup(root, group.key),
    },
    {
      label: translate('groups.tabs.closeTabs'),
      icon: <X size={14} />,
      onClick: () =>
        void closeGroupDocuments(tabId, groupId, membersOf(tabId, root, groupId, group.key)),
    },
  ];
}

/** The automatic grouping, as a choice (a check on the current one). */
function autoItems(): MenuItem[] {
  const s = useTabGroups.getState();
  return [
    `#${translate('groups.tabs.auto')}`,
    ...AUTO_GROUPINGS.map((mode) => ({
      label: translate(`groups.tabs.modes.${mode}`),
      icon: s.auto === mode ? <Check size={14} /> : <span />,
      onClick: () => s.setAuto(mode),
    })),
  ];
}

const dot = (color: TabGroupColor) => (
  <span className="tab-group-dot" style={{ '--group': `var(--tg-${color})` } as CSSProperties} />
);

/**
 * "Tab group" submenu of a tab: a new group, another group made by hand, out of its group, the
 * actions on its group, and the automatic grouping. `tab`: the tab's element (the bubble opens
 * on it when its group has no label).
 */
export function tabGroupMenu(
  tabId: string,
  root: string,
  groupId: string,
  path: string,
  pinned: boolean,
  tab: HTMLElement | null,
): MenuItem {
  const s = useTabGroups.getState();
  const group = currentGroup(tabId, root, path);
  const open = new Set(
    useEditors
      .getState()
      .of(tabId)
      .docs.map((d) => d.path),
  );
  // Other groups made by hand that show in this workspace now.
  const others = s
    .of(root)
    .manual.filter((m) => m.id !== group?.key && m.paths.some((p) => open.has(p)));
  return {
    label: translate('groups.tabs.menu'),
    children: [
      !pinned && {
        label: translate('groups.tabs.newGroup'),
        icon: <Group size={14} />,
        onClick: () => {
          const id = s.create(root, [path]);
          editTabGroup(tabId, root, groupId, { key: id, name: '' }, tab);
        },
      },
      ...(pinned
        ? []
        : others.map((m) => ({
            label: translate('groups.tabs.addTo', {
              name: nameOf({ ...m, key: m.id, manual: true }),
            }),
            icon: dot(m.color),
            onClick: () => s.add(root, m.id, path),
          }))),
      group?.manual && {
        label: translate('groups.tabs.remove'),
        icon: <Ungroup size={14} />,
        onClick: () => s.remove(root, path),
      },
      ...(group && !pinned
        ? ['-' as const, ...groupActions(tabId, root, groupId, group, tab)]
        : []),
      '-',
      ...autoItems(),
    ],
  };
}

/** Palette commands: the automatic grouping, a new group with the active editor. */
export function tabGroupCommands(
  tabId: string,
  root: string,
  isActiveTab: () => boolean,
): Command[] {
  const group = (tr: typeof translate) => tr('groups.tabs.commandGroup');
  return [
    ...AUTO_GROUPINGS.map((mode): Command => ({
      id: `tabGroups.auto.${mode}`,
      label: (tr) => tr('groups.tabs.autoCommand', { mode: tr(`groups.tabs.modes.${mode}`) }),
      group,
      enabled: () => isActiveTab() && useTabGroups.getState().auto !== mode,
      run: () => useTabGroups.getState().setAuto(mode),
    })),
    {
      id: 'tabGroups.newGroup',
      label: (tr) => tr('groups.tabs.newGroupCommand'),
      group,
      enabled: () => {
        const state = useEditors.getState().of(tabId);
        const doc = state.docs.find((d) => d.path === state.active);
        return isActiveTab() && !!doc && !doc.pinned;
      },
      run: () => {
        const state = useEditors.getState().of(tabId);
        if (!state.active) return;
        const id = useTabGroups.getState().create(root, [state.active]);
        const tab = document.querySelector<HTMLElement>(
          `[data-group="${CSS.escape(state.activeGroup)}"] [role="tab"][aria-selected="true"]`,
        );
        editTabGroup(tabId, root, state.activeGroup, { key: id, name: '' }, tab);
      },
    },
  ];
}
