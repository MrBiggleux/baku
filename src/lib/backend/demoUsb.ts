/**
 * USB devices of the demo engine (ADR 0019, E-M2): the UNO on `/dev/ttyACM0` and the ESP32's
 * CP2102 bridge on `/dev/ttyUSB0` (as demoBoards.ts and demoSerial.ts), a keyboard and a hub;
 * a few seconds after the Devices view starts watching, a Raspberry Pi Pico is plugged in its
 * BOOTSEL mode (a USB drive, no serial port), as when a board is flashed by hand.
 */
import type { UsbBackend, UsbDevice, UsbEvent } from '../serial/backend';

const iface = (
  number: number,
  cls: number,
  subclass = 0,
  protocol = 0,
  name: string | null = null,
) => ({
  number,
  class: cls,
  subclass,
  protocol,
  name,
});

const DEVICES: UsbDevice[] = [
  {
    id: 'usb-1-1',
    vid: '1d6b',
    pid: '0002',
    manufacturer: 'Linux Foundation',
    product: '2.0 root hub',
    serialNumber: null,
    class: 9,
    subclass: 0,
    protocol: 1,
    speed: 'high',
    usbVersion: '2.00',
    deviceVersion: '6.18',
    bus: '1',
    address: 1,
    interfaces: [iface(0, 9)],
    ports: [],
  },
  {
    id: 'usb-1-4',
    vid: '2341',
    pid: '0043',
    manufacturer: 'Arduino (www.arduino.cc)',
    product: 'Arduino Uno',
    serialNumber: '85735313838351F0E0E1',
    class: 2,
    subclass: 0,
    protocol: 0,
    speed: 'full',
    usbVersion: '1.10',
    deviceVersion: '0.01',
    bus: '1',
    address: 4,
    interfaces: [iface(0, 2, 2, 1), iface(1, 10)],
    ports: ['/dev/ttyACM0'],
  },
  {
    id: 'usb-1-5',
    vid: '10c4',
    pid: 'ea60',
    manufacturer: 'Silicon Labs',
    product: 'CP2102 USB to UART Bridge Controller',
    serialNumber: '0001',
    class: 0,
    subclass: 0,
    protocol: 0,
    speed: 'full',
    usbVersion: '1.10',
    deviceVersion: '1.00',
    bus: '1',
    address: 5,
    interfaces: [iface(0, 255, 0, 0, 'CP2102 USB to UART Bridge Controller')],
    ports: ['/dev/ttyUSB0'],
  },
  {
    id: 'usb-1-2',
    vid: '046d',
    pid: 'c31c',
    manufacturer: 'Logitech',
    product: 'USB Keyboard',
    serialNumber: null,
    class: 0,
    subclass: 0,
    protocol: 0,
    speed: 'low',
    usbVersion: '1.10',
    deviceVersion: '64.00',
    bus: '1',
    address: 2,
    interfaces: [iface(0, 3, 1, 1), iface(1, 3)],
    ports: [],
  },
];

const PICO: UsbDevice = {
  id: 'usb-1-7',
  vid: '2e8a',
  pid: '0003',
  manufacturer: 'Raspberry Pi',
  product: 'RP2 Boot',
  serialNumber: 'E0C9125B0D9B',
  class: 0,
  subclass: 0,
  protocol: 0,
  speed: 'full',
  usbVersion: '1.10',
  deviceVersion: '1.00',
  bus: '1',
  address: 7,
  interfaces: [iface(0, 8, 6, 80), iface(1, 255)],
  ports: [],
};

const listeners = new Set<(event: UsbEvent) => void>();
let plugged = [...DEVICES];
let timer: ReturnType<typeof setTimeout> | null = null;

export const demoUsb: UsbBackend = {
  async devices() {
    await new Promise((resolve) => setTimeout(resolve, 120));
    return structuredClone(plugged);
  },
  async watch(on) {
    if (!on) {
      if (timer) clearTimeout(timer);
      timer = null;
      return;
    }
    if (timer || plugged.includes(PICO)) return;
    timer = setTimeout(() => {
      timer = null;
      plugged = [...plugged, PICO];
      for (const listener of listeners) listener({ kind: 'added', device: structuredClone(PICO) });
    }, 4000);
  },
  onEvent(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
