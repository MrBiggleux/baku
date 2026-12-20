/*
 * Demo engine: a simulated arduino-language-server (E-M3, server keys `arduino@<sketch>`), for
 * the screenshots and the development of the bridge (src/editor/arduino.ts) in a browser. It
 * answers like arduino-language-server 0.7.7 in front of Arduino's clangd 14 (LSP shapes,
 * clangd's messages) from small tables about the WeatherStation demo sketch: completion of
 * `Serial.`, `lcd.`, `sensors.` and of the Arduino API, hover and signatures of the Arduino
 * functions, document symbols, definitions in the sketch, clangd's diagnostics for a misspelt
 * member and an unused variable, and formatting (2-space indentation, Arduino style).
 * Only depends on types and engine modules (ENGINE_DEPENDENCIES, vite.config.ts).
 */
import type { LspEvent, LspTextChange, ToolStatus } from '../types';
import { applyChanges, offsetAt, positionAt } from './demoLsp';

interface Position {
  line: number;
  character: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rangeOf = (text: string, start: number, end: number) => ({
  start: positionAt(text, start),
  end: positionAt(text, end),
});

const docs = new Map<string, { text: string; root: string }>();
const servers = new Map<string, Promise<void>>();
const listeners = new Set<(event: LspEvent) => void>();
const downloaded = new Set<string>();
const emit = (event: LspEvent) => listeners.forEach((listener) => listener(event));
const docKey = (tabId: string, key: string, path: string) => `${tabId}\n${key}\n${path}`;

const SERVER = 'arduino-language-server';
const TOOLS = [
  {
    name: 'arduino-language-server',
    displayName: 'Arduino Language Server',
    version: '0.7.7',
    license: 'AGPL-3.0-only',
    size: 10_518_840,
  },
  {
    name: 'arduino-clangd',
    displayName: 'clangd (Arduino build)',
    version: '14.0.0',
    license: 'Apache-2.0 WITH LLVM-exception',
    size: 9_425_222,
  },
];

/* ── What clangd knows of the Arduino API (core arduino:avr and the sketch's libraries) ── */

interface Member {
  label: string;
  detail: string;
  doc?: string;
  /** Parameters, for the signature help. */
  params?: string[];
}

const fn = (label: string, detail: string, doc?: string, params?: string[]): Member => ({
  label,
  detail,
  doc,
  params,
});

const SERIAL: Member[] = [
  fn('begin', 'void', 'Sets the data rate in bits per second for serial transmission.', [
    'unsigned long baud',
  ]),
  fn('available', 'int', 'Number of bytes available for reading from the serial port.', []),
  fn('read', 'int', 'Reads incoming serial data.', []),
  fn('print', 'size_t', 'Prints data to the serial port as human-readable ASCII text.', [
    'const String &s',
  ]),
  fn(
    'println',
    'size_t',
    'Prints data to the serial port as human-readable ASCII text followed by a carriage return and a newline.',
    ['const String &s'],
  ),
  fn('write', 'size_t', 'Writes binary data to the serial port.', ['uint8_t']),
  fn('flush', 'void', 'Waits for the transmission of outgoing serial data to complete.', []),
  fn('setTimeout', 'void', 'Sets the maximum milliseconds to wait for serial data.', [
    'unsigned long timeout',
  ]),
  fn('readStringUntil', 'String', 'Reads characters into a String until the terminator.', [
    'char terminator',
  ]),
  fn('parseInt', 'long', 'Returns the first valid integer number from the serial buffer.', []),
];

const LCD: Member[] = [
  fn('begin', 'void', 'Initializes the interface to the LCD screen.', [
    'uint8_t cols',
    'uint8_t rows',
  ]),
  fn(
    'clear',
    'void',
    'Clears the LCD screen and positions the cursor in the upper-left corner.',
    [],
  ),
  fn('setCursor', 'void', 'Positions the LCD cursor.', ['uint8_t col', 'uint8_t row']),
  fn('print', 'size_t', 'Prints text to the LCD.', ['const String &s']),
  fn('noDisplay', 'void', 'Turns off the LCD display.', []),
  fn('display', 'void', 'Turns on the LCD display.', []),
];

const SENSORS: Member[] = [
  fn('begin', 'bool', 'Starts the BME280 (I2C at 0x76); false when it does not answer.', []),
  fn('read', 'Reading', 'Temperature, humidity and pressure of the BME280.', []),
];

const READING: Member[] = [
  fn('temperatureC', 'float'),
  fn('humidityPercent', 'float'),
  fn('pressureHpa', 'float'),
];

const GLOBALS: Member[] = [
  fn('pinMode', 'void', 'Configures the specified pin to behave either as an input or an output.', [
    'uint8_t pin',
    'uint8_t mode',
  ]),
  fn('digitalWrite', 'void', 'Writes a HIGH or a LOW value to a digital pin.', [
    'uint8_t pin',
    'uint8_t val',
  ]),
  fn('digitalRead', 'int', 'Reads the value from a specified digital pin, HIGH or LOW.', [
    'uint8_t pin',
  ]),
  fn('analogRead', 'int', 'Reads the value from the specified analog pin.', ['uint8_t pin']),
  fn('analogWrite', 'void', 'Writes an analog value (PWM wave) to a pin.', [
    'uint8_t pin',
    'int val',
  ]),
  fn('delay', 'void', 'Pauses the program for the amount of time (in milliseconds).', [
    'unsigned long ms',
  ]),
  fn(
    'millis',
    'unsigned long',
    'Milliseconds since the board began running the current program.',
    [],
  ),
  fn(
    'micros',
    'unsigned long',
    'Microseconds since the board began running the current program.',
    [],
  ),
  fn('map', 'long', 'Re-maps a number from one range to another.', [
    'long x',
    'long in_min',
    'long in_max',
    'long out_min',
    'long out_max',
  ]),
  fn('constrain', 'T', 'Constrains a number to be within a range.', ['T x', 'T a', 'T b']),
  fn('Serial', 'HardwareSerial', 'The serial port of the board (USB).'),
  fn('HIGH', '0x1'),
  fn('LOW', '0x0'),
  fn('OUTPUT', '0x1'),
  fn('INPUT_PULLUP', '0x2'),
  fn('LED_BUILTIN', '13'),
];

/** Members of what precedes the cursor (`Serial.`, `lcd.`, `reading.`), or the globals. */
function membersBefore(before: string): { members: Member[]; owner: string } | null {
  const object = /(\w+)\s*\.\s*\w*$/.exec(before)?.[1];
  if (!object) return null;
  if (object === 'Serial') return { members: SERIAL, owner: 'HardwareSerial' };
  if (object === 'lcd') return { members: LCD, owner: 'LiquidCrystal' };
  if (object === 'sensors') return { members: SENSORS, owner: 'Sensors' };
  if (object === 'reading') return { members: READING, owner: 'Reading' };
  return { members: [], owner: object };
}

function completion(text: string, offset: number) {
  const before = text.slice(0, offset);
  const typed = /\w*$/.exec(before)?.[0] ?? '';
  const found = membersBefore(before);
  const members = found ? found.members : GLOBALS;
  const start = offset - typed.length;
  const items = members
    .filter((m) => m.label.toLowerCase().startsWith(typed.toLowerCase()))
    .map((m, i) => ({
      label: ` ${m.label}${m.params ? `(${m.params.join(', ')})` : ''}`,
      // Method or function, field, or constant (clangd's kinds).
      kind: m.params ? (found ? 2 : 3) : found ? 5 : 21,
      detail: m.detail,
      documentation: m.doc ? { kind: 'plaintext', value: m.doc } : undefined,
      sortText: String(i).padStart(4, '0'),
      filterText: m.label,
      insertText: m.label,
      textEdit: { range: rangeOf(text, start, offset), newText: m.label },
    }));
  return { isIncomplete: false, items };
}

const wordAt = (text: string, offset: number) => {
  const head = /\w*$/.exec(text.slice(0, offset))?.[0] ?? '';
  const tail = /^\w*/.exec(text.slice(offset))?.[0] ?? '';
  return { word: head + tail, start: offset - head.length, end: offset + tail.length };
};

function hover(text: string, offset: number) {
  const { word, start, end } = wordAt(text, offset);
  if (!word) return null;
  const found = membersBefore(text.slice(0, end));
  const list = found?.members.length ? found.members : GLOBALS;
  const member = list.find((m) => m.label === word);
  if (!member) return null;
  const signature = member.params
    ? `${member.detail} ${word}(${member.params.join(', ')})`
    : `${member.detail} ${word}`;
  const owner = found?.owner ? `\n\n---\n// In ${found.owner}\npublic:` : '';
  return {
    contents: {
      kind: 'markdown',
      value: `### ${member.params ? 'function' : 'variable'} \`${word}\`  \n\n---\n→ \`${member.detail}\`  \n${member.doc ? `${member.doc}  \n` : ''}${member.params ? `Parameters:  \n${member.params.map((p) => `- \`${p}\``).join('\n')}\n` : ''}\n---\n\`\`\`cpp${owner}\n${signature}\n\`\`\``,
    },
    range: rangeOf(text, start, end),
  };
}

function signatureHelp(text: string, offset: number) {
  // The innermost open call before the cursor.
  let depth = 0;
  let commas = 0;
  for (let i = offset - 1; i >= 0; i--) {
    const c = text[i];
    if (c === ')') depth++;
    else if (c === '(') {
      if (depth === 0) {
        const before = text.slice(0, i);
        const name = /(\w+)\s*$/.exec(before)?.[1];
        if (!name) return null;
        const found = membersBefore(before);
        const member = (found?.members.length ? found.members : GLOBALS).find(
          (m) => m.label === name && m.params,
        );
        if (!member?.params) return null;
        return {
          signatures: [
            {
              label: `${name}(${member.params.join(', ')}) -> ${member.detail}`,
              documentation: member.doc ? { kind: 'plaintext', value: member.doc } : undefined,
              parameters: member.params.map((label) => ({ label })),
            },
          ],
          activeSignature: 0,
          activeParameter: Math.min(commas, member.params.length - 1),
        };
      }
      depth--;
    } else if (c === ',' && depth === 0) commas++;
    else if (c === ';' || c === '{' || c === '}') return null;
  }
  return null;
}

/** Functions, global variables, classes and structures, clangd's hierarchical symbols. */
function symbols(text: string) {
  const out: unknown[] = [];
  for (const match of text.matchAll(/^(?:class|struct)\s+(\w+)[^;{]*\{[\s\S]*?^\};/gm)) {
    const at = match.index + match[0].indexOf(match[1]);
    const children: unknown[] = [];
    for (const member of match[0].matchAll(/^\s+[\w:<>]+\s+(\w+)\s*(\()?[^;]*;/gm)) {
      const start = match.index + member.index + member[0].indexOf(member[1]);
      children.push({
        name: member[1],
        kind: member[2] ? 6 : 8,
        range: rangeOf(
          text,
          match.index + member.index,
          match.index + member.index + member[0].length,
        ),
        selectionRange: rangeOf(text, start, start + member[1].length),
      });
    }
    out.push({
      name: match[1],
      kind: match[0].startsWith('class') ? 5 : 23,
      range: rangeOf(text, match.index, match.index + match[0].length),
      selectionRange: rangeOf(text, at, at + match[1].length),
      children,
    });
  }
  for (const match of text.matchAll(/^(?:[\w:<>]+\s+)+?(\w+(?:::\w+)?)\s*\([^;]*?\)\s*\{/gm)) {
    const name = match[1];
    const at = match.index + match[0].lastIndexOf(name, match[0].indexOf('('));
    // The function's end: its closing brace at the start of a line.
    const close = text.indexOf('\n}', match.index);
    out.push({
      name,
      detail: /^\s*(\w+)/.exec(match[0])?.[1],
      kind: name.includes('::') ? 6 : 12,
      range: rangeOf(text, match.index, close < 0 ? text.length : close + 2),
      selectionRange: rangeOf(text, at, at + name.length),
    });
  }
  for (const match of text.matchAll(/^(?:const\s+)?(?:unsigned\s+)?(\w+)\s+(\w+)(?:\(|\s*=|;)/gm)) {
    if (['return', 'void', 'class', 'struct', 'using'].includes(match[1])) continue;
    if (/\)\s*\{/.test(text.slice(match.index, text.indexOf('\n', match.index)))) continue;
    const at = match.index + match[0].lastIndexOf(match[2]);
    out.push({
      name: match[2],
      detail: match[1],
      kind: /^const/.test(match[0]) ? 14 : 13,
      range: rangeOf(text, match.index, text.indexOf('\n', match.index)),
      selectionRange: rangeOf(text, at, at + match[2].length),
    });
  }
  return out.sort(
    (a, b) =>
      (a as { range: { start: Position } }).range.start.line -
      (b as { range: { start: Position } }).range.start.line,
  );
}

/** clangd's diagnostics: a member that does not exist, an unused local variable. */
function diagnostics(text: string) {
  const out: unknown[] = [];
  for (const match of text.matchAll(/\b(Serial|lcd)\.(\w+)\s*\(/g)) {
    const known = match[1] === 'Serial' ? SERIAL : LCD;
    if (known.some((m) => m.label === match[2])) continue;
    const start = match.index + match[1].length + 1;
    out.push({
      range: rangeOf(text, start, start + match[2].length),
      severity: 1,
      code: 'no_member',
      source: 'clang',
      message: `No member named '${match[2]}' in '${match[1] === 'Serial' ? 'HardwareSerial' : 'LiquidCrystal'}'`,
    });
  }
  for (const match of text.matchAll(/^\s+(?:float|int|long|bool)\s+(\w+)\s*=/gm)) {
    const name = match[1];
    const uses = text.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0;
    if (uses > 1) continue;
    const start = match.index + match[0].lastIndexOf(name);
    out.push({
      range: rangeOf(text, start, start + name.length),
      severity: 2,
      code: '-Wunused-variable',
      source: 'clang',
      message: `Unused variable '${name}'`,
    });
  }
  return out;
}

/** Arduino style (arduino-language-server's built-in `.clang-format`): 2 spaces per brace. */
export function formatArduino(text: string): string {
  let depth = 0;
  const lines = text.split('\n').map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    const opens = (trimmed.match(/\{/g) ?? []).length;
    const closes = (trimmed.match(/\}/g) ?? []).length;
    if (trimmed.startsWith('}')) depth = Math.max(0, depth - 1);
    // `public:` / `private:` one space in, as clang-format's Arduino style.
    const access = /^(public|private|protected):$/.test(trimmed);
    const indent = access ? Math.max(0, depth * 2 - 1) : depth * 2;
    const out = ' '.repeat(indent) + trimmed.replace(/\s+$/, '');
    depth = Math.max(0, depth + opens - closes + (trimmed.startsWith('}') ? 1 : 0));
    return out;
  });
  return lines.join('\n');
}

/** Definitions: `sensors.read` → src/Sensors.h, a function or a global of the document. */
function definition(tabId: string, key: string, path: string, text: string, offset: number) {
  const { word } = wordAt(text, offset);
  if (!word) return null;
  const sources = [...docs.entries()].filter(([k]) => k.startsWith(`${tabId}\n${key}\n`));
  // The document itself first, then the other sources of the sketch.
  sources.sort(([a], [b]) => Number(b.endsWith(`\n${path}`)) - Number(a.endsWith(`\n${path}`)));
  for (const [k, doc] of sources) {
    const target = k.slice(`${tabId}\n${key}\n`.length);
    for (const symbol of symbols(doc.text) as {
      name: string;
      selectionRange: unknown;
      children?: { name: string; selectionRange: unknown }[];
    }[]) {
      const found =
        symbol.name === word || symbol.name.endsWith(`::${word}`)
          ? symbol
          : symbol.children?.find((c) => c.name === word);
      if (found) return [{ path: target, uri: `file:///${target}`, range: found.selectionRange }];
    }
  }
  return null;
}

/* ── Server ──────────────────────────────────────────────────────────────── */

function scheduleDiagnostics(tabId: string, key: string, path: string) {
  setTimeout(() => {
    const doc = docs.get(docKey(tabId, key, path));
    if (doc)
      emit({
        kind: 'diagnostics',
        tabId,
        language: key,
        path,
        diagnostics: diagnostics(doc.text),
      });
  }, 700);
}

/** First document of a sketch: simulated downloads (once), build of the sketch, ready. */
function start(tabId: string, key: string) {
  const id = `${tabId}\n${key}`;
  let started = servers.get(id);
  if (!started) {
    started = (async () => {
      const state = (state: 'downloading' | 'starting' | 'loading' | 'ready', extra = {}) =>
        emit({
          kind: 'state',
          tabId,
          language: key,
          state,
          server: SERVER,
          restarted: false,
          ...extra,
        });
      for (const tool of TOOLS) {
        for (let i = 0; i <= 4 && !downloaded.has(tool.name); i++) {
          state('downloading', {
            server: tool.displayName,
            download: {
              phase: 'download',
              received: Math.round((tool.size * i) / 4),
              total: tool.size,
            },
          });
          await sleep(60);
        }
        downloaded.add(tool.name);
      }
      state('starting');
      await sleep(200);
      // arduino-cli builds the compilation database of the sketch.
      state('loading');
      await sleep(400);
      state('ready');
    })();
    servers.set(id, started);
  }
  return started;
}

export const demoArduino = {
  async open(tabId: string, key: string, root: string, path: string, text: string) {
    docs.set(docKey(tabId, key, path), { text, root });
    await start(tabId, key);
    scheduleDiagnostics(tabId, key, path);
  },
  async change(tabId: string, key: string, path: string, changes: LspTextChange[]) {
    const doc = docs.get(docKey(tabId, key, path));
    if (!doc) return;
    doc.text = applyChanges(doc.text, changes);
    scheduleDiagnostics(tabId, key, path);
  },
  async close(tabId: string, key: string, path: string) {
    docs.delete(docKey(tabId, key, path));
  },
  async request(tabId: string, key: string, path: string | null, method: string, params: unknown) {
    if (method === 'completionItem/resolve') return params;
    const doc = path ? docs.get(docKey(tabId, key, path)) : undefined;
    if (!doc || !path) return null;
    const p = (params ?? {}) as { position?: Position };
    const offset = p.position ? offsetAt(doc.text, p.position) : 0;
    switch (method) {
      case 'textDocument/completion':
        return completion(doc.text, offset);
      case 'textDocument/hover':
        return hover(doc.text, offset);
      case 'textDocument/signatureHelp':
        return signatureHelp(doc.text, offset);
      case 'textDocument/documentSymbol':
        return symbols(doc.text);
      case 'textDocument/definition':
        return definition(tabId, key, path, doc.text, offset);
      case 'textDocument/formatting': {
        const formatted = formatArduino(doc.text);
        return formatted !== doc.text
          ? [{ range: rangeOf(doc.text, 0, doc.text.length), newText: formatted }]
          : [];
      }
      default:
        return null;
    }
  },
  capabilities(tabId: string, key: string) {
    if (!servers.has(`${tabId}\n${key}`)) return null;
    return {
      completionProvider: { triggerCharacters: ['.', '<', '>', ':', '"', '/', '*'] },
      signatureHelpProvider: { triggerCharacters: ['(', ',', '<', '{'] },
      hoverProvider: true,
      definitionProvider: true,
      documentSymbolProvider: true,
      documentFormattingProvider: true,
    };
  },
  async restart(tabId: string, key: string) {
    servers.delete(`${tabId}\n${key}`);
    emit({
      kind: 'state',
      tabId,
      language: key,
      state: 'stopped',
      server: SERVER,
      restarted: false,
    });
  },
  async stop(tabId: string) {
    for (const k of [...servers.keys()]) if (k.startsWith(`${tabId}\n`)) servers.delete(k);
    for (const k of [...docs.keys()]) if (k.startsWith(`${tabId}\n`)) docs.delete(k);
  },
  listen(listener: (event: LspEvent) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  toolsStatus(): ToolStatus[] {
    return TOOLS.map((tool) => ({
      ...tool,
      installed: downloaded.has(tool.name),
      available: true,
    }));
  },
};

/** Pure parts, for the tests. */
export const demoArduinoForTests = { completion, diagnostics, symbols, signatureHelp };
