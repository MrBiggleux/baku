// Git state of the main tabs (issue #75): branch and ahead / behind for the status bar, file
// status for the explorer decorations. Started off the start-up path (on idle, once a tab's
// workspace is loaded); a folder outside a repository costs one engine call and nothing else
// (no watcher, no status), and nothing at all when the integration is off (`gitEnabled`). Kept up to date incrementally:
// - the batches of the file watcher (store/fsWatch.ts) give the changed paths: only their
//   status is read again, batched (`BATCH_MS`), the whole status when a batch says "everything";
// - the watcher of the Git directory (`baku://git`: a commit, a checkout, a fetch done in
//   Gitsune or a terminal) reads the branch and the whole status again.
// The editor gutter and blame (src/editor/git.ts) follow `version`, bumped by both.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { buildDecorations, mergeStatus, type GitDecorations } from '../lib/git/decorations';
import type { FileBlame, FileHistory, GitInfo, GitStatusEntry } from '../lib/git/types';
import { onFilesChanged } from './fsWatch';
import { useSettings } from './settings';
import { useWorkspace, type WorkspaceTab } from './workspace';

/** Changed paths gathered before one status call (the watcher already batches by 300 ms). */
const BATCH_MS = 150;
/** Beyond, a batch reads the whole status rather than a long list of paths. */
const MAX_BATCH_PATHS = 400;

export interface GitTab {
  /** Workspace root followed. */
  root: string;
  /** `null`: not a repository (or not read yet, `loaded` false). */
  info: GitInfo | null;
  loaded: boolean;
  /** Explorer decorations (`null` until the first status). */
  deco: GitDecorations | null;
  /** The engine returned a partial status (very many changes). */
  truncated: boolean;
  /** Bumped when the status or HEAD may have changed (gutter, blame). */
  version: number;
}

/** The blame view of a document (a window, loaded on the first opening). */
export interface BlameView {
  tabId: string;
  path: string;
  /** Line of the cursor when it was opened (scrolled to). */
  line: number;
  /** Lines of the document's text when it was opened. */
  lines: string[];
  blame: FileBlame | null;
}

/** The history of a document (a window, loaded on the first opening). */
export interface HistoryView {
  tabId: string;
  path: string;
  /** `null` while it is read. */
  history: FileHistory | null;
  error?: unknown;
}

interface GitState {
  tabs: Record<string, GitTab>;
  /** Whether Gitsune is installed; `null` until asked (`ensureGitsune`). */
  gitsune: boolean | null;
  blameView: BlameView | null;
  historyView: HistoryView | null;
  /** Main tab whose branch picker is open. */
  branchPicker: string | null;
}

export const useGit = create<GitState>()(() => ({
  tabs: {},
  gitsune: null,
  blameView: null,
  historyView: null,
  branchPicker: null,
}));

/** Commits read at most for a history (the newest). */
export const HISTORY_LIMIT = 500;

/** Opens the history of a document of the main root (the commits that changed it). */
export async function openFileHistory(tabId: string, path: string) {
  const root = useGit.getState().tabs[tabId]?.info && useGit.getState().tabs[tabId]?.root;
  if (!root) return;
  useGit.setState({ historyView: { tabId, path, history: null } });
  void ensureGitsune();
  const view = (change: Partial<HistoryView>) => {
    const current = useGit.getState().historyView;
    if (current?.tabId === tabId && current.path === path)
      useGit.setState({ historyView: { ...current, ...change } });
  };
  await backend.git.fileHistory(root, path, HISTORY_LIMIT).then(
    (history) => view({ history }),
    (error: unknown) => view({ history: { commits: [], truncated: false }, error }),
  );
}

export const closeFileHistory = () => useGit.setState({ historyView: null });

/** Opens the branch picker of a main tab (in a repository). */
export function openBranchPicker(tabId: string) {
  if (useGit.getState().tabs[tabId]?.info) useGit.setState({ branchPicker: tabId });
}

