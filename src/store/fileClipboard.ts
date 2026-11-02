// Clipboard of the explorer (issue #31): files and folders cut or copied, pasted into another
// folder of the same workspace. Internal to Baku (the system clipboard keeps texts: "Copy
// path" writes there); a cut entry is shown dimmed until it is pasted.
import { create } from 'zustand';

export interface FileClipboard {
  /** Root of the workspace the entries belong to (absolute). */
  root: string;
  /** Paths relative to the root. */
  paths: string[];
  /** Cut (moved on paste, then forgotten) or copied (pasted as many times as wanted). */
  cut: boolean;
}

export const useFileClipboard = create<{
  entry: FileClipboard | null;
  set(entry: FileClipboard | null): void;
}>()((set) => ({
  entry: null,
  set: (entry) => set({ entry }),
}));
