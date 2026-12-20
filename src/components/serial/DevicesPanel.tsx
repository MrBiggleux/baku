// USB Devices (ADR 0019, E-M2): the devices plugged in, with their descriptors (read without
// opening them: nusb in the engine) and the serial ports they expose, each one a click away from
// the Serial Monitor. Followed on hotplug while the panel is shown; a new device is marked for a
// few seconds and announced to screen readers.
import { Cable, ChevronRight, HardDrive, Keyboard, Network, RefreshCw, Usb } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { backend } from '../../lib/backend';
import type { UsbDevice } from '../../lib/serial/backend';
import { useSerial } from '../../store/serial';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Empty, Spinner } from '../ui';
import '../../styles/serial.css';

type T = ReturnType<typeof useT>;

/** How long a device just plugged in stays marked. */
const NEW_FOR_MS = 6000;
/** A new device's serial port appears a moment after it: the list is read again after this. */
const SETTLE_MS = 700;

const CLASS_KEYS: Record<number, MessageKey> = {
  0: 'devices.classes.perInterface',
  1: 'devices.classes.audio',
  2: 'devices.classes.cdc',
  3: 'devices.classes.hid',
  6: 'devices.classes.image',
  7: 'devices.classes.printer',
  8: 'devices.classes.storage',
  9: 'devices.classes.hub',
  10: 'devices.classes.cdcData',
  11: 'devices.classes.smartCard',
  14: 'devices.classes.video',
  0xdc: 'devices.classes.diagnostic',
  0xe0: 'devices.classes.wireless',
  0xef: 'devices.classes.misc',
  0xfe: 'devices.classes.application',
  0xff: 'devices.classes.vendor',
};

const className = (t: T, code: number) => {
  const key = CLASS_KEYS[code];
  return key ? t(key) : t('devices.classes.other', { code: `0x${code.toString(16)}` });
};

/** Every class of a device: its own, else those of its interfaces. */
const classesOf = (device: UsbDevice) =>
  device.class ? [device.class] : [...new Set(device.interfaces.map((i) => i.class))];

const isHub = (device: UsbDevice) => device.class === 9;

/** The device's kind at a glance: a board (serial port), a hub, a drive, a keyboard. */
function DeviceIcon({ device }: { device: UsbDevice }) {
  const props = { size: 16, className: 'device-icon', 'aria-hidden': true } as const;
  const classes = classesOf(device);
  if (device.ports.length) return <Cable {...props} />;
  if (classes.includes(9)) return <Network {...props} />;
  if (classes.includes(8)) return <HardDrive {...props} />;
  if (classes.includes(3)) return <Keyboard {...props} />;
  return <Usb {...props} />;
}

const nameOf = (t: T, device: UsbDevice) =>
  device.product ?? t('devices.unnamed', { id: `${device.vid}:${device.pid}` });

export default function DevicesPanel() {
  const t = useT();
  const tabId = useWorkspace((s) => s.activeId);
  const [devices, setDevices] = useState<UsbDevice[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [showHubs, setShowHubs] = useState(false);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [announce, setAnnounce] = useState('');
  const known = useRef(new Map<string, UsbDevice>());

  // Reads the list (the refresh button shows `loading` around it). React tip: the state is set
  // in the promise's callbacks, never synchronously in the effect that calls it.
  const load = useCallback(
    () =>
      backend.usb.devices().then(
        (list) => {
          known.current = new Map(list.map((d) => [d.id, d]));
          setDevices(list);
        },
        (error) => {
          notify.error(t('devices.loadFailed'), error);
          setDevices((current) => current ?? []);
        },
      ),
    [t],
  );

  // React tip: the effect follows the panel's life: the watch starts when it is shown and stops
  // when it goes (the cleanup), and so does the listener.
  useEffect(() => {
    void load();
    let settle: ReturnType<typeof setTimeout> | null = null;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = backend.usb.onEvent((event) => {
      if (event.kind === 'added') {
        const { device } = event;
        known.current.set(device.id, device);
        setDevices((list) => [...(list ?? []).filter((d) => d.id !== device.id), device]);
        setFresh((set) => new Set(set).add(device.id));
        setAnnounce(t('devices.added', { name: nameOf(t, device) }));
        const timer = setTimeout(() => {
          timers.delete(timer);
          setFresh((set) => {
            const next = new Set(set);
            next.delete(device.id);
            return next;
          });
        }, NEW_FOR_MS);
        timers.add(timer);
      } else {
        const gone = known.current.get(event.id);
        known.current.delete(event.id);
        setDevices((list) => (list ?? []).filter((d) => d.id !== event.id));
        if (gone) setAnnounce(t('devices.removed', { name: nameOf(t, gone) }));
      }
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => void load(), SETTLE_MS);
    });
    backend.usb.watch(true).catch(() => notify.warning(t('devices.watchFailed')));
    return () => {
      stop();
      if (settle) clearTimeout(settle);
      for (const timer of timers) clearTimeout(timer);
      void backend.usb.watch(false).catch(() => {});
    };
  }, [load, t]);

  const shown = (devices ?? []).filter((d) => showHubs || !isHub(d));
  // Boards first (a serial port), then by name.
  shown.sort(
    (a, b) =>
      Number(!a.ports.length) - Number(!b.ports.length) || nameOf(t, a).localeCompare(nameOf(t, b)),
  );

  return (
    <div className="devices-panel">
      <div className="devices-toolbar">
        <span className="faint devices-count">
          {devices ? t('devices.count', { count: shown.length }) : t('devices.loading')}
        </span>
        <span className="grow" />
        <button
          type="button"
          className={`icon-btn small${showHubs ? ' active' : ''}`}
          aria-pressed={showHubs}
          aria-label={t('devices.showHubs')}
          data-tip={t('devices.showHubs')}
          onClick={() => setShowHubs(!showHubs)}
        >
          <Network size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('devices.refresh')}
          data-tip={t('devices.refresh')}
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void load().finally(() => setLoading(false));
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : undefined} />
        </button>
      </div>
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      {!devices ? (
        <div className="serial-loading">
          <Spinner />
        </div>
      ) : shown.length ? (
        <ul className="devices-list" aria-label={t('devices.list')}>
          {shown.map((device) => (
            <DeviceRow key={device.id} device={device} fresh={fresh.has(device.id)} tabId={tabId} />
          ))}
        </ul>
      ) : (
        <Empty icon={<Usb size={28} />} title={t('devices.empty')}>
          <p className="faint">{t('devices.emptyHint')}</p>
        </Empty>
      )}
    </div>
  );
}