export const closeBranchPicker = () => useGit.setState({ branchPicker: null });

/** Opens the blame view of a document's text (the blame is computed by the engine). */
export async function openBlameView(tabId: string, path: string, line: number, text: string) {
  const root = useGit.getState().tabs[tabId]?.root;
  if (!root) return;
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '' && lines.length > 1) lines.pop();
  useGit.setState({ blameView: { tabId, path, line, lines, blame: null } });
  void ensureGitsune();
  const blame = await backend.git
    .blame(root, path, text)
    .catch((): FileBlame => ({ hunks: [], commits: [], unavailable: true }));
  const view = useGit.getState().blameView;
  if (view?.tabId === tabId && view.path === path)
    useGit.setState({ blameView: { ...view, blame } });
}

export const closeBlameView = () => useGit.setState({ blameView: null });

/**
 * Text of an open document, given by the editor once loaded (src/editor/git.ts): the palette
 * reaches it without importing the editor, which would pull Monaco into the start-up chunk.
 */
let textPort: ((tabId: string, path: string) => string | undefined) | null = null;
export const setDocumentTextPort = (port: typeof textPort) => {
  textPort = port;
};
export const documentTextOf = (tabId: string, path: string) => textPort?.(tabId, path);

/** Status entries of each tab, kept out of the store (only the decorations are rendered). */
const entries = new Map<string, Map<string, GitStatusEntry>>();
/** Paths waiting for the next batch, by tab (`null`: the whole status). */
const pending = new Map<string, Set<string> | null>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Generation of each tab's root: an answer for a previous root is dropped. */
const generations = new Map<string, number>();

const patch = (tabId: string, change: Partial<GitTab>) =>
  useGit.setState((s) => {
    const current = s.tabs[tabId];
    if (!current) return s;
    return { tabs: { ...s.tabs, [tabId]: { ...current, ...change } } };
  });

const current = (tabId: string, generation: number) => generations.get(tabId) === generation;

/** Reads the branch and, in a repository, the whole status; starts the Git directory watcher. */
async function start(tabId: string, root: string) {
  const generation = (generations.get(tabId) ?? 0) + 1;
  generations.set(tabId, generation);
  entries.delete(tabId);
  useGit.setState((s) => ({
    tabs: {
      ...s.tabs,
      [tabId]: { root, info: null, loaded: false, deco: null, truncated: false, version: 0 },
    },
  }));
  const info = await backend.git.info(root).catch(() => null);
  if (!current(tabId, generation)) return;
  patch(tabId, { info, loaded: true });
  // Not a repository: nothing more, ever (until the workspace changes).
  if (!info) return;
  void backend.git.watch(tabId, root).catch(() => {});
  await readStatus(tabId, null);
}

/** Reads the status of `paths` (null: all) and updates the decorations. */
async function readStatus(tabId: string, paths: string[] | null) {
  const tab = useGit.getState().tabs[tabId];
  const generation = generations.get(tabId) ?? 0;
  if (!tab?.info) return;
  const update = await backend.git.status(tab.root, paths).catch(() => null);
  if (!update || !current(tabId, generation)) return;
  const next = mergeStatus(entries.get(tabId) ?? new Map(), paths, update);
  entries.set(tabId, next);
  const latest = useGit.getState().tabs[tabId];
  patch(tabId, {
    deco: buildDecorations(next.values()),
    truncated: paths === null ? update.truncated : (latest?.truncated ?? false),
    version: (latest?.version ?? 0) + 1,
  });
}

