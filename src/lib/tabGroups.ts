// From Gitsune 261099d `src/store/tabGroups.ts`; differences: English comments; only the colours
// and `nextColor` kept. Baku's groups gather documents by path (a document keeps its group in
// every editor group and when it is reopened), are shown clustered without changing the order
// of the editors store, and can be automatic (project, extension, folder) with a colour by key.
//
// Tab groups of the editor area, as in Chromium: a coloured label before the tabs of a group,
// which it collapses. Pure functions, tested alone; the state is in store/tabGroups.ts.
import { isCompare } from './compare/documents';
import { isDecompiled } from './decompiled';
import { isEfDocument } from './ef/documents';
import { projectOf } from './fileTemplates';
import { attachedFolderOf, displayPath } from './locations';
import { isNote } from './notes/documents';
import type { SolutionNode } from './types';
import { isWf3Document } from './wf3/documents';

export const TAB_GROUP_COLORS = [
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
] as const;
export type TabGroupColor = (typeof TAB_GROUP_COLORS)[number];

/** Automatic grouping of the tabs (setting): none, by project, by extension or by folder. */
export const AUTO_GROUPINGS = ['none', 'project', 'extension', 'folder'] as const;
export type AutoGrouping = (typeof AUTO_GROUPINGS)[number];

/** A group made by hand: its name, its colour and its documents (locations). */
export interface ManualTabGroup {
  id: string;
  name: string;
  color: TabGroupColor;
  paths: string[];
}

/** The group of a tab as shown: manual (its id as key) or automatic (`project:…`, `ext:…`…). */
export interface TabGroupInfo {
  key: string;
  name: string;
  color: TabGroupColor;
  manual: boolean;
}

export const isTabGroupColor = (value: unknown): value is TabGroupColor =>
  (TAB_GROUP_COLORS as readonly unknown[]).includes(value);

/** First colour not used yet (as Chromium), else the next one in order. */
export function nextColor(used: readonly TabGroupColor[]): TabGroupColor {
  const taken = new Set(used);
  return (
    TAB_GROUP_COLORS.find((c) => !taken.has(c)) ??
    TAB_GROUP_COLORS[used.length % TAB_GROUP_COLORS.length]
  );
}

/**
 * Colour of an automatic group: always the same for a key (a project keeps its colour from one
 * session to the next), grey left to the groups made by hand.
 */
export function colorOfKey(key: string): TabGroupColor {
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) | 0;
  const colors = TAB_GROUP_COLORS.slice(1);
  return colors[Math.abs(hash) % colors.length];
}

/** A file of the disk, which automatic groups take (not a note, a comparison, a model…). */
const isFile = (path: string) =>
  !isNote(path) &&
  !isCompare(path) &&
  !isDecompiled(path) &&
  !isEfDocument(path) &&
  !isWf3Document(path);

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/**
 * Automatic group of a document: its project (the deepest one of the solution containing it,
 * or its attached folder), its extension, or its folder; `null` outside of them (a file at the
 * root, without extension, a note…).
 */
export function autoGroupOf(
  path: string,
  mode: AutoGrouping,
  nodes: readonly SolutionNode[],
): { key: string; name: string } | null {
  if (mode === 'none' || !isFile(path)) return null;
  if (mode === 'extension') {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const dot = name.lastIndexOf('.');
    if (dot <= 0 || dot === name.length - 1) return null;
    const ext = name.slice(dot).toLowerCase();
    return { key: `ext:${ext}`, name: ext };
  }
  const folder = attachedFolderOf(path);
  if (mode === 'project') {
    if (folder) return { key: `project:@${folder.id}`, name: folder.name };
    const project = projectOf(nodes as SolutionNode[], parentOf(path));
    if (!project) return null;
    const file = project.path.slice(project.path.lastIndexOf('/') + 1);
    return { key: `project:${project.path}`, name: file.replace(/\.[^.]+$/, '') };
  }
  const dir = parentOf(path);
  if (!dir) return null;
  const shown = displayPath(dir);
  return { key: `folder:${dir}`, name: shown.slice(shown.lastIndexOf('/') + 1) };
}

/** A slot of a tab strip: a group's label, or a tab (`index`: its place in the group's paths). */
export type TabSlot =
  | { kind: 'chip'; group: TabGroupInfo; count: number; collapsed: boolean }
  | { kind: 'tab'; path: string; index: number; group: TabGroupInfo | null };

/**
 * The tabs of an editor group as shown: pinned tabs first and never grouped, then the others in
 * their order, the tabs of a group gathered at the place of its first one behind its label. An
 * automatic group of a single tab has no label (only its colour); a group made by hand always
 * has one. A collapsed group hides its tabs but the active one.
 */
export function arrangeTabs(
  paths: readonly string[],
  options: {
    pinned: (path: string) => boolean;
    groupOf: (path: string) => TabGroupInfo | null;
    collapsed: (key: string) => boolean;
    active: string | null;
  },
): TabSlot[] {
  const slots: TabSlot[] = [];
  const groups = new Map<string, number[]>();
  const order: (number | string)[] = [];
  const info = new Map<string, TabGroupInfo>();
  paths.forEach((path, index) => {
    const group = options.pinned(path) ? null : options.groupOf(path);
    if (!group) {
      order.push(index);
      return;
    }
    const members = groups.get(group.key);
    if (members) members.push(index);
    else {
      groups.set(group.key, [index]);
      info.set(group.key, group);
      order.push(group.key);
    }
  });
  for (const item of order) {
    if (typeof item === 'number') {
      slots.push({ kind: 'tab', path: paths[item], index: item, group: null });
      continue;
    }
    const group = info.get(item) as TabGroupInfo;
    const members = groups.get(item) as number[];
    const labelled = group.manual || members.length > 1;
    const collapsed = labelled && options.collapsed(item);
    if (labelled) slots.push({ kind: 'chip', group, count: members.length, collapsed });
    for (const index of members)
      if (!collapsed || paths[index] === options.active)
        slots.push({ kind: 'tab', path: paths[index], index, group });
  }
  return slots;
}
