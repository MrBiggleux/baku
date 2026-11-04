// Output channels of each main tab (issue #21, ADR 0009): one channel per task (and one for the
// builds), owned by the tab and stopped with it. A run replaces the output of its channel; the
// engine sends the decoded lines in batches (`baku://process`, every ~50 ms at most).
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { backend } from '../lib/backend';
import type { ExitInfo, OutputEntry, ProcessEvent } from '../lib/types';
import { useLayout } from './layout';
import { useWorkspace } from './workspace';

/** Lines kept per channel: the oldest ones are dropped beyond (a server running for hours). */
export const MAX_LINES = 50_000;

export type RunStatus = 'starting' | 'running' | 'succeeded' | 'failed' | 'stopped';

export interface OutputChannel {
  /** Task key (`npm:<package.json>:<script>`, `custom:<id>`, `build`), unique in the tab. */
  key: string;
  tabId: string;
  kind: 'task' | 'build' | 'debug';
  label: string;
  /** Folder of the process: relative locations of its output are resolved against it. */
  cwd: string;
  engineId: string | null;
  status: RunStatus;
  exit: ExitInfo | null;
  /** The process could not start (engine error `{ code, subject, detail }`). */
  error: unknown;
  lines: readonly OutputEntry[];
  /** Lines dropped at the start (beyond `MAX_LINES`). */
  dropped: number;
}

interface TabOutput {
  channels: readonly OutputChannel[];
  active: string | null;
}

const EMPTY: TabOutput = { channels: [], active: null };

/** A run: what to start, and who follows its output (the build collects diagnostics). */
export interface RunRequest {
  tabId: string;
  key: string;
  kind: 'task' | 'build' | 'debug';
  label: string;
  cwd: string;
  /** Starts the process; returns its engine id. */
  start: () => Promise<string>;
  onEntries?: (entries: OutputEntry[]) => void;
  /** End of the run, or `null` when it could not start. */
  onExit?: (exit: ExitInfo | null) => void;
  /**
   * Stops the run instead of stopping its engine process (a debug session: its output comes
   * as a process's, the session id as process id).
   */
  stop?: () => void;
  /** Starts the run again instead of restarting its engine process. */
  restart?: () => Promise<void>;
  /** Keeps the channel's previous lines (the steps of one plugin command, issue #52). */
  keepOutput?: boolean;
}

const channelId = (tabId: string, key: string) => `${tabId}\n${key}`;
/** Last request of each channel (restart), by channel id. */
const requests = new Map<string, RunRequest>();
/** Channel of each running engine process. */
const byEngine = new Map<string, string>();
/** Events of a process whose id is not known yet (it started and spoke before `start` returned). */
const early = new Map<string, { at: number; events: ProcessEvent[] }>();
let listening = false;

interface OutputState {
  tabs: Record<string, TabOutput>;
  /**
   * Runs a task in its channel (its previous output is replaced, a previous run stopped), shows
   * the Output panel on that channel. Resolves once started, or with the start error.
   */
  run(request: RunRequest): Promise<unknown>;
  stop(tabId: string, key: string): void;
  /** Stops the running process and starts it again (same command), or runs it again. */
  restart(tabId: string, key: string): Promise<void>;
  activate(tabId: string, key: string): void;
  /**
   * Status of an ended run whose exit code is unknown (a test runner under js-debug, which
   * reports none), from what its owner read since (the test report).
   */
  settle(tabId: string, key: string, succeeded: boolean): void;
  clear(tabId: string, key: string): void;
  /** Closes a channel (its process is stopped). */
  close(tabId: string, key: string): void;
  /** Lines written without a process (a plugin's channel, issue #53); created if needed. */
  append(tabId: string, key: string, label: string, entries: OutputEntry[]): void;
}

