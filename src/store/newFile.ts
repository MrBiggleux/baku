// "New file" dialog of the explorer (issue #31): which folder of which tab it creates into.
import { create } from 'zustand';

export interface NewFileTarget {
  tabId: string;
  /** Folder, relative to the workspace root ('' = root). */
  dir: string;
}

export const useNewFile = create<{
  target: NewFileTarget | null;
  /** Opened once: the dialog's chunk is loaded and stays mounted (closing animation). */
  loaded: boolean;
  open(target: NewFileTarget): void;
  close(): void;
}>()((set) => ({
  target: null,
  loaded: false,
  open: (target) => set({ target, loaded: true }),
  close: () => set({ target: null }),
}));
