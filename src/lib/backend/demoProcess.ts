/*
 * Demo engine: simulated tasks and builds (issues #21 to #23). npm scripts of the Angular app
 * (`ng build` with a warning, `ng serve` that keeps running, `vitest run`, `ng lint`), custom tasks
 * of the workspace, and `dotnet build` of Contoso.Shop with one error and two warnings located
 * in real demo files, so that the Error List opens them. Nothing is ever run.
 *
 * Output entries are built as the engine sends them (text without ANSI sequences, colour spans
 * in UTF-16 units, level and diagnostic fields): no parsing here, so the demo engine stays free
 * of the kit's code (scripts/check-bundle.mjs).
 */
import type {
  BuildAction,
  CustomTask,
  DevCertificate,
  OutputEntry,
  OutputSpan,
  PackageTasks,
  ProcessEvent,
  ProcessSpec,
} from '../types';
import { DEMO_FILES } from './demoData';

/** Palette indexes of the terminal colours (`--ansi-*`). */
const RED = 1;
const GREEN = 2;
const YELLOW = 3;
const BLUE = 4;
const MAGENTA = 5;
const CYAN = 6;
const GREY = 8;

type Part = string | { text: string; fg?: number; bold?: boolean; dim?: boolean };

/** A line from coloured parts, as the engine decodes it from ANSI sequences. */
function line(parts: Part[], extra: Omit<OutputEntry, 'text' | 'ansi'> = {}): OutputEntry {
  let text = '';
  const ansi: OutputSpan[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      text += part;
      continue;
    }
    const { text: value, ...style } = part;
    ansi.push({ start: text.length, end: text.length + value.length, ...style });
    text += value;
  }
  return { text, ...(ansi.length ? { ansi } : {}), ...extra };
}

const plain = (text: string, extra: Omit<OutputEntry, 'text' | 'ansi'> = {}) => line([text], extra);

/** A step of a simulated run: lines, then a pause (ms) before the next step. */
export type Step = { lines: OutputEntry[]; wait?: number };

export interface Simulation {
  steps: Step[];
  /** Exit code at the end; `null`: keeps running until stopped (`ng serve`). */
  exit: number | null;
}

/* ── npm scripts of shop-web ────────────────────────────────────────────── */

const npmHeader = (pkg: string, script: string, command: string): Step => ({
  lines: [plain(''), plain(`> ${pkg} ${script}`), plain(`> ${command}`), plain('')],
  wait: 300,
});

const bundleTable = (rows: [string, string, string][], total: string): OutputEntry[] => [
  line([
    { text: 'Initial chunk files', bold: true },
    ' | ',
    { text: 'Names', bold: true },
    '         |  ',
    { text: 'Raw size', bold: true },
  ]),
  ...rows.map(([file, name, size]) =>
    line([
      { text: file.padEnd(19), fg: GREEN },
      ' | ',
      { text: name.padEnd(13), dim: true },
      ' | ',
      { text: size.padStart(9), fg: CYAN },
    ]),
  ),
  plain(''),
  line([
    ' '.repeat(19),
    ' | ',
    { text: 'Initial total', bold: true },
    ' | ',
    { text: total.padStart(9), bold: true },
  ]),
  plain(''),
];

