/*
 * Demo engine: a simulated debug session (issue #42), so that the debugger can be seen and
 * captured without netcoredbg. The program of any project "runs": an ASP.NET Core host that
 * prints its start-up logs. For Contoso.Shop.Api, a request then reaches
 * `OrdersController.Create`: the session stops at the first breakpoint of that method (as the
 * real adapter would), and steps through it statement by statement, with a call stack (the
 * controller, then ASP.NET Core frames without source), threads, and variables whose values
 * follow the steps (`order` created, its lines added, its total).
 *
 * Nothing is ever run. Breakpoints are "verified" on the lines that hold code, moved down from
 * a blank line as the adapter does.
 */
import type {
  LaunchFile,
  DapBreakpoint,
  DapStackFrame,
  DapVariable,
  DebugConfig,
  DebugEvent,
  LaunchProfile,
  ProcessInfo,
  SourceBreakpointSpec,
} from '../types';
import { demoContent, demoFs, isFile, setContent } from './demoFs';
import { demoFilesChanged } from './demoWatch';
import { demoJsDebug } from './demoJsDebug';
import { demoProbe } from './demoProbe';
import { demoLine, emitDemoProcessEvent } from './demoProcess';

const SHOP = '/demo/contoso-shop';
const LAUNCH_FILE = '.baku/launch.json';
const CONTROLLER = 'src/Contoso.Shop.Api/Controllers/OrdersController.cs';
const MAIN_THREAD = 4211;
const WORKER = 4237;

const GREEN = 2;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A statement of `OrdersController.Create` and what executing it does. */
interface Step {
  line: number;
  kind: 'create' | 'foreach' | 'addLine' | 'add' | 'log' | 'return';
}

interface DemoSession {
  id: string;
  tabId: string;
  config: DebugConfig;
  /** Verified breakpoint lines by absolute path. */
  breakpoints: Map<string, number[]>;
  /** Logpoints of the controller: message by line. */
  logpoints: Map<number, string>;
  steps: Step[];
  /** Requests that reached `Create` (the front-end sends a few). */
  requests: number;
  /** Statement where the program is paused (`-1`: outside `Create`). */
  position: number;
  status: 'running' | 'stopped';
  timers: ReturnType<typeof setTimeout>[];
  started: number;
}

const sessions = new Map<string, DemoSession>();
const listeners = new Set<(event: DebugEvent) => void>();
/** netcoredbg is "downloaded" once per page. */
let installed = false;

function emit(event: DebugEvent) {
  for (const listener of listeners) listener(event);
}

const lines = (text: string) => text.split('\n');
const isCode = (text: string) => {
  const trimmed = text.trim();
  return !!trimmed && !/^(\{|\}|\/\/.*|\[.*\])$/.test(trimmed);
};

/** Statements of `Create`, in execution order (two lines in the request: the loop twice). */
function createSteps(text: string): Step[] {
  const all = lines(text);
  const start = all.findIndex((l) => l.includes('Task<ActionResult<Order>> Create('));
  if (start < 0) return [];
  const find = (needle: string) => all.findIndex((l, i) => i > start && l.includes(needle)) + 1;
  const create = find('Order.Create(');
  const loop = find('foreach (var line');
  const add = find('order.AddLine(');
  const save = find('orders.AddAsync(');
  const log = find('logger.LogInformation(');
  const back = find('return CreatedAtAction(');
  if (!create || !loop || !add || !save || !log || !back) return [];
  return [
    { line: create, kind: 'create' },
    { line: loop, kind: 'foreach' },
    { line: add, kind: 'addLine' },
    { line: loop, kind: 'foreach' },
    { line: add, kind: 'addLine' },
    { line: loop, kind: 'foreach' },
    { line: save, kind: 'add' },
    { line: log, kind: 'log' },
    { line: back, kind: 'return' },
  ];
}

/* ── Values ─────────────────────────────────────────────────────────────── */

interface Value {
  name: string;
  value: string;
  type: string;
  children?: Value[];
}

const object = (name: string, type: string, children: Value[]): Value => ({
  name,
  value: `{${type}}`,
  type,
  children,
});
const leaf = (name: string, value: string, type: string): Value => ({ name, value, type });

