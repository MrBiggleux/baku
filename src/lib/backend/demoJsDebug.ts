/*
 * Demo engine: simulated js-debug sessions (issue #43), so that Node.js and browser debugging,
 * and a compound session with the .NET one of demoDebug.ts, can be seen and captured without
 * js-debug. As the real adapter, the session the UI starts only launches: its child sessions
 * (`started` events with a `parentId`) are the processes and pages.
 *
 * - Node (`npm start` of Contoso.Shop's `src/shop-web`): `ng serve` prints its build, then a
 *   request of the page goes through its proxy (`proxy.conf.js`): the child session stops at a
 *   breakpoint of `bypass`.
 * - Chrome / Edge: the page "Contoso Shop" loads; `OrdersComponent` computes its total: the
 *   child session stops at a breakpoint of `orders.component.ts` (the TypeScript source, as
 *   js-debug's source maps give it).
 *
 * Nothing is ever run. Breakpoints are verified on the lines that hold code.
 */
import type {
  DapBreakpoint,
  DapStackFrame,
  DebugConfig,
  DebugEvent,
  DebugType,
  SourceBreakpointSpec,
} from '../types';
import { demoContent } from './demoFs';
import { demoLine, emitDemoProcessEvent } from './demoProcess';

const SHOP = '/demo/contoso-shop';
const PROXY = 'src/shop-web/proxy.conf.js';
const ORDERS = 'src/shop-web/src/app/orders/orders.component.ts';

const GREEN = 2;
const CYAN = 6;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Stop {
  /** Relative to Contoso.Shop. */
  file: string;
  line: number;
  frames: DapStackFrame[];
  locals: Value[];
}

interface Value {
  name: string;
  value: string;
  type: string;
  children?: Value[];
}

interface JsSession {
  id: string;
  tabId: string;
  type: DebugType;
  name: string;
  /** Output channel (the root's id). */
  output: string;
  parentId: string | null;
  config: DebugConfig;
  breakpoints: Map<string, number[]>;
  stop: Stop | null;
  timers: ReturnType<typeof setTimeout>[];
  started: number;
}

type Emit = (event: DebugEvent) => void;

const sessions = new Map<string, JsSession>();
let nextChild = 1;
/** js-debug is "downloaded" once per page. */
let installed = false;

const CAPABILITIES = {
  supportsConfigurationDoneRequest: true,
  supportsConditionalBreakpoints: true,
  supportsHitConditionalBreakpoints: true,
  supportsLogPoints: true,
  supportsEvaluateForHovers: true,
  supportsExceptionInfoRequest: true,
  supportsSetVariable: true,
  exceptionBreakpointFilters: [
    { filter: 'all', label: 'Caught Exceptions' },
    { filter: 'uncaught', label: 'Uncaught Exceptions' },
  ],
};

const object = (name: string, type: string, children: Value[]): Value => ({
  name,
  value: type,
  type,
  children,
});
const leaf = (name: string, value: string, type: string): Value => ({ name, value, type });

const external = (name: string, id: number): DapStackFrame => ({
  id,
  name,
  line: 0,
  column: 0,
  presentationHint: 'subtle',
});

const later = (session: JsSession, ms: number, run: () => void) =>
  session.timers.push(setTimeout(run, ms));

const lineOf = (text: string | undefined, needle: string) =>
  (text?.split('\n').findIndex((l) => l.includes(needle)) ?? -1) + 1;

function output(session: JsSession, parts: (string | { text: string; fg: number })[][]) {
  emitDemoProcessEvent({ id: session.output, entries: parts.map((p) => demoLine(p)) });
}

function child(parent: JsSession, emit: Emit, name: string, type: DebugType): JsSession {
  const session: JsSession = {
    ...parent,
    id: `dj${nextChild++}`,
    name,
    type,
    parentId: parent.id,
    breakpoints: new Map(parent.breakpoints),
    stop: null,
    timers: [],
    started: Date.now(),
  };
  sessions.set(session.id, session);
  emit({
    kind: 'started',
    sessionId: session.id,
    tabId: session.tabId,
    parentId: parent.id,
    name,
    type,
    capabilities: CAPABILITIES,
  });
  return session;
}

/** Stops a session where `stop` says, when a breakpoint is there. */
function stopIfBreakpoint(session: JsSession, emit: Emit, stop: Stop) {
  const lines = session.breakpoints.get(`${SHOP}/${stop.file}`) ?? [];
  if (!lines.includes(stop.line)) return false;
  session.stop = stop;
  emit({
    kind: 'stopped',
    sessionId: session.id,
    tabId: session.tabId,
    reason: 'breakpoint',
    threadId: 1,
    allThreadsStopped: false,
  });
  return true;
}

