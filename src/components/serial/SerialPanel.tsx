// Serial Monitor (ADR 0019, E-M2): one sub-tab per port of the active main tab, its settings
// (speed, frame, DTR / RTS), what the board prints as text, bytes or curves, and a line to send
// to it. Loaded when the panel is first shown (`React.lazy`, components/dock/panels.tsx): the
// store, the demo ports and the plotter stay off the start-up path.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownToLine,
  Cable,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eraser,
  Plug,
  Plus,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  SendHorizontal,
  SlidersHorizontal,
  Unplug,
  Usb,
  X,
} from 'lucide-react';
import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openMenu, openMenuBelow, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import type { SerialSettings } from '../../lib/serial/backend';
import {
  encodeSend,
  parseHex,
  printable,
  toHex,
  type LineEnding,
  type SerialLine,
} from '../../lib/serial/lines';
import {
  BAUD_RATES,
  bufferOf,
  useSerial,
  useSerialPrefs,
  useTabSerial,
  type Monitor,
  type MonitorView,
} from '../../store/serial';
import { useLayout } from '../../store/layout';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Select } from '../Select';
import { Empty, Segmented, Spinner } from '../ui';
import '../../styles/serial.css';

// The plotter (SVG) is only loaded when the "Plot" view is first chosen.
const SerialPlotter = lazy(() =>
  import('./SerialPlotter').then((m) => ({ default: m.SerialPlotter })),
);

type T = ReturnType<typeof useT>;

/** The ports of the machine, as a menu: a monitor on the one chosen. */
async function portsMenu(t: T, tabId: string): Promise<MenuItem[]> {
  let ports: Awaited<ReturnType<typeof backend.boards.ports>> = [];
  try {
    ports = await backend.boards.ports();
  } catch (error) {
    notify.error(t('serial.noPorts'), error);
  }
  const serial = ports.filter((p) => p.protocol === 'serial' || !p.protocol);
  if (!serial.length) return [{ label: t('serial.noPorts'), disabled: true }];
  return [
    `#${t('serial.newMonitor')}`,
    ...serial.map((port): MenuItem => {
      const board = port.boards[0]?.name ?? port.product;
      return {
        label: board ? `${port.address} · ${board}` : port.address,
        icon: <Cable size={14} />,
        onClick: () => void useSerial.getState().open(tabId, port.address, board ?? port.address),
      };
    }),
  ];
}