function ngBuild(): Simulation {
  return {
    steps: [
      npmHeader('shop-web@1.4.0', 'build', 'ng build'),
      { lines: [line([{ text: '❯', fg: CYAN }, ' Building...'])], wait: 1400 },
      {
        lines: [
          line([{ text: '✔', fg: GREEN }, ' Building...']),
          ...bundleTable(
            [
              ['main-6Q3KZQ2V.js', 'main', '248.31 kB'],
              ['polyfills-B6TNHZQ6.js', 'polyfills', '34.58 kB'],
              ['styles-5INURTSO.css', 'styles', '1.94 kB'],
            ],
            '284.83 kB',
          ),
          plain('Application bundle generation complete. [4.218 seconds]'),
          plain(''),
          line(
            [
              { text: '▲ ', fg: YELLOW },
              { text: '[WARNING]', fg: YELLOW, bold: true },
              ' ',
              {
                text: 'NG8113: The attribute "routerLinkActive" has no effect: RouterLinkActive is not imported by AppComponent',
                bold: true,
              },
              ' [plugin angular-compiler]',
            ],
            {
              level: 'WARN',
              code: 'NG8113',
              message:
                'The attribute "routerLinkActive" has no effect: RouterLinkActive is not imported by AppComponent',
            },
          ),
          plain(''),
          line(['    ', { text: 'src/app/app.component.html:8:29:', fg: CYAN }], {
            file: 'src/app/app.component.html',
            line: 8,
            column: 29,
          }),
          line([
            { text: '      8 │ ', dim: true },
            '    <a routerLink="/orders" ',
            { text: 'routerLinkActive', fg: GREEN },
            '="active">Orders</a>',
          ]),
          line([
            { text: '        ╵ ', dim: true },
            ' '.repeat(28),
            { text: '~~~~~~~~~~~~~~~~', fg: GREEN },
          ]),
          plain(''),
          line([
            'Output location: ',
            { text: '/demo/contoso-shop/src/shop-web/dist/shop-web', dim: true },
          ]),
          plain(''),
        ],
      },
    ],
    exit: 0,
  };
}

function ngServe(): Simulation {
  return {
    steps: [
      npmHeader('shop-web@1.4.0', 'start', 'ng serve'),
      { lines: [line([{ text: '❯', fg: CYAN }, ' Building...'])], wait: 1100 },
      {
        lines: [
          line([{ text: '✔', fg: GREEN }, ' Building...']),
          ...bundleTable(
            [
              ['polyfills.js', 'polyfills', '90.20 kB'],
              ['main.js', 'main', '23.10 kB'],
              ['styles.css', 'styles', '103 bytes'],
            ],
            '113.40 kB',
          ),
          plain('Application bundle generation complete. [1.912 seconds]'),
          plain(''),
          plain('Watch mode enabled. Watching for file changes...'),
          line([
            { text: 'NOTE:', fg: YELLOW, bold: true },
            ' Raw file sizes do not reflect development server per-request transformations.',
          ]),
          line([
            '  ',
            { text: '➜', fg: GREEN },
            '  ',
            { text: 'Local', bold: true },
            ':   ',
            { text: 'http://localhost:4200/', fg: CYAN },
          ]),
          line([
            '  ',
            { text: '➜', fg: GREEN, dim: true },
            '  ',
            { text: 'press ', dim: true },
            { text: 'h + enter', bold: true },
            { text: ' to show help', dim: true },
          ]),
        ],
        wait: 2600,
      },
      {
        lines: [
          plain(''),
          line([{ text: 'Component update sent to client(s).', fg: GREEN }]),
          line([
            { text: '[12:04:31]', fg: GREY },
            ' ',
            { text: 'GET', fg: MAGENTA },
            ' /api/orders?page=1 ',
            { text: '→ proxy', dim: true },
            ' http://localhost:5080 ',
            { text: '200', fg: GREEN },
          ]),
        ],
      },
    ],
    exit: null,
  };
}

function vitestRun(): Simulation {
  return {
    steps: [
      npmHeader('shop-web@1.4.0', 'test', 'vitest run'),
      {
        lines: [
          line([
            { text: ' RUN ', fg: CYAN, bold: true },
            ' ',
            { text: 'v3.2.4', fg: CYAN },
            ' ',
            { text: '/demo/contoso-shop/src/shop-web', fg: GREY },
          ]),
          plain(''),
        ],
        wait: 1400,
      },
      {
        lines: [
          line([
            { text: ' ✓', fg: GREEN },
            ' src/app/orders/orders.service.spec.ts ',
            { text: '(4 tests | 1 skipped)', fg: GREY },
            ' 41ms',
          ]),
          plain(''),
          line([
            { text: ' Test Files ', dim: true },
            ' ',
            { text: '1 passed', fg: GREEN, bold: true },
            { text: ' (1)', fg: GREY },
          ]),
          line([
            { text: '      Tests ', dim: true },
            ' ',
            { text: '3 passed', fg: GREEN, bold: true },
            ' | ',
            { text: '1 skipped', fg: YELLOW },
            { text: ' (4)', fg: GREY },
          ]),
          line([{ text: '   Duration ', dim: true }, ' 1.86s']),
        ],
      },
    ],
    exit: 0,
  };
}

