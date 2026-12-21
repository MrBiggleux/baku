/*
 * Demo engine: a simulated probe-rs session (E-M4), so that debugging a sketch on a board can
 * be seen and captured without a probe. As probe-rs, the session writes the sketch to the
 * board first (its console tells the erase and the programming), then the sketch runs: its RTT
 * text comes as the program's output, and a breakpoint of `loop()` in the sketch (the
 * WeatherStation demo) stops core 0 with a call stack down to the core's `main()`, the locals
 * of `loop()`, the sketch's globals and the core registers. Continuing runs one more reading;
 * stepping moves to the next statement of `loop()`.
 *
 * AVR boards are refused as the engine refuses them (`board-not-debuggable`). Nothing is ever
 * run. Only depends on types and engine modules (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type {
  DapBreakpoint,
  DapStackFrame,
  DebugConfig,
  DebugEvent,
  SourceBreakpointSpec,
} from '../types';
import { demoContent } from './demoFs';
import { demoLine, emitDemoProcessEvent } from './demoProcess';

type Emit = (event: DebugEvent) => void;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Value {
  name: string;
  value: string;
  type: string;
  children?: Value[];
}

interface ProbeSession {
  id: string;
  tabId: string;
  config: DebugConfig;
  /** The sketch's main file, and its lines. */
  main: string;
  lines: string[];
  breakpoints: Map<string, number[]>;
  /** Line of the sketch where core 0 is halted (`null`: running). */
  line: number | null;
  /** Readings taken so far (the values follow). */
  readings: number;
  timers: ReturnType<typeof setTimeout>[];
  started: number;
}

const CORE = 1;
const sessions = new Map<string, ProbeSession>();
/** probe-rs is "downloaded" once per page. */
let installed = false;

const CAPABILITIES = {
  supportsConfigurationDoneRequest: true,
  supportsConditionalBreakpoints: true,
  supportsHitConditionalBreakpoints: true,
  supportsInstructionBreakpoints: true,
  supportsSteppingGranularity: true,
  supportsDisassembleRequest: true,
  supportsReadMemoryRequest: true,
  supportsSetVariable: true,
  supportsRestartRequest: true,
};

/** The probe-rs chip of the demo's boards. */
const CHIPS: [RegExp, string][] = [
  [/^arduino:renesas_uno:/, 'R7FA4M1AB'],
  [/^esp32:esp32:esp32c3/, 'esp32c3'],
  [/^esp32:esp32:/, 'esp32'],
  [/rp2040/, 'RP2040'],
];

const later = (session: ProbeSession, ms: number, run: () => void) =>
  session.timers.push(setTimeout(run, ms));