const CUSTOMER = '{3f2b8c1e-5d4a-4c8e-9a1b-7e6f2d3c4b5a}';
const ORDER_ID = '{7c1e9d42-0b6f-4a3e-8d21-5f9a6c3e2b10}';
const REQUEST_LINES = [
  { product: '{a41f6b2c-93d8-4e17-b5c0-2d8e7f1a9c34}', quantity: 2, price: '24.99' },
  { product: '{e2c7d915-6a4b-4f08-8c3e-1b9d0a7f5e62}', quantity: 1, price: '79.99' },
];

const requestLine = (name: string, index: number, type: string) =>
  object(name, type, [
    leaf('ProductId', REQUEST_LINES[index].product, 'System.Guid'),
    leaf('Quantity', String(REQUEST_LINES[index].quantity), 'int'),
    leaf('UnitPrice', REQUEST_LINES[index].price, 'decimal'),
  ]);

/** Locals of `Create` before the statement `position` runs. */
function locals(steps: Step[], position: number): Value[] {
  const done = steps.slice(0, position).map((s) => s.kind);
  const created = done.includes('create');
  const added = done.filter((k) => k === 'addLine').length;
  const iterations = done.filter((k) => k === 'foreach').length;
  const total = ['0', '49.98', '129.97'][added];
  const lineType = 'Contoso.Shop.Api.Controllers.CreateOrderLine';
  const values: Value[] = [
    object('this', 'Contoso.Shop.Api.Controllers.OrdersController', [
      object('orders', 'Contoso.Shop.Infrastructure.OrderRepository', [
        object('db', 'Contoso.Shop.Infrastructure.ShopDbContext', []),
      ]),
      object(
        'logger',
        'Microsoft.Extensions.Logging.Logger<Contoso.Shop.Api.Controllers.OrdersController>',
        [],
      ),
      object('HttpContext', 'Microsoft.AspNetCore.Http.DefaultHttpContext', []),
    ]),
    object('request', 'Contoso.Shop.Api.Controllers.CreateOrderRequest', [
      leaf('CustomerId', CUSTOMER, 'System.Guid'),
      object('Lines', `System.Collections.Generic.List<${lineType}>`, [
        leaf('Count', '2', 'int'),
        requestLine('[0]', 0, lineType),
        requestLine('[1]', 1, lineType),
      ]),
    ]),
    object('cancellationToken', 'System.Threading.CancellationToken', [
      leaf('IsCancellationRequested', 'false', 'bool'),
      leaf('CanBeCanceled', 'true', 'bool'),
    ]),
    created
      ? object('order', 'Contoso.Shop.Domain.Orders.Order', [
          leaf('Id', ORDER_ID, 'System.Guid'),
          leaf('CustomerId', CUSTOMER, 'System.Guid'),
          leaf('Status', 'Draft', 'Contoso.Shop.Domain.Orders.OrderStatus'),
          object('Lines', 'System.Collections.Generic.List<Contoso.Shop.Domain.Orders.OrderLine>', [
            leaf('Count', String(added), 'int'),
            ...REQUEST_LINES.slice(0, added).map((_, i) =>
              requestLine(`[${i}]`, i, 'Contoso.Shop.Domain.Orders.OrderLine'),
            ),
          ]),
          leaf('Total', total, 'decimal'),
          leaf('CreatedAt', '{11/02/2026 21:48:12 +00:00}', 'System.DateTimeOffset'),
        ])
      : leaf('order', 'null', 'Contoso.Shop.Domain.Orders.Order'),
  ];
  if (iterations > 0 && iterations <= 2) values.push(requestLine('line', iterations - 1, lineType));
  return values;
}

/** Values by reference: 1 is the Locals scope, the others numbered depth first. */
function references(values: Value[]): Map<number, Value[]> {
  const refs = new Map<number, Value[]>([[1, values]]);
  let next = 2;
  const visit = (list: Value[]) => {
    for (const value of list)
      if (value.children) {
        refs.set(next++, value.children);
        visit(value.children);
      }
  };
  visit(values);
  return refs;
}

function toDap(values: Value[], refs: Map<number, Value[]>, prefix = ''): DapVariable[] {
  return values.map((value) => {
    const ref = value.children ? [...refs].find(([, list]) => list === value.children)![0] : 0;
    const evaluateName = value.name.startsWith('[')
      ? `${prefix}${value.name}`
      : prefix
        ? `${prefix}.${value.name}`
        : value.name;
    return {
      name: value.name,
      value: value.value,
      type: value.type,
      variablesReference: ref,
      evaluateName,
    };
  });
}

