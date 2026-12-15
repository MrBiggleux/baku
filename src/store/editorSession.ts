// Open editors restored per workspace (issue #71): the groups of each main tab, their files,
// the active file, the pinned tabs, and each file's cursor and scroll position (Monaco's view
// state, collected by the editor facade through a port). Kept in the browser's storage by
// workspace path, saved shortly after a change and when the window goes away.
//
// Restored lazily (ADR 0008): once the workspace of a tab is loaded and the window is idle, only
// the tabs come back; the editor chunk (Monaco) then loads like for a file opened by hand, and
// each view state is applied when its document is first shown.
import { isDecompiled } from '../lib/decompiled';
import { isEfDocument } from '../lib/ef/documents';
import { isWf3Document } from '../lib/wf3/documents';
import { isClipboardSide, parseCompare } from '../lib/compare/documents';
import { isNote } from '../lib/notes/documents';
import {
  EMPTY_EDITORS,
  normalizeGrid,
  useEditors,
  type EditorDoc,
  type EditorTabState,
  type SplitDirection,
} from './editors';
import { useSettings } from './settings';
import { useWorkspace } from './workspace';

/** What is kept of the editors of a workspace. */
export interface SavedSession {
  groups: { paths: string[]; active: string | null }[];
  /** Index of the active group. */
  activeGroup: number;
  split: SplitDirection;
  /** Share of each group, in order. */
  weights: number[];
  /** Lane of each group (`null`: a lane of its own), in order; missing in older sessions. */
  lanes?: (string | null)[];
  /** Share of each lane of several groups, by lane id. */
  laneWeights?: Record<string, number>;
  pinned: string[];
  /** View state (cursor, scroll, folding) by path, as Monaco gives it. */
  views: Record<string, unknown>;
  savedAt: number;
}

const STORAGE_KEY = 'baku.editorSession';
/** Key of the start page's tab (the notes it shows: lib/notes/documents.ts). */
export const START_PAGE_KEY = '\u0000start';
/** Workspaces remembered at most (the oldest go first). */
const MAX_WORKSPACES = 30;
const SAVE_DELAY_MS = 600;

/** The session of a tab's editors (pure, tested); `null`: nothing open. */
export function snapshot(
  state: EditorTabState,
  views: Readonly<Record<string, unknown>>,
  now = Date.now(),
): SavedSession | null {
  if (!state.docs.length) return null;
  const open = new Set(state.docs.map((d) => d.path));
  const lanes = [...new Set(state.groups.flatMap((g) => (g.lane ? [g.lane] : [])))];
  return {
    groups: state.groups.map((g) => ({ paths: [...g.paths], active: g.active })),
    activeGroup: Math.max(
      0,
      state.groups.findIndex((g) => g.id === state.activeGroup),
    ),
    split: state.split,
    weights: state.groups.map((g) => state.weights[g.id] ?? 1),
    // Lanes only when some group shares one (older versions read the rest alone).
    ...(lanes.length && {
      lanes: state.groups.map((g) => g.lane ?? null),
      laneWeights: Object.fromEntries(lanes.map((lane) => [lane, state.weights[lane] ?? 1])),
    }),
    pinned: state.docs.filter((d) => d.pinned).map((d) => d.path),
    views: Object.fromEntries(Object.entries(views).filter(([path]) => open.has(path))),
    savedAt: now,
  };
}

/**
 * A comparison is restored with its files and notes, not with a copied text (kept in memory
 * only); any other document is.
 */
function restorableCompare(path: string): boolean {
  const sides = parseCompare(path);
  return !sides || (!isClipboardSide(sides.left) && !isClipboardSide(sides.right));
}

