/*
 * Demo engine: the Serial Monitor (ADR 0019, E-M2). The two boards of demoBoards.ts talk:
 * - the UNO on `/dev/ttyACM0` runs the WeatherStation sketch at 115200 baud: a banner after
 *   its reset (opening the port with DTR on, or a DTR pulse), then `temperature:…,humidity:…`
 *   lines (every 400 ms instead of the sketch's 10 s, so the plotter moves), and it answers
 *   `help`, `status` and `reset`;
 * - the ESP32 on `/dev/ttyUSB0` at 115200: the ROM's boot lines, then JSON log lines with
 *   levels (the "Send to Logs" source) and `rssi` / `heap` values.
 * At another baud rate a board's bytes come out garbled, as on a real port. Nothing is opened.
 */
import type { SerialBackend, SerialEvent, SerialSession, SerialSettings } from '../serial/backend';

const listeners = new Set<(event: SerialEvent) => void>();
const emit = (event: SerialEvent) => {
  for (const listener of listeners) listener(structuredClone(event));
};

interface Running {
  session: SerialSession;
  timer: ReturnType<typeof setInterval> | null;
  /** Lines waiting to be sent (one per tick). */
  queue: string[];
  tick: number;
}

const sessions = new Map<string, Running>();
let nextId = 1;

/** The baud rate each simulated board talks at. */
const BOARD_BAUD: Record<string, number> = {
  '/dev/ttyACM0': 115200,
  '/dev/ttyUSB0': 115200,
};

const encoder = new TextEncoder();

/** Base64 of bytes, as the engine sends them. */
function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** What a receiver at the wrong speed reads: bytes, but not the ones sent. */
function garble(bytes: Uint8Array, seed: number): Uint8Array {
  const out = new Uint8Array(Math.max(1, Math.floor(bytes.length / 3)));
  for (let i = 0; i < out.length; i++) out[i] = (bytes[i * 3] * 7 + seed * 13 + i * 31) & 0xff;
  return out;
}

function send(running: Running, text: string) {
  const { session } = running;
  let bytes: Uint8Array = encoder.encode(text);
  if (BOARD_BAUD[session.port] && session.settings.baudRate !== BOARD_BAUD[session.port])
    bytes = garble(bytes, running.tick);
  emit({ kind: 'data', id: session.id, data: base64(bytes) });
}

function banner(port: string): string[] {
  return port === '/dev/ttyUSB0'
    ? [
        'ets Jul 29 2019 12:21:46',
        '',
        'rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)',
        'configsip: 0, SPIWP:0xee',
        'mode:DIO, clock div:1',
        'load:0x3fff0030,len:1344',
        'entry 0x400805f0',
        '{"level":"info","tag":"app","msg":"Gateway v1.4.2 starting"}',
        '{"level":"info","tag":"wifi","msg":"Connecting to Contoso-IoT"}',
      ]
    : ['Weather station ready (BME280 at 0x76)', 'Type "help" for the commands.'];
}

function reading(tick: number): string {
  const temperature = 21 + Math.sin(tick / 9) * 1.8 + Math.sin(tick / 2.3) * 0.25;
  const humidity = 48 + Math.cos(tick / 13) * 6;
  return `temperature:${temperature.toFixed(1)},humidity:${humidity.toFixed(0)}`;
}

function gateway(tick: number): string | null {
  if (tick === 3)
    return '{"level":"info","tag":"wifi","msg":"Connected","ip":"192.168.1.42","rssi":-61}';
  if (tick % 25 === 12)
    return '{"level":"warn","tag":"mqtt","msg":"Broker slow to answer","latencyMs":840}';
  if (tick % 47 === 30)
    return '{"level":"error","tag":"sensor","msg":"CRC mismatch on frame","frame":118}';
  if (tick % 2 === 0) {
    const rssi = -61 - Math.round(Math.abs(Math.sin(tick / 7)) * 9);
    const heap = 182000 - ((tick * 37) % 2400);
    return `rssi:${rssi} heap:${heap}`;
  }
  return null;
}

/** The board restarts: its banner comes first again. */
function reset(running: Running) {
  running.queue = [...banner(running.session.port)];
}

function start(running: Running) {
  running.timer = setInterval(() => {
    running.tick++;
    const next =
      running.queue.shift() ??
      (running.session.port === '/dev/ttyUSB0'
        ? gateway(running.tick)
        : running.session.port === '/dev/ttyACM0'
          ? reading(running.tick)
          : null);
    if (next !== null) send(running, `${next}\r\n`);
  }, 400);
}

/** The UNO's answers to a line typed in the monitor. */
function answer(running: Running, line: string) {
  const command = line.trim().toLowerCase();
  if (running.session.port === '/dev/ttyUSB0') {
    running.queue.push(
      `{"level":"debug","tag":"console","msg":"Received ${JSON.stringify(line.trim())}"}`,
    );
    return;
  }
  if (command === 'help') running.queue.push('Commands: help, status, reset');
  else if (command === 'status')
    running.queue.push('Uptime 00:04:12, free RAM 1184 bytes, BME280 OK');
  else if (command === 'reset') reset(running);
  else if (command) running.queue.push(`Unknown command "${line.trim()}"`);
}

export const demoSerial: SerialBackend = {
  async sessions() {
    return [...sessions.values()].map((r) => structuredClone(r.session));
  },
  async open(tabId, port, settings: SerialSettings) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    if ([...sessions.values()].some((r) => r.session.port === port))
      throw { code: 'serial-busy', subject: port };
    if (!BOARD_BAUD[port]) throw { code: 'not-found', subject: port };
    const session: SerialSession = { id: `s${nextId++}`, tabId, port, settings: { ...settings } };
    const running: Running = { session, timer: null, queue: [], tick: 0 };
    // DTR on at the opening resets the board, as on a real UNO.
    if (settings.dtr) reset(running);
    sessions.set(session.id, running);
    start(running);
    return structuredClone(session);
  },
  async write(id, data) {
    const running = sessions.get(id);
    if (!running) throw { code: 'not-found', subject: id };
    const text = new TextDecoder().decode(new Uint8Array(data));
    for (const line of text.split(/\r?\n|\r/)) if (line.trim()) answer(running, line);
  },
  async configure(id, settings) {
    const running = sessions.get(id);
    if (!running) throw { code: 'not-found', subject: id };
    running.session.settings = { ...settings };
    return structuredClone(running.session);
  },
  async setSignals(id, dtr, rts) {
    const running = sessions.get(id);
    if (!running) throw { code: 'not-found', subject: id };
    // DTR going on resets the board (the auto-reset circuit of the UNO and ESP32 boards).
    if (dtr && !running.session.settings.dtr) reset(running);
    running.session.settings = { ...running.session.settings, dtr, rts };
  },
  async close(id) {
    const running = sessions.get(id);
    if (!running) return;
    if (running.timer) clearInterval(running.timer);
    sessions.delete(id);
    emit({ kind: 'closed', id, reason: 'closed' });
  },
  async closeTab(tabId) {
    for (const [id, running] of sessions)
      if (running.session.tabId === tabId) await demoSerial.close(id);
  },
  onEvent(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