function ngLint(): Simulation {
  return {
    steps: [
      npmHeader('shop-web@1.4.0', 'lint', 'ng lint'),
      { lines: [plain('Linting "shop-web"...')], wait: 700 },
      { lines: [line([{ text: 'All files pass linting.', fg: GREEN }]), plain('')] },
    ],
    exit: 0,
  };
}

/* ── Custom tasks ──────────────────────────────────────────────────────── */

function compose(): Simulation {
  return {
    steps: [
      { lines: [line([{ text: '[+] Running 2/2', fg: BLUE, bold: true }])], wait: 500 },
      {
        lines: [
          line([
            ' ',
            { text: '✔', fg: GREEN },
            ' Network contoso-shop_default  ',
            { text: 'Created', fg: GREEN },
          ]),
          line([
            ' ',
            { text: '✔', fg: GREEN },
            ' Container contoso-shop-db-1   ',
            { text: 'Started', fg: GREEN },
          ]),
          line([
            { text: 'db-1  | ', fg: CYAN },
            '2026-11-02 09:14:03.21 Server      Microsoft SQL Server 2022 (RTM-CU21)',
          ]),
          line(
            [
              { text: 'db-1  | ', fg: CYAN },
              '2026-11-02 09:14:07.88 spid42s     SQL Server is now ready for client connections.',
            ],
            { level: 'INFO' },
          ),
        ],
      },
    ],
    exit: null,
  };
}

function efUpdate(): Simulation {
  return {
    steps: [
      { lines: [plain('Build started...')], wait: 900 },
      {
        lines: [
          plain('Build succeeded.'),
          line([{ text: 'info:', fg: GREEN }, ' Microsoft.EntityFrameworkCore.Migrations[20402]'], {
            level: 'INFO',
          }),
          plain("      Applying migration '20261012_Initial'."),
          plain('Done.'),
        ],
      },
    ],
    exit: 0,
  };
}

function generic(spec: ProcessSpec): Simulation {
  return {
    steps: [
      {
        lines: [line([{ text: `$ ${[spec.program, ...spec.args].join(' ')}`, dim: true }])],
        wait: 400,
      },
      { lines: [plain('(demo) The command is simulated: nothing was run.')] },
    ],
    exit: 0,
  };
}

/* ── dotnet build of Contoso.Shop ──────────────────────────────────────── */

const SHOP = '/demo/contoso-shop';
const API = `${SHOP}/src/Contoso.Shop.Api/Contoso.Shop.Api.csproj`;
const DOMAIN = `${SHOP}/src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj`;
const INFRASTRUCTURE = `${SHOP}/src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj`;
const TESTS = `${SHOP}/tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj`;
const APP_HOST = `${SHOP}/src/Contoso.Shop.AppHost/Contoso.Shop.AppHost.csproj`;

interface DemoDiagnostic {
  project: string;
  file: string;
  line: number;
  column: number;
  level: 'ERROR' | 'WARN';
  code: string;
  message: string;
}

