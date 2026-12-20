// Engine calls of the Serial Monitor (ADR 0019, E-M2): `backend.serial`, implemented by
// src-tauri/src/serial.rs on `baku_core::serial` (`tauri.ts`) and by the simulated boards of
// the demo (`demoSerial.ts`). Types only: the engines import this module.

export type SerialParity = 'none' | 'odd' | 'even';
export type SerialFlow = 'none' | 'software' | 'hardware';

/** Settings of a port (`baku_core::serial::SerialSettings`). */
export interface SerialSettings {
  baudRate: number;
  /** 5 to 8. */
  dataBits: number;
  parity: SerialParity;
  /** 1 or 2. */
  stopBits: number;
  flowControl: SerialFlow;
  /** Level of DTR once open (off: an UNO is not reset when the monitor opens). */
  dtr: boolean;
  rts: boolean;
}

/** An open session (`baku_core::serial::SessionInfo`). */
export interface SerialSession {
  id: string;
  tabId: string;
  port: string;
  settings: SerialSettings;
}

/** Events of the sessions (`baku://serial`): bytes in base64, then one `closed`. */
export type SerialEvent =
  | { kind: 'data'; id: string; data: string }
  | { kind: 'closed'; id: string; reason: 'closed' | 'lost'; error?: string };

export interface SerialBackend {
  /** Open sessions of every tab (the UI was reloaded). */
  sessions(): Promise<SerialSession[]>;
  /** Opens a port for a main tab; `serial-busy` when another program (or Baku) holds it. */
  open(tabId: string, port: string, settings: SerialSettings): Promise<SerialSession>;
  /** Sends bytes to the board (queued by the engine). */
  write(id: string, data: number[]): Promise<void>;
  configure(id: string, settings: SerialSettings): Promise<SerialSession>;
  setSignals(id: string, dtr: boolean, rts: boolean): Promise<void>;
  /** Closes a session; resolves once the port is free (an upload can follow). */
  close(id: string): Promise<void>;
  /** Closes the sessions of a closed main tab. */
  closeTab(tabId: string): Promise<void>;
  /** Data and ends of every session. Returns the function that stops listening. */
  onEvent(listener: (event: SerialEvent) => void): () => void;
}

/* ── USB devices (`src-tauri/src/usb.rs`, nusb): the Devices view ───────────── */

export interface UsbInterface {
  number: number;
  class: number;
  subclass: number;
  protocol: number;
  name: string | null;
}

export type UsbSpeed = 'low' | 'full' | 'high' | 'super' | 'super-plus';

/** A USB device: its descriptors (read without opening it) and its serial ports. */
export interface UsbDevice {
  /** Stable while it stays plugged (the key of the hotplug events). */
  id: string;
  /** Four hex digits, lower case (`2341`). */
  vid: string;
  pid: string;
  manufacturer: string | null;
  product: string | null;
  serialNumber: string | null;
  /** `bDeviceClass` (0: given per interface). */
  class: number;
  subclass: number;
  protocol: number;
  speed: UsbSpeed | null;
  /** `2.00`. */
  usbVersion: string;
  deviceVersion: string;
  bus: string;
  address: number;
  interfaces: UsbInterface[];
  /** Serial ports the device exposes (`/dev/ttyACM0`, `COM3`). */
  ports: string[];
}

/** Hotplug (`baku://usb`). A new device's serial port appears a moment after it. */
export type UsbEvent = { kind: 'added'; device: UsbDevice } | { kind: 'removed'; id: string };

export interface UsbBackend {
  devices(): Promise<UsbDevice[]>;
  /** Starts or stops the hotplug events (while the Devices view is shown). */
  watch(on: boolean): Promise<void>;
  onEvent(listener: (event: UsbEvent) => void): () => void;
}
