// Local history of the files (src-tauri/src/history.rs): a version kept each time the editor
// saves a document (editor/index.ts `saveDocument`), and the window that lists them, compares
// one with the current text and restores it (LocalHistoryDialog.tsx).
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { aiExcludedIn } from './aiSettings';
import { onDisk } from '../lib/locations';
import type { HistoryLabel } from '../lib/types';

/** The file whose history is shown. */
export interface HistoryTarget {
  tabId: string;
  /** The workspace root (the file may be in an attached folder: `@<id>/…`). */
  root: string;
  path: string;
}

interface LocalHistoryState {
  target: HistoryTarget | null;
  show(target: HistoryTarget): void;
  hide(): void;
}

export const useLocalHistory = create<LocalHistoryState>()((set) => ({
  target: null,
  show: (target) => set({ target }),
  hide: () => set({ target: null }),
}));

/** Documents restored from the history and not saved since: their next version says so. */
const restored = new Set<string>();
const key = (tabId: string, path: string) => `${tabId}\n${path}`;

export const markRestored = (tabId: string, path: string) => restored.add(key(tabId, path));

/**
 * Keeps the text a save is about to write (before the write: the first time, the disk's own
 * version is kept too). A failure never blocks the save.
 */
export async function recordVersion(tabId: string, root: string, path: string, text: string) {
  // Files excluded from AI (environment files, credentials, keys…) are never copied into the
  // history: a rotated secret must not stay on disk for 30 days (security audit 2026-11-07).
  if (aiExcludedIn(tabId)(path)) return;
  const label: HistoryLabel = restored.delete(key(tabId, path)) ? 'restore' : 'save';
  try {
    await backend.historyRecord(...onDisk(root, path), text, label);
  } catch {
    // The history is a convenience: the save goes on.
  }
}
