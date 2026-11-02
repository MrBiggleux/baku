// .NET of each main tab (ADR 0009): SDK and MSBuild status, and the MSBuild evaluations of the
// projects (second stage of the explorer, ADR 0008). Evaluations run after start-up, in small
// batches, so that the explorer fills in progressively; the workspace host of a tab is stopped
// when the tab closes.
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { isEvaluable } from '../lib/explorerTree';
import type { DotnetStatus, EvaluatedProject, SolutionNode, Workspace } from '../lib/types';
import { useWorkspace } from './workspace';

export interface DotnetTabState {
  /** `null` until asked (status bar), refreshed after each evaluation. */
  status: DotnetStatus | null;
  /** Evaluated projects, by project path (relative to the workspace root). */
  projects: Readonly<Record<string, EvaluatedProject>>;
  /** Evaluations still running. */
  running: boolean;
  /** Last failure (no SDK, host missing or failed): engine error `{ code, subject, detail }`. */
  error: unknown;
  /** Path of the workspace whose projects are (being) evaluated. */
  workspacePath: string | null;
}

const initial = (): DotnetTabState => ({
  status: null,
  projects: {},
  running: false,
  error: null,
  workspacePath: null,
});

/**
 * Projects per request: a small first batch so that the first dependencies appear quickly,
 * then larger ones (each request parses the SDK's imports again: docs/performance.md).
 */
const FIRST_BATCH = 8;
const BATCH = 32;
/** Delay before the first evaluation: never on the start-up path (spec §11). */
const START_DELAY_MS = 600;

/** Paths of the projects MSBuild evaluates, in solution order. */
export function evaluableProjects(nodes: SolutionNode[], out: string[] = []): string[] {
  for (const node of nodes)
    if (node.type === 'folder') evaluableProjects(node.children, out);
    else if (node.type === 'project' && isEvaluable(node.kind)) out.push(node.path);
  return out;
}

/** Evaluation runs by tab: a newer run (refresh, other workspace) makes the older one stop. */
const generations = new Map<string, number>();

interface DotnetState {
  tabs: Record<string, DotnetTabState>;
  /** Asks the status once for a tab (SDK found, host running…). */
  loadStatus(tabId: string, force?: boolean): void;
  /** Evaluates the projects of the tab's workspace once (again with `force`, refresh button). */
  evaluate(tabId: string, workspace: Workspace, force?: boolean): void;
}

export const useDotnet = create<DotnetState>()((set, get) => {
  const update = (tabId: string, patch: (s: DotnetTabState) => Partial<DotnetTabState>) =>
    set((state) => {
      // A closed tab is not brought back by a late answer.
      if (!useWorkspace.getState().tabs.some((t) => t.id === tabId)) return state;
      const current = state.tabs[tabId] ?? initial();
      return { tabs: { ...state.tabs, [tabId]: { ...current, ...patch(current) } } };
    });
  const statusOf = (tabId: string) =>
    backend.dotnetStatus(tabId).then(
      (status) => update(tabId, () => ({ status })),
      () => {},
    );

  async function run(tabId: string, workspace: Workspace, generation: number) {
    const paths = evaluableProjects(workspace.solution.nodes);
    const configuration = workspace.solution.configurations[0]?.split('|')[0];
    const current = () =>
      generations.get(tabId) === generation && get().tabs[tabId]?.workspacePath === workspace.path;
    try {
      for (let i = 0, size = FIRST_BATCH; i < paths.length && current(); i += size, size = BATCH) {
        const result = await backend.evaluateProjects(
          tabId,
          workspace.path,
          paths.slice(i, i + size),
          configuration,
        );
        if (!current()) return;
        update(tabId, (s) => ({
          projects: {
            ...s.projects,
            ...Object.fromEntries(result.projects.map((p) => [p.path, p])),
          },
          status: s.status && {
            ...s.status,
            msbuild: result.msbuild ?? s.status.msbuild,
            hostRunning: s.status.hostRunning || !!result.msbuild,
          },
        }));
      }
      if (current()) update(tabId, () => ({ running: false, error: null }));
    } catch (error) {
      if (current()) update(tabId, () => ({ running: false, error }));
    }
    void statusOf(tabId);
  }

  return {
    tabs: {},
    loadStatus(tabId, force) {
      if (!force && get().tabs[tabId]?.status) return;
      void statusOf(tabId);
    },
    evaluate(tabId, workspace, force) {
      if (workspace.kind === 'folder') return;
      const state = get().tabs[tabId];
      if (!force && state?.workspacePath === workspace.path) return;
      if (!evaluableProjects(workspace.solution.nodes).length) return;
      update(tabId, (s) => ({
        workspacePath: workspace.path,
        running: true,
        error: null,
        // Refresh: keep what is shown until the new results arrive.
        projects: s.workspacePath === workspace.path ? s.projects : {},
      }));
      const generation = (generations.get(tabId) ?? 0) + 1;
      generations.set(tabId, generation);
      setTimeout(() => void run(tabId, workspace, generation), force ? 0 : START_DELAY_MS);
    },
  };
});

// A closed tab stops its workspace host and forgets its state.
useWorkspace.subscribe((state) => {
  const open = new Set(state.tabs.map((t) => t.id));
  const tabs = useDotnet.getState().tabs;
  const closed = Object.keys(tabs).filter((id) => !open.has(id));
  if (!closed.length) return;
  for (const id of closed) {
    generations.delete(id);
    if (tabs[id].workspacePath) void backend.dotnetStop(id).catch(() => {});
  }
  useDotnet.setState({
    tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
  });
});