const DIAGNOSTICS: DemoDiagnostic[] = [
  {
    project: DOMAIN,
    file: `${SHOP}/src/Contoso.Shop.Domain/Orders/Order.cs`,
    line: 12,
    column: 19,
    level: 'WARN',
    code: 'CS8618',
    message:
      "Non-nullable property 'CustomerId' must contain a non-null value when exiting constructor. Consider adding the 'required' modifier or declaring the property as nullable.",
  },
  {
    project: DOMAIN,
    file: `${SHOP}/src/Contoso.Shop.Domain/Products/Product.cs`,
    line: 9,
    column: 19,
    level: 'WARN',
    code: 'CS8618',
    message:
      "Non-nullable property 'Name' must contain a non-null value when exiting constructor. Consider adding the 'required' modifier or declaring the property as nullable.",
  },
  {
    project: INFRASTRUCTURE,
    file: `${SHOP}/src/Contoso.Shop.Infrastructure/ShopDbContext.cs`,
    line: 42,
    column: 15,
    level: 'WARN',
    code: 'CA2007',
    message: 'Consider calling ConfigureAwait on the awaited task',
  },
  {
    project: API,
    file: `${SHOP}/src/Contoso.Shop.Api/Controllers/OrdersController.cs`,
    line: 48,
    column: 9,
    level: 'WARN',
    code: 'CA1848',
    message:
      "For improved performance, use the LoggerMessage delegates instead of calling 'LoggerExtensions.LogInformation(ILogger, string?, params object?[])'",
  },
  {
    project: API,
    file: `${SHOP}/src/Contoso.Shop.Api/Controllers/OrdersController.cs`,
    line: 31,
    column: 33,
    level: 'WARN',
    code: 'CS1998',
    message:
      "This async method lacks 'await' operators and will run synchronously. Consider using the 'await' operator to await non-blocking API calls, or 'await Task.Run(...)' to do CPU-bound work on a background thread.",
  },
  {
    project: API,
    file: `${SHOP}/src/Contoso.Shop.Api/Program.cs`,
    line: 13,
    column: 46,
    level: 'ERROR',
    code: 'CS0246',
    message:
      "The type or namespace name 'OrderRepository' could not be found (are you missing a using directive or an assembly reference?)",
  },
];

/** Projects built for a target (the target and what it references), in build order. */
const BUILD_ORDER: Record<string, string[]> = {
  [DOMAIN]: [DOMAIN],
  [INFRASTRUCTURE]: [DOMAIN, INFRASTRUCTURE],
  [API]: [DOMAIN, INFRASTRUCTURE, API],
  // As its project file: the tests reference the domain only.
  [TESTS]: [DOMAIN, TESTS],
  // The Aspire AppHost (demoAspire.ts): its build stands alone in the demo, so that the
  // application can be started while the API keeps its error for the Error List.
  [APP_HOST]: [APP_HOST],
};

const projectName = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.\w+proj$/, '');

function diagnosticLine(d: DemoDiagnostic): OutputEntry {
  const tone = d.level === 'ERROR' ? RED : YELLOW;
  const kind = d.level === 'ERROR' ? 'error' : 'warning';
  return line(
    [
      `${d.file}(${d.line},${d.column}): `,
      { text: `${kind} ${d.code}`, fg: tone },
      `: ${d.message} [${d.project}]`,
    ],
    {
      level: d.level,
      file: d.file,
      line: d.line,
      column: d.column,
      code: d.code,
      message: d.message,
      project: d.project,
      stderr: false,
    },
  );
}

/** Output of `dotnet build` / `clean` of a demo solution or project. */
function dotnet(target: string, action: BuildAction, configuration = 'Debug|Any CPU'): Simulation {
  const config = configuration.split('|')[0] || 'Debug';
  const root = target.split('/').slice(0, 3).join('/');
  const all = DEMO_FILES[root] ?? [];
  // Projects of a demo workspace (from its files), or the Contoso.Shop build order.
  const projects =
    BUILD_ORDER[target] ??
    (target.endsWith('.sln') || target.endsWith('.slnx')
      ? root === SHOP
        ? [DOMAIN, INFRASTRUCTURE, API, TESTS]
        : all
            .filter((f) => /\.\w+proj$/.test(f.path) && !f.path.endsWith('.esproj'))
            .map((f) => `${root}/${f.path}`)
      : [target]);
  const built = new Set(projects);
  const restore: Step = {
    lines: [
      plain('  Determining projects to restore...'),
      plain('  All projects are up-to-date for restore.'),
    ],
    wait: 700,
  };
  if (action === 'clean')
    return {
      steps: [
        restore,
        {
          lines: [
            ...projects.map((p) =>
              plain(`  ${projectName(p)} -> cleaned ${p.replace(/[^/]+$/, `bin/${config}/`)}`),
            ),
            plain(''),
            line([{ text: 'Build succeeded.', fg: GREEN }]),
            plain('    0 Warning(s)'),
            plain('    0 Error(s)'),
            plain(''),
            plain('Time Elapsed 00:00:01.08'),
          ],
        },
      ],
      exit: 0,
    };

  const diagnostics = DIAGNOSTICS.filter((d) => built.has(d.project));
  const failed = new Set(diagnostics.filter((d) => d.level === 'ERROR').map((d) => d.project));
  const steps: Step[] = [restore];
  for (const project of projects) {
    const own = diagnostics.filter((d) => d.project === project);
    const blocked = [...failed].some((f) => f !== project && BUILD_ORDER[project]?.includes(f));
    const lines = own.map(diagnosticLine);
    if (!failed.has(project) && !blocked)
      lines.push(
        line([
          `  ${projectName(project)} -> `,
          {
            text: project.replace(/[^/]+$/, `bin/${config}/net9.0/${projectName(project)}.dll`),
            dim: true,
          },
        ]),
      );
    if (lines.length) steps.push({ lines, wait: 600 });
  }
  const errors = diagnostics.filter((d) => d.level === 'ERROR').length;
  const warnings = diagnostics.length - errors;
  steps.push({
    lines: [
      plain(''),
      errors
        ? line([{ text: 'Build FAILED.', fg: RED }], { level: 'ERROR' })
        : line([{ text: 'Build succeeded.', fg: GREEN }]),
      plain(''),
      // The summary repeats the diagnostics, as MSBuild does (the Error List keeps one of each).
      ...diagnostics.map(diagnosticLine),
      line([`    ${warnings} Warning(s)`], warnings ? { level: 'WARN' } : {}),
      line([`    ${errors} Error(s)`], errors ? { level: 'ERROR' } : {}),
      plain(''),
      plain(`Time Elapsed 00:00:0${action === 'rebuild' ? 6 : 4}.21`),
    ],
  });
  return { steps, exit: errors ? 1 : 0 };
}