export const useOutput = create<OutputState>()((set, get) => {
  const update = (tabId: string, change: (t: TabOutput) => TabOutput) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: change(s.tabs[tabId] ?? EMPTY) } }));
  const patch = (
    tabId: string,
    key: string,
    change: (c: OutputChannel) => Partial<OutputChannel>,
  ) =>
    update(tabId, (t) => ({
      ...t,
      channels: t.channels.map((c) => (c.key === key ? { ...c, ...change(c) } : c)),
    }));
  const find = (tabId: string, key: string) =>
    get().tabs[tabId]?.channels.find((c) => c.key === key);

  function handle(event: ProcessEvent) {
    const id = byEngine.get(event.id);
    if (!id) {
      // Not known yet: kept a few seconds for the `start` that will claim it.
      const now = Date.now();
      for (const [engineId, pending] of early)
        if (now - pending.at > 10_000) early.delete(engineId);
      const pending = early.get(event.id) ?? { at: now, events: [] };
      pending.events.push(event);
      early.set(event.id, pending);
      return;
    }
    const request = requests.get(id);
    if (!request) return;
    if ('entries' in event) {
      patch(request.tabId, request.key, (c) => {
        const lines = c.lines.concat(event.entries);
        const extra = Math.max(0, lines.length - MAX_LINES);
        return { lines: extra ? lines.slice(extra) : lines, dropped: c.dropped + extra };
      });
      request.onEntries?.(event.entries);
    } else {
      byEngine.delete(event.id);
      const { exit } = event;
      patch(request.tabId, request.key, () => ({
        status: exit.killed ? 'stopped' : exit.code === 0 ? 'succeeded' : 'failed',
        exit,
        engineId: null,
      }));
      request.onExit?.(exit);
    }
  }

  /** Follows the output of the engine process `engineId` in the channel of `request`. */
  function attach(request: RunRequest, engineId: string) {
    byEngine.set(engineId, channelId(request.tabId, request.key));
    patch(request.tabId, request.key, (c) => ({
      engineId,
      status: c.status === 'starting' ? 'running' : c.status,
    }));
    const pending = early.get(engineId);
    early.delete(engineId);
    for (const event of pending?.events ?? []) handle(event);
  }

  /** Forgets the running process of a channel: its last events are ignored. */
  function detach(channel: OutputChannel | undefined) {
    if (channel?.engineId) byEngine.delete(channel.engineId);
  }

  return {
    tabs: {},
    async run(request) {
      if (!listening) {
        listening = true;
        backend.onProcessEvent(handle);
      }
      const { tabId, key } = request;
      const previous = find(tabId, key);
      if (previous?.engineId) {
        detach(previous);
        void backend.stopProcess(previous.engineId).catch(() => {});
        requests.get(channelId(tabId, key))?.onExit?.(null);
      }
      requests.set(channelId(tabId, key), request);
      const fresh: OutputChannel = {
        key,
        tabId,
        kind: request.kind,
        label: request.label,
        cwd: request.cwd,
        engineId: null,
        status: 'starting',
        exit: null,
        error: null,
        lines: request.keepOutput ? (previous?.lines ?? []) : [],
        dropped: request.keepOutput ? (previous?.dropped ?? 0) : 0,
      };
      update(tabId, (t) => ({
        channels: previous
          ? t.channels.map((c) => (c.key === key ? fresh : c))
          : [...t.channels, fresh],
        active: key,
      }));
      useLayout.getState().show('output');
      try {
        const engineId = await request.start();
        // Replaced or closed meanwhile: the process is not wanted any more.
        if (requests.get(channelId(tabId, key)) !== request || !find(tabId, key)) {
          void backend.stopProcess(engineId).catch(() => {});
          return null;
        }
        attach(request, engineId);
        return null;
      } catch (error) {
        if (requests.get(channelId(tabId, key)) === request)
          patch(tabId, key, () => ({ status: 'failed', error }));
        request.onExit?.(null);
        return error;
      }
    },
    stop(tabId, key) {
      const channel = find(tabId, key);
      const own = requests.get(channelId(tabId, key))?.stop;
      if (channel?.engineId && own) own();
      else if (channel?.engineId) void backend.stopProcess(channel.engineId).catch(() => {});
    },
    async restart(tabId, key) {
      const channel = find(tabId, key);
      const request = requests.get(channelId(tabId, key));
      if (!channel || !request) return;
      if (request.restart) {
        await request.restart();
        return;
      }
      if (!channel.engineId) {
        await get().run(request);
        return;
      }
      const old = channel.engineId;
      detach(channel);
      patch(tabId, key, () => ({
        engineId: null,
        status: 'starting',
        exit: null,
        error: null,
        lines: [],
        dropped: 0,
      }));
      try {
        attach(request, await backend.restartProcess(old));
      } catch (error) {
        patch(tabId, key, () => ({ status: 'failed', error }));
      }
    },
    activate: (tabId, key) => update(tabId, (t) => ({ ...t, active: key })),
    settle: (tabId, key, succeeded) =>
      patch(tabId, key, (c) =>
        c.exit && c.exit.code === null && !c.exit.killed && !c.engineId
          ? { status: succeeded ? 'succeeded' : 'failed' }
          : {},
      ),
    clear: (tabId, key) => patch(tabId, key, () => ({ lines: [], dropped: 0 })),
    append(tabId, key, label, entries) {
      if (!find(tabId, key)) {
        const channel: OutputChannel = {
          ...{ key, tabId, kind: 'task', label, cwd: '', engineId: null, error: null },
          ...{ status: 'succeeded', exit: null, lines: [], dropped: 0 },
        };
        update(tabId, (t) => ({ channels: [...t.channels, channel], active: t.active ?? key }));
      }
      patch(tabId, key, (c) => {
        const lines = c.lines.concat(entries);
        const extra = Math.max(0, lines.length - MAX_LINES);
        return { lines: extra ? lines.slice(extra) : lines, dropped: c.dropped + extra };
      });
    },
    close(tabId, key) {
      const channel = find(tabId, key);
      if (!channel) return;
      const own = requests.get(channelId(tabId, key))?.stop;
      if (channel.engineId && own) own();
      else if (channel.engineId) void backend.stopProcess(channel.engineId).catch(() => {});
      detach(channel);
      requests.delete(channelId(tabId, key));
      update(tabId, (t) => {
        const index = t.channels.findIndex((c) => c.key === key);
        const channels = t.channels.filter((c) => c.key !== key);
        const active =
          t.active === key
            ? (channels[Math.min(index, channels.length - 1)]?.key ?? null)
            : t.active;
        return { channels, active };
      });
    },
  };
});

