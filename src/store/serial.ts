// Serial Monitor (ADR 0019, E-M2), per main tab: one monitor per port (a tab of the panel),
// with its settings, its session in the engine and its lines. A monitor outlives its session:
// closed by the user, released for an upload, or lost when the board was unplugged, it keeps
// its lines and can connect again. Settings and choices are remembered per port.
//
// The lines are not in the zustand state: a board can print thousands of lines a second, so
// they live in a mutable `LineBuffer` per monitor (lib/serial/lines.ts) and the monitor's
// `version` changes when they do (React tip: the components subscribe to that number, a cheap
// comparison, and read the buffer during render).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { setPortReleaser } from '../lib/serial/release';
import type { SerialEvent, SerialSettings } from '../lib/serial/backend';
import { fromBase64, LineBuffer, type LineEnding, type SerialLine } from '../lib/serial/lines';
import type { OutputEntry } from '../lib/types';
import { useLayout } from './layout';
import { useLogView } from './logView';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

export type MonitorStatus = 'opening' | 'open' | 'closed' | 'lost' | 'released';
export type MonitorView = 'text' | 'hex' | 'plot';

export const BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000,
  921600, 1000000, 2000000,
] as const;

export const DEFAULT_SETTINGS: SerialSettings = {
  baudRate: 9600,
  dataBits: 8,
  parity: 'none',
  stopBits: 1,
  flowControl: 'none',
  dtr: true,
  rts: true,
};

export interface Monitor {
  /** Unique in the app (`m1`): the key of its buffer. */
  key: string;
  tabId: string;
  port: string;
  /** What the tab shows: the board on the port, else the port. */
  label: string;
  status: MonitorStatus;
  sessionId: string | null;
  settings: SerialSettings;
  /** Why it could not open, or why it was lost (an engine error or a message). */
  error: unknown;
  /** Its lines also go to an Output channel shown as logs. */
  toLogs: boolean;
  /** Changes with the lines (see the header). */
  version: number;
}

interface TabSerial {
  monitors: readonly Monitor[];
  active: string | null;
}

/** Remembered (persisted): settings per port, how lines are sent and shown. */
interface SerialPrefs {
  settings: Record<string, SerialSettings>;
  ending: LineEnding;
  timestamps: boolean;
  showSent: boolean;
  view: MonitorView;
  setSettings(port: string, settings: SerialSettings): void;
  setEnding(ending: LineEnding): void;
  setTimestamps(on: boolean): void;
  setShowSent(on: boolean): void;
  setView(view: MonitorView): void;
}

export const useSerialPrefs = create<SerialPrefs>()(
  persist(
    (set) => ({
      settings: {},
      ending: 'lf',
      timestamps: false,
      showSent: true,
      view: 'text',
      setSettings: (port, settings) =>
        set((s) => ({ settings: { ...s.settings, [port]: settings } })),
      setEnding: (ending) => set({ ending }),
      setTimestamps: (timestamps) => set({ timestamps }),
      setShowSent: (showSent) => set({ showSent }),
      setView: (view) => set({ view }),
    }),
    { name: 'baku.serial', version: 1 },
  ),
);

const EMPTY: TabSerial = { monitors: [], active: null };
/** Lines of each monitor, by key. */
const buffers = new Map<string, LineBuffer>();
/** Monitor key of each engine session. */
const bySession = new Map<string, string>();
let nextKey = 1;
let listening = false;

export const bufferOf = (key: string) => {
  let buffer = buffers.get(key);
  if (!buffer) {
    buffer = new LineBuffer();
    buffers.set(key, buffer);
  }
  return buffer;
};

/** Output channel of a monitor's lines sent to the logs. */
export const logsChannel = (port: string) => `serial:${port}`;

const ERROR_LEVEL = /\b(error|err|fatal|fail(ed|ure)?)\b/i;
const WARN_LEVEL = /\b(warn(ing)?)\b/i;

/** A port's line as an Output entry; JSON lines keep their level for the structured view. */
function toEntry(line: SerialLine): OutputEntry {
  const text = line.text;
  if (text.startsWith('{')) return { text };
  const level = ERROR_LEVEL.test(text) ? 'ERROR' : WARN_LEVEL.test(text) ? 'WARN' : undefined;
  return level ? { text, level } : { text };
}