/* ── Engine ─────────────────────────────────────────────────────────────── */

interface Running {
  tabId: string;
  spec: ProcessSpec;
  timer: ReturnType<typeof setTimeout> | null;
  started: number;
  /** Simulation to replay on restart. */
  simulate: () => Simulation;
}

const running = new Map<string, Running>();
const listeners = new Set<(event: ProcessEvent) => void>();
let nextId = 1;

function emit(event: ProcessEvent) {
  for (const listener of listeners) listener(event);
}

/**
 * Output of a program that is not a demo process (the program of a simulated debug session,
 * demoDebug.ts): its events go to the same listeners.
 */
export const emitDemoProcessEvent = emit;
/** An output line from coloured parts (palette indexes), for the other simulations. */
export const demoLine = line;

function finish(id: string, code: number | null, killed: boolean) {
  const process = running.get(id);
  if (!process) return;
  if (process.timer) clearTimeout(process.timer);
  running.delete(id);
  emit({ id, exit: { code, killed, durationMs: Date.now() - process.started } });
}

function launch(tabId: string, spec: ProcessSpec, simulate: () => Simulation): string {
  const id = `demo-p${nextId++}`;
  const simulation = simulate();
  const process: Running = { tabId, spec, timer: null, started: Date.now(), simulate };
  running.set(id, process);
  let index = 0;
  const next = () => {
    const step = simulation.steps[index++];
    if (!step) {
      process.timer = null;
      if (simulation.exit !== null) finish(id, simulation.exit, false);
      return;
    }
    if (step.lines.length) emit({ id, entries: structuredClone(step.lines) });
    process.timer = setTimeout(next, step.wait ?? 120);
  };
  process.timer = setTimeout(next, 150);
  return id;
}

/** Simulations of the other demo engines (test runs, demoTests.ts), tried first. */
const otherSimulations: ((spec: ProcessSpec) => (() => Simulation) | null)[] = [];
export function addDemoSimulation(find: (spec: ProcessSpec) => (() => Simulation) | null) {
  otherSimulations.push(find);
}
export type { Simulation as DemoSimulation, Step as DemoStep };

