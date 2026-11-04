// Diagram window (issue #54): what it shows. Only this store is on the start-up path (entry
// points: explorer and editor menus, palette); the window, the builders, dagre and its worker
// load on the first opening (components/diagrams/DiagramHost.tsx, `React.lazy`).
import { create } from 'zustand';
import type { LspPosition } from '../lib/diagrams/lspPort';

/** Scope of a class diagram, as asked from a menu. */
export type ClassScopeRequest =
  | { kind: 'file'; path: string }
  /** A folder of the workspace, or a project's folder (`project`: its file). */
  | { kind: 'folder'; path: string; project?: string }
  /** The namespace declared in `path`, across the files of its project. */
  | { kind: 'namespace'; path: string; namespace: string }
  /** The type at a place (editor: "Show class diagram"), with its supertypes and subtypes. */
  | { kind: 'type'; path: string; at: LspPosition }
  /**
   * Given files (the entity classes of an EF context, when its model cannot be read: ADR 0018);
   * `path` is the first one (its language server).
   */
  | { kind: 'files'; path: string; paths: string[]; title: string };

export type DiagramRequest =
  /** `project`: a project to start highlighted. */
  | { kind: 'projects'; tabId: string; project?: string }
  | { kind: 'classes'; tabId: string; scope: ClassScopeRequest }
  | { kind: 'usages'; tabId: string; path: string; at: LspPosition };

interface DiagramsState {
  /** The window was opened once: its chunk stays mounted (React.lazy). */
  loaded: boolean;
  request: DiagramRequest | null;
  /** Changes with every opening, so that the same diagram asked again is read again. */
  seq: number;
  /** The last diagram, reopened by "Diagram: show again". */
  last: DiagramRequest | null;
  open(request: DiagramRequest): void;
  reopen(): void;
  close(): void;
}

export const useDiagrams = create<DiagramsState>()((set, get) => ({
  loaded: false,
  request: null,
  seq: 0,
  last: null,
  open: (request) => set((s) => ({ loaded: true, request, last: request, seq: s.seq + 1 })),
  reopen: () => {
    const { last } = get();
    if (last) set((s) => ({ loaded: true, request: last, seq: s.seq + 1 }));
  },
  close: () => set({ request: null }),
}));
