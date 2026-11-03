// Open editors, per main tab (ADR 0009: feature stores are keyed by tab id). The text itself
// lives in the Monaco models of the editor facade (src/editor/), never in this store: a
// keystroke only writes here when the "modified" flag of a document changes.
//
// Editor groups (issue #71): the editor area splits into groups side by side or stacked, each
// with its tabs and its own view; a document has one model shared by every group showing it.
// `docs` lists every open document once (its flags), `active` is the active document of the
// active group: features that only need "the open files" and "the current file" read them.
import { create } from 'zustand';
import type { OriginKind } from '../lib/decompiled';
import type { IndentSource } from '../lib/textRules';
import type { TextEncoding } from '../lib/types';
import { useWorkspace } from './workspace';

/** An open document (a file of the workspace). */
export interface EditorDoc {
  /** Relative to the workspace root, `/` separators. */
  path: string;
  /**
   * Preview tab (single click in the explorer): replaced by the next preview, title in italics.
   * Editing it or double-clicking its tab keeps it open.
   */
  preview: boolean;
  /** Unsaved changes. */
  dirty: boolean;
  /**
   * The file changed on disk while the document had unsaved changes (file watcher): the editor
   * area asks which version to keep (reload, or keep the edits).
   */
  diskChanged?: boolean;
  /** Pinned tab (issue #71): kept first, never replaced, not closed by "close others". */
  pinned?: boolean;
  /**
   * A document of an assembly (`decompiled:` location, issue #78), once loaded: where its text
   * comes from, shown as a badge on its tab.
   */
  origin?: OriginKind;
}

/** A group of the editor area: its tabs (pinned ones first) and the one it shows. */
export interface EditorGroup {
  id: string;
  paths: readonly string[];
  active: string | null;
}

/** Groups side by side (`row`) or stacked (`column`). */
export type SplitDirection = 'row' | 'column';

export interface EditorTabState {
  /** Every open document once, in the order of the groups. */
  docs: readonly EditorDoc[];
  /** Path of the active document (the one of the active group). */
  active: string | null;
  /** At least one. */
  groups: readonly EditorGroup[];
  activeGroup: string;
  split: SplitDirection;
  /** Share of each group (flex weights, by group id; 1 when missing). */
  weights: Readonly<Record<string, number>>;
  /**
   * Incremented when a document is opened with the focus (double click, Enter): the active
   * group then focuses its editor.
   */
  focusRequest: number;
  /**
   * Place to show once the document is loaded (search result, error list…), in `group`; `seq`
   * changes on each request so that the same place can be asked twice.
   */
  reveal?: {
    path: string;
    group: string;
    line: number;
    column: number;
    length: number;
    seq: number;
    /** Then show the references of the symbol there (find usages of a `.resx` key, #62). */
    references?: boolean;
  };
}

const FIRST_GROUP = 'g1';

export const EMPTY_EDITORS: EditorTabState = {
  docs: [],
  active: null,
  groups: [{ id: FIRST_GROUP, paths: [], active: null }],
  activeGroup: FIRST_GROUP,
  split: 'row',
  weights: {},
  focusRequest: 0,
};

export interface OpenOptions {
  /** Pinned tab (double click, Enter) rather than a preview (single click). */
  pin?: boolean;
  /** Moves the keyboard focus to the editor. */
  focus?: boolean;
  /** Place to select once shown (1-based line and column, length of the selection). */
  at?: { line: number; column: number; length?: number; references?: boolean };
  /** Group to open it in (default: the active group, or the one already showing it). */
  group?: string;
}

/** Where `moveToGroup` puts a tab: an existing group, or a new one beside a group. */
export type GroupTarget =
  | { group: string; index?: number }
  | { beside: string; direction: SplitDirection; before?: boolean };