/** Value of an expression made of names, members and indexes (`request.Lines[0].Quantity`). */
function lookup(values: Value[], expression: string): Value | null {
  const parts = expression
    .trim()
    .replace(/^this\./, '')
    .replace(/\[(\d+)\]/g, '.[$1]')
    .split('.')
    .filter(Boolean);
  let list: Value[] | undefined = values;
  let found: Value | null = null;
  for (const [index, part] of parts.entries()) {
    let next: Value | null = list?.find((v) => v.name === part) ?? null;
    // Members of `this` are in scope without it.
    if (!next && index === 0)
      next = values.find((v) => v.name === 'this')?.children?.find((v) => v.name === part) ?? null;
    if (!next) return null;
    found = next;
    list = next.children;
  }
  return found;
}

/* ── Frames ─────────────────────────────────────────────────────────────── */

const EXTERNAL = [
  'Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.TaskOfActionResultExecutor.Execute(Microsoft.AspNetCore.Mvc.Infrastructure.ActionContext actionContext, Microsoft.AspNetCore.Mvc.Infrastructure.IActionResultTypeMapper mapper, Microsoft.Extensions.Internal.ObjectMethodExecutor executor, object controller, object[] arguments)',
  'Microsoft.AspNetCore.Mvc.Infrastructure.ControllerActionInvoker.InvokeActionMethodAsync()',
  'Microsoft.AspNetCore.Mvc.Infrastructure.ControllerActionInvoker.Next(ref Microsoft.AspNetCore.Mvc.Infrastructure.ControllerActionInvoker.State next, ref Microsoft.AspNetCore.Mvc.Infrastructure.ControllerActionInvoker.Scope scope, ref object state, ref bool isCompleted)',
  'Microsoft.AspNetCore.Routing.EndpointMiddleware.Invoke(Microsoft.AspNetCore.Http.HttpContext httpContext)',
  'Microsoft.AspNetCore.Server.Kestrel.Core.Internal.Http.HttpProtocol.ProcessRequests<Microsoft.AspNetCore.Hosting.HostingApplication.Context>(Microsoft.AspNetCore.Hosting.Server.IHttpApplication<Microsoft.AspNetCore.Hosting.HostingApplication.Context> application)',
];

/** Modules of the external frames (netcoredbg's `module` events): decompiled by the demo explorer. */
const MODULES: [prefix: string, id: string, path: string][] = [
  [
    'Microsoft.AspNetCore.Mvc',
    'mvc',
    '/usr/share/dotnet/shared/Microsoft.AspNetCore.App/8.0.11/Microsoft.AspNetCore.Mvc.Core.dll',
  ],
  [
    'Microsoft.AspNetCore.Routing',
    'routing',
    '/usr/share/dotnet/shared/Microsoft.AspNetCore.App/8.0.11/Microsoft.AspNetCore.Routing.dll',
  ],
  [
    'Microsoft.AspNetCore.Server.Kestrel',
    'kestrel',
    '/usr/share/dotnet/shared/Microsoft.AspNetCore.App/8.0.11/Microsoft.AspNetCore.Server.Kestrel.Core.dll',
  ],
  [
    'System.',
    'corelib',
    '/usr/share/dotnet/shared/Microsoft.NETCore.App/8.0.11/System.Private.CoreLib.dll',
  ],
];

function frames(session: DemoSession): DapStackFrame[] {
  const external = (name: string, i: number): DapStackFrame => ({
    id: i + 1,
    name,
    moduleId: MODULES.find(([prefix]) => name.startsWith(prefix))?.[1],
    line: 0,
    column: 0,
    presentationHint: 'subtle',
  });
  if (session.position < 0)
    return [
      'System.Threading.Monitor.Wait(object obj, int millisecondsTimeout)',
      'System.Threading.SemaphoreSlim.WaitCore(int millisecondsTimeout, System.Threading.CancellationToken cancellationToken)',
      'System.Threading.PortableThreadPool.WorkerThread.WorkerThreadStart()',
    ].map(external);
  const line = session.steps[session.position].line;
  return [
    {
      id: 0,
      name: 'Contoso.Shop.Api.Controllers.OrdersController.Create(Contoso.Shop.Api.Controllers.CreateOrderRequest request, System.Threading.CancellationToken cancellationToken)',
      source: { name: 'OrdersController.cs', path: `${SHOP}/${CONTROLLER}` },
      line,
      column: 9,
    },
    ...EXTERNAL.map(external),
  ];
}

