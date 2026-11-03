// Breakpoints of each workspace (issue #42), kept by Baku per workspace path (as Visual Studio
// keeps them in its `.vs` folder, never in the solution): line breakpoints, function
// breakpoints and exception settings, plus what the running session says about each one
// (verified, moved to a line with code; not saved). The editor shows them in the gutter
// (src/editor/debug.ts), the Breakpoints panel lists them, store/debug.ts sends them to the
// sessions.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_EXCEPTIONS,
  moveLines,
  newBreakpointId,
  toggleAt,
  type Breakpoint,
  type BreakpointRuntime,
  type ExceptionSettings,
  type FunctionBreakpoint,
} from '../lib/debug/breakpoints';
import { validExceptions } from '../lib/debug/exceptions';

export interface WorkspaceBreakpoints {
  breakpoints: Breakpoint[];
  functions: FunctionBreakpoint[];
  exceptions: ExceptionSettings;
}

const EMPTY: WorkspaceBreakpoints = {
  breakpoints: [],
  functions: [],
  exceptions: DEFAULT_EXCEPTIONS,
};

/** The breakpoint editor (components/debug/BreakpointDialog.tsx). */
export interface EditRequest {
  workspace: string;
  /** Breakpoint being edited; for a new one, its place and the field to focus. */
  id: string | null;
  path: string;
  line: number;
  focus?: 'condition' | 'hit' | 'log';
}

interface BreakpointsState {
  /** By workspace path (what the tab opened). */
  workspaces: Record<string, WorkspaceBreakpoints>;
  /** State in the running session, by breakpoint id. */
  runtime: Record<string, BreakpointRuntime>;
  editing: EditRequest | null;
  /** Workspace whose "Exception Settings" window is open (issue #73). */
  exceptionsOf: string | null;
  /** Adds or removes the breakpoint of a line. */
  toggle(workspace: string, path: string, line: number): void;
  /** Adds a breakpoint (or replaces the one of its line); returns its id. */
  put(workspace: string, breakpoint: Omit<Breakpoint, 'id'> & { id?: string }): string;
  update(workspace: string, id: string, patch: Partial<Omit<Breakpoint, 'id'>>): void;
  remove(workspace: string, ids: readonly string[]): void;
  removeAll(workspace: string): void;
  setAllEnabled(workspace: string, enabled: boolean): void;
  /** Lines moved by edits of a file (`lines`: new line by id). */
  moveLines(workspace: string, lines: ReadonlyMap<string, number>): void;
  addFunction(workspace: string, name: string): void;
  updateFunction(
    workspace: string,
    id: string,
    patch: Partial<Omit<FunctionBreakpoint, 'id'>>,
  ): void;
  removeFunction(workspace: string, id: string): void;
  setExceptions(workspace: string, patch: Partial<ExceptionSettings>): void;
  setRuntime(entries: Record<string, BreakpointRuntime>): void;
  /** Updates the breakpoint the adapter knows by `adapterId`. */
  patchRuntime(adapterId: number, patch: Partial<BreakpointRuntime>): void;
  clearRuntime(): void;
  /** Replaces what the sessions say (merged by store/debug.ts across the sessions of the tabs). */
  replaceRuntime(entries: Record<string, BreakpointRuntime>): void;
  edit(request: EditRequest | null): void;
  /** Opens (a workspace path) or closes (`null`) the "Exception Settings" window. */
  editExceptions(workspace: string | null): void;
}