interface SerialState {
  tabs: Record<string, TabSerial>;
  /**
   * Opens a monitor on `port` (or shows the one there is) and connects it; shows the panel.
   * `baud`: the speed to start at when the port has no remembered settings (the sketch's).
   */
  open(tabId: string, port: string, label?: string, baud?: number): Promise<void>;
  connect(tabId: string, key: string): Promise<void>;
  disconnect(tabId: string, key: string): Promise<void>;
  /** Closes the monitor's tab (and its session). */
  remove(tabId: string, key: string): Promise<void>;
  activate(tabId: string, key: string): void;
  configure(tabId: string, key: string, change: Partial<SerialSettings>): Promise<void>;
  /** DTR off then on: the board restarts (the auto-reset circuit of most boards). */
  resetBoard(tabId: string, key: string): Promise<void>;
  /** Sends bytes; `echo` is shown in the flow when "show sent" is on. */
  send(tabId: string, key: string, bytes: number[], echo: string): Promise<void>;
  clear(tabId: string, key: string): void;
  setToLogs(tabId: string, key: string, on: boolean): void;
  /** A main tab was closed. */
  forget(tabId: string): void;
}

export const useSerial = create<SerialState>()((set, get) => {
  const update = (tabId: string, change: (t: TabSerial) => TabSerial) =>
    set((s) => ({ tabs: { ...s.tabs, [tabId]: change(s.tabs[tabId] ?? EMPTY) } }));
  const patch = (tabId: string, key: string, change: (m: Monitor) => Partial<Monitor>) =>
    update(tabId, (t) => ({
      ...t,
      monitors: t.monitors.map((m) => (m.key === key ? { ...m, ...change(m) } : m)),
    }));
  const find = (tabId: string, key: string) =>
    get().tabs[tabId]?.monitors.find((m) => m.key === key);
  const findAny = (key: string) => {
    for (const tab of Object.values(get().tabs)) {
      const found = tab.monitors.find((m) => m.key === key);
      if (found) return found;
    }
    return undefined;
  };

  function handle(event: SerialEvent) {
    const key = bySession.get(event.id);
    if (!key) return;
    const monitor = findAny(key);
    if (!monitor) return;
    const buffer = bufferOf(key);
    if (event.kind === 'data') {
      const completed = buffer.push(fromBase64(event.data), Date.now());
      if (monitor.toLogs && completed.length)
        useOutput
          .getState()
          .append(
            monitor.tabId,
            logsChannel(monitor.port),
            t('serial.logsChannel', { port: monitor.port }),
            completed.map(toEntry),
          );
      patch(monitor.tabId, key, () => ({ version: buffer.version }));
      return;
    }
    bySession.delete(event.id);
    buffer.flush();
    // Closed on purpose: `disconnect` or a release already set the status.
    if (event.reason === 'lost') {
      patch(monitor.tabId, key, () => ({
        status: 'lost',
        sessionId: null,
        error: event.error ?? null,
        version: buffer.version,
      }));
      notify.action(t('serial.lost', { port: monitor.port }), event.error, {
        label: t('serial.reconnect'),
        run: () => void get().connect(monitor.tabId, key),
      });
    } else
      patch(monitor.tabId, key, (m) => ({
        status: m.status === 'released' ? 'released' : 'closed',
        sessionId: null,
        version: buffer.version,
      }));
  }

  function listen() {
    if (listening) return;
    listening = true;
    backend.serial.onEvent(handle);
  }

  return {
    tabs: {},

    async open(tabId, port, label, baud) {
      listen();
      useLayout.getState().show('serial');
      const existing = get().tabs[tabId]?.monitors.find((m) => m.port === port);
      if (existing) {
        get().activate(tabId, existing.key);
        if (existing.status !== 'open' && existing.status !== 'opening')
          await get().connect(tabId, existing.key);
        return;
      }
      const key = `m${nextKey++}`;
      const settings = useSerialPrefs.getState().settings[port] ?? {
        ...DEFAULT_SETTINGS,
        baudRate: baud ?? DEFAULT_SETTINGS.baudRate,
      };
      const monitor: Monitor = {
        key,
        tabId,
        port,
        label: label || port,
        status: 'closed',
        sessionId: null,
        settings,
        error: null,
        toLogs: false,
        version: 0,
      };
      update(tabId, (t) => ({ monitors: [...t.monitors, monitor], active: key }));
      await get().connect(tabId, key);
    },

    async connect(tabId, key) {
      listen();
      const monitor = find(tabId, key);
      if (!monitor || monitor.status === 'open' || monitor.status === 'opening') return;
      patch(tabId, key, () => ({ status: 'opening', error: null }));
      try {
        const session = await backend.serial.open(tabId, monitor.port, monitor.settings);
        bySession.set(session.id, key);
        patch(tabId, key, () => ({ status: 'open', sessionId: session.id }));
      } catch (error) {
        patch(tabId, key, () => ({ status: 'closed', error }));
        notify.error(t('serial.openFailed', { port: monitor.port }), error);
      }
    },

    async disconnect(tabId, key) {
      const monitor = find(tabId, key);
      if (!monitor?.sessionId) return;
      const id = monitor.sessionId;
      patch(tabId, key, () => ({ status: 'closed', sessionId: null }));
      await backend.serial.close(id).catch(() => {});
    },

    async remove(tabId, key) {
      await get().disconnect(tabId, key);
      buffers.delete(key);
      update(tabId, (t) => {
        const monitors = t.monitors.filter((m) => m.key !== key);
        const index = t.monitors.findIndex((m) => m.key === key);
        const active =
          t.active === key
            ? (monitors[Math.min(index, monitors.length - 1)]?.key ?? null)
            : t.active;
        return { monitors, active };
      });
    },

    activate(tabId, key) {
      update(tabId, (t) => ({ ...t, active: key }));
    },

    async configure(tabId, key, change) {
      const monitor = find(tabId, key);
      if (!monitor) return;
      const settings = { ...monitor.settings, ...change };
      useSerialPrefs.getState().setSettings(monitor.port, settings);
      patch(tabId, key, () => ({ settings }));
      if (!monitor.sessionId) return;
      try {
        await backend.serial.configure(monitor.sessionId, settings);
      } catch (error) {
        patch(tabId, key, () => ({ settings: monitor.settings }));
        notify.error(t('serial.configureFailed', { port: monitor.port }), error);
      }
    },

    async resetBoard(tabId, key) {
      const monitor = find(tabId, key);
      if (!monitor?.sessionId) return;
      const { sessionId, settings } = monitor;
      try {
        await backend.serial.setSignals(sessionId, false, settings.rts);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await backend.serial.setSignals(sessionId, true, settings.rts);
        patch(tabId, key, (m) => ({ settings: { ...m.settings, dtr: true } }));
      } catch (error) {
        notify.error(t('serial.configureFailed', { port: monitor.port }), error);
      }
    },

    async send(tabId, key, bytes, echo) {
      const monitor = find(tabId, key);
      if (!monitor?.sessionId || !bytes.length) return;
      try {
        await backend.serial.write(monitor.sessionId, bytes);
        if (useSerialPrefs.getState().showSent) {
          const buffer = bufferOf(key);
          buffer.pushSent(echo, Date.now());
          patch(tabId, key, () => ({ version: buffer.version }));
        }
      } catch (error) {
        notify.error(t('serial.sendFailed', { port: monitor.port }), error);
      }
    },

    clear(tabId, key) {
      const buffer = bufferOf(key);
      buffer.clear();
      patch(tabId, key, () => ({ version: buffer.version }));
    },

    setToLogs(tabId, key, on) {
      const monitor = find(tabId, key);
      if (!monitor) return;
      patch(tabId, key, () => ({ toLogs: on }));
      if (!on) return;
      const channel = logsChannel(monitor.port);
      // The kit's log engine reads the channel: levels, JSON lines, filters.
      useLogView.getState().setStructured(channel, true);
      useOutput
        .getState()
        .append(tabId, channel, t('serial.logsChannel', { port: monitor.port }), []);
      useOutput.getState().activate(tabId, channel);
      useLayout.getState().show('output');
    },

    forget(tabId) {
      const tab = get().tabs[tabId];
      if (!tab) return;
      for (const monitor of tab.monitors) {
        if (monitor.sessionId) bySession.delete(monitor.sessionId);
        buffers.delete(monitor.key);
      }
      void backend.serial.closeTab(tabId).catch(() => {});
      set((s) => {
        const { [tabId]: _gone, ...tabs } = s.tabs;
        return { tabs };
      });
    },
  };
});