/** Queues paths of a batch of the file watcher (`null`: everything may have changed). */
function queue(tabId: string, paths: string[] | null) {
  const tab = useGit.getState().tabs[tabId];
  if (!tab?.info) return;
  const waiting = pending.has(tabId) ? pending.get(tabId)! : new Set<string>();
  let next: Set<string> | null = waiting;
  if (paths === null || waiting === null) next = null;
  else for (const path of paths) if (!path.startsWith('@')) waiting.add(path);
  if (next && next.size > MAX_BATCH_PATHS) next = null;
  if (next && !next.size) return;
  pending.set(tabId, next);
  if (timers.has(tabId)) return;
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      const batch = pending.get(tabId);
      pending.delete(tabId);
      if (batch === undefined) return;
      void readStatus(tabId, batch === null ? null : [...batch]);
    }, BATCH_MS),
  );
}

/** Branch and whole status again (a change in the Git directory). */
export async function refreshGit(tabId: string) {
  const tab = useGit.getState().tabs[tabId];
  if (!tab?.info) return;
  const generation = generations.get(tabId) ?? 0;
  const info = await backend.git.info(tab.root).catch(() => null);
  if (!current(tabId, generation)) return;
  patch(tabId, { info });
  if (info) await readStatus(tabId, null);
}

function stop(tabId: string) {
  generations.set(tabId, (generations.get(tabId) ?? 0) + 1);
  entries.delete(tabId);
  pending.delete(tabId);
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  if (useGit.getState().tabs[tabId]?.info) void backend.git.unwatch(tabId).catch(() => {});
  useGit.setState((s) => {
    const tabs = { ...s.tabs };
    delete tabs[tabId];
    // Its windows go with it (the integration turned off, the workspace closed).
    return {
      tabs,
      ...(s.blameView?.tabId === tabId && { blameView: null }),
      ...(s.historyView?.tabId === tabId && { historyView: null }),
      ...(s.branchPicker === tabId && { branchPicker: null }),
    };
  });
}

/** Starts and stops the Git state of the tabs as their workspaces come and go. */
function follow(tabs: readonly WorkspaceTab[]) {
  const roots = new Map<string, string>();
  // Integration off (setting): every tab stopped, none started.
  if (useSettings.getState().gitEnabled)
    for (const tab of tabs) if (tab.workspace) roots.set(tab.id, tab.workspace.root);
  for (const tabId of Object.keys(useGit.getState().tabs)) if (!roots.has(tabId)) stop(tabId);
  for (const [tabId, root] of roots)
    if (useGit.getState().tabs[tabId]?.root !== root) void start(tabId, root);
}

/** Runs `work` when the window is idle (never on the start-up path). */
const whenIdle = (work: () => void) =>
  typeof requestIdleCallback === 'function'
    ? requestIdleCallback(work, { timeout: 3000 })
    : setTimeout(work, 500);

let started = false;

/** Starts following the tabs (once, by the Git host, after the first render). */
export function startGit() {
  if (started) return;
  started = true;
  whenIdle(() => {
    backend.git.onEvent(({ key }) => void refreshGit(key));
    onFilesChanged((tabId, _root, files) => queue(tabId, files));
    follow(useWorkspace.getState().tabs);
    // React tip: a store subscription outside React (as fsWatch.ts): the Git state follows the
    // tabs even when no component shows it.
    useWorkspace.subscribe((state, previous) => {
      if (state.tabs !== previous.tabs) follow(state.tabs);
    });
    useSettings.subscribe((state, previous) => {
      if (state.gitEnabled !== previous.gitEnabled) follow(useWorkspace.getState().tabs);
    });
  });
}

let gitsuneAsked: Promise<boolean> | null = null;

/** Whether Gitsune is installed, asked once to the engine (then kept in the store). */
export function ensureGitsune(): Promise<boolean> {
  gitsuneAsked ??= backend.git.gitsuneInstalled().then(
    (installed) => {
      useGit.setState({ gitsune: installed });
      return installed;
    },
    () => {
      useGit.setState({ gitsune: false });
      return false;
    },
  );
  return gitsuneAsked;
}

/** Git state of a tab (in a repository), outside React. */
export const gitTab = (tabId: string): GitTab | undefined => useGit.getState().tabs[tabId];
