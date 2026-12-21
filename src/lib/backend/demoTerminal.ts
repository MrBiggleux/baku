/*
 * Terminal of the demo engine: a tiny fake shell, so that the terminal panel works in a browser
 * and in screenshots. It echoes what is typed and knows a few commands (`help`, `ls` / `dir`,
 * `dotnet --version`, `colors`, `echo`, `pwd`, `clear`, `exit`). Nothing is ever run.
 */
import type { Shell, TerminalEvent } from '../types';
import { DEMO_FILES } from './demoData';

export const DEMO_SHELLS: readonly Shell[] = [
  {
    id: 'pwsh',
    name: 'PowerShell',
    program: '/usr/bin/pwsh',
    args: ['-NoLogo'],
    kind: 'pwsh',
    isDefault: true,
  },
  { id: 'bash', name: 'bash', program: '/bin/bash', args: [], kind: 'bash', isDefault: false },
];

const ESC = '\x1b[';
const reset = `${ESC}0m`;
const color = (code: number, text: string) => `${ESC}${code}m${text}${reset}`;

interface FakeShell {
  tabId: string;
  shell: Shell;
  cwd: string;
  /** Line being typed. */
  line: string;
}

const terminals = new Map<string, FakeShell>();
const listeners = new Set<(event: TerminalEvent) => void>();
let nextId = 1;

/** Sends an event asynchronously, as the real engine does. */
function emit(event: TerminalEvent) {
  setTimeout(() => {
    for (const listener of listeners) listener(event);
  }, 0);
}

const out = (id: string, data: string) => emit({ kind: 'data', id, data });

function prompt(t: FakeShell) {
  return t.shell.kind === 'pwsh'
    ? `${color(32, 'PS')} ${t.cwd}> `
    : `${color(92, 'dev@contoso')}:${color(94, t.cwd)}$ `;
}

