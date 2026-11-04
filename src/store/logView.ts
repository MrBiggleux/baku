// Structured log view (issue #57): which Output channels are shown structured (by task key, so
// that the next run of the same task is too), the format chosen for a channel or a log file
// (absent: detected), and the text mode of log files (the viewer by default). Remembered under
// `baku.logView`.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { useWorkspace } from './workspace';

/** Files opened in the log viewer rather than the text editor. */
export const isLogPath = (path: string) => /\.(log|clef|ndjson)$/i.test(path);

export type LogFileMode = 'viewer' | 'text';

/** Choices remembered at most, per kind: the oldest one is forgotten first. */
const MAX_REMEMBERED = 200;

const remember = <T>(map: Readonly<Record<string, T>>, key: string, value: T | null) => {
  const next = { ...map };
  delete next[key];
  if (value !== null) next[key] = value;
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED))) delete next[old];
  return next;
};

interface LogViewState {
  /** Channels shown structured, by task key (`debug:API`, `custom:api-json`…). */
  structured: Record<string, true>;
  /** Format chosen, by channel key or absolute file path. */
  profiles: Record<string, string>;
  /** Log files shown as text, by absolute path (the viewer otherwise). */
  textFiles: Record<string, true>;
  setStructured(key: string, on: boolean): void;
  setProfile(key: string, profile: string | null): void;
  setFileMode(key: string, mode: LogFileMode): void;
}

export const useLogView = create<LogViewState>()(
  persist(
    (set) => ({
      structured: {},
      profiles: {},
      textFiles: {},
      setStructured: (key, on) =>
        set((s) => ({ structured: remember(s.structured, key, on ? true : null) })),
      setProfile: (key, profile) =>
        set((s) => ({ profiles: remember(s.profiles, key, profile || null) })),
      setFileMode: (key, mode) =>
        set((s) => ({ textFiles: remember(s.textFiles, key, mode === 'text' ? true : null) })),
    }),
    { name: 'baku.logView', version: 1 },
  ),
);

// A closed main tab closes its log documents (the engine knows them by tab).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((t) => t.id));
  for (const tab of previous.tabs)
    if (!open.has(tab.id)) void backend.closeTabLogs(tab.id).catch(() => {});
});
