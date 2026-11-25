// Profiler (ADR 0012): the process followed, its live counters (polled every second), a CPU
// recording, and the GC heap snapshots taken (ten at most, the oldest dropped). One profiler for
// Baku: processes belong to no workspace. The heavy views are in components/profiler.
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { askConfirm } from '../lib/confirm';
import {
  compareSnapshots,
  cpuSummary,
  describeProcess,
  findStartedProcess,
  memorySummary,
  trendPerMinute,
} from '../lib/profiler';
import type {
  CounterRead,
  CpuProfile,
  CpuStatus,
  DiagProcess,
  DiagUnsupported,
  TracedRequest,
  GpuSample,
  HeapSnapshot,
} from '../lib/types';
import { appendRequests, requestSummary } from '../lib/requests';
import { useDebug } from './debug';
import { useLayout } from './layout';
import { useRun } from './run';
import { notify, useToasts } from './toasts';

export type ProfilerView = 'counters' | 'cpu' | 'memory' | 'requests';
const MAX_SNAPSHOTS = 10;

interface ProfilerState {
  view: ProfilerView;
  processes: DiagProcess[] | null;
  /** The .NET processes seen but not profilable, with why (ADR 0012, decision 5). */
  unsupported: DiagUnsupported[];
  loading: boolean;
  /** Error of the host or of the list (no .NET, host missing…). */
  error: unknown;
  pid: number | null;
  counters: { id: string; read: CounterRead | null } | null;
  cpu: { id: string; status: CpuStatus | null; stopping: boolean } | null;
  profile: CpuProfile | null;
  snapshots: HeapSnapshot[];
  snapshotting: boolean;
  /** Paths of the snapshots chosen (one: its types; two: their comparison). */
  chosen: string[];
  setView(view: ProfilerView): void;
  loadProcesses(): Promise<void>;
  select(pid: number | null): Promise<void>;
  startCpu(): Promise<void>;
  stopCpu(): Promise<void>;
  /** The GPU's load of the process followed (`null`: no source on this machine). */
  gpu: { last: GpuSample; points: [number, number][] } | null;
  /** A CPU profile of a JavaScript session being recorded (js-debug). */
  jsRecording: { sessionId: string; name: string; started: number; stopping: boolean } | null;
  startJsProfile(sessionId: string, name: string): Promise<void>;
  stopJsProfile(): Promise<void>;
  /** `System.Diagnostics.Metrics` meters followed with the counters (kept between sessions). */
  meters: string[];
  /** Changes the meters; the process followed is followed again with them. */
  setMeters(meters: string[]): Promise<void>;
  /** Waiting for the process of a program "Run and profile" started (its name). */
  waitingRun: string | null;
  /**
   * Runs the tab's startup project as "Run without debugging" does, then follows its process
   * as soon as it appears among the .NET processes (a minute and a half at most).
   */
  profileRun(tabId: string): Promise<void>;
  /**
   * Starts debugging the tab's startup project and follows the program's process as soon as
   * the debugger knows it; a program already debugged is followed at once.
   */
  profileDebug(tabId: string): Promise<void>;
  /** Follows a process (the counters' view), the panel brought forward. */
  follow(pid: number): Promise<void>;
  /** The tools (MSBuild nodes, compiler server, language servers…) shown in the picker. */
  showTools: boolean;
  setShowTools(on: boolean): void;
  /**
   * Stops the process followed: a program being debugged by ending its session, any other
   * after a confirmation.
   */
  stopProcess(tabId: string): Promise<void>;
  cancelRun(): void;
  takeSnapshot(): Promise<void>;
  choose(path: string): void;
  /** Sends the CPU profile or the chosen comparison to the AI chat. */
  analyse(tabId: string, kind: 'cpu' | 'memory'): Promise<void>;
  /**
   * The requests of the process followed (ASP.NET Core), traced since the view was opened;
   * `paused`: the list stays as it is (the host keeps tracing, it catches up on resume).
   */
  requests: {
    id: string;
    /** `eventpipe`: the process followed; `traced`: a run under OpenTelemetry (.NET Framework). */
    source: 'eventpipe' | 'traced';
    /** The program of a traced run. */
    name?: string;
    list: TracedRequest[];
    error: unknown;
    paused: boolean;
  } | null;
  /** `seq` of the request shown. */
  selectedRequest: number | null;
  startRequests(): Promise<void>;
  /**
   * Runs the startup project traced by OpenTelemetry's automatic instrumentation (the way to
   * see the requests of a .NET Framework application, IIS Express included), and follows them.
   */
  traceRun(tabId: string): Promise<void>;
  pauseRequests(paused: boolean): void;
  clearRequests(): void;
  selectRequest(seq: number | null): void;
  /** Sends a request (its SQL, calls, exceptions, warnings) to the AI chat. */
  analyseRequest(tabId: string, seq: number): Promise<void>;
}