/** The editors state of a saved session (pure, tested): kept tabs, nothing modified. */
export function restoredState(saved: SavedSession): EditorTabState {
  const lane = (i: number) => {
    const value = saved.lanes?.[i];
    return typeof value === 'string' && /^l\d+$/.test(value) ? value : undefined;
  };
  const shares: Record<string, number> = {};
  const groups = saved.groups
    // Documents of assemblies (issue #78) are not restored: Roslyn's folder belongs to the
    // server that wrote it. EF models (ADR 0018) neither: they need a build and the probe.
    .map((g, i) => ({
      ...g,
      lane: lane(i),
      weight: Number(saved.weights?.[i]) > 0 ? Number(saved.weights[i]) : 1,
      paths: Array.isArray(g.paths)
        ? g.paths.filter(
            (p) =>
              typeof p === 'string' &&
              !isDecompiled(p) &&
              !isEfDocument(p) &&
              !isWf3Document(p) &&
              restorableCompare(p),
          )
        : [],
    }))
    .filter((g) => g.paths.length)
    .map((g, i) => {
      const id = `g${i + 1}`;
      shares[id] = g.weight;
      return {
        id,
        paths: g.paths,
        active: g.active && g.paths.includes(g.active) ? g.active : (g.paths[0] ?? null),
        ...(g.lane && { lane: g.lane }),
      };
    });
  if (!groups.length) return EMPTY_EDITORS;
  for (const [key, share] of Object.entries(saved.laneWeights ?? {}))
    if (/^l\d+$/.test(key) && Number(share) > 0) shares[key] = Number(share);
  const pinned = new Set(saved.pinned ?? []);
  const seen = new Set<string>();
  const docs = groups
    .flatMap((g) => g.paths)
    .filter((p) => !seen.has(p) && !!seen.add(p))
    .map((path) => ({
      path,
      preview: false,
      dirty: false,
      ...(pinned.has(path) && { pinned: true }),
    }));
  const activeGroup = groups[Math.min(saved.activeGroup ?? 0, groups.length - 1)].id;
  return {
    docs,
    active: groups.find((g) => g.id === activeGroup)?.active ?? null,
    activeGroup,
    // Lanes of one group (the others were not restored) undone, as in the store.
    ...normalizeGrid(groups, saved.split === 'column' ? 'column' : 'row', shares),
    focusRequest: 0,
  };
}

/**
 * A restored state with the notes a tab already shows added to its active group (pure,
 * tested): notes opened on the start page stay when a workspace opens in its tab.
 */
export function withNotes(state: EditorTabState, notes: readonly EditorDoc[]): EditorTabState {
  const missing = notes.filter((n) => !state.docs.some((d) => d.path === n.path));
  if (!missing.length) return state;
  if (!state.docs.length)
    return {
      ...EMPTY_EDITORS,
      docs: missing,
      active: missing[0].path,
      groups: [{ id: 'g1', paths: missing.map((n) => n.path), active: missing[0].path }],
      activeGroup: 'g1',
    };
  const groups = state.groups.map((g) =>
    g.id === state.activeGroup ? { ...g, paths: [...g.paths, ...missing.map((n) => n.path)] } : g,
  );
  return { ...state, docs: [...state.docs, ...missing], groups };
}

// ── Storage (a convenience: unavailable storage only loses the session) ──────────────────────

function readAll(): Record<string, SavedSession> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SavedSession>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, SavedSession>) {
  const kept = Object.entries(all)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, MAX_WORKSPACES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Full or blocked storage: the session is simply not kept.
  }
}

// ── View states, through the editor facade ─────────────────────────────────────────────────

/** What the facade gives: the view state of each loaded document of a tab. */
export interface ViewStatePort {
  collect(tabId: string): Record<string, unknown>;
}

let viewPort: ViewStatePort | null = null;
export const setViewStatePort = (port: ViewStatePort) => {
  viewPort = port;
};

/** View states restored and not yet applied, by tab, then path. */
const pending = new Map<string, Map<string, unknown>>();
/** The last saved view states, kept for documents that were not loaded again. */
const known = new Map<string, Record<string, unknown>>();

/** The restored view state of a document, once (the facade applies it when first shown). */
export function takeViewState(tabId: string, path: string): unknown {
  const views = pending.get(tabId);
  const state = views?.get(path);
  views?.delete(path);
  return state;
}