interface EditorsState {
  tabs: Record<string, EditorTabState>;
  /** State of a main tab (empty if it never opened a file). */
  of(tabId: string): EditorTabState;
  /** Opens a file: activates it if already open, otherwise as a preview or a kept tab. */
  open(tabId: string, path: string, options?: OpenOptions): void;
  /** Activates a document: in the active group when it shows it, else in its group. */
  activate(tabId: string, path: string): void;
  /** Activates a document of a group, and the group. */
  activateIn(tabId: string, group: string, path: string): void;
  /** Makes a group the active one (its editor gets the focus when `focus`). */
  focusGroup(tabId: string, group: string, focus?: boolean): void;
  /** Keeps a preview tab open (double click on its tab). */
  pin(tabId: string, path: string): void;
  /** Pins or unpins a tab (issue #71). */
  setPinned(tabId: string, path: string, pinned: boolean): void;
  /** Modified flag, written only when it changes; editing a preview keeps it open. */
  setDirty(tabId: string, path: string, dirty: boolean): void;
  /** "Changed on disk" notice of a modified document, written only when it changes. */
  setDiskChanged(tabId: string, path: string, changed: boolean): void;
  /** Origin of a loaded document of an assembly (its tab's badge), written once. */
  setOrigin(tabId: string, path: string, origin: OriginKind): void;
  /** Closes documents in every group, without asking (see `closeDocuments`). */
  close(tabId: string, paths: readonly string[]): void;
  /** Closes tabs of one group (see `closeGroupDocuments`). */
  closeInGroup(tabId: string, group: string, paths: readonly string[]): void;
  /** Moves a document tab to another index of its group (the active one by default). */
  move(tabId: string, path: string, index: number, group?: string): void;
  /** Moves a tab to another group, or to a new group beside one (split). */
  moveToGroup(tabId: string, path: string, from: string, target: GroupTarget): void;
  /** Splits a group: a new group beside it shows its active document. */
  split(tabId: string, group: string, direction: SplitDirection): void;
  /** Every tab back in one group. */
  joinGroups(tabId: string): void;
  /** Shares of the groups (splitters). */
  setWeights(tabId: string, weights: Record<string, number>): void;
  /** Replaces the state of a tab (open editors restored, store/editorSession.ts). */
  restore(tabId: string, state: EditorTabState): void;
  /**
   * A file or folder was renamed or moved in the explorer: the unmodified documents at or under
   * `from` follow it (same tab, read again from the new path). Modified ones keep their path,
   * so that no edit is lost.
   */
  followMove(tabId: string, from: string, to: string): void;
}

const groupOf = (state: EditorTabState, id: string) =>
  state.groups.find((g) => g.id === id) ?? state.groups[0];

/** Number of pinned tabs at the start of a group. */
const pinnedCount = (paths: readonly string[], meta: ReadonlyMap<string, EditorDoc>) =>
  paths.filter((p) => meta.get(p)?.pinned).length;

const metaOf = (state: EditorTabState) => new Map(state.docs.map((d) => [d.path, d]));

/** A free group id. */
const newGroupId = (groups: readonly EditorGroup[]) =>
  `g${Math.max(0, ...groups.map((g) => Number(g.id.slice(1)) || 0)) + 1}`;

/** The neighbour of `path` in `paths` once `closing` are gone: the next one, else the previous. */
function neighbour(paths: readonly string[], path: string | null, closing: ReadonlySet<string>) {
  const index = paths.findIndex((p) => p === path);
  const after = paths.slice(index + 1).find((p) => !closing.has(p));
  const before = paths.slice(0, Math.max(index, 0)).findLast((p) => !closing.has(p));
  return after ?? before ?? paths.find((p) => !closing.has(p)) ?? null;
}

/**
 * The state rebuilt from its groups: empty groups dropped (one always stays), `docs` from the
 * groups' paths with their flags (`meta`), the active group and document checked.
 */
function settle(
  state: EditorTabState,
  groups: readonly EditorGroup[],
  activeGroup: string,
  meta: ReadonlyMap<string, EditorDoc>,
  patch: Partial<EditorTabState> = {},
): EditorTabState {
  let kept = groups.filter((g) => g.paths.length);
  if (!kept.length) kept = [{ id: groups[0]?.id ?? FIRST_GROUP, paths: [], active: null }];
  const ids = new Set(kept.map((g) => g.id));
  if (!ids.has(activeGroup)) {
    // The group at the same place, else the last one.
    const index = groups.findIndex((g) => g.id === activeGroup);
    activeGroup = (
      groups.slice(index + 1).find((g) => ids.has(g.id)) ??
      groups.slice(0, Math.max(index, 0)).findLast((g) => ids.has(g.id)) ??
      kept[0]
    ).id;
  }
  const seen = new Set<string>();
  const docs: EditorDoc[] = [];
  for (const group of kept)
    for (const path of group.paths)
      if (!seen.has(path)) {
        seen.add(path);
        docs.push(meta.get(path) ?? { path, preview: false, dirty: false });
      }
  const weights = Object.fromEntries(
    Object.entries(patch.weights ?? state.weights).filter(([id]) => ids.has(id)),
  );
  const active = kept.find((g) => g.id === activeGroup)?.active ?? null;
  return { ...state, ...patch, groups: kept, activeGroup, docs, active, weights };
}