/** The program of a tab being debugged (.NET), once its process id is known. */
function debuggedOf(tabId: string) {
  return (useDebug.getState().tabs[tabId]?.sessions ?? []).find(
    (s) => !s.parentId && s.type === 'dotnet' && s.pid !== null && s.status !== 'stopping',
  );
}

/**
 * The process of a program the tab already runs (debugged, or run without debugging), which
 * "profile" follows rather than starting the program again (a build would fail on its files).
 */
async function runningProcessOf(tabId: string): Promise<number | null> {
  const debugged = debuggedOf(tabId);
  if (debugged?.pid) return debugged.pid;
  const programs = (useRun.getState().tabs[tabId] ?? []).filter((r) => r.status === 'running');
  if (!programs.length) return null;
  const processes = await backend.diagProcesses().catch(() => null);
  return processes ? (findStartedProcess(processes, new Set(), programs)?.pid ?? null) : null;
}

const METERS_KEY = 'baku-profiler-meters';
const TOOLS_KEY = 'baku-profiler-tools';

function storedShowTools(): boolean {
  try {
    return localStorage.getItem(TOOLS_KEY) === '1';
  } catch {
    return false;
  }
}

function storedMeters(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(METERS_KEY) ?? '[]') as unknown;
    return Array.isArray(stored) ? stored.filter((m): m is string => typeof m === 'string') : [];
  } catch {
    return [];
  }
}

let countersTimer: ReturnType<typeof setInterval> | null = null;
let gpuTimer: ReturnType<typeof setInterval> | null = null;
let cpuTimer: ReturnType<typeof setInterval> | null = null;
let requestsTimer: ReturnType<typeof setInterval> | null = null;
/** `seq` of the last request read (the list may have been cleared since). */
let requestsSince = 0;

/** Polls a requests session every second (the process followed, or a traced run). */
function followRequests(id: string, source: 'eventpipe' | 'traced', name?: string) {
  const get = useProfiler.getState;
  const set = useProfiler.setState;
  const stopping = get().requests;
  if (stopping?.id && stopping.id !== id) stopRequests(stopping);
  requestsTimer = clear(requestsTimer);
  requestsSince = 0;
  useProfiler.setState({
    requests: { id, source, name, list: [], error: null, paused: false },
    selectedRequest: null,
  });
  const read = source === 'traced' ? backend.tracedRead : backend.diagRequestsRead;
  const poll = async () => {
    const current = get().requests;
    if (!current || current.id !== id || current.paused) return;
    try {
      const answer = await read(id, requestsSince);
      const now = get().requests;
      if (!now || now.id !== id) return;
      requestsSince = answer.requests.at(-1)?.seq ?? requestsSince;
      const list = appendRequests(now.list, answer.requests);
      if (list !== now.list || answer.error)
        set({ requests: { ...now, list, error: answer.error } });
      if (answer.ended || answer.error) requestsTimer = clear(requestsTimer);
    } catch (error) {
      requestsTimer = clear(requestsTimer);
      const now = get().requests;
      if (now?.id === id) set({ requests: { ...now, error } });
    }
  };
  void poll();
  requestsTimer = setInterval(() => void poll(), 1000);
}

/** Ends a requests session on its side. */
function stopRequests(requests: { id: string; source: 'eventpipe' | 'traced' }) {
  if (!requests.id) return;
  const stop = requests.source === 'traced' ? backend.tracedStop : backend.diagRequestsStop;
  void stop(requests.id).catch(() => {});
}

const clear = (timer: ReturnType<typeof setInterval> | null) => {
  if (timer) clearInterval(timer);
  return null;
};