// ── Saving ─────────────────────────────────────────────────────────────────────────────────

/** Tabs whose session may be written: restored, or found with nothing to restore. */
const settled = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

function save() {
  clearTimeout(timer);
  timer = undefined;
  if (!useSettings.getState().restoreEditors) return;
  const all = readAll();
  let startPage = false;
  for (const tab of useWorkspace.getState().tabs) {
    const workspace = sessionKey(tab);
    if (workspace === START_PAGE_KEY) startPage = true;
    if (!workspace || !settled.has(tab.id)) continue;
    const views = { ...known.get(tab.id), ...viewPort?.collect(tab.id) };
    known.set(tab.id, views);
    const session = snapshot(useEditors.getState().of(tab.id), views);
    if (session) all[workspace] = session;
    else delete all[workspace];
  }
  // No start page any more: its notes are not shown again at the next start.
  if (!startPage) delete all[START_PAGE_KEY];
  writeAll(all);
}

/** Saves soon (a change of the editors, a cursor moved: called by the facade). */
export function saveSoon() {
  // Debounced: while typing or scrolling, saved once after a pause.
  clearTimeout(timer);
  timer = setTimeout(save, SAVE_DELAY_MS);
}

// ── Restoring ──────────────────────────────────────────────────────────────────────────────

const whenIdle = (run: () => void) => {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: object) => number })
    .requestIdleCallback;
  if (idle) idle(run, { timeout: 1500 });
  else setTimeout(run, 200);
};

/** Key of a tab's session: its workspace, or the start page's (`undefined`: still opening). */
function sessionKey(tab: { path: string | null; workspace: { path: string } | null }) {
  return tab.workspace?.path ?? (tab.path === null ? START_PAGE_KEY : undefined);
}

/** Restores the editors of a tab whose workspace just loaded, after the start-up. */
function restore(tabId: string, workspacePath: string) {
  whenIdle(() => {
    const tab = useWorkspace.getState().tabs.find((t) => t.id === tabId);
    if (!tab || sessionKey(tab) !== workspacePath || settled.has(tabId)) return;
    settled.add(tabId);
    const saved = readAll()[workspacePath];
    // Something was opened meanwhile, or nothing to restore: the tab starts from there. Notes
    // (opened on the start page before the workspace) stay beside the restored editors.
    if (!saved || !useSettings.getState().restoreEditors) return;
    const open = useEditors.getState().of(tabId).docs;
    if (open.some((d) => !isNote(d.path))) return;
    const state = withNotes(restoredState(saved), open);
    if (!state.docs.length) return;
    pending.set(tabId, new Map(Object.entries(saved.views ?? {})));
    known.set(tabId, saved.views ?? {});
    useEditors.getState().restore(tabId, state);
  });
}

if (typeof window !== 'undefined') {
  // The start page's notes of the last session, once the window is idle.
  for (const tab of useWorkspace.getState().tabs)
    if (tab.path === null) restore(tab.id, START_PAGE_KEY);
  useWorkspace.subscribe((state, previous) => {
    for (const tab of state.tabs) {
      const before = previous.tabs.find((t) => t.id === tab.id);
      // A new start page: its notes are saved from now on (and the last ones shown, if any).
      if (tab.path === null && !before) restore(tab.id, START_PAGE_KEY);
      if (tab.workspace && before?.workspace?.path !== tab.workspace.path) {
        // Another workspace in the same tab: its own session.
        settled.delete(tab.id);
        pending.delete(tab.id);
        known.delete(tab.id);
        restore(tab.id, tab.workspace.path);
      }
    }
    for (const id of [...settled])
      if (!state.tabs.some((t) => t.id === id)) {
        settled.delete(id);
        pending.delete(id);
        known.delete(id);
      }
  });
  useEditors.subscribe((state, previous) => {
    if (state.tabs !== previous.tabs) saveSoon();
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('beforeunload', save);
}