/** `paths` with `path` inserted at `index`, kept on its side of the pinned tabs. */
function insertAt(
  paths: readonly string[],
  path: string,
  index: number,
  meta: ReadonlyMap<string, EditorDoc>,
) {
  const rest = paths.filter((p) => p !== path);
  const pinned = pinnedCount(rest, meta);
  const at = meta.get(path)?.pinned
    ? Math.min(Math.max(0, index), pinned)
    : Math.min(Math.max(pinned, index), rest.length);
  return [...rest.slice(0, at), path, ...rest.slice(at)];
}

/** Opens or activates a document (pure, tested). */
export function openDoc(
  state: EditorTabState,
  path: string,
  options: OpenOptions = {},
): EditorTabState {
  const { pin = false, focus = false, at: place } = options;
  const meta = metaOf(state);
  // Already in the active (or asked) group: shown there; else in another group: shown there,
  // as in Rider and Visual Studio (a split shows a file twice only when asked).
  let target = groupOf(state, options.group ?? state.activeGroup);
  if (!target.paths.includes(path) && !options.group)
    target = state.groups.find((g) => g.paths.includes(path)) ?? target;
  const focusRequest = state.focusRequest + (focus ? 1 : 0);
  const reveal = place
    ? {
        path,
        group: target.id,
        line: place.line,
        column: place.column,
        length: place.length ?? 0,
        seq: (state.reveal?.seq ?? 0) + 1,
        references: place.references,
      }
    : state.reveal;
  const existing = meta.get(path);
  if (existing && pin && existing.preview) meta.set(path, { ...existing, preview: false });
  let paths = target.paths;
  if (!paths.includes(path)) {
    if (!existing) meta.set(path, { path, preview: !pin, dirty: false });
    // The new document replaces the group's preview (unless it was modified meanwhile)…
    const previewIndex = paths.findIndex((p) => {
      const d = meta.get(p);
      return d?.preview && !d.dirty && !d.pinned;
    });
    if (previewIndex >= 0 && !existing) {
      paths = paths.map((p, i) => (i === previewIndex ? path : p));
    } else {
      // …or comes right after the active one, as in VS Code and Rider (after the pinned tabs).
      const after = paths.findIndex((p) => p === target.active) + 1 || paths.length;
      paths = insertAt(paths, path, after, meta);
    }
  }
  const groups = state.groups.map((g) => (g.id === target.id ? { ...g, paths, active: path } : g));
  return settle(state, groups, target.id, meta, { focusRequest, reveal });
}

/** Closes documents in every group (pure, tested): each group shows the neighbour. */
export function closeDocs(state: EditorTabState, paths: readonly string[]): EditorTabState {
  const closing = new Set(paths);
  const groups = state.groups.map((g) => ({
    ...g,
    paths: g.paths.filter((p) => !closing.has(p)),
    active:
      g.active === null || closing.has(g.active) ? neighbour(g.paths, g.active, closing) : g.active,
  }));
  return settle(state, groups, state.activeGroup, metaOf(state));
}

/** Closes tabs of one group; a document still shown by another group stays open. */
export function closeInGroup(
  state: EditorTabState,
  groupId: string,
  paths: readonly string[],
): EditorTabState {
  const closing = new Set(paths);
  const groups = state.groups.map((g) =>
    g.id !== groupId
      ? g
      : {
          ...g,
          paths: g.paths.filter((p) => !closing.has(p)),
          active:
            g.active === null || closing.has(g.active)
              ? neighbour(g.paths, g.active, closing)
              : g.active,
        },
  );
  return settle(state, groups, state.activeGroup, metaOf(state));
}