/* ── Running ────────────────────────────────────────────────────────────── */

const later = (session: DemoSession, ms: number, run: () => void) => {
  session.timers.push(setTimeout(run, ms));
};

function output(session: DemoSession, entries: ReturnType<typeof demoLine>[]) {
  emitDemoProcessEvent({ id: session.id, entries });
}

const info = (category: string, message: string) => [
  demoLine([{ text: 'info', fg: GREEN }, `: ${category}`], { level: 'INFO' }),
  demoLine([`      ${message}`]),
];

function stopAt(session: DemoSession, position: number, reason: string) {
  session.position = position;
  session.status = 'stopped';
  emit({
    kind: 'stopped',
    sessionId: session.id,
    tabId: session.tabId,
    reason,
    threadId: WORKER,
    allThreadsStopped: true,
  });
}

/** A statement runs: its logpoint, if any, writes its message (`{expression}` replaced). */
function pass(session: DemoSession, index: number) {
  const message = session.logpoints.get(session.steps[index].line);
  if (!message) return;
  const values = locals(session.steps, index);
  const text = message.replace(/\{([^{}]+)\}/g, (_, expression: string) => {
    const found = lookup(values, expression);
    return found ? found.value.replace(/^\{(.*)\}$/, '$1') : `<${expression}?>`;
  });
  emit({
    kind: 'output',
    sessionId: session.id,
    tabId: session.tabId,
    category: 'logpoint',
    output: `${text}\n`,
  });
}

/** Runs from the statement `from` to the next breakpoint, or to the end of the request. */
function runFrom(session: DemoSession, from: number) {
  const bps = session.breakpoints.get(`${SHOP}/${CONTROLLER}`) ?? [];
  for (let i = from; i < session.steps.length; i++) {
    if (bps.includes(session.steps[i].line)) {
      stopAt(session, i, 'breakpoint');
      return;
    }
    pass(session, i);
  }
  session.position = -1;
  session.status = 'running';
  if (!session.steps.length) return;
  output(session, [
    ...info(
      'Contoso.Shop.Api.Controllers.OrdersController[0]',
      `Order ${ORDER_ID.slice(1, -1)} created with 2 lines`,
    ),
    ...info(
      'Microsoft.AspNetCore.Hosting.Diagnostics[2]',
      'Request finished HTTP/2 POST https://localhost:7043/api/orders - 201 - application/json;+charset=utf-8 1843.2071ms',
    ),
  ]);
  // The front-end sends another order a little later (three in all).
  if (session.requests < 3) later(session, 1500, () => request(session));
}

/** A request of the front-end reaches the controller. */
function request(session: DemoSession) {
  session.requests++;
  output(session, [
    ...info(
      'Microsoft.AspNetCore.Hosting.Diagnostics[1]',
      'Request starting HTTP/2 POST https://localhost:7043/api/orders - application/json 212',
    ),
  ]);
  runFrom(session, 0);
}

const resumed = (session: DemoSession) =>
  emit({
    kind: 'continued',
    sessionId: session.id,
    tabId: session.tabId,
    threadId: WORKER,
    allThreadsContinued: true,
  });

/** Lines where the "adapter" puts breakpoints: a blank line moves to the next code line. */
async function verify(path: string, breakpoints: SourceBreakpointSpec[]): Promise<DapBreakpoint[]> {
  const relative = path.startsWith(`${SHOP}/`) ? path.slice(SHOP.length + 1) : null;
  const text = relative ? await demoContent(SHOP, relative) : undefined;
  const all = text ? lines(text) : [];
  return breakpoints.map((bp, i) => {
    let line = bp.line;
    while (all.length && line <= all.length && !isCode(all[line - 1])) line++;
    return {
      id: i + 1,
      verified: !!all.length && line <= all.length,
      line,
      ...(all.length
        ? {}
        : { message: 'The breakpoint is pending and will be resolved when debugging starts.' }),
    };
  });
}

async function setBreakpoints(
  session: DemoSession,
  path: string,
  breakpoints: SourceBreakpointSpec[],
): Promise<DapBreakpoint[]> {
  const verified = await verify(path, breakpoints);
  session.breakpoints.set(
    path,
    verified.filter((b, i) => b.verified && !breakpoints[i].logMessage).map((b) => b.line!),
  );
  if (path === `${SHOP}/${CONTROLLER}`)
    session.logpoints = new Map(
      breakpoints.flatMap((b, i) =>
        b.logMessage && verified[i].verified ? [[verified[i].line!, b.logMessage] as const] : [],
      ),
    );
  return verified;
}

