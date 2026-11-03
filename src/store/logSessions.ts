// The Logs panel (issue #60), per main tab (ADR 0009): the sources of its view (files, folders,
// network streams), and an epoch that opens a new view when the sources are replaced. Sources
// added or removed in the view itself are mirrored here without a new view.
import { create } from 'zustand';
import type { LogSourceSpec } from '../lib/types';
import { useLayout } from './layout';

export interface LogSession {
  sources: readonly LogSourceSpec[];
  /** Incremented when the sources are replaced: a new view. */
  epoch: number;
  /** A source asked from elsewhere (a log file's viewer), added by the panel's view. */
  pending?: LogSourceSpec;
}

const EMPTY: LogSession = { sources: [], epoch: 0 };

interface LogSessionsState {
  tabs: Record<string, LogSession>;
  of(tabId: string): LogSession;
  /** Opens the Logs panel on these sources (a new view). */
  open(tabId: string, sources: readonly LogSourceSpec[]): void;
  /** Adds a source to the panel's view (opened if it had none). */
  add(tabId: string, source: LogSourceSpec): void;
  /** The view's current sources (after an add or a remove in the view). */
  remember(tabId: string, sources: readonly LogSourceSpec[]): void;
  /** The pending source was added. */
  done(tabId: string): void;
}

/** Same source (path, or stream name). */
export const sameSource = (a: LogSourceSpec, b: LogSourceSpec) =>
  a.kind === b.kind && a.path === b.path;

export const useLogSessions = create<LogSessionsState>()((set, get) => ({
  tabs: {},
  of: (tabId) => get().tabs[tabId] ?? EMPTY,
  open: (tabId, sources) => {
    set((s) => ({
      tabs: { ...s.tabs, [tabId]: { sources, epoch: (s.tabs[tabId]?.epoch ?? 0) + 1 } },
    }));
    useLayout.getState().show('logs');
  },
  add: (tabId, source) => {
    const current = get().of(tabId);
    if (current.sources.some((s) => sameSource(s, source))) {
      useLayout.getState().show('logs');
      return;
    }
    if (!current.sources.length) get().open(tabId, [source]);
    else {
      // The panel's view adds it itself, without a new view.
      set((s) => ({ tabs: { ...s.tabs, [tabId]: { ...current, pending: source } } }));
      useLayout.getState().show('logs');
    }
  },
  remember: (tabId, sources) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: { ...get().of(tabId), sources } } })),
  done: (tabId) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: { ...get().of(tabId), pending: undefined } } })),
}));