/** Moves a tab to another group or to a new one beside a group (pure, tested). */
export function moveToGroup(
  state: EditorTabState,
  path: string,
  from: string,
  target: GroupTarget,
): EditorTabState {
  const meta = metaOf(state);
  const source = groupOf(state, from);
  if (!source.paths.includes(path)) return state;
  let groups = [...state.groups];
  let targetId: string;
  let split = state.split;
  const weights = { ...state.weights };
  if ('group' in target) {
    targetId = target.group;
    if (targetId === source.id) {
      const index = target.index ?? source.paths.indexOf(path);
      groups = groups.map((g) =>
        g.id === source.id
          ? { ...g, paths: insertAt(g.paths, path, index, meta), active: path }
          : g,
      );
      return settle(state, groups, source.id, meta);
    }
  } else {
    // A new group beside `beside`, sharing its place.
    targetId = newGroupId(groups);
    const at = groups.findIndex((g) => g.id === target.beside);
    groups.splice(at + (target.before ? 0 : 1), 0, { id: targetId, paths: [], active: null });
    const share = (weights[target.beside] ?? 1) / 2;
    weights[target.beside] = share;
    weights[targetId] = share;
    split = target.direction;
  }
  const leaving = source.id !== targetId;
  groups = groups.map((g) => {
    if (g.id === targetId) {
      const index =
        'group' in target && target.index !== undefined
          ? target.index
          : g.paths.findIndex((p) => p === g.active) + 1 || g.paths.length;
      return { ...g, paths: insertAt(g.paths, path, index, meta), active: path };
    }
    if (g.id === source.id && leaving) {
      const closing = new Set([path]);
      return {
        ...g,
        paths: g.paths.filter((p) => p !== path),
        active: g.active === path ? neighbour(g.paths, path, closing) : g.active,
      };
    }
    return g;
  });
  return settle(state, groups, targetId, meta, { split, weights });
}

/** Splits a group: a new group beside it shows its active document too (pure, tested). */
export function splitGroup(
  state: EditorTabState,
  groupId: string,
  direction: SplitDirection,
): EditorTabState {
  const source = groupOf(state, groupId);
  if (!source.active) return state;
  const id = newGroupId(state.groups);
  const groups = [...state.groups];
  groups.splice(groups.indexOf(source) + 1, 0, {
    id,
    paths: [source.active],
    active: source.active,
  });
  const share = (state.weights[source.id] ?? 1) / 2;
  return settle(state, groups, id, metaOf(state), {
    split: direction,
    weights: { ...state.weights, [source.id]: share, [id]: share },
  });
}

/** Pins or unpins a document in every group showing it (pure, tested). */
export function setPinned(state: EditorTabState, path: string, pinned: boolean): EditorTabState {
  const meta = metaOf(state);
  const doc = meta.get(path);
  if (!doc || !!doc.pinned === pinned) return state;
  meta.set(path, { ...doc, pinned, preview: false });
  const groups = state.groups.map((g) => {
    if (!g.paths.includes(path)) return g;
    // Last of the pinned tabs, or first of the others.
    const others = g.paths.filter((p) => p !== path);
    return { ...g, paths: insertAt(g.paths, path, pinnedCount(others, meta), meta) };
  });
  return settle(state, groups, state.activeGroup, meta);
}

/** Every tab in one group, in the order of the groups (pure). */
export function joinGroups(state: EditorTabState): EditorTabState {
  const seen = new Set<string>();
  const paths = state.groups.flatMap((g) => g.paths).filter((p) => !seen.has(p) && !!seen.add(p));
  const meta = metaOf(state);
  const pinned = paths.filter((p) => meta.get(p)?.pinned);
  const group: EditorGroup = {
    id: state.groups[0].id,
    paths: [...pinned, ...paths.filter((p) => !meta.get(p)?.pinned)],
    active: state.active,
  };
  return settle(state, [group], group.id, meta, { weights: {} });
}

/** The groups of a tab in order (pure): the next (1) or previous (-1) one of a group. */
export function siblingGroup(state: EditorTabState, groupId: string, step: 1 | -1) {
  const index = state.groups.findIndex((g) => g.id === groupId);
  return state.groups[index + step] ?? null;
}