const isCode = (text: string | undefined) => {
  const trimmed = (text ?? '').trim();
  return !!trimmed && !/^(\{|\}|\/\/.*|#.*)$/.test(trimmed);
};

/** First and last line of `loop()`'s body. */
function loopBody(lines: string[]): [number, number] {
  const start = lines.findIndex((l) => l.startsWith('void loop()'));
  if (start < 0) return [0, -1];
  const end = lines.findIndex((l, i) => i > start && l.startsWith('}'));
  return [start + 2, end < 0 ? lines.length : end];
}

function console_(session: ProbeSession, emit: Emit, text: string) {
  emit({
    kind: 'output',
    sessionId: session.id,
    tabId: session.tabId,
    category: 'console',
    output: `${text}\n`,
  });
}

/** One reading of the sketch: its RTT text. */
function reading(session: ProbeSession) {
  session.readings++;
  const t = (21.2 + session.readings * 0.1).toFixed(1);
  const h = 48 + (session.readings % 3);
  emitDemoProcessEvent({
    id: session.id,
    entries: [demoLine([`temperature:${t},humidity:${h}`])],
  });
}

/** The breakpoint of `loop()` the next reading reaches, if any. */
function hitLine(session: ProbeSession): number | null {
  const [first, last] = loopBody(session.lines);
  const lines = session.breakpoints.get(session.main) ?? [];
  return lines.find((line) => line >= first && line <= last) ?? null;
}

function halt(session: ProbeSession, emit: Emit, line: number, reason: string) {
  session.line = line;
  emit({
    kind: 'stopped',
    sessionId: session.id,
    tabId: session.tabId,
    reason,
    threadId: CORE,
    allThreadsStopped: true,
  });
}

/** Runs: a reading every 1.2 s, until a breakpoint of `loop()`. */
function run(session: ProbeSession, emit: Emit) {
  session.line = null;
  later(session, 700, () => {
    if (!sessions.has(session.id) || session.line !== null) return;
    const line = hitLine(session);
    if (line) {
      halt(session, emit, line, 'breakpoint');
      return;
    }
    reading(session);
    run(session, emit);
  });
}

function frames(session: ProbeSession): DapStackFrame[] {
  if (session.line === null) return [];
  const core = '/home/dev/.arduino15/packages/arduino/hardware/renesas_uno/1.6.0/cores/arduino';
  return [
    {
      id: 0,
      name: 'loop()',
      line: session.line,
      column: 3,
      source: { name: session.main.split('/').pop(), path: session.main },
    },
    {
      id: 1,
      name: 'main()',
      line: 0,
      column: 0,
      source: { name: 'main.cpp', path: `${core}/main.cpp` },
      presentationHint: 'subtle',
    },
    { id: 2, name: 'Reset_Handler', line: 0, column: 0, presentationHint: 'subtle' },
  ];
}

const leaf = (name: string, value: string, type: string): Value => ({ name, value, type });

/** Locals of `loop()`, the sketch's globals and the core registers, by scope reference. */
function scopes(session: ProbeSession): Map<number, Value[]> {
  const n = Math.max(session.readings, 1);
  const now = 10_012 * (n + 1);
  const t = 21.2 + n * 0.1;
  const reached = (needle: string) => {
    const at = session.lines.findIndex((l) => l.includes(needle)) + 1;
    return session.line !== null && at > 0 && session.line > at;
  };
  const reading: Value = {
    name: 'reading',
    value: 'Reading',
    type: 'Reading',
    children: [
      leaf('temperatureC', t.toFixed(4), 'float'),
      leaf('humidityPercent', (48 + (n % 3)).toFixed(4), 'float'),
      leaf('pressureHpa', '1013.2500', 'float'),
    ],
  };
  const locals = [
    leaf('now', String(now), 'unsigned long'),
    ...(reached('sensors.read()') ? [reading] : []),
    ...(reached('float pressure') ? [leaf('pressure', '1013.2500', 'float')] : []),
  ];
  const statics = [
    leaf('lastReading', String(reached('lastReading = now') ? now : now - 10_012), 'unsigned long'),
    leaf('INTERVAL_MS', '10000', 'const unsigned long'),
    leaf('LCD_RS', '12', 'const int'),
  ];
  const registers = [
    ['R0', '0x20000a3c'],
    ['R1', `0x${now.toString(16).padStart(8, '0')}`],
    ['R2', '0x00002714'],
    ['R3', '0x00000000'],
    ['SP', '0x20007f68'],
    ['LR', '0x0000427d'],
    ['PC', '0x000041c2'],
  ].map(([name, value]) => leaf(name, value, 'u32'));
  return new Map([
    [1, locals],
    [2, statics],
    [3, registers],
    [4, reading.children!],
  ]);
}

function end(session: ProbeSession, emit: Emit) {
  if (!sessions.delete(session.id)) return;
  for (const timer of session.timers) clearTimeout(timer);
  emitDemoProcessEvent({
    id: session.id,
    exit: { code: null, killed: true, durationMs: Date.now() - session.started },
  });
  emit({ kind: 'ended', sessionId: session.id, tabId: session.tabId });
}

function session(id: string): ProbeSession {
  const found = sessions.get(id);
  if (!found) throw { code: 'debug-failed', subject: id, detail: 'session ended' };
  return found;
}

async function verify(
  current: ProbeSession,
  path: string,
  breakpoints: SourceBreakpointSpec[],
): Promise<DapBreakpoint[]> {
  const text = path === current.main ? current.lines : null;
  const verified = breakpoints.map((bp, i) => {
    let line = bp.line;
    while (text && line <= text.length && !isCode(text[line - 1])) line++;
    return { id: i + 1, verified: !!text && line <= text.length, line };
  });
  current.breakpoints.set(
    path,
    verified.filter((b) => b.verified).map((b) => b.line),
  );
  return verified;
}

export const demoProbe = {
  has: (id: string) => sessions.has(id),

  async start(tabId: string, id: string, config: DebugConfig, emit: Emit): Promise<string> {
    const fqbn = config.fqbn ?? '';
    if (/^[^:]+:(avr|megaavr):/.test(fqbn)) throw { code: 'board-not-debuggable', subject: fqbn };
    await sleep(80);
    if (!installed) {
      // First use: the simulated download of probe-rs (22.5 MB).
      const total = 22_506_272;
      emit({ kind: 'download', tabId, sessionId: id });
      for (const part of [0.3, 0.75, 1]) {
        await sleep(160);
        emit({
          kind: 'download',
          tabId,
          sessionId: id,
          progress: { phase: part < 1 ? 'download' : 'unpack', received: total * part, total },
        });
      }
      installed = true;
    }
    const chip = config.chip ?? CHIPS.find(([pattern]) => pattern.test(fqbn))?.[1];
    if (!chip) throw { code: 'chip-unknown', subject: fqbn || config.name, detail: '' };
    const dir = config.sketch ?? config.cwd ?? '';
    const name = dir.split('/').pop() ?? '';
    const main = `${dir}/${name}.ino`;
    const text = (await demoContent(dir, `${name}.ino`)) ?? '';
    const current: ProbeSession = {
      id,
      tabId,
      config,
      main,
      lines: text.split('\n'),
      breakpoints: new Map(),
      line: null,
      readings: 0,
      timers: [],
      started: Date.now(),
    };
    for (const file of config.breakpoints) await verify(current, file.path, file.breakpoints);
    sessions.set(id, current);
    emit({
      kind: 'started',
      sessionId: id,
      tabId,
      name: config.name,
      type: 'arduino',
      capabilities: CAPABILITIES,
    });
    console_(current, emit, `Probe: Raspberry Pi Debug Probe (CMSIS-DAP), chip ${chip}`);
    if (config.request === 'attach') {
      console_(current, emit, 'Attached to core 0: the board runs on.');
      run(current, emit);
      return id;
    }
    later(current, 150, () => console_(current, emit, 'Erasing ✔ 64 KiB'));
    later(current, 450, () => console_(current, emit, 'Programming ✔ 41.3 KiB in 1.62 s'));
    later(current, 600, () => {
      if (config.stopAtEntry) {
        const setup = current.lines.findIndex((l) => l.startsWith('void setup()')) + 2;
        halt(current, emit, setup, 'entry');
      } else run(current, emit);
    });
    return id;
  },

  stop(id: string, emit: Emit) {
    const found = sessions.get(id);
    if (found) end(found, emit);
  },

  stopTab(tabId: string, emit: Emit) {
    for (const found of [...sessions.values()]) if (found.tabId === tabId) end(found, emit);
  },

  async setBreakpoints(id: string, path: string, breakpoints: SourceBreakpointSpec[]) {
    return { breakpoints: await verify(session(id), path, breakpoints) };
  },

  async request(id: string, command: string, args: Record<string, unknown>, emit: Emit) {
    const current = session(id);
    await sleep(15);
    switch (command) {
      case 'threads':
        return { threads: [{ id: CORE, name: 'Core 0' }] };
      case 'stackTrace':
        return { stackFrames: frames(current), totalFrames: frames(current).length };
      case 'scopes':
        return {
          scopes:
            current.line !== null && args.frameId === 0
              ? [
                  { name: 'Locals', variablesReference: 1, expensive: false },
                  { name: 'Static', variablesReference: 2, expensive: false },
                  { name: 'Registers', variablesReference: 3, expensive: true },
                ]
              : [],
        };
      case 'variables': {
        const all = scopes(current);
        const list = all.get(Number(args.variablesReference)) ?? [];
        return {
          variables: list.map((value) => ({
            name: value.name,
            value: value.value,
            type: value.type,
            variablesReference: value.children ? 4 : 0,
          })),
        };
      }
      case 'evaluate': {
        const expression = String(args.expression ?? '').trim();
        const all = [...scopes(current).values()].flat();
        const [head, member] = expression.split('.');
        const found = all.find((v) => v.name === head);
        const value = member ? found?.children?.find((c) => c.name === member) : found;
        if (current.line === null || !value)
          throw { code: 'debug-failed', subject: 'evaluate', detail: `No symbol "${head}".` };
        return {
          result: value.value,
          type: value.type,
          variablesReference: value.children ? 4 : 0,
        };
      }
      case 'continue':
      case 'next':
      case 'stepIn':
      case 'stepOut': {
        if (current.line === null) return {};
        const from = current.line;
        emit({
          kind: 'continued',
          sessionId: id,
          tabId: current.tabId,
          threadId: CORE,
          allThreadsContinued: true,
        });
        const [, last] = loopBody(current.lines);
        let next = from + 1;
        while (next <= last && !isCode(current.lines[next - 1])) next++;
        if (command === 'continue' || command === 'stepOut' || next > last) {
          if (from <= last) reading(current);
          run(current, emit);
        } else {
          current.line = null;
          if (current.lines[from - 1]?.includes('sensors.read()')) current.readings++;
          later(current, 90, () => halt(current, emit, next, 'step'));
        }
        return {};
      }
      case 'pause':
        if (current.line === null) {
          const [first] = loopBody(current.lines);
          later(current, 60, () => halt(current, emit, first, 'pause'));
        }
        return {};
      default:
        return {};
    }
  },
};