/** `14:03:27.412`: when a line came. */
const clock = (at: number) => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(
    d.getMilliseconds(),
  ).padStart(3, '0')}`;
};

/** A file name from a port (`/dev/ttyACM0` → `ttyACM0`, `COM3` → `COM3`). */
const fileName = (port: string) =>
  `${
    port
      .split(/[\\/]/)
      .pop()
      ?.replace(/[^\w.-]+/g, '_') || 'serial'
  }.log`;

export default function SerialPanel() {
  const t = useT();
  // React tip: narrow selectors: the active main tab, then only its monitors.
  const tabId = useWorkspace((s) => s.activeId);
  const { monitors, active } = useTabSerial(tabId);
  const strip = useRef<HTMLDivElement>(null);
  const current = monitors.find((m) => m.key === active) ?? null;

  const openPorts = async (button: HTMLElement, keyboard: boolean) =>
    openMenuBelow(button, await portsMenu(t, tabId), keyboard);

  // Keyboard: arrows move between monitors (roving focus), Delete closes one. The tabs are
  // memoised and keep their first handler: it reads the strip from the DOM, never a stale list.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, monitor: Monitor) => {
    const items = [...(strip.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const index = items.indexOf(e.currentTarget);
    const focusTab = (i: number) => {
      const next = items[(i + items.length) % items.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') focusTab(index + 1);
    else if (e.key === 'ArrowLeft') focusTab(index - 1);
    else if (e.key === 'Delete') void useSerial.getState().remove(monitor.tabId, monitor.key);
    else return;
    e.preventDefault();
  };

  return (
    <div className="serial-panel">
      <div className="serial-tabs-bar">
        <div ref={strip} className="serial-tabs" role="tablist" aria-label={t('serial.tabs')}>
          {monitors.map((monitor) => (
            <SerialTab
              key={monitor.key}
              monitor={monitor}
              active={monitor.key === active}
              closeLabel={t('serial.close')}
              statusLabel={t(`serial.status.${monitor.status}`)}
              onKeyDown={(e) => onKeyDown(e, monitor)}
            />
          ))}
        </div>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('serial.newMonitor')}
          aria-haspopup="menu"
          data-tip={t('serial.newMonitor')}
          onClick={(e) => void openPorts(e.currentTarget, e.detail === 0)}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('devices.commands.show')}
          data-tip={t('devices.commands.show')}
          onClick={() => useLayout.getState().show('devices')}
        >
          <Usb size={14} />
        </button>
      </div>
      {current ? (
        // React tip: `key`: each monitor gets its own view state (search, follow, history).
        <MonitorPane key={current.key} monitor={current} />
      ) : (
        <Empty icon={<Cable size={28} />} title={t('serial.empty')}>
          <p className="faint">{t('serial.emptyHint')}</p>
          <button
            type="button"
            className="btn small"
            aria-haspopup="menu"
            onClick={(e) => void openPorts(e.currentTarget, e.detail === 0)}
          >
            <Plus size={14} />
            {t('serial.newMonitor')}
          </button>
        </Empty>
      )}
    </div>
  );
}

interface TabProps {
  monitor: Monitor;
  active: boolean;
  closeLabel: string;
  statusLabel: string;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

// React tip: `memo`: a tab re-renders when its monitor changes, not with the others' lines…
// though its own `version` changes with every line: the tab compares only what it shows.
const SerialTab = memo(
  function SerialTab({ monitor, active, closeLabel, statusLabel, onKeyDown }: TabProps) {
    const close = () => void useSerial.getState().remove(monitor.tabId, monitor.key);
    const menu: MenuItem[] = [{ label: closeLabel, icon: <X size={14} />, onClick: close }];
    return (
      <div
        role="tab"
        tabIndex={active ? 0 : -1}
        aria-selected={active}
        className={`serial-tab${active ? ' active' : ''}`}
        title={`${monitor.port} · ${statusLabel}`}
        onClick={() => {
          if (!active) useSerial.getState().activate(monitor.tabId, monitor.key);
        }}
        onAuxClick={(e) => {
          if (e.button === 1) close();
        }}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            openMenuFrom(e.currentTarget, menu);
          } else onKeyDown(e);
        }}
        onContextMenu={(e) => openMenu(e, menu)}
      >
        <span className={`serial-dot ${monitor.status}`} aria-hidden />
        <span className="ellipsis">
          {monitor.label === monitor.port ? monitor.port : `${monitor.label} · ${monitor.port}`}
        </span>
        <span className="sr-only">{statusLabel}</span>
        <button
          type="button"
          className="serial-tab-close"
          tabIndex={-1}
          aria-label={closeLabel}
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
        >
          <X size={12} />
        </button>
      </div>
    );
  },
  (a, b) =>
    a.active === b.active &&
    a.statusLabel === b.statusLabel &&
    a.closeLabel === b.closeLabel &&
    a.monitor.label === b.monitor.label &&
    a.monitor.port === b.monitor.port &&
    a.monitor.status === b.monitor.status,
);

/** The settings menu: frame, flow control, and what the flow shows. */
function settingsMenu(t: T, monitor: Monitor, showSent: boolean): MenuItem[] {
  const { settings } = monitor;
  const check = (on: boolean) => (on ? <Check size={14} /> : undefined);
  const set = (change: Partial<SerialSettings>) =>
    void useSerial.getState().configure(monitor.tabId, monitor.key, change);
  return [
    {
      label: `${t('serial.dataBits')} · ${settings.dataBits}`,
      children: [5, 6, 7, 8].map((bits) => ({
        label: String(bits),
        icon: check(settings.dataBits === bits),
        onClick: () => set({ dataBits: bits }),
      })),
    },
    {
      label: `${t('serial.parity')} · ${t(`serial.parities.${settings.parity}`)}`,
      children: (['none', 'odd', 'even'] as const).map((parity) => ({
        label: t(`serial.parities.${parity}`),
        icon: check(settings.parity === parity),
        onClick: () => set({ parity }),
      })),
    },
    {
      label: `${t('serial.stopBits')} · ${settings.stopBits}`,
      children: [1, 2].map((bits) => ({
        label: String(bits),
        icon: check(settings.stopBits === bits),
        onClick: () => set({ stopBits: bits }),
      })),
    },
    {
      label: `${t('serial.flowControl')} · ${t(`serial.flows.${settings.flowControl}`)}`,
      children: (['none', 'software', 'hardware'] as const).map((flow) => ({
        label: t(`serial.flows.${flow}`),
        icon: check(settings.flowControl === flow),
        onClick: () => set({ flowControl: flow }),
      })),
    },
    '-',
    {
      label: t('serial.showSent'),
      icon: check(showSent),
      onClick: () => useSerialPrefs.getState().setShowSent(!showSent),
    },
  ];
}

/** The active monitor: its toolbar, its lines (or curves) and the line to send. */
function MonitorPane({ monitor }: { monitor: Monitor }) {
  const t = useT();
  const view = useSerialPrefs((s) => s.view);
  const timestamps = useSerialPrefs((s) => s.timestamps);
  const showSent = useSerialPrefs((s) => s.showSent);
  const [follow, setFollow] = useState(true);
  const [finding, setFinding] = useState(false);
  const { tabId, key, status, settings } = monitor;
  const connected = status === 'open';
  const busy = status === 'opening';
  const buffer = bufferOf(key);
  const store = useSerial.getState();

  const bauds = BAUD_RATES.map(String);
  if (!bauds.includes(String(settings.baudRate))) bauds.push(String(settings.baudRate));

  const save = async () => {
    const text = buffer.lines
      .map(
        (line) => `${timestamps ? `${clock(line.at)} ` : ''}${line.sent ? '> ' : ''}${line.text}`,
      )
      .join('\n');
    try {
      if (await backend.saveText(fileName(monitor.port), `${text}\n`))
        notify.success(t('serial.saved'));
    } catch (error) {
      notify.error(t('serial.saveFailed'), error);
    }
  };

  return (
    <div
      className="serial-monitor"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          if (view === 'plot') useSerialPrefs.getState().setView('text');
          setFinding(true);
        }
      }}
    >
      <div className="serial-toolbar" role="toolbar" aria-label={t('serial.settings')}>
        <span className={`serial-status ${status}`} role="status">
          {busy ? <Spinner /> : <span className={`serial-dot ${status}`} aria-hidden />}
          {t(`serial.status.${status}`)}
        </span>
        {connected || busy ? (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void store.disconnect(tabId, key)}
          >
            <Unplug size={14} />
            {t('serial.disconnect')}
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary"
            onClick={() => void store.connect(tabId, key)}
          >
            <Plug size={14} />
            {t(status === 'lost' ? 'serial.reconnect' : 'serial.connect')}
          </button>
        )}
        <Select
          value={String(settings.baudRate)}
          options={bauds.map((baud) => ({
            value: baud,
            label: t('serial.baudValue', { baud }),
          }))}
          onChange={(baud) => void store.configure(tabId, key, { baudRate: Number(baud) })}
          aria-label={t('serial.baud')}
          className="small serial-baud"
        />
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('serial.settings')}
          aria-haspopup="menu"
          data-tip={t('serial.settings')}
          onClick={(e) =>
            openMenuBelow(e.currentTarget, settingsMenu(t, monitor, showSent), e.detail === 0)
          }
        >
          <SlidersHorizontal size={14} />
        </button>
        <button
          type="button"
          className={`chip-toggle${settings.dtr ? ' on' : ''}`}
          aria-pressed={settings.dtr}
          data-tip={t('serial.dtrTip')}
          onClick={() => void store.configure(tabId, key, { dtr: !settings.dtr })}
        >
          {t('serial.dtr')}
        </button>
        <button
          type="button"
          className={`chip-toggle${settings.rts ? ' on' : ''}`}
          aria-pressed={settings.rts}
          data-tip={t('serial.rtsTip')}
          onClick={() => void store.configure(tabId, key, { rts: !settings.rts })}
        >
          {t('serial.rts')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('serial.reset')}
          data-tip={t('serial.reset')}
          disabled={!connected}
          onClick={() => void store.resetBoard(tabId, key)}
        >
          <RotateCcw size={14} />
        </button>
        <span className="grow" />
        <Segmented<MonitorView>
          value={view}
          onChange={(next) => useSerialPrefs.getState().setView(next)}
          aria-label={t('serial.views')}
          options={[
            { value: 'text', label: t('serial.view.text') },
            { value: 'hex', label: t('serial.view.hex') },
            { value: 'plot', label: t('serial.view.plot') },
          ]}
        />
        {view !== 'plot' && (
          <>
            <button
              type="button"
              className={`icon-btn small${timestamps ? ' active' : ''}`}
              aria-pressed={timestamps}
              aria-label={t('serial.timestamps')}
              data-tip={t('serial.timestamps')}
              onClick={() => useSerialPrefs.getState().setTimestamps(!timestamps)}
            >
              <Clock size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn small${finding ? ' active' : ''}`}
              aria-pressed={finding}
              aria-label={t('serial.find')}
              data-tip={t('serial.find')}
              onClick={() => setFinding(!finding)}
            >
              <Search size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn small${follow ? ' active' : ''}`}
              aria-pressed={follow}
              aria-label={t(follow ? 'serial.follow' : 'serial.paused')}
              data-tip={t(follow ? 'serial.follow' : 'serial.paused')}
              onClick={() => setFollow(!follow)}
            >
              <ArrowDownToLine size={14} />
            </button>
          </>
        )}
        <button
          type="button"
          className={`icon-btn small${monitor.toLogs ? ' active' : ''}`}
          aria-pressed={monitor.toLogs}
          aria-label={t('serial.toLogs')}
          data-tip={t('serial.toLogsTip')}
          onClick={() => store.setToLogs(tabId, key, !monitor.toLogs)}
        >
          <ScrollText size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('serial.save')}
          data-tip={t('serial.save')}
          disabled={!buffer.lines.length}
          onClick={() => void save()}
        >
          <Save size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('serial.clear')}
          data-tip={t('serial.clear')}
          disabled={!buffer.lines.length}
          onClick={() => store.clear(tabId, key)}
        >
          <Eraser size={14} />
        </button>
      </div>
      {view === 'plot' ? (
        <Suspense
          fallback={
            <div className="serial-loading">
              <Spinner />
            </div>
          }
        >
          <SerialPlotter
            samples={buffer.samples}
            labels={buffer.labels}
            version={monitor.version}
          />
        </Suspense>
      ) : (
        <SerialLines
          monitor={monitor}
          hex={view === 'hex'}
          timestamps={timestamps}
          follow={follow}
          setFollow={setFollow}
          finding={finding}
          closeFind={() => setFinding(false)}
        />
      )}
      <SendBar monitor={monitor} />
    </div>
  );
}

interface LinesProps {
  monitor: Monitor;
  hex: boolean;
  timestamps: boolean;
  follow: boolean;
  setFollow: (on: boolean) => void;
  finding: boolean;
  closeFind: () => void;
}

/** The lines of a port, virtualised (50 000 kept), with their search. */
function SerialLines({
  monitor,
  hex,
  timestamps,
  follow,
  setFollow,
  finding,
  closeFind,
}: LinesProps) {
  const t = useT();
  const buffer = bufferOf(monitor.key);
  const { lines, dropped } = buffer;
  const version = monitor.version;
  const scroller = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(-1);

  // React tip: the buffer is mutable, so `version` is what tells `useMemo` the lines changed.
  const matches = useMemo(() => {
    void version;
    const needle = query.trim().toLowerCase();
    if (!finding || !needle) return [];
    const found: number[] = [];
    buffer.lines.forEach((line, index) => {
      if (line.text.toLowerCase().includes(needle)) found.push(index);
    });
    return found;
  }, [buffer, version, query, finding]);
  const matchSet = useMemo(() => new Set(matches), [matches]);

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 20,
    overscan: 16,
    // React tip: keys by absolute position, so a row keeps its measure when old lines go.
    getItemKey: (index) => dropped + index,
  });

  // New lines: the end stays in view while followed.
  useEffect(() => {
    if (follow && lines.length) virtualizer.scrollToIndex(lines.length - 1, { align: 'end' });
  }, [follow, lines.length, version, virtualizer]);

  // Not followed: the line at the top stays there when the oldest lines are dropped.
  const anchor = useRef<{ index: number; dropped: number } | null>(null);
  useLayoutEffect(() => {
    const kept = anchor.current;
    if (follow || !kept || kept.dropped === dropped) return;
    const index = Math.max(0, kept.index - (dropped - kept.dropped));
    virtualizer.scrollToIndex(index, { align: 'start' });
    anchor.current = { index, dropped };
  }, [dropped, follow, virtualizer]);

  const goTo = (step: number) => {
    if (!matches.length) return;
    const next = (current + step + matches.length) % matches.length;
    setCurrent(next);
    setFollow(false);
    virtualizer.scrollToIndex(matches[next], { align: 'center' });
  };

  return (
    <>
      {finding && (
        <div className="serial-find" role="search">
          <Search size={14} aria-hidden className="faint" />
          <input
            autoFocus
            className="input small"
            placeholder={t('serial.findPlaceholder')}
            aria-label={t('serial.find')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCurrent(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                goTo(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                closeFind();
              }
            }}
          />
          <span className="faint serial-find-count" aria-live="polite">
            {query.trim()
              ? matches.length
                ? current >= 0
                  ? `${current + 1} / ${matches.length}`
                  : t('serial.matches', { count: matches.length })
                : t('serial.noMatch')
              : ''}
          </span>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('serial.previousMatch')}
            data-tip={t('serial.previousMatch')}
            disabled={!matches.length}
            onClick={() => goTo(-1)}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('serial.nextMatch')}
            data-tip={t('serial.nextMatch')}
            disabled={!matches.length}
            onClick={() => goTo(1)}
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('serial.closeFind')}
            onClick={closeFind}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div
        ref={scroller}
        className={`serial-lines${hex ? ' hex' : ''}`}
        role="log"
        aria-label={`${monitor.port} · ${t('serial.lines', { count: lines.length })}`}
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          if (atBottom !== follow) setFollow(atBottom);
          const top = virtualizer.getVirtualItems().find((item) => item.end > el.scrollTop);
          anchor.current = top ? { index: top.index, dropped } : null;
        }}
      >
        {dropped > 0 && (
          <div className="serial-dropped faint">{t('serial.dropped', { count: dropped })}</div>
        )}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => (
            <LineRow
              key={item.key}
              line={lines[item.index]}
              index={item.index}
              start={item.start}
              measure={virtualizer.measureElement}
              hex={hex}
              timestamps={timestamps}
              match={matchSet.has(item.index)}
              current={current >= 0 && matches[current] === item.index}
              sentLabel={t('serial.sent')}
            />
          ))}
        </div>
      </div>
    </>
  );
}

interface RowProps {
  line: SerialLine;
  index: number;
  start: number;
  measure: (element: Element | null) => void;
  hex: boolean;
  timestamps: boolean;
  match: boolean;
  current: boolean;
  sentLabel: string;
}

// React tip: `memo` with stable props: only the rows that changed (the open line) re-render.
const LineRow = memo(function LineRow({
  line,
  index,
  start,
  measure,
  hex,
  timestamps,
  match,
  current,
  sentLabel,
}: RowProps) {
  return (
    <div
      ref={measure}
      data-index={index}
      className={`serial-line${line.sent ? ' sent' : ''}${match ? ' match' : ''}${current ? ' current' : ''}`}
      style={{ transform: `translateY(${start}px)` }}
    >
      {timestamps && <span className="serial-time">{clock(line.at)}</span>}
      {line.sent && (
        <span className="serial-sent-mark" aria-label={sentLabel}>
          ›
        </span>
      )}
      {hex ? (
        <>
          <span className="serial-hex">{toHex(line.bytes)}</span>
          <span className="serial-ascii">{printable(line.bytes)}</span>
        </>
      ) : (
        <span className="serial-text">{line.text}</span>
      )}
    </div>
  );
});

/** The line to send: text or hex bytes, a line ending, a history (↑ ↓). */
function SendBar({ monitor }: { monitor: Monitor }) {
  const t = useT();
  const ending = useSerialPrefs((s) => s.ending);
  const [draft, setDraft] = useState('');
  const [hexMode, setHexMode] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const history = useRef<string[]>([]);
  const [back, setBack] = useState(0);
  const connected = monitor.status === 'open';

  const send = () => {
    const text = draft;
    if (!connected || (!text && hexMode)) return;
    let bytes: number[];
    let echo: string;
    if (hexMode) {
      const parsed = parseHex(text);
      if (!parsed) {
        setInvalid(true);
        return;
      }
      bytes = parsed;
      echo = toHex(Uint8Array.from(parsed));
    } else {
      bytes = encodeSend(text, ending);
      echo = text;
    }
    if (text && history.current.at(-1) !== text) history.current.push(text);
    setBack(0);
    setDraft('');
    void useSerial.getState().send(monitor.tabId, monitor.key, bytes, echo);
  };

  return (
    <div className="serial-send">
      <button
        type="button"
        className={`chip-toggle${hexMode ? ' on' : ''}`}
        aria-pressed={hexMode}
        data-tip={t('serial.hexMode')}
        aria-label={t('serial.hexMode')}
        onClick={() => {
          setHexMode(!hexMode);
          setInvalid(false);
        }}
      >
        0x
      </button>
      <input
        className={`input small serial-input${invalid ? ' invalid' : ''}`}
        aria-label={t('serial.input')}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${monitor.key}-hex-error` : undefined}
        placeholder={
          connected
            ? t(hexMode ? 'serial.inputHexPlaceholder' : 'serial.inputPlaceholder')
            : t('serial.inputClosed')
        }
        disabled={!connected}
        value={draft}
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            send();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const list = history.current;
            const next = Math.max(0, Math.min(list.length, back + (e.key === 'ArrowUp' ? 1 : -1)));
            if (next === back) return;
            e.preventDefault();
            setBack(next);
            setDraft(next ? list[list.length - next] : '');
          }
        }}
      />
      {invalid && (
        <span id={`${monitor.key}-hex-error`} className="serial-invalid" role="alert">
          {t('serial.hexInvalid')}
        </span>
      )}
      {!hexMode && (
        <Select<LineEnding>
          value={ending}
          onChange={(next) => useSerialPrefs.getState().setEnding(next)}
          aria-label={t('serial.ending')}
          title={t('serial.ending')}
          className="small serial-ending"
          options={(['none', 'lf', 'cr', 'crlf'] as const).map((value) => ({
            value,
            label: t(`serial.endings.${value}`),
          }))}
        />
      )}
      <button type="button" className="btn small" disabled={!connected} onClick={send}>
        <SendHorizontal size={14} />
        {t('serial.send')}
      </button>
    </div>
  );
}