/** Entries of the demo folder `cwd`: folders first. */
function entries(cwd: string): { name: string; dir: boolean }[] {
  const root = Object.keys(DEMO_FILES).find((r) => cwd === r || cwd.startsWith(`${r}/`));
  if (!root) return [];
  const prefix = cwd === root ? '' : `${cwd.slice(root.length + 1)}/`;
  const found = new Map<string, boolean>();
  for (const { path, ignored } of DEMO_FILES[root]) {
    if (ignored || !path.startsWith(prefix)) continue;
    const [name, ...rest] = path.slice(prefix.length).split('/');
    found.set(name, found.get(name) || rest.length > 0);
  }
  return [...found]
    .map(([name, dir]) => ({ name, dir }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

function listing(t: FakeShell): string {
  const items = entries(t.cwd);
  if (t.shell.kind === 'pwsh') {
    // Columns of `Get-ChildItem`; a made-up but stable length for the files.
    const rows = items.map(({ name, dir }) => {
      const length = dir ? '' : String(((name.length * 977) % 4000) + 120);
      const shown = dir ? color(94, name) : name;
      return `${(dir ? 'd----' : '-a---').padEnd(15)}02/11/2026    09:41${length.padStart(15)} ${shown}`;
    });
    const head = (mode: string, time: string, length: string, name: string) =>
      color(32, `${mode.padEnd(21)}${time}${' '.repeat(9)}${length} ${name}`);
    return [
      '',
      `    Directory: ${t.cwd}`,
      '',
      head('Mode', 'LastWriteTime', 'Length', 'Name'),
      head('----', '-------------', '------', '----'),
      ...rows,
      '',
    ].join('\r\n');
  }
  // bash: folders in bold blue, like `ls --color`.
  return items.map(({ name, dir }) => (dir ? color(1, color(94, name)) : name)).join('  ');
}

const HELP = [
  `${color(1, 'Baku demo shell')}: nothing is run, a few commands are simulated.`,
  `  ${color(36, 'ls')}, ${color(36, 'dir')}         files of the folder`,
  `  ${color(36, 'dotnet --version')}  version of the .NET SDK`,
  `  ${color(36, 'colors')}            the 16 colours of the theme`,
  `  ${color(36, 'echo')} …, ${color(36, 'pwd')}       text, current folder`,
  `  ${color(36, 'clear')}, ${color(36, 'exit')}       clear the screen, end the shell`,
].join('\r\n');

/** The 16 ANSI colours (normal and bright), to check the palette of the theme. */
function colors(): string {
  const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
  const row = (base: number) =>
    names.map((n, i) => `${ESC}${base + i}m${n.padEnd(8)}${reset}`).join(' ');
  return `${row(30)}\r\n${row(90)}`;
}

/**
 * `arduino-cli debug` typed by the boards' fallback (E-M4b): what GDB over the core's OpenOCD
 * prints when it reaches the board.
 */
function arduinoDebug(line: string): string {
  const board = /'(\w+:\w+:\w+)'|"(\w+:\w+:\w+)"/.exec(line);
  const fqbn = board?.[1] ?? board?.[2] ?? '';
  return [
    `${color(33, 'Simulated:')} arduino-cli debug -b ${fqbn}`,
    'Open On-Chip Debugger 0.12.0+dev-01514-g21fa2de70 (2023-11-27-09:49)',
    'Info : CMSIS-DAP: SWD supported, FW Version = 2.1.0',
    'Info : [r7fa4m1ab.cpu] Cortex-M4 r0p1 processor detected',
    'Info : starting gdb server for r7fa4m1ab.cpu on 50000',
    'GNU gdb (Arm GNU Toolchain 12.2.Rel1) 12.2.90.20221214-git',
    'Reading symbols from WeatherStation.ino.elf...',
    `0x000041c2 in ${color(33, 'loop')} () at WeatherStation.ino:34`,
    `(gdb) ${color(90, '(simulated: GDB does not run in the demo)')}`,
  ].join('\r\n');
}

/** Runs a command line; `null`: the shell ends. */
function run(t: FakeShell, line: string): string | null {
  if (/arduino-cli\S*'?\s.*'?debug'?\s/.test(line)) return arduinoDebug(line);
  const [command = '', ...args] = line.trim().split(/\s+/);
  switch (command.toLowerCase()) {
    case '':
      return '';
    case 'help':
      return HELP;
    case 'ls':
    case 'dir':
    case 'get-childitem':
    case 'gci':
      return listing(t);
    case 'dotnet':
      if (args[0] === '--version') return '9.0.306';
      // Paths of a compiler's output, links to the editor (issue #73).
      if (args[0] === 'build')
        return [
          '  Determining projects to restore...',
          '  All projects are up-to-date for restore.',
          `src/Contoso.Shop.Api/Controllers/OrdersController.cs(42,17): ${color(33, 'warning CS8602')}: Dereference of a possibly null reference.`,
          '  Contoso.Shop.Domain -> src/Contoso.Shop.Domain/bin/Debug/net9.0/Contoso.Shop.Domain.dll',
          '  Contoso.Shop.Api -> src/Contoso.Shop.Api/bin/Debug/net9.0/Contoso.Shop.Api.dll',
          '',
          color(32, 'Build succeeded.'),
        ].join('\r\n');
      return `${color(33, 'Simulated:')} dotnet ${args.join(' ')} is not run in the demo.`;
    case 'colors':
      return colors();
    case 'echo':
    case 'write-output':
      return args.join(' ');
    case 'pwd':
    case 'get-location':
      return t.shell.kind === 'pwsh' ? `\r\nPath\r\n----\r\n${t.cwd}\r\n` : t.cwd;
    case 'clear':
    case 'cls':
      // Clears the screen and the scrollback, cursor at the top.
      return `${ESC}2J${ESC}3J${ESC}H`;
    case 'exit':
      return null;
    default:
      return t.shell.kind === 'pwsh'
        ? color(
            91,
            `${command}: The term '${command}' is not recognized as a name of a cmdlet, function, script file, or executable program.`,
          )
        : `bash: ${command}: command not found`;
  }
}

function input(id: string, t: FakeShell, data: string) {
  // Escape sequences (arrows, function keys): ignored by this simple line editor.
  // eslint-disable-next-line no-control-regex
  const text = data.replace(/\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Za-z]/g, '');
  let echo = '';
  for (const char of text) {
    if (char === '\r') {
      const result = run(t, t.line);
      t.line = '';
      if (result === null) {
        out(id, `${echo}\r\n`);
        terminals.delete(id);
        emit({ kind: 'exit', id, code: 0 });
        return;
      }
      const clears = result.startsWith(`${ESC}2J`);
      echo += clears ? result : `\r\n${result ? `${result}\r\n` : ''}`;
      echo += prompt(t);
    } else if (char === '\x7f' || char === '\b') {
      if (t.line) {
        t.line = t.line.slice(0, -1);
        echo += '\b \b';
      }
    } else if (char === '\x03') {
      t.line = '';
      echo += `^C\r\n${prompt(t)}`;
    } else if (char >= ' ') {
      t.line += char;
      echo += char;
    }
  }
  if (echo) out(id, echo);
}

export const demoTerminal = {
  listShells: async () => structuredClone([...DEMO_SHELLS]),
  spawn: async (tabId: string, shellId: string, cwd: string) => {
    const shell = DEMO_SHELLS.find((s) => s.id === shellId) ?? DEMO_SHELLS[0];
    const id = `demo-${nextId++}`;
    const t: FakeShell = { tabId, shell, cwd: cwd || '/demo', line: '' };
    terminals.set(id, t);
    const banner =
      shell.kind === 'pwsh'
        ? `PowerShell 7.5.4 ${color(90, '(demo: type help)')}\r\n\r\n`
        : `${color(90, 'Baku demo shell: type help')}\r\n`;
    out(id, banner + prompt(t));
    return id;
  },
  write: async (id: string, data: string) => {
    const t = terminals.get(id);
    if (t) input(id, t, data);
  },
  kill: async (id: string) => {
    if (terminals.delete(id)) emit({ kind: 'exit', id, code: null });
  },
  killTab: async (tabId: string) => {
    for (const [id, t] of terminals) if (t.tabId === tabId) await demoTerminal.kill(id);
  },
  listen(listener: (event: TerminalEvent) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