/** `dotnet <program>.dll` started by "Run without debugging": the host's start-up lines. */
function dotnetRun(spec: ProcessSpec): Simulation {
  const urls = (spec.env?.ASPNETCORE_URLS ?? '').split(';').filter(Boolean);
  const info = (category: string, message: string) => [
    line([{ text: 'info', fg: GREEN }, `: ${category}`], { level: 'INFO' }),
    plain(`      ${message}`, { level: 'INFO' }),
  ];
  return {
    steps: [
      {
        lines: [
          ...urls.flatMap((url) =>
            info('Microsoft.Hosting.Lifetime[14]', `Now listening on: ${url}`),
          ),
          ...info(
            'Microsoft.Hosting.Lifetime[0]',
            'Application started. Press Ctrl+C to shut down.',
          ),
          ...info(
            'Microsoft.Hosting.Lifetime[0]',
            `Hosting environment: ${spec.env?.ASPNETCORE_ENVIRONMENT ?? 'Production'}`,
          ),
          ...info('Microsoft.Hosting.Lifetime[0]', `Content root path: ${spec.cwd}`),
        ],
        wait: 4000,
      },
    ],
    exit: null,
  };
}

/**
 * `dotnet <program>.dll` given arguments (an argument set): a console program that prints what
 * it received and ends; `migrate` fails (exit code 1), to show it in the series' summary.
 */
function dotnetConsole(spec: ProcessSpec): Simulation {
  const [dll, ...args] = spec.args;
  const name = dll
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.dll$/i, '');
  const fails = args[0] === 'migrate';
  return {
    steps: [
      {
        lines: [
          plain(`${name} ${args.join(' ')}`, { level: 'INFO' }),
          ...args.map((arg, i) => plain(`  args[${i}] = ${arg}`)),
        ],
        wait: 500,
      },
      {
        lines: args.includes('--help')
          ? [plain(`Usage: ${name} [import --file <path> [--dry-run]] [migrate --to <version>]`)]
          : fails
            ? [
                line([{ text: 'fail', fg: RED }, `: no migration to ${args[2] ?? '?'}`], {
                  level: 'ERROR',
                }),
              ]
            : [plain('Done.', { level: 'INFO' })],
        wait: 400,
      },
    ],
    exit: fails ? 1 : 0,
  };
}

/**
 * State of the simulated HTTPS development certificate, created by `devCerts`: missing on a Mac
 * only, so that the question does not stop every other demonstration of a start.
 */
let certificate: DevCertificate =
  typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent) ? 'missing' : 'trusted';

/** `dotnet dev-certs https --trust` (store/devCertificate.ts). */
function devCerts(): Simulation {
  certificate = 'trusted';
  return {
    steps: [
      {
        lines: [
          plain('Trusting the HTTPS development certificate was requested.', { level: 'INFO' }),
        ],
        wait: 900,
      },
      {
        lines: [
          plain('Successfully created and trusted a new HTTPS certificate.', { level: 'INFO' }),
        ],
        wait: 200,
      },
    ],
    exit: 0,
  };
}

/** Simulation of a command: npm scripts, known custom tasks, anything else echoed. */
function simulationOf(spec: ProcessSpec): () => Simulation {
  for (const find of otherSimulations) {
    const found = find(spec);
    if (found) return found;
  }
  const [first, script] = spec.args;
  if (['npm', 'pnpm', 'yarn'].includes(spec.program) && first === 'run') {
    const known: Record<string, () => Simulation> = {
      build: ngBuild,
      start: ngServe,
      test: vitestRun,
      lint: ngLint,
    };
    return known[script] ?? (() => generic(spec));
  }
  if (spec.program === 'docker') return compose;
  if (first === 'dev-certs') return devCerts;
  if (spec.program === 'dotnet' && first === 'ef') return efUpdate;
  // A program run without debugging (issue #73): an ASP.NET Core host that keeps running.
  if (/(^|[\\/])dotnet(\.exe)?$/.test(spec.program) && first?.endsWith('.dll'))
    return () => (spec.args.length > 1 ? dotnetConsole(spec) : dotnetRun(spec));
  return () => generic(spec);
}