export const useEditors = create<EditorsState>()((set, get) => {
  const update = (tabId: string, change: (s: EditorTabState) => EditorTabState) =>
    set((state) => {
      const current = state.tabs[tabId] ?? EMPTY_EDITORS;
      const next = change(current);
      return next === current ? state : { tabs: { ...state.tabs, [tabId]: next } };
    });
  const flag = (tabId: string, path: string, patch: Partial<EditorDoc>) =>
    update(tabId, (s) => ({
      ...s,
      docs: s.docs.map((d) => (d.path === path ? { ...d, ...patch } : d)),
    }));

  return {
    tabs: {},
    of: (tabId) => get().tabs[tabId] ?? EMPTY_EDITORS,
    open: (tabId, path, options) => update(tabId, (s) => openDoc(s, path, options)),
    activate(tabId, path) {
      const s = get().of(tabId);
      const group = groupOf(s, s.activeGroup).paths.includes(path)
        ? s.activeGroup
        : s.groups.find((g) => g.paths.includes(path))?.id;
      if (group) get().activateIn(tabId, group, path);
    },
    activateIn(tabId, groupId, path) {
      const s = get().of(tabId);
      const group = groupOf(s, groupId);
      if (!group.paths.includes(path) || (group.active === path && s.activeGroup === group.id))
        return;
      update(tabId, (state) =>
        settle(
          state,
          state.groups.map((g) => (g.id === group.id ? { ...g, active: path } : g)),
          group.id,
          metaOf(state),
        ),
      );
    },
    focusGroup(tabId, groupId, focus = false) {
      const s = get().of(tabId);
      if (s.activeGroup === groupId && !focus) return;
      update(tabId, (state) =>
        settle(state, state.groups, groupId, metaOf(state), {
          focusRequest: state.focusRequest + (focus ? 1 : 0),
        }),
      );
    },
    pin(tabId, path) {
      if (
        get()
          .of(tabId)
          .docs.some((d) => d.path === path && d.preview)
      )
        flag(tabId, path, { preview: false });
    },
    setPinned: (tabId, path, pinned) => update(tabId, (s) => setPinned(s, path, pinned)),
    setDirty(tabId, path, dirty) {
      const doc = get()
        .of(tabId)
        .docs.find((d) => d.path === path);
      if (!doc || (doc.dirty === dirty && (!dirty || !doc.preview))) return;
      flag(tabId, path, { dirty, preview: dirty ? false : doc.preview });
    },
    setDiskChanged(tabId, path, changed) {
      const doc = get()
        .of(tabId)
        .docs.find((d) => d.path === path);
      if (!doc || !!doc.diskChanged === changed) return;
      flag(tabId, path, { diskChanged: changed });
    },
    setOrigin(tabId, path, origin) {
      const doc = get()
        .of(tabId)
        .docs.find((d) => d.path === path);
      if (doc && doc.origin !== origin) flag(tabId, path, { origin });
    },
    close: (tabId, paths) => update(tabId, (s) => closeDocs(s, paths)),
    closeInGroup: (tabId, group, paths) => update(tabId, (s) => closeInGroup(s, group, paths)),
    move: (tabId, path, index, group) =>
      update(tabId, (s) =>
        moveToGroup(s, path, group ?? s.activeGroup, { group: group ?? s.activeGroup, index }),
      ),
    moveToGroup: (tabId, path, from, target) =>
      update(tabId, (s) => moveToGroup(s, path, from, target)),
    split: (tabId, group, direction) => update(tabId, (s) => splitGroup(s, group, direction)),
    joinGroups: (tabId) => update(tabId, (s) => (s.groups.length > 1 ? joinGroups(s) : s)),
    setWeights: (tabId, weights) =>
      update(tabId, (s) => ({ ...s, weights: { ...s.weights, ...weights } })),
    restore: (tabId, state) => update(tabId, () => state),
    followMove(tabId, from, to) {
      const moved = (path: string) => {
        if (path === from) return to;
        return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null;
      };
      const state = get().of(tabId);
      // Modified documents keep their path, so that no edit is lost.
      const rename = new Map<string, string>();
      for (const d of state.docs) {
        const path = d.dirty ? null : moved(d.path);
        if (path !== null && path !== d.path) rename.set(d.path, path);
      }
      if (!rename.size) return;
      const map = (p: string) => rename.get(p) ?? p;
      const meta = new Map(state.docs.map((d) => [map(d.path), { ...d, path: map(d.path) }]));
      const groups = state.groups.map((g) => ({
        ...g,
        paths: g.paths.map(map),
        active: g.active === null ? null : map(g.active),
      }));
      update(tabId, (s) => settle(s, groups, s.activeGroup, meta));
    },
  };
});