async function nodeLaunch(root: JsSession, emit: Emit) {
  const script = root.config.runtimeArgs?.[1] ?? 'start';
  output(root, [[`> shop-web@1.4.0 ${script}`], ['> ng serve'], ['']]);
  await sleep(250);
  if (!sessions.has(root.id)) return;
  const server = child(root, emit, 'ng serve [4180]', 'node');
  later(server, 300, () =>
    output(server, [
      [{ text: 'Initial chunk files', fg: CYAN }, ' | Names         |  Raw size'],
      ['main.js             | main          | 214.37 kB'],
      ['styles.css          | styles        |  95.12 kB'],
      [''],
      [{ text: 'Application bundle generation complete.', fg: GREEN }, ' [2.418 seconds]'],
      [''],
      ['Watch mode enabled. Watching for file changes...'],
      ['  ➜  Local:   ', { text: 'http://localhost:4200/', fg: CYAN }],
    ]),
  );
  // A request of the page reaches the proxy.
  const text = await demoContent(SHOP, PROXY);
  const line = lineOf(text, "const isOrders = req.url.startsWith('/api/orders')");
  later(server, 1000, () => {
    output(server, [['[HPM] POST /api/orders -> https://localhost:7043']]);
    stopIfBreakpoint(server, emit, {
      file: PROXY,
      line,
      frames: [
        {
          id: 0,
          name: 'bypass',
          source: { name: 'proxy.conf.js', path: `${SHOP}/${PROXY}` },
          line,
          column: 7,
        },
        external('HttpProxyMiddleware.shouldProxy', 1),
        external('HttpProxyMiddleware.middleware', 2),
        external('handle', 3),
        external('Server.emit', 4),
        external('parserOnIncoming', 5),
      ],
      locals: [
        object('req', 'IncomingMessage', [
          leaf('method', "'POST'", 'string'),
          leaf('url', "'/api/orders'", 'string'),
          object('headers', 'Object', [
            leaf('accept', "'application/json, text/plain, */*'", 'string'),
            leaf('content-type', "'application/json'", 'string'),
            leaf('origin', "'http://localhost:4200'", 'string'),
          ]),
        ]),
        leaf('isOrders', 'undefined', 'undefined'),
        object('this', 'Object', [leaf('target', "'https://localhost:7043'", 'string')]),
      ],
    });
  });
}

async function browserLaunch(root: JsSession, emit: Emit) {
  // The dev server of the same compound answers first.
  await sleep(root.config.waitForServer ? 500 : 200);
  if (!sessions.has(root.id)) return;
  const page = child(root, emit, 'Contoso Shop', root.type);
  const text = await demoContent(SHOP, ORDERS);
  const line = lineOf(text, 'this.orders().reduce((sum, order)');
  later(page, 700, () =>
    stopIfBreakpoint(page, emit, {
      file: ORDERS,
      line,
      frames: [
        {
          id: 0,
          name: 'computation',
          source: { name: 'orders.component.ts', path: `${SHOP}/${ORDERS}` },
          line,
          column: 25,
        },
        external('producerRecomputeValue', 1),
        external('producerUpdateValueVersion', 2),
        external('computed', 3),
        external('OrdersComponent_Template', 4),
        external('executeTemplate', 5),
        external('refreshView', 6),
      ],
      locals: [
        object('this', 'OrdersComponent', [
          leaf('pageSize', '20', 'number'),
          object('orders', 'Signal<OrderSummary[]>', []),
        ]),
        object('orders', 'Array(2)', [
          object('0', 'Object', [
            leaf('id', "'7c1e9d42-0b6f-4a3e-8d21-5f9a6c3e2b10'", 'string'),
            leaf('status', "'Placed'", 'string'),
            leaf('total', '129.97', 'number'),
          ]),
          object('1', 'Object', [
            leaf('id', "'e2c7d915-6a4b-4f08-8c3e-1b9d0a7f5e62'", 'string'),
            leaf('status', "'Shipped'", 'string'),
            leaf('total', '49.98', 'number'),
          ]),
          leaf('length', '2', 'number'),
        ]),
      ],
    }),
  );
}

/** Values by reference: 1 is the Local scope, the others numbered depth first. */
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

function lookup(values: Value[], expression: string): Value | null {
  let list: Value[] | undefined = values;
  let found: Value | null = null;
  for (const part of expression
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)) {
    found = list?.find((v) => v.name === part) ?? null;
    if (!found) return null;
    list = found.children;
  }
  return found;
}

async function verify(path: string, breakpoints: SourceBreakpointSpec[]): Promise<DapBreakpoint[]> {
  const relative = path.startsWith(`${SHOP}/`) ? path.slice(SHOP.length + 1) : null;
  const text = relative ? await demoContent(SHOP, relative) : undefined;
  const lines = text?.split('\n') ?? [];
  return breakpoints.map((bp, i) => {
    let line = bp.line;
    while (lines.length && line <= lines.length && !/[\w)]/.test(lines[line - 1] ?? '')) line++;
    return { id: i + 1, verified: !!lines.length && line <= lines.length, line };
  });
}

function end(session: JsSession, emit: Emit) {
  if (!sessions.delete(session.id)) return;
  for (const timer of session.timers) clearTimeout(timer);
  for (const other of [...sessions.values()]) if (other.parentId === session.id) end(other, emit);
  if (!session.parentId)
    emitDemoProcessEvent({
      id: session.output,
      exit: { code: null, killed: true, durationMs: Date.now() - session.started },
    });
  emit({ kind: 'ended', sessionId: session.id, tabId: session.tabId });
}