function end(session: DemoSession, exitCode: number | null) {
  for (const timer of session.timers) clearTimeout(timer);
  sessions.delete(session.id);
  emitDemoProcessEvent({
    id: session.id,
    exit: { code: exitCode, killed: exitCode === null, durationMs: Date.now() - session.started },
  });
  emit({
    kind: 'ended',
    sessionId: session.id,
    tabId: session.tabId,
    ...(exitCode === null ? {} : { exitCode }),
  });
}

function session(id: string): DemoSession {
  const found = sessions.get(id);
  if (!found) throw { code: 'debug-failed', subject: id, detail: 'session ended' };
  return found;
}

const CAPABILITIES = {
  supportsConfigurationDoneRequest: true,
  supportsConditionalBreakpoints: true,
  supportsFunctionBreakpoints: true,
  supportsExceptionInfoRequest: true,
  supportsSetVariable: true,
  supportsTerminateRequest: true,
  exceptionBreakpointFilters: [
    { filter: 'user-unhandled', label: 'user-unhandled' },
    { filter: 'all', label: 'all' },
  ],
};

export const demoDebug = {
  async modulePath(moduleId: string): Promise<string | null> {
    return MODULES.find(([, id]) => id === moduleId)?.[2] ?? null;
  },
  async start(tabId: string, id: string, config: DebugConfig): Promise<string> {
    // A sketch on a board: simulated probe-rs (demoProbe.ts).
    if (config.type === 'arduino') return demoProbe.start(tabId, id, config, emit);
    // Node.js and the browsers: simulated js-debug (demoJsDebug.ts).
    if (config.type && config.type !== 'dotnet') return demoJsDebug.start(tabId, id, config, emit);
    await sleep(120);
    if (!installed) {
      // First use: the simulated download of netcoredbg (3.5 MB).
      const total = 3_510_717;
      emit({ kind: 'download', tabId, sessionId: id });
      for (const part of [0.35, 0.8, 1]) {
        await sleep(180);
        emit({
          kind: 'download',
          tabId,
          sessionId: id,
          progress: { phase: part < 1 ? 'download' : 'unpack', received: total * part, total },
        });
      }
      installed = true;
    }
    if (config.request === 'launch' && !config.program?.startsWith('/demo/'))
      throw { code: 'not-found', subject: config.program };
    const isApi = config.program?.includes('Contoso.Shop.Api') ?? false;
    const controller = isApi ? await demoContent(SHOP, CONTROLLER) : undefined;
    const current: DemoSession = {
      id,
      tabId,
      config,
      breakpoints: new Map(),
      logpoints: new Map(),
      steps: controller ? createSteps(controller) : [],
      position: -1,
      requests: 0,
      status: 'running',
      timers: [],
      started: Date.now(),
    };
    sessions.set(id, current);
    for (const file of config.breakpoints)
      await setBreakpoints(current, file.path, file.breakpoints);
    emit({
      kind: 'started',
      sessionId: id,
      tabId,
      name: config.name,
      type: 'dotnet',
      capabilities: CAPABILITIES,
    });
    // The program's process, as netcoredbg's `process` event gives it (the demo's API process
    // of the profiler, so that "Debug with the profiler" follows it).
    emit({
      kind: 'process',
      sessionId: id,
      tabId,
      pid: config.request === 'attach' ? (config.processId ?? 4242) : 4242,
    });
    if (config.request === 'attach') {
      emit({
        kind: 'output',
        sessionId: id,
        tabId,
        category: 'console',
        output: `Attached to ${config.name} (${config.processId}).\n`,
      });
      return id;
    }
    const cwd = config.cwd ?? SHOP;
    later(current, 250, () =>
      output(current, [
        ...info('Microsoft.Hosting.Lifetime[14]', 'Now listening on: https://localhost:7043'),
        ...info('Microsoft.Hosting.Lifetime[14]', 'Now listening on: http://localhost:5043'),
        ...info('Microsoft.Hosting.Lifetime[0]', 'Application started. Press Ctrl+C to shut down.'),
        ...info(
          'Microsoft.Hosting.Lifetime[0]',
          `Hosting environment: ${config.env?.ASPNETCORE_ENVIRONMENT ?? 'Production'}`,
        ),
        ...info('Microsoft.Hosting.Lifetime[0]', `Content root path: ${cwd}`),
      ]),
    );
    // A request from the Angular front-end reaches the controller.
    if (current.steps.length) later(current, 1100, () => request(current));
    return id;
  },

  async stop(id: string) {
    if (demoJsDebug.has(id)) return demoJsDebug.stop(id, emit);
    if (demoProbe.has(id)) return demoProbe.stop(id, emit);
    const found = sessions.get(id);
    if (found) end(found, null);
  },

  async stopTab(tabId: string) {
    demoJsDebug.stopTab(tabId, emit);
    demoProbe.stopTab(tabId, emit);
    for (const found of [...sessions.values()]) if (found.tabId === tabId) end(found, null);
  },

  async setBreakpoints(id: string, path: string, breakpoints: SourceBreakpointSpec[]) {
    if (demoJsDebug.has(id)) return demoJsDebug.setBreakpoints(id, path, breakpoints);
    if (demoProbe.has(id)) return demoProbe.setBreakpoints(id, path, breakpoints);
    return { breakpoints: await setBreakpoints(session(id), path, breakpoints) };
  },

  async request(id: string, command: string, args: Record<string, unknown>): Promise<unknown> {
    if (demoJsDebug.has(id)) return demoJsDebug.request(id, command, args, emit);
    if (demoProbe.has(id)) return demoProbe.request(id, command, args, emit);
    const current = session(id);
    await sleep(15);
    const values = () =>
      current.position >= 0 ? locals(current.steps, current.position) : ([] as Value[]);
    switch (command) {
      case 'threads':
        return {
          threads: [
            { id: MAIN_THREAD, name: 'Main Thread' },
            { id: WORKER, name: '.NET ThreadPool Worker' },
            { id: 4238, name: '.NET ThreadPool Gate' },
            { id: 4240, name: '.NET Long Running Task' },
          ],
        };
      case 'stackTrace':
        return { stackFrames: frames(current), totalFrames: frames(current).length };
      case 'scopes':
        return {
          scopes:
            args.frameId === 0 && current.position >= 0
              ? [{ name: 'Locals', variablesReference: 1, expensive: false }]
              : [],
        };
      case 'variables': {
        const all = values();
        const refs = references(all);
        const list = refs.get(Number(args.variablesReference)) ?? [];
        // The evaluate names of the children: their parent's path.
        const parent = (function find(values: Value[], prefix: string): string | null {
          if (values === list) return prefix;
          for (const value of values)
            if (value.children) {
              const name = value.name.startsWith('[')
                ? `${prefix}${value.name}`
                : prefix
                  ? `${prefix}.${value.name}`
                  : value.name;
              const found = find(value.children, name);
              if (found !== null) return found;
            }
          return null;
        })(all, '');
        return { variables: toDap(list, refs, parent ?? '') };
      }
      case 'evaluate': {
        const expression = String(args.expression ?? '');
        // One tree for the lookup and the references (they are compared by identity).
        const all = values();
        const found = current.position >= 0 ? lookup(all, expression) : null;
        if (!found)
          throw {
            code: 'debug-failed',
            subject: 'evaluate',
            detail: `error CS0103: The name '${expression.split(/[.[]/)[0]}' does not exist in the current context`,
          };
        const refs = references(all);
        const ref = found.children ? [...refs].find(([, list]) => list === found.children)![0] : 0;
        return { result: found.value, type: found.type, variablesReference: ref };
      }
      case 'continue':
        if (current.status !== 'stopped') return {};
        current.status = 'running';
        resumed(current);
        later(current, 120, () => runFrom(current, current.position + 1));
        return { allThreadsContinued: true };
      case 'next':
      case 'stepIn':
      case 'stepOut': {
        if (current.status !== 'stopped') return {};
        current.status = 'running';
        resumed(current);
        const next = current.position + 1;
        later(current, 90, () => {
          if (command !== 'stepOut' && current.position >= 0 && next < current.steps.length) {
            pass(current, next);
            stopAt(current, next, 'step');
          } else runFrom(current, current.position + 1);
        });
        return {};
      }
      case 'pause':
        if (current.status === 'running') later(current, 60, () => stopAt(current, -1, 'pause'));
        return {};
      case 'exceptionInfo':
        return { exceptionId: 'System.Exception', description: '', breakMode: 'unhandled' };
      case 'setFunctionBreakpoints':
        return {
          breakpoints: ((args.breakpoints as unknown[]) ?? []).map((_, i) => ({
            id: 100 + i,
            verified: true,
          })),
        };
      default:
        return {};
    }
  },

  /** Launch profiles of a demo project (its `Properties/launchSettings.json`). */
  async launchProfiles(project: string): Promise<LaunchProfile[]> {
    const root = SHOP;
    if (!project.startsWith(`${root}/`)) return [];
    const folder = project.slice(root.length + 1).replace(/\/[^/]*$/, '');
    const text = await demoContent(root, `${folder}/Properties/launchSettings.json`);
    if (!text) return [];
    const json = JSON.parse(text) as { profiles?: Record<string, Partial<LaunchProfile>> };
    return Object.entries(json.profiles ?? {}).map(([name, profile]) => ({
      environmentVariables: {},
      launchBrowser: false,
      commandName: '',
      ...profile,
      name,
    }));
  },

  /**
   * Processes of a simulated Linux machine (issue #67): the user's (`dev`, session 3120 of its
   * terminal), and the system's and other users' (a SQL Server container, PostgreSQL, a
   * colleague's API through SSH).
   */
  async processes(): Promise<ProcessInfo[]> {
    await sleep(120);
    const process = (
      pid: number,
      name: string,
      commandLine: string,
      kind: ProcessInfo['kind'],
      user = 'dev',
      session = '3120',
    ): ProcessInfo => ({
      pid,
      name,
      commandLine,
      title: '',
      user,
      mine: user === 'dev',
      session,
      kind,
    });
    return [
      process(
        4211,
        'Contoso.Shop.Api',
        `${SHOP}/src/Contoso.Shop.Api/bin/Debug/net9.0/Contoso.Shop.Api`,
        'dotnet',
      ),
      process(3920, 'dotnet', 'dotnet watch run --project src/Fabrikam.Worker', 'dotnet'),
      process(
        3987,
        'dotnet',
        '/usr/share/dotnet/dotnet /demo/fabrikam-logging/src/Fabrikam.Worker/bin/Debug/net8.0/Fabrikam.Worker.dll',
        'dotnet',
      ),
      process(2210, 'node', 'node /demo/contoso-ui/node_modules/.bin/ng serve', 'node'),
      process(
        2264,
        'node',
        '/usr/bin/node /demo/contoso-shop/src/shop-web/node_modules/vitest/vitest.mjs --watch',
        'node',
      ),
      process(1820, 'docker', 'docker compose up db', 'other'),
      process(812, 'bash', '/bin/bash --login', 'other'),
      process(3120, 'zsh', '-zsh', 'other'),
      process(
        5130,
        'Fabrikam.Billing.Api',
        '/srv/billing/Fabrikam.Billing.Api --urls http://0.0.0.0:5080',
        'dotnet',
        'mbrown',
        '4410',
      ),
      process(1544, 'sqlservr', '/opt/mssql/bin/sqlservr', 'other', 'mssql', '1544'),
      process(
        988,
        'postgres',
        '/usr/lib/postgresql/16/bin/postgres -D /var/lib/postgresql/16/main',
        'other',
        'postgres',
        '988',
      ),
      process(1, 'systemd', '/sbin/init splash', 'other', 'root', '1'),
      process(611, 'sshd', 'sshd: /usr/sbin/sshd -D', 'other', 'root', '611'),
    ];
  },

  /** `.baku/launch.json` of a demo workspace (Contoso.Shop has one). */
  async readLaunch(root: string): Promise<LaunchFile> {
    const text = await demoContent(root, LAUNCH_FILE);
    if (!text) return { version: 1, configurations: [], compounds: [] };
    const file = JSON.parse(text) as Partial<LaunchFile>;
    return {
      version: 1,
      configurations: file.configurations ?? [],
      compounds: file.compounds ?? [],
    };
  },

  async writeLaunch(root: string, file: LaunchFile) {
    const text = `${JSON.stringify(file, null, 2)}\n`;
    if (!isFile(root, LAUNCH_FILE)) await demoFs.createFile(root, LAUNCH_FILE, text);
    else {
      setContent(root, LAUNCH_FILE, text);
      demoFilesChanged(root, [LAUNCH_FILE], ['.baku']);
    }
  },

  listen(listener: (event: DebugEvent) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