export const useTabSerial = (tabId: string) => useSerial((s) => s.tabs[tabId] ?? EMPTY);

// A closed main tab closes its monitors.
useWorkspace.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const open = new Set(state.tabs.map((tab) => tab.id));
  for (const tab of previous.tabs) if (!open.has(tab.id)) useSerial.getState().forget(tab.id);
});

/** Changes one monitor, wherever its tab is. */
function setMonitor(monitor: Monitor, change: Partial<Monitor>) {
  useSerial.setState((s) => {
    const tab = s.tabs[monitor.tabId];
    if (!tab) return s;
    const monitors = tab.monitors.map((m) => (m.key === monitor.key ? { ...m, ...change } : m));
    return { tabs: { ...s.tabs, [monitor.tabId]: { ...tab, monitors } } };
  });
}

// Uploads release their port (lib/serial/release.ts): the monitors on it close, then open
// again once the upload is done, on the port the board came back on.
setPortReleaser(async (port) => {
  const released = Object.values(useSerial.getState().tabs).flatMap((tab) =>
    tab.monitors.filter((m) => m.port === port && m.sessionId),
  );
  for (const monitor of released) {
    setMonitor(monitor, { status: 'released', sessionId: null });
    if (monitor.sessionId) await backend.serial.close(monitor.sessionId).catch(() => {});
  }
  return (next) => {
    for (const monitor of released) {
      const moved = next && next !== monitor.port ? { port: next, label: next } : {};
      setMonitor(monitor, { ...moved, status: 'closed' });
      void useSerial.getState().connect(monitor.tabId, monitor.key);
    }
  };
});