export const useBreakpoints = create<BreakpointsState>()(
  persist(
    (set, get) => {
      const change = (
        workspace: string,
        f: (w: WorkspaceBreakpoints) => Partial<WorkspaceBreakpoints>,
      ) =>
        set((s) => {
          const current = s.workspaces[workspace] ?? EMPTY;
          return { workspaces: { ...s.workspaces, [workspace]: { ...current, ...f(current) } } };
        });
      const breakpoints = (workspace: string, f: (list: Breakpoint[]) => Breakpoint[]) =>
        change(workspace, (w) => ({ breakpoints: f(w.breakpoints) }));
      return {
        workspaces: {},
        runtime: {},
        editing: null,
        exceptionsOf: null,
        toggle: (workspace, path, line) =>
          breakpoints(workspace, (list) => toggleAt(list, path, line)),
        put(workspace, breakpoint) {
          const id = breakpoint.id ?? newBreakpointId();
          breakpoints(workspace, (list) => [
            ...list.filter(
              (b) => b.id !== id && !(b.path === breakpoint.path && b.line === breakpoint.line),
            ),
            { ...breakpoint, id },
          ]);
          return id;
        },
        update: (workspace, id, patch) =>
          breakpoints(workspace, (list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b))),
        remove: (workspace, ids) =>
          breakpoints(workspace, (list) => list.filter((b) => !ids.includes(b.id))),
        removeAll: (workspace) => change(workspace, () => ({ breakpoints: [], functions: [] })),
        setAllEnabled: (workspace, enabled) =>
          change(workspace, (w) => ({
            breakpoints: w.breakpoints.map((b) => (b.enabled === enabled ? b : { ...b, enabled })),
            functions: w.functions.map((f) => (f.enabled === enabled ? f : { ...f, enabled })),
          })),
        moveLines(workspace, lines) {
          const current = get().workspaces[workspace]?.breakpoints;
          if (!current) return;
          const moved = moveLines(current, lines);
          // React tip: the same array when nothing moved: subscribers are not woken up.
          if (moved !== current) breakpoints(workspace, () => moved);
        },
        addFunction(workspace, name) {
          const trimmed = name.trim();
          if (!trimmed) return;
          change(workspace, (w) => ({
            functions: [...w.functions, { id: newBreakpointId(), name: trimmed, enabled: true }],
          }));
        },
        updateFunction: (workspace, id, patch) =>
          change(workspace, (w) => ({
            functions: w.functions.map((f) => (f.id === id ? { ...f, ...patch } : f)),
          })),
        removeFunction: (workspace, id) =>
          change(workspace, (w) => ({ functions: w.functions.filter((f) => f.id !== id) })),
        setExceptions: (workspace, patch) =>
          change(workspace, (w) => ({ exceptions: { ...w.exceptions, ...patch } })),
        setRuntime: (entries) => set((s) => ({ runtime: { ...s.runtime, ...entries } })),
        patchRuntime(adapterId, patch) {
          const runtime = get().runtime;
          const id = Object.keys(runtime).find((key) => runtime[key].adapterId === adapterId);
          if (id) set({ runtime: { ...runtime, [id]: { ...runtime[id], ...patch } } });
        },
        clearRuntime: () => set({ runtime: {} }),
        replaceRuntime: (runtime) => set({ runtime }),
        edit: (editing) => set({ editing }),
        editExceptions: (exceptionsOf) => set({ exceptionsOf }),
      };
    },
    {
      name: 'baku.breakpoints',
      version: 1,
      partialize: (s) => ({ workspaces: s.workspaces }),
      // A saved entry missing a field (hand-edited, older version) is completed.
      merge: (persisted, current) => {
        const saved = (persisted as { workspaces?: Record<string, Partial<WorkspaceBreakpoints>> })
          ?.workspaces;
        const workspaces: Record<string, WorkspaceBreakpoints> = {};
        for (const [path, entry] of Object.entries(saved ?? {}))
          workspaces[path] = {
            breakpoints: Array.isArray(entry?.breakpoints) ? entry.breakpoints : [],
            functions: Array.isArray(entry?.functions) ? entry.functions : [],
            exceptions: validExceptions(entry?.exceptions),
          };
        return { ...current, workspaces };
      },
    },
  ),
);

/** Breakpoints of a workspace (React tip: a narrow selector, a stable empty value). */
export const useWorkspaceBreakpoints = (workspace: string | null | undefined) =>
  useBreakpoints((s) => (workspace && s.workspaces[workspace]) || EMPTY);

export const breakpointsOf = (workspace: string | null | undefined) =>
  (workspace && useBreakpoints.getState().workspaces[workspace]) || EMPTY;
