// Opened workspace and recent workspaces (persisted under `baku.recent`).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend, inDemo } from '../lib/backend';
import type { Workspace, WorkspaceKind } from '../lib/types';

export interface RecentWorkspace {
  path: string;
  name: string;
  kind: WorkspaceKind;
  /** Last opening, ISO date. */
  openedAt: string;
}

/** Recent workspaces kept, most recent first. */
const MAX_RECENT = 12;

interface WorkspaceState {
  current: Workspace | null;
  /** Opening in progress (path), to show progress and avoid double clicks. */
  opening: string | null;
  /** Last opening error (engine error `{ code, subject, detail }`), shown by the start page. */
  error: unknown;
  recent: RecentWorkspace[];
  open(path: string): Promise<void>;
  close(): void;
  forget(path: string): void;
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      current: null,
      opening: null,
      error: null,
      recent: [],
      async open(path) {
        if (get().opening) return;
        set({ opening: path, error: null });
        try {
          const workspace = await backend.openWorkspace(path);
          const entry: RecentWorkspace = {
            path: workspace.path,
            name: workspace.name,
            kind: workspace.kind,
            openedAt: new Date().toISOString(),
          };
          set((s) => ({
            current: workspace,
            opening: null,
            recent: [entry, ...s.recent.filter((r) => r.path !== entry.path)].slice(0, MAX_RECENT),
          }));
        } catch (error) {
          set({ opening: null, error });
        }
      },
      close: () => set({ current: null }),
      forget: (path) => set((s) => ({ recent: s.recent.filter((r) => r.path !== path) })),
    }),
    {
      name: 'baku.recent',
      version: 1,
      // Only the list is saved: the workspace itself is reopened (files may have changed).
      partialize: (s) => ({ recent: s.recent }),
    },
  ),
);

/** Demo mode: the simulated workspaces appear as recent ones on the first start. */
export async function seedDemoRecent() {
  if (!inDemo || useWorkspace.getState().recent.length) return;
  const { DEMO_WORKSPACES } = await import('../lib/backend/demoData');
  const day = 86_400_000;
  useWorkspace.setState({
    recent: DEMO_WORKSPACES.map((w, i) => ({
      path: w.path,
      name: w.name,
      kind: w.kind,
      openedAt: new Date(Date.now() - (i + 1) * day * (i + 1)).toISOString(),
    })),
  });
}
