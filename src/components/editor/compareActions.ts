// Actions on comparisons (`compare:` documents, lib/compare/documents.ts): opening one (two files,
// a file and the clipboard, the two visible editors…), swapping its sides, opening both files
// side by side, the "Compare with" submenu of a tab, and the palette commands. Part of the
// editor chunk; the view is CompareDocument.tsx.
import { t as translate } from '../../i18n';
import { backend } from '../../lib/backend';
import type { Command } from '../../lib/commands';
import {
  clipboardSide,
  comparePath,
  isClipboardSide,
  isCompare,
  parseCompare,
  sideNames,
  swappedCompare,
} from '../../lib/compare/documents';
import type { MenuItem } from '../../lib/contextMenu';
import { isGitSide, parseGitSide, shortRevision } from '../../lib/git/revisions';
import { isNote } from '../../lib/notes/documents';
import { isEfDocument } from '../../lib/ef/documents';
import { isWf3Document, toLocation } from '../../lib/wf3/documents';
import type { CompareView } from '../../editor';
import { useDevTools } from '../../store/devTools';
import { useEditors } from '../../store/editors';
import { noteTitleOf } from '../../store/notes';
import { useEverywhere } from '../../store/searchEverywhere';
import { notify } from '../../store/toasts';

/** The comparisons shown, by main tab and group (`<tab>\n<group>`), for the commands. */
export const compareViews = new Map<string, { path: string; view: CompareView }>();
export const compareViewKey = (tabId: string, groupId: string) => `${tabId}\n${groupId}`;

/** Name of a side that is not a file (a note, the clipboard, a Git revision); `null` for a file. */
export function specialSideName(side: string): string | null {
  if (isNote(side)) return noteTitleOf(side);
  if (isClipboardSide(side)) return translate('compare.clipboard');
  const revision = parseGitSide(side);
  return revision
    ? translate('git.revision.side', {
        name: revision.path.split('/').pop() ?? revision.path,
        revision: shortRevision(revision.revision),
      })
    : null;
}

/** A side as shown in a tooltip: its path, a Git revision with its revision. */
export function sideLabel(side: string): string {
  const revision = parseGitSide(side);
  return revision
    ? translate('git.revision.side', {
        name: revision.path,
        revision: shortRevision(revision.revision),
      })
    : side;
}

/** Names of both sides of a comparison (`null`: not a comparison). */
export function compareNames(path: string): [string, string] | null {
  const sides = parseCompare(path);
  return sides && sideNames(sides, specialSideName);
}

/** Title of a comparison's tab: `A.cs ↔ B.cs`. */
export function compareTitle(path: string): string {
  const names = compareNames(path);
  return names ? translate('compare.title', { left: names[0], right: names[1] }) : path;
}

/** Opens the comparison of two documents of a main tab (pinned, focused). */
export function openCompare(tabId: string, left: string, right: string, group?: string) {
  if (left === right) {
    notify.info(translate('compare.same'));
    return;
  }
  useEditors.getState().open(tabId, comparePath(left, right), { pin: true, focus: true, group });
}

const nameOf = (side: string) => specialSideName(side) ?? side.split(/[\\/]/).pop() ?? side;

/** Compares a document with the text of the clipboard (the clipboard on the right). */
export async function compareWithClipboard(tabId: string, path: string) {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch (error) {
    notify.error(translate('compare.clipboardFailed'), error);
    return;
  }
  openCompare(tabId, path, clipboardSide(text));
}

/** Compares a document with a file of the workspace, chosen in "Search everywhere". */
export function compareWithProjectFile(tabId: string, path: string) {
  useEverywhere
    .getState()
    .pickFile(translate('compare.pickTitle', { name: nameOf(path) }), (location) =>
      openCompare(tabId, path, location),
    );
}