interface RowProps {
  device: UsbDevice;
  fresh: boolean;
  /** Main tab whose Serial Monitor opens a port. */
  tabId: string;
}

// React tip: `memo`: a row re-renders only when its device or its mark changes (the list is read
// again after every hotplug event, the other rows keep their objects' content… but not their
// identity, so the comparison looks at the values that are shown).
const DeviceRow = memo(
  function DeviceRow({ device, fresh, tabId }: RowProps) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const name = nameOf(t, device);
    const ids = `${device.vid}:${device.pid}`;
    const detailsId = `usb-${device.id.replace(/\W+/g, '-')}`;
    return (
      <li className={`device-row${fresh ? ' fresh' : ''}${device.ports.length ? ' board' : ''}`}>
        <div className="device-head">
          <button
            type="button"
            className="device-toggle"
            aria-expanded={open}
            aria-controls={detailsId}
            aria-label={t('devices.details', { name })}
            onClick={() => setOpen(!open)}
          >
            <ChevronRight
              size={14}
              className={`device-chevron${open ? ' open' : ''}`}
              aria-hidden
            />
            <DeviceIcon device={device} />
            <span className="device-names">
              <span className="device-name ellipsis">
                {name}
                {fresh && <span className="device-new">{t('devices.new')}</span>}
              </span>
              <span className="device-sub faint ellipsis">
                {[device.manufacturer, ids].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
          {device.ports.map((port) => (
            <button
              key={port}
              type="button"
              className="device-port"
              data-tip={t('devices.openMonitor', { port })}
              aria-label={t('devices.openMonitor', { port })}
              onClick={() =>
                void useSerial.getState().open(tabId, port, device.product ?? undefined)
              }
            >
              <Cable size={12} aria-hidden />
              {port.split(/[\\/]/).pop()}
            </button>
          ))}
        </div>
        {open && (
          <dl id={detailsId} className="device-details">
            <dt>{t('devices.field.ids')}</dt>
            <dd className="mono">{ids}</dd>
            {device.serialNumber && (
              <>
                <dt>{t('devices.field.serialNumber')}</dt>
                <dd className="mono">{device.serialNumber}</dd>
              </>
            )}
            {device.speed && (
              <>
                <dt>{t('devices.field.speed')}</dt>
                <dd>{t(`devices.speeds.${device.speed}`)}</dd>
              </>
            )}
            <dt>{t('devices.field.usbVersion')}</dt>
            <dd className="mono">{device.usbVersion}</dd>
            <dt>{t('devices.field.deviceVersion')}</dt>
            <dd className="mono">{device.deviceVersion}</dd>
            <dt>{t('devices.field.location')}</dt>
            <dd className="mono">
              {device.bus}, {device.address}
            </dd>
            <dt>{t('devices.field.class')}</dt>
            <dd>{className(t, device.class)}</dd>
            {device.interfaces.length > 0 && (
              <>
                <dt>{t('devices.field.interfaces')}</dt>
                <dd>
                  <ul className="device-interfaces">
                    {device.interfaces.map((i) => (
                      <li key={i.number}>
                        {t('devices.interface', { number: i.number, class: className(t, i.class) })}
                        {i.name && <span className="faint"> · {i.name}</span>}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
            <dt>{t('devices.field.ports')}</dt>
            <dd className={device.ports.length ? 'mono' : undefined}>
              {device.ports.length ? device.ports.join(', ') : t('devices.noPort')}
            </dd>
          </dl>
        )}
      </li>
    );
  },
  (a, b) =>
    a.fresh === b.fresh &&
    a.tabId === b.tabId &&
    JSON.stringify(a.device) === JSON.stringify(b.device),
);
