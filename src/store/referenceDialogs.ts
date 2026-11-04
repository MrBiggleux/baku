// Windows that add references to a project from the explorer (issue #65): which one is open,
// for which tab and project. Their chunk is loaded on the first opening (App.tsx).
import { create } from 'zustand';

/** Project references (several projects of the solution) or assembly files. */
export interface ReferenceDialog {
  kind: 'project' | 'assembly';
  tabId: string;
  /** Project path relative to the workspace root. */
  project: string;
}

export const useReferenceDialogs = create<{
  dialog: ReferenceDialog | null;
  /** Opened once: the chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  open(dialog: ReferenceDialog): void;
  close(): void;
}>()((set) => ({
  dialog: null,
  loaded: false,
  open: (dialog) => set({ dialog, loaded: true }),
  close: () => set({ dialog: null }),
}));