/** Custom tasks of the demo workspaces (`.baku/tasks.json`), kept in memory. */
const customTasks = new Map<string, CustomTask[]>([
  [
    SHOP,
    [
      {
        id: 'db',
        name: 'Database (Docker)',
        command: 'docker',
        args: ['compose', 'up', 'db'],
        cwd: '',
        env: { COMPOSE_PROFILES: 'dev' },
      },
      // The API with structured console logs (issue #57, simulated in demoLogs.ts).
      {
        id: 'api-json',
        name: 'API (JSON console logs)',
        command: 'dotnet',
        args: ['run', '--project', 'src/Contoso.Shop.Api'],
        cwd: '',
        env: {
          Logging__Console__FormatterName: 'json',
          Logging__Console__FormatterOptions__IncludeScopes: 'true',
          Logging__Console__FormatterOptions__TimestampFormat: 'yyyy-MM-dd HH:mm:ss.fff',
        },
      },
      {
        id: 'api-serilog',
        name: 'API (Serilog console)',
        command: 'dotnet',
        args: ['run', '--project', 'src/Contoso.Shop.Api', '--', '--serilog'],
        cwd: '',
        env: {},
      },
      {
        id: 'migrations',
        name: 'Apply EF migrations',
        command: 'dotnet',
        args: ['ef', 'database', 'update'],
        cwd: 'src/Contoso.Shop.Infrastructure',
        env: {},
        profile: 'dotnet-build',
      },
    ],
  ],
]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const demoProcess = {
  async devCertificate(): Promise<DevCertificate> {
    await sleep(80);
    return certificate;
  },
  async start(tabId: string, spec: ProcessSpec): Promise<string> {
    await sleep(60);
    // No folder: the user's home (an install, the development certificate).
    if (spec.cwd && !spec.cwd.startsWith('/demo/')) throw { code: 'not-found', subject: spec.cwd };
    return launch(tabId, spec, simulationOf(spec));
  },
  async stop(id: string) {
    finish(id, null, true);
  },
  async restart(id: string): Promise<string> {
    const process = running.get(id);
    if (!process) throw { code: 'not-found', subject: id };
    finish(id, null, true);
    await sleep(200);
    return launch(process.tabId, process.spec, process.simulate);
  },
  async stopTab(tabId: string) {
    for (const [id, process] of running) if (process.tabId === tabId) finish(id, null, true);
  },
  listen(listener: (event: ProcessEvent) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Scripts of the `package.json` files of a demo workspace (contents in demoFiles.ts). */
  async discover(root: string): Promise<PackageTasks[]> {
    const { DEMO_CONTENTS } = await import('./demoFiles');
    const found: PackageTasks[] = [];
    for (const { path, ignored } of DEMO_FILES[root] ?? []) {
      if (ignored || !(path === 'package.json' || path.endsWith('/package.json'))) continue;
      const text = DEMO_CONTENTS[root]?.[path];
      if (!text) continue;
      const json = JSON.parse(text) as { name?: string; scripts?: Record<string, string> };
      const scripts = Object.entries(json.scripts ?? {}).map(([name, command]) => ({
        name,
        command,
      }));
      if (!scripts.length) continue;
      const dir = path.split('/').slice(0, -1).join('/');
      found.push({ path, dir, name: json.name, manager: 'npm', scripts });
    }
    return found;
  },
  async readCustom(root: string): Promise<CustomTask[]> {
    return structuredClone(customTasks.get(root) ?? []);
  },
  async writeCustom(root: string, tasks: CustomTask[]) {
    customTasks.set(root, structuredClone(tasks));
  },
  /** Plays a simulation of another demo module (the compile check, demoNetfx.ts). */
  simulate(tabId: string, spec: ProcessSpec, simulation: () => Simulation) {
    return launch(tabId, spec, simulation);
  },
  async build(tabId: string, target: string, action: BuildAction, configuration?: string) {
    await sleep(80);
    const spec: ProcessSpec = {
      program: 'dotnet',
      args: [action === 'clean' ? 'clean' : 'build', target],
      cwd: target.split('/').slice(0, -1).join('/'),
      profile: 'dotnet-build',
    };
    return launch(tabId, spec, () => dotnet(target, action, configuration));
  },
};

/**
 * A simulated run with given lines (the NuGet restore of demoNuget.ts, issue #35): each step's
 * lines, then its pause; ends with `exit`.
 */
export function demoSimulatedRun(
  tabId: string,
  spec: ProcessSpec,
  steps: { lines: OutputEntry[]; wait?: number }[],
  exit: number,
): string {
  return launch(tabId, spec, () => ({ steps, exit }));
}