/** Position of the cursor in the active editor, shown by the status bar. */
export interface CursorStatus {
  tabId: string;
  path: string;
  line: number;
  column: number;
  /** Selected characters (0: none). */
  selected: number;
  /** Name of the language (`C#`, `TypeScript`…); empty: plain text. */
  language: string;
  readOnly: boolean;
}

/**
 * Cursor of the active editor. A separate store: only the status bar follows it, so moving the
 * cursor re-renders nothing else.
 */
export const useCursorStatus = create<{ status: CursorStatus | null }>()(() => ({
  status: null,
}));

/**
 * Text format of the document shown by the active editor (issue #63): indentation, line ends and
 * encoding, shown and changed by the status bar. Published when a document is shown and when
 * one of them changes, never on a keystroke.
 */
export interface TextFormatStatus {
  tabId: string;
  path: string;
  insertSpaces: boolean;
  tabSize: number;
  indentSize: number;
  /** Where the indentation comes from; `detected`: guessed from the content; `manual`: chosen. */
  source: IndentSource | 'detected' | 'manual';
  eol: 'lf' | 'crlf';
  /** Encoding of the file on disk. */
  encoding: TextEncoding;
  /** Encoding of the next save, when it differs (`.editorconfig` `charset`). */
  saveEncoding?: TextEncoding;
  /** `.editorconfig` sets the line ends: a save converts them. */
  eolFromConfig?: 'lf' | 'crlf';
  readOnly: boolean;
}

/** Text format of each main tab's shown document (each tab has its own editor view). */
export const useTextFormat = create<{ tabs: Record<string, TextFormatStatus> }>()(() => ({
  tabs: {},
}));

/** Publishes (or, `null`, forgets) the text format of a tab, written only when it changes. */
export function setTextFormat(tabId: string, status: TextFormatStatus | null) {
  const tabs = useTextFormat.getState().tabs;
  const current = tabs[tabId];
  if (!status) {
    if (current) {
      const { [tabId]: _gone, ...rest } = tabs;
      useTextFormat.setState({ tabs: rest });
    }
    return;
  }
  if (
    current &&
    (Object.keys(status) as (keyof TextFormatStatus)[]).every((k) => status[k] === current[k]) &&
    Object.keys(current).length === Object.keys(status).length
  )
    return;
  useTextFormat.setState({ tabs: { ...tabs, [tabId]: status } });
}

/**
 * What the status bar changes in a loaded document. The editor facade (src/editor/, loaded with
 * the first editor) registers it: the status bar, in the start-up chunk, never imports Monaco.
 */
export interface TextFormatPort {
  /** Indentation of the document (until it is closed): spaces or tabs, and their size. */
  indentUsing(tabId: string, path: string, insertSpaces: boolean, size: number): void;
  /** Indentation guessed again from the content. */
  detectIndentation(tabId: string, path: string): void;
  /** Leading whitespace of every line rewritten with spaces or tabs (one undo step). */
  convertIndentation(tabId: string, path: string, toSpaces: boolean): void;
  /** Line ends of the document (one undo step; the document becomes modified). */
  setEol(tabId: string, path: string, eol: 'lf' | 'crlf'): void;
  /** Saves the document now in this encoding. */
  saveWithEncoding(tabId: string, path: string, encoding: TextEncoding): Promise<void>;
}

let textFormatPort: TextFormatPort | null = null;

export const setTextFormatPort = (port: TextFormatPort) => {
  textFormatPort = port;
};

/** The facade's port, once the editor is loaded (a status shown implies it). */
export const getTextFormatPort = () => textFormatPort;

// A closed main tab forgets its editors (the editor facade disposes their models).
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useEditors.getState().tabs;
  if (Object.keys(tabs).some((id) => !open.has(id)))
    useEditors.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});