/** Output of a main tab (React tip: a narrow selector, a stable empty value). */
export const useTabOutput = (tabId: string) => useOutput((s) => s.tabs[tabId] ?? EMPTY);

/**
 * Status of every channel of a tab, by key. React tip: `useShallow` compares the returned
 * object field by field, so new output lines (same statuses) do not re-render the caller.
 */
export const useRunStatuses = (tabId: string) =>
  useOutput(
    useShallow((s) =>
      Object.fromEntries((s.tabs[tabId]?.channels ?? []).map((c) => [c.key, c.status])),
    ),
  ) as Record<string, RunStatus>;

export const isActive = (status: RunStatus | undefined) =>
  status === 'starting' || status === 'running';

// A closed main tab stops its processes (the engine knows them by tab, even those starting).
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((t) => t.id));
  const closed = previous.tabs.filter((t) => !open.has(t.id)).map((t) => t.id);
  if (!closed.length) return;
  const { tabs } = useOutput.getState();
  for (const tabId of closed) {
    void backend.stopTabProcesses(tabId).catch(() => {});
    for (const channel of tabs[tabId]?.channels ?? []) {
      if (channel.engineId) byEngine.delete(channel.engineId);
      requests.delete(channelId(tabId, channel.key));
    }
  }
  if (closed.some((id) => tabs[id]))
    useOutput.setState({
      tabs: Object.fromEntries(Object.entries(tabs).filter(([id]) => open.has(id))),
    });
});