/** Compares a document with any file on the disk (the system's dialog). */
export async function compareWithDiskFile(tabId: string, root: string, path: string) {
  const picked = (await backend.pickFiles(root, 'any'))?.[0];
  if (!picked) return;
  // Inside the workspace: its location, so that an open document is compared live.
  openCompare(tabId, path, root ? toLocation(root, picked) : picked);
}

/** Swaps the sides of a comparison (the same tab, or the swapped one already open). */
export function swapCompare(tabId: string, path: string) {
  const swapped = swappedCompare(path);
  if (!swapped) return;
  const state = useEditors.getState();
  if (state.of(tabId).docs.some((d) => d.path === swapped)) state.activate(tabId, swapped);
  else state.followMove(tabId, path, swapped);
}

/** Whether both sides of a comparison can be opened as documents (not a copied text, no revision). */
export const canOpenSides = (path: string) => {
  const sides = parseCompare(path);
  const document = (side: string) => !isClipboardSide(side) && !isGitSide(side);
  return !!sides && document(sides.left) && document(sides.right);
};

/**
 * Opens both documents of a comparison, side by side: the left one in the comparison's group,
 * the right one in a new group on its right (editor groups, issue #71).
 */
export function openSidesBySide(tabId: string, groupId: string, path: string) {
  const sides = parseCompare(path);
  if (!sides || !canOpenSides(path)) return;
  const state = useEditors.getState();
  state.open(tabId, sides.left, { pin: true, group: groupId });
  state.open(tabId, sides.right, { pin: true, group: groupId });
  state.moveToGroup(tabId, sides.right, groupId, {
    beside: groupId,
    direction: 'row',
    before: false,
  });
  // The left file shown in the comparison's group (the comparison stays among its tabs).
  state.activateIn(tabId, groupId, sides.left);
  state.focusGroup(tabId, groupId, true);
}

/** The document selected for compare ("Select for compare") in this tab, if not `path`. */
const selectedFor = (tabId: string, path: string) => {
  const first = useDevTools.getState().compareFirst;
  return first && first.tabId === tabId && first.path !== path ? first.path : null;
};

/** A document that can be a side: a file, a note, a document of an assembly (not a view). */
export const comparable = (path: string) =>
  !isCompare(path) && !isEfDocument(path) && !isWf3Document(path);

/** Other documents of the tab that a document can be compared with (open tabs, files first). */
const otherDocuments = (tabId: string, path: string) =>
  useEditors
    .getState()
    .of(tabId)
    .docs.map((d) => d.path)
    .filter((p) => p !== path && comparable(p))
    .slice(0, 12);

/** The "Compare with" submenu of a document's tab, and "Select for compare". */
export function compareMenuItems(tabId: string, root: string, path: string): MenuItem[] {
  if (!comparable(path)) return [];
  const selected = selectedFor(tabId, path);
  const others = otherDocuments(tabId, path);
  return [
    {
      label: translate('compare.menu.compareWith'),
      children: [
        selected && {
          label: translate('compare.menu.selected', { name: nameOf(selected) }),
          onClick: () => openCompare(tabId, selected, path),
        },
        ...others.map((other) => ({
          label: nameOf(other),
          onClick: () => openCompare(tabId, path, other),
        })),
        (selected || others.length > 0) && '-',
        {
          label: translate('compare.menu.clipboard'),
          onClick: () => void compareWithClipboard(tabId, path),
        },
        !!root && {
          label: translate('compare.menu.file'),
          onClick: () => compareWithProjectFile(tabId, path),
        },
        {
          label: translate('compare.menu.disk'),
          onClick: () => void compareWithDiskFile(tabId, root, path),
        },
      ],
    },
    {
      label: translate('compare.menu.selectForCompare'),
      onClick: () => useDevTools.getState().selectForCompare(tabId, path),
    },
  ];
}

