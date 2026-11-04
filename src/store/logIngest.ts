// Network reception of logs and Loginu's .NET companion (issue #60): the settings (Settings ›
// Logs, remembered under `baku.logIngest`), what the engine says (ports listening, failures),
// the streams received and the companion runs. Reception is off until the user turns it on;
// once on, it is applied again at each start (no runtime is built while every port is off).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import type { CompanionSession, IngestSettings, IngestStatus, LogStreamInfo } from '../lib/types';

/** Ports proposed: Seq (Serilog.Sinks.Seq), log4net `UdpAppender`, syslog (514 needs rights), OTLP. */
export const DEFAULT_PORTS = { http: 5341, udp: 7071, syslog: 5514, otlp: 4318 } as const;
export const STREAM_SIZES = [8, 32, 128, 512];

export type IngestProtocol = keyof typeof DEFAULT_PORTS;

export interface IngestPrefs {
  /** Reception on (each protocol also has its own switch). */
  enabled: boolean;
  on: Record<IngestProtocol, boolean>;
  ports: Record<IngestProtocol, number>;
  /** Accept other machines (all interfaces); the loopback only otherwise. */
  network: boolean;
  maxMb: number;
  /** Loginu's .NET companion (`loginu-dotnet` or its `.dll`); empty: found. */
  companionPath: string;
}

export const DEFAULT_PREFS: IngestPrefs = {
  enabled: false,
  on: { http: true, udp: false, syslog: false, otlp: true },
  ports: { ...DEFAULT_PORTS },
  network: false,
  maxMb: 32,
  companionPath: '',
};

/** Settings sent to the engine: every port off while reception is off (pure, tested). */
export function ingestSettings(prefs: IngestPrefs): IngestSettings {
  const port = (p: IngestProtocol) => (prefs.enabled && prefs.on[p] ? prefs.ports[p] : null);
  return {
    http: port('http'),
    udp: port('udp'),
    syslog: port('syslog'),
    otlp: port('otlp'),
    network: prefs.network,
    maxMb: prefs.maxMb,
  };
}

interface LogIngestState {
  prefs: IngestPrefs;
  status: IngestStatus | null;
  streams: readonly LogStreamInfo[];
  sessions: readonly CompanionSession[];
  /** Last failure of `apply` (an engine error). */
  error: unknown;
  setPrefs(patch: Partial<IngestPrefs>): void;
  /** Sends the settings to the engine. */
  apply(): Promise<void>;
  /** Streams and companion runs read again (the Logs panel, every second while shown). */
  refresh(): Promise<void>;
}

const same = (a: readonly LogStreamInfo[], b: readonly LogStreamInfo[]) =>
  a.length === b.length &&
  a.every((s, i) => s.name === b[i].name && s.events === b[i].events && s.remote === b[i].remote);

export const useLogIngest = create<LogIngestState>()(
  persist(
    (set, get) => ({
      prefs: DEFAULT_PREFS,
      status: null,
      streams: [],
      sessions: [],
      error: null,
      setPrefs: (patch) => {
        set((s) => ({ prefs: { ...s.prefs, ...patch } }));
        void get().apply();
      },
      apply: async () => {
        try {
          const status = await backend.configureIngest(ingestSettings(get().prefs));
          set({ status, error: null });
        } catch (error) {
          set({ error });
        }
      },
      refresh: async () => {
        const [streams, sessions] = await Promise.all([
          backend.logStreams(),
          backend.companionSessions(),
        ]);
        // React tip: the store is only written when something changed (no render for nothing).
        if (!same(get().streams, streams)) set({ streams });
        if (JSON.stringify(get().sessions) !== JSON.stringify(sessions)) set({ sessions });
      },
    }),
    {
      name: 'baku.logIngest',
      version: 1,
      partialize: (s) => ({ prefs: s.prefs }),
      merge: (saved, current) => {
        const prefs = (saved as { prefs?: Partial<IngestPrefs> } | undefined)?.prefs ?? {};
        return {
          ...current,
          prefs: {
            ...DEFAULT_PREFS,
            ...prefs,
            on: { ...DEFAULT_PREFS.on, ...prefs.on },
            ports: { ...DEFAULT_PREFS.ports, ...prefs.ports },
          },
        };
      },
    },
  ),
);

/** Applies the saved settings at start-up, only when reception was turned on. */
export function startIngest() {
  if (useLogIngest.getState().prefs.enabled) void useLogIngest.getState().apply();
}