export const useProfiler = create<ProfilerState>()((set, get) => ({
  view: 'counters',
  processes: null,
  unsupported: [],
  loading: false,
  error: null,
  pid: null,
  counters: null,
  cpu: null,
  profile: null,
  snapshots: [],
  snapshotting: false,
  chosen: [],
  waitingRun: null,
  meters: storedMeters(),
  gpu: null,
  jsRecording: null,
  requests: null,
  selectedRequest: null,
  async startJsProfile(sessionId, name) {
    if (get().jsRecording || get().cpu) return;
    try {
      await backend.debugProfileStart(sessionId);
      set({
        jsRecording: { sessionId, name, started: Date.now(), stopping: false },
        profile: null,
        view: 'cpu',
      });
    } catch (error) {
      notify.error(t('profiler.cpu.failed'), error);
    }
  },
  async stopJsProfile() {
    const recording = get().jsRecording;
    if (!recording || recording.stopping) return;
    set({ jsRecording: { ...recording, stopping: true } });
    try {
      const profile = await backend.debugProfileStop(recording.sessionId);
      set({ profile, jsRecording: null, view: 'cpu' });
    } catch (error) {
      set({ jsRecording: null });
      notify.error(t('profiler.cpu.failed'), error);
    }
  },
  async setMeters(meters) {
    const unique = [...new Set(meters.map((m) => m.trim()).filter(Boolean))];
    set({ meters: unique });
    try {
      localStorage.setItem(METERS_KEY, JSON.stringify(unique));
    } catch {
      // Kept for this session only.
    }
    const { pid } = get();
    if (pid !== null) await get().select(pid);
  },
  setView(view) {
    set({ view });
    if (view === 'requests' && get().pid !== null && !get().requests) void get().startRequests();
  },

  async startRequests() {
    const pid = get().pid;
    if (pid === null) return;
    try {
      const { id } = await backend.diagRequestsStart(pid);
      if (get().pid !== pid) {
        void backend.diagRequestsStop(id).catch(() => {});
        return;
      }
      followRequests(id, 'eventpipe');
    } catch (error) {
      set({ requests: { id: '', source: 'eventpipe', list: [], error, paused: false } });
    }
  },
  async traceRun(tabId) {
    await get().select(null);
    set({ view: 'requests' });
    const progress = notify.info(t('profiler.requests.preparing'));
    await useRun.getState().run(tabId, {
      async traceEnv(name) {
        try {
          const env = await backend.tracedEnv(name);
          const { id } = await backend.tracedStart(name);
          followRequests(id, 'traced', name);
          return env;
        } catch (error) {
          notify.error(t('profiler.requests.traceFailed'), error);
          return {};
        } finally {
          useToasts.getState().dismiss(progress);
        }
      },
    });
    useToasts.getState().dismiss(progress);
    // The run shows its output: the requests come back to the front once it started.
    if (get().requests?.source === 'traced') useLayout.getState().show('profiler');
  },
  pauseRequests(paused) {
    const current = get().requests;
    if (current) set({ requests: { ...current, paused } });
  },
  clearRequests() {
    const current = get().requests;
    if (current) set({ requests: { ...current, list: [] }, selectedRequest: null });
  },
  selectRequest: (selectedRequest) => set({ selectedRequest }),
  async analyseRequest(tabId, seq) {
    const request = get().requests?.list.find((r) => r.seq === seq);
    if (!request) return;
    const { explainProfile } = await import('../components/ai/aiEntry');
    const process = get().processes?.find((p) => p.pid === get().pid)?.name ?? '';
    await explainProfile(tabId, {
      kind: 'request',
      summary: requestSummary(request),
      process: `${request.method} ${request.path}${process ? ` (${process})` : ''}`,
    });
  },

  async loadProcesses() {
    set({ loading: true, error: null });
    try {
      const processes = await backend.diagProcesses();
      set({ processes, loading: false });
      // Off the critical path: the picker shows them once read (a failure shows none).
      void backend
        .diagUnsupported(processes.map((p) => p.pid))
        .catch(() => [] as DiagUnsupported[])
        .then((unsupported) => set({ unsupported }));
      const { pid } = get();
      // The followed process ended: its counters stop; one process alone is chosen.
      if (pid !== null && !processes.some((p) => p.pid === pid)) await get().select(null);
      else if (pid === null) {
        // One application (the tools aside) is chosen.
        const apps = processes.filter((p) => !describeProcess(p).tool);
        if (apps.length === 1) await get().select(apps[0].pid);
      }
    } catch (error) {
      set({ loading: false, error, processes: [] });
    }
  },

  async select(pid) {
    const { counters, cpu, requests } = get();
    countersTimer = clear(countersTimer);
    gpuTimer = clear(gpuTimer);
    requestsTimer = clear(requestsTimer);
    if (counters) void backend.diagCountersStop(counters.id).catch(() => {});
    if (requests) stopRequests(requests);
    if (cpu) await get().stopCpu();
    set({
      pid,
      counters: null,
      profile: null,
      chosen: [],
      gpu: null,
      requests: null,
      selectedRequest: null,
    });
    if (pid === null) return;
    if (get().view === 'requests') void get().startRequests();
    try {
      const { id } = await backend.diagCountersStart(pid, get().meters);
      set({ counters: { id, read: null } });
      const poll = async () => {
        const current = get().counters;
        if (!current || current.id !== id) return;
        try {
          const read = await backend.diagCountersRead(id);
          if (get().counters?.id === id) set({ counters: { id, read } });
          if (read.ended || read.error) countersTimer = clear(countersTimer);
        } catch {
          countersTimer = clear(countersTimer);
        }
      };
      void poll();
      countersTimer = setInterval(() => void poll(), 1000);
      // The GPU every two seconds, while there is a source (none: no card, no more calls).
      const gpuPoll = async () => {
        const sample = await backend.diagGpu(pid).catch(() => null);
        if (get().pid !== pid) return;
        if (!sample) {
          gpuTimer = clear(gpuTimer);
          return;
        }
        set((s) => ({
          gpu: {
            last: sample,
            points: [
              ...(s.gpu?.points ?? []),
              [Date.now() / 1000, sample.percent] as [number, number],
            ].slice(-150),
          },
        }));
      };
      void gpuPoll();
      gpuTimer = setInterval(() => void gpuPoll(), 2000);
    } catch (error) {
      notify.error(t('profiler.attachFailed'), error);
    }
  },

  async startCpu() {
    const { pid } = get();
    if (pid === null || get().cpu) return;
    try {
      const { id } = await backend.diagCpuStart(pid);
      set({ cpu: { id, status: null, stopping: false }, profile: null });
      cpuTimer = setInterval(() => {
        void backend.diagCpuStatus(id).then(
          (status) => {
            const cpu = get().cpu;
            if (cpu?.id !== id) return;
            set({ cpu: { ...cpu, status } });
            if (status.error) {
              cpuTimer = clear(cpuTimer);
              notify.error(t('profiler.cpu.failed'), {
                code: 'diagnostics-failed',
                subject: status.error.code,
                detail: status.error.detail,
              });
              set({ cpu: null });
            }
          },
          () => {},
        );
      }, 1000);
    } catch (error) {
      notify.error(t('profiler.cpu.failed'), error);
    }
  },

  showTools: storedShowTools(),
  setShowTools(on) {
    set({ showTools: on });
    try {
      localStorage.setItem(TOOLS_KEY, on ? '1' : '0');
    } catch {
      // A private window: the choice lasts for the session.
    }
  },

  async stopProcess(tabId) {
    const pid = get().pid;
    if (pid === null) return;
    const debugged = (useDebug.getState().tabs[tabId]?.sessions ?? []).find((s) => s.pid === pid);
    if (debugged) {
      useDebug.getState().stopSession(tabId, debugged.id);
    } else {
      const process = get().processes?.find((p) => p.pid === pid);
      const name = process ? describeProcess(process).label : String(pid);
      const ok = await askConfirm({
        title: t('profiler.stop.title'),
        message: t('profiler.stop.message', { name, pid }),
        confirmLabel: t('profiler.stop.confirm'),
        danger: true,
      });
      if (!ok) return;
      try {
        await backend.killProcess(pid);
      } catch (error) {
        notify.error(t('profiler.stop.failed'), error);
        return;
      }
    }
    await get().select(null);
    // The list without it (a debugged program ends a moment later).
    setTimeout(() => void get().loadProcesses(), 600);
  },

  async follow(pid) {
    set({ waitingRun: null, view: 'counters' });
    // The run's or the debugger's output came forward: the profiler takes its place again.
    useLayout.getState().show('profiler');
    if (get().pid !== pid) await get().select(pid);
  },

  async profileDebug(tabId) {
    if (get().waitingRun) return;
    const running = await runningProcessOf(tabId);
    if (running !== null) return get().follow(running);
    const before = new Set((useDebug.getState().tabs[tabId]?.sessions ?? []).map((s) => s.id));
    set({ waitingRun: '…' });
    await useDebug.getState().start(tabId);
    for (let attempt = 0; attempt < 90 && get().waitingRun; attempt++) {
      const roots = (useDebug.getState().tabs[tabId]?.sessions ?? []).filter(
        (s) => !s.parentId && !before.has(s.id),
      );
      // The build failed or was given up, the program ended: nothing to follow.
      if (!roots.length) break;
      set({ waitingRun: roots.map((s) => s.name).join(', ') });
      const found = roots.find((s) => s.pid !== null);
      if (found?.pid) return get().follow(found.pid);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (get().waitingRun) {
      set({ waitingRun: null });
      notify.info(t('profiler.runNotFound'));
    }
  },

  async profileRun(tabId) {
    if (get().waitingRun) return;
    // Already running: followed as it is, no second start (and no build on its locked files).
    const running = await runningProcessOf(tabId);
    if (running !== null) return get().follow(running);
    const before = new Set(
      (await backend.diagProcesses().catch(() => [] as DiagProcess[])).map((p) => p.pid),
    );
    set({ waitingRun: '…' });
    await useRun.getState().run(tabId);
    const started = () =>
      (useRun.getState().tabs[tabId] ?? []).filter((r) => r.status === 'running');
    for (let attempt = 0; attempt < 90 && get().waitingRun; attempt++) {
      const programs = started();
      // Nothing runs any more (the build failed, the program ended): nothing to follow.
      if (!programs.length && !(useRun.getState().tabs[tabId] ?? []).length) break;
      if (programs.length) set({ waitingRun: programs.map((p) => p.name).join(', ') });
      const processes = await backend.diagProcesses().catch(() => null);
      if (processes) {
        set({ processes });
        const found = findStartedProcess(processes, before, programs);
        if (found && get().waitingRun) {
          set({ waitingRun: null, view: 'counters' });
          // The run's Output channel came forward: the profiler takes its place again.
          useLayout.getState().show('profiler');
          await get().select(found.pid);
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (get().waitingRun) {
      set({ waitingRun: null });
      notify.info(t('profiler.runNotFound'));
    }
  },

  cancelRun: () => set({ waitingRun: null }),

  async stopCpu() {
    const cpu = get().cpu;
    if (!cpu || cpu.stopping) return;
    cpuTimer = clear(cpuTimer);
    set({ cpu: { ...cpu, stopping: true } });
    try {
      const profile = await backend.diagCpuStop(cpu.id);
      set({ profile, cpu: null });
    } catch (error) {
      set({ cpu: null });
      notify.error(t('profiler.cpu.failed'), error);
    }
  },

  async takeSnapshot() {
    const { pid } = get();
    if (pid === null || get().snapshotting) return;
    set({ snapshotting: true });
    try {
      const snapshot = await backend.diagGcdump(pid);
      set((s) => {
        const snapshots = [...s.snapshots, snapshot].slice(-MAX_SNAPSHOTS);
        // The two last ones compared: what grew since the previous snapshot.
        const mine = snapshots.filter((x) => x.pid === pid);
        const chosen = mine.slice(-2).map((x) => x.path);
        return { snapshots, snapshotting: false, chosen };
      });
    } catch (error) {
      set({ snapshotting: false });
      notify.error(t('profiler.memory.failed'), error);
    }
  },

  choose(path) {
    set((s) => {
      if (s.chosen.includes(path)) return { chosen: s.chosen.filter((p) => p !== path) };
      return { chosen: [...s.chosen, path].slice(-2) };
    });
  },

  async analyse(tabId, kind) {
    // The chat's one lazy entry (components/ai/aiEntry.ts): a second one would move it to start-up.
    const { explainProfile } = await import('../components/ai/aiEntry');
    if (kind === 'cpu') {
      const profile = get().profile;
      if (!profile) return;
      await explainProfile(tabId, { kind, summary: cpuSummary(profile), process: profile.process });
      return;
    }
    const chosen = get()
      .snapshots.filter((s) => get().chosen.includes(s.path))
      .sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc));
    if (chosen.length !== 2) return;
    const [before, after] = chosen;
    const heap = get().counters?.read?.series.find((s) => s.name === 'gc-heap-size');
    const summary = memorySummary(
      before,
      after,
      compareSnapshots(before, after),
      heap ? trendPerMinute(heap.points) : undefined,
    );
    await explainProfile(tabId, { kind, summary, process: after.process });
  },
}));