/** Items of a comparison's tab menu: swap, open both side by side. */
export function compareTabItems(tabId: string, groupId: string, path: string): MenuItem[] {
  return [
    { label: translate('compare.swap'), onClick: () => swapCompare(tabId, path) },
    {
      label: translate('compare.openBoth'),
      disabled: !canOpenSides(path),
      onClick: () => openSidesBySide(tabId, groupId, path),
    },
  ];
}

/**
 * Palette commands of a main tab: compare the active document (with the clipboard, a file, the
 * selected one), the two visible editors; next / previous difference and swap in a comparison.
 */
export function compareCommands(
  tabId: string,
  root: string,
  isActiveTab: () => boolean,
): Command[] {
  const group = (tr: typeof translate) => tr('compare.group');
  const state = () => useEditors.getState().of(tabId);
  /** The active document, when it is one that can be compared (not a comparison). */
  const document = () => {
    const path = isActiveTab() ? state().active : null;
    return path && comparable(path) ? path : null;
  };
  /** The comparison of the active group, with its view. */
  const comparison = () => {
    const path = isActiveTab() ? state().active : null;
    if (!path || !isCompare(path)) return null;
    const shown = compareViews.get(compareViewKey(tabId, state().activeGroup));
    return shown?.path === path ? shown : null;
  };
  /** Active documents of the first two groups (the visible editors). */
  const visible = () => {
    const paths = state()
      .groups.map((g) => g.active)
      .filter((p): p is string => !!p && comparable(p));
    return isActiveTab() && paths.length >= 2 && paths[0] !== paths[1] ? paths.slice(0, 2) : null;
  };
  return [
    {
      id: 'compare.withClipboard',
      label: (tr) => tr('compare.commands.withClipboard'),
      group,
      enabled: () => !!document(),
      run: () => {
        const path = document();
        if (path) return compareWithClipboard(tabId, path);
      },
    },
    {
      id: 'compare.withFile',
      label: (tr) => tr('compare.commands.withFile'),
      group,
      enabled: () => !!document(),
      run: () => {
        const path = document();
        if (!path) return;
        if (root) compareWithProjectFile(tabId, path);
        else return compareWithDiskFile(tabId, root, path);
      },
    },
    {
      id: 'compare.visibleEditors',
      label: (tr) => tr('compare.commands.visibleEditors'),
      group,
      enabled: () => !!visible(),
      run: () => {
        const paths = visible();
        if (paths) openCompare(tabId, paths[0], paths[1]);
      },
    },
    {
      id: 'compare.selectForCompare',
      label: (tr) => tr('compare.commands.selectForCompare'),
      group,
      enabled: () => !!document(),
      run: () => {
        const path = document();
        if (path) useDevTools.getState().selectForCompare(tabId, path);
      },
    },
    {
      id: 'compare.withSelected',
      label: (tr) => {
        const path = document();
        const selected = path ? selectedFor(tabId, path) : null;
        return tr('compare.commands.withSelected', { name: selected ? nameOf(selected) : '…' });
      },
      group,
      enabled: () => {
        const path = document();
        return !!path && !!selectedFor(tabId, path);
      },
      run: () => {
        const path = document();
        const selected = path ? selectedFor(tabId, path) : null;
        if (path && selected) openCompare(tabId, selected, path);
      },
    },
    {
      id: 'compare.next',
      label: (tr) => tr('compare.commands.next'),
      group,
      shortcut: 'nextChange',
      enabled: () => !!comparison(),
      run: () => comparison()?.view.next(),
    },
    {
      id: 'compare.previous',
      label: (tr) => tr('compare.commands.previous'),
      group,
      shortcut: 'previousChange',
      enabled: () => !!comparison(),
      run: () => comparison()?.view.previous(),
    },
    {
      id: 'compare.swap',
      label: (tr) => tr('compare.commands.swap'),
      group,
      enabled: () => !!comparison(),
      run: () => {
        const shown = comparison();
        if (shown) swapCompare(tabId, shown.path);
      },
    },
  ];
}
