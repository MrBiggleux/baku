// Language servers of each main tab (ADR 0009): state and progress for the status bar, from
// the `baku://lsp` events. The documents, requests and diagnostics are the editor bridge's
// (src/editor/lsp.ts, loaded with the editor); this store stays small and on the start-up
// path. A closed tab stops its servers.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { InstallProgress, LspEvent, LspLoadProblem, LspServerState } from '../lib/types';
import { useWorkspace } from './workspace';

export interface ServerProgress {
  title: string;
  message?: string;
  percentage?: number;
}

export interface ServerStatus {
  state: LspServerState;
  /** `Roslyn`; the tool name while downloading. */
  server: string;
  /** Engine error of `failed`. */
  error?: unknown;
  download?: InstallProgress;
  /** Latest work in progress of the server (loading projects, restore…). */
  progress?: ServerProgress;
  /** Problems of its latest project load (Roslyn): the status bar shows them. */
  problems?: LspLoadProblem[];
}

interface LspState {
  /** Tab id → language → status. */
  tabs: Record<string, Record<string, ServerStatus>>;
  /** Applies an event (pure function of the state, tested through it). */
  apply(event: LspEvent): void;
}

const sameProblems = (a: LspLoadProblem[], b: LspLoadProblem[]) =>
  a.length === b.length &&
  a.every((p, i) => p.project === b[i].project && p.message === b[i].message);

/** Work in progress by tab, language and token: the status bar shows the latest one. */
const progress = new Map<string, Map<string, ServerProgress>>();

export const useLsp = create<LspState>()((set, get) => ({
  tabs: {},
  apply(event) {
    if (event.kind !== 'state' && event.kind !== 'progress' && event.kind !== 'load-problems')
      return;
    // A closed tab is not brought back by a late event.
    if (!useWorkspace.getState().tabs.some((t) => t.id === event.tabId)) return;
    const key = `${event.tabId}\n${event.language}`;
    const current = get().tabs[event.tabId]?.[event.language];
    let next: ServerStatus;
    if (event.kind === 'load-problems') {
      if (!current || sameProblems(current.problems ?? [], event.problems)) return;
      next = { ...current, problems: event.problems.length ? event.problems : undefined };
    } else if (event.kind === 'state') {
      if (event.state !== 'loading' && event.state !== 'ready') progress.delete(key);
      next = {
        state: event.state,
        server: event.server || current?.server || '',
        error: event.error,
        download: event.download,
        progress:
          event.state === 'loading' || event.state === 'ready' ? current?.progress : undefined,
        // Kept while the same process runs: the next load says again.
        problems:
          event.state === 'loading' || event.state === 'ready' ? current?.problems : undefined,
      };
    } else {
      if (!current) return;
      const tokens = progress.get(key) ?? new Map<string, ServerProgress>();
      progress.set(key, tokens);
      if (event.done) tokens.delete(event.token);
      else
        tokens.set(event.token, {
          title: event.title,
          message: event.message,
          percentage: event.percentage,
        });
      const latest = [...tokens.values()].pop();
      if (
        latest?.title === current.progress?.title &&
        latest?.message === current.progress?.message &&
        latest?.percentage === current.progress?.percentage
      )
        return;
      next = { ...current, progress: latest };
    }
    set((s) => ({
      tabs: { ...s.tabs, [event.tabId]: { ...s.tabs[event.tabId], [event.language]: next } },
    }));
  },
}));

backend.onLspEvent((event) => useLsp.getState().apply(event));

// A closed tab stops its language servers and forgets their state.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useLsp.getState().tabs;
  const closed = Object.keys(tabs).filter((id) => !open.has(id));
  if (!closed.length) return;
  for (const id of closed) {
    void backend.lspStop(id).catch(() => {});
    for (const key of [...progress.keys()]) if (key.startsWith(`${id}\n`)) progress.delete(key);
  }
  useLsp.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});