function session(id: string): JsSession {
  const found = sessions.get(id);
  if (!found) throw { code: 'debug-failed', subject: id, detail: 'session ended' };
  return found;
}

export const demoJsDebug = {
  has: (id: string) => sessions.has(id),

  async start(tabId: string, id: string, config: DebugConfig, emit: Emit): Promise<string> {
    await sleep(80);
    if (!installed) {
      // First use: the simulated download of js-debug (1.2 MB).
      const total = 1_249_709;
      emit({ kind: 'download', tabId, sessionId: id });
      for (const part of [0.5, 1]) {
        await sleep(150);
        emit({
          kind: 'download',
          tabId,
          sessionId: id,
          progress: { phase: part < 1 ? 'download' : 'unpack', received: total * part, total },
        });
      }
      installed = true;
    }
    const type = config.type ?? 'node';
    const root: JsSession = {
      id,
      tabId,
      type,
      name: config.name,
      output: id,
      parentId: null,
      config,
      breakpoints: new Map(),
      stop: null,
      timers: [],
      started: Date.now(),
    };
    for (const file of config.breakpoints) {
      const verified = await verify(file.path, file.breakpoints);
      root.breakpoints.set(
        file.path,
        verified.filter((b) => b.verified).map((b) => b.line!),
      );
    }
    sessions.set(id, root);
    emit({
      kind: 'started',
      sessionId: id,
      tabId,
      name: config.name,
      type,
      capabilities: CAPABILITIES,
    });
    if (config.request === 'attach') {
      void sleep(200).then(() => {
        if (sessions.has(id))
          child(
            root,
            emit,
            type === 'node' ? `localhost:${config.port ?? 9229}` : 'Contoso Shop',
            type,
          );
      });
      return id;
    }
    void (type === 'node' ? nodeLaunch(root, emit) : browserLaunch(root, emit));
    return id;
  },

  stop(id: string, emit: Emit) {
    const found = sessions.get(id);
    if (found) end(found, emit);
  },

  stopTab(tabId: string, emit: Emit) {
    for (const found of [...sessions.values()])
      if (found.tabId === tabId && !found.parentId) end(found, emit);
  },

  async setBreakpoints(id: string, path: string, breakpoints: SourceBreakpointSpec[]) {
    const current = session(id);
    const verified = await verify(path, breakpoints);
    current.breakpoints.set(
      path,
      verified.filter((b) => b.verified).map((b) => b.line!),
    );
    // The launcher only passes them on: "pending" until a page or a process loads the file.
    return {
      breakpoints: current.parentId
        ? verified
        : verified.map((b) => ({ ...b, verified: false, message: 'Unbound breakpoint' })),
    };
  },

  async request(id: string, command: string, args: Record<string, unknown>, emit: Emit) {
    const current = session(id);
    await sleep(15);
    const locals = current.stop?.locals ?? [];
    switch (command) {
      case 'threads':
        return { threads: current.parentId ? [{ id: 1, name: current.name }] : [] };
      case 'stackTrace':
        return {
          stackFrames: current.stop?.frames ?? [],
          totalFrames: current.stop?.frames.length ?? 0,
        };
      case 'scopes':
        return {
          scopes:
            current.stop && args.frameId === 0
              ? [{ name: 'Local', variablesReference: 1, expensive: false }]
              : [],
        };
      case 'variables': {
        const refs = references(locals);
        const list = refs.get(Number(args.variablesReference)) ?? [];
        return {
          variables: list.map((value) => ({
            name: value.name,
            value: value.value,
            type: value.type,
            variablesReference: value.children
              ? [...refs].find(([, l]) => l === value.children)![0]
              : 0,
          })),
        };
      }
      case 'evaluate': {
        const expression = String(args.expression ?? '');
        const found = current.stop ? lookup(locals, expression) : null;
        if (!found)
          throw {
            code: 'debug-failed',
            subject: 'evaluate',
            detail: `ReferenceError: ${expression.split(/[.[]/)[0]} is not defined`,
          };
        const refs = references(locals);
        return {
          result: found.value,
          type: found.type,
          variablesReference: found.children
            ? [...refs].find(([, l]) => l === found.children)![0]
            : 0,
        };
      }
      case 'continue':
      case 'next':
      case 'stepIn':
      case 'stepOut': {
        if (!current.stop) return {};
        const stop = current.stop;
        current.stop = null;
        emit({
          kind: 'continued',
          sessionId: id,
          tabId: current.tabId,
          threadId: 1,
          allThreadsContinued: false,
        });
        if (command !== 'continue' && command !== 'stepOut')
          later(current, 90, () => {
            current.stop = {
              ...stop,
              line: stop.line + 1,
              frames: stop.frames.map((f, i) => (i ? f : { ...f, line: stop.line + 1 })),
            };
            emit({
              kind: 'stopped',
              sessionId: id,
              tabId: current.tabId,
              reason: 'step',
              threadId: 1,
              allThreadsStopped: false,
            });
          });
        return {};
      }
      case 'pause':
        return {};
      default:
        return {};
    }
  },
};
