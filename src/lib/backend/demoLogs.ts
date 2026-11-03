/*
 * Demo engine: structured logs (issue #57). Documents of the Output channels and log files read
 * as `baku_core::logs` would, with a small decoder of the formats the demo writes (console JSON
 * of ASP.NET Core, Serilog CLEF and pino / winston JSON lines, the simple console of ASP.NET
 * Core, Serilog's console and file formats), the same filters, rows and facets. Also two
 * custom tasks of Contoso.Shop that run its API with JSON console logs or Serilog's console,
 * the log files of `logs/` (one of them followed: a request every few seconds), and a generated
 * file of 1 000 000 events (`logs/generated/perf-1m.log`, events made on demand) for the
 * scrolling measure of docs/performance.md.
 *
 * No code of the kit here: the demo engine stays out of the "app" chunk (check-bundle.mjs).
 */
import type {
  LogCount,
  LogFacets,
  LogInfo,
  LogProperty,
  LogQuery,
  LogRow,
  LogUpdate,
  OutputEntry,
  ProcessSpec,
} from '../types';
import { addDemoSimulation, demoLine, type DemoSimulation } from './demoProcess';
import { demoContent } from './demoFs';

const LEVELS = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'] as const;

const LEVEL_NAMES: Record<string, (typeof LEVELS)[number]> = {
  trace: 'TRACE',
  trce: 'TRACE',
  vrb: 'TRACE',
  verbose: 'TRACE',
  '10': 'TRACE',
  debug: 'DEBUG',
  dbug: 'DEBUG',
  dbg: 'DEBUG',
  '20': 'DEBUG',
  info: 'INFO',
  inf: 'INFO',
  information: 'INFO',
  '30': 'INFO',
  warn: 'WARN',
  warning: 'WARN',
  wrn: 'WARN',
  '40': 'WARN',
  error: 'ERROR',
  err: 'ERROR',
  fail: 'ERROR',
  '50': 'ERROR',
  fatal: 'FATAL',
  ftl: 'FATAL',
  crit: 'FATAL',
  critical: 'FATAL',
  '60': 'FATAL',
};
const levelOf = (name: unknown) => LEVEL_NAMES[String(name ?? '').toLowerCase()];

/** An event of a demo document. */
interface DemoEvent {
  line: number;
  lineCount: number;
  ts?: number;
  time: string;
  level?: string;
  category: string;
  message: string;
  exception?: string;
  correlation?: string;
  properties: LogProperty[];
}

const CORRELATION = ['traceid', 'requestid', 'correlationid', 'reqid'];
const TEXT_CORRELATION =
  /\b(?:TraceId|RequestId|CorrelationId)[:=]\s*"?([A-Za-z0-9][\w:.-]{3,}[A-Za-z0-9])/;

function correlationOf(properties: LogProperty[], text: string) {
  for (const name of CORRELATION) {
    const found = properties.find((p) => p.name.toLowerCase() === name && p.value);
    if (found) return found.value;
  }
  return TEXT_CORRELATION.exec(text)?.[1];
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');
const localTime = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
};

/* ── Decoding ───────────────────────────────────────────────────────────── */

type Value = string | number | boolean | null | Value[] | { [key: string]: Value };

/** Values of an object as properties, nested objects as `a:b`. */
function flatten(prefix: string, value: Value, out: LogProperty[]) {
  if (value === null) return;
  if (typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value))
      flatten(prefix ? `${prefix}:${key}` : key, inner, out);
    return;
  }
  out.push({ name: prefix, value: typeof value === 'string' ? value : JSON.stringify(value) });
}

const take = (props: LogProperty[], names: string[]) => {
  const index = props.findIndex((p) => names.includes(p.name.toLowerCase()));
  return index < 0 ? undefined : props.splice(index, 1)[0].value;
};

function jsonEvent(text: string, line: number): DemoEvent {
  let object: Record<string, Value>;
  try {
    object = JSON.parse(text) as Record<string, Value>;
  } catch {
    return { line, lineCount: 1, time: '', category: '', message: text, properties: [] };
  }
  const props: LogProperty[] = [];
  let template: string | undefined;
  for (const [key, value] of Object.entries(object)) {
    if (key === 'State' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [name, inner] of Object.entries(value)) {
        if (name === '{OriginalFormat}') template = String(inner);
        else if (name !== 'Message') flatten(name, inner, props);
      }
    } else if (key === 'Scopes' && Array.isArray(value)) {
      for (const scope of value)
        if (scope && typeof scope === 'object' && !Array.isArray(scope))
          for (const [name, inner] of Object.entries(scope))
            if (name !== 'Message' && !props.some((p) => p.name === name))
              flatten(name, inner, props);
    } else if (key !== '@r' && key !== '@i') flatten(key, value, props);
  }
  const clef = props.some((p) => p.name === '@t');
  const time = take(props, ['@t', 'timestamp', 'time', '@timestamp']);
  const level = take(props, ['@l', 'loglevel', 'level']) ?? (clef ? 'Information' : undefined);
  template ??= take(props, ['@mt', 'messagetemplate']);
  const category = take(props, ['sourcecontext', 'category', 'logger']) ?? '';
  const exception = take(props, ['@x', 'exception', 'stack', 'err:stack']);
  for (const p of props) if (p.name === '@tr') p.name = 'traceId';
  for (const p of props) if (p.name === '@sp') p.name = 'spanId';
  let message = take(props, ['@m', 'message', 'msg']);
  if (message === undefined && template !== undefined)
    message = template.replace(/\{@?([\w.]+)(?::[^}]*)?\}/g, (whole, name: string) => {
      const found = props.find((p) => p.name === name);
      return found ? found.value : whole;
    });
  if (template !== undefined) props.push({ name: 'messageTemplate', value: template });
  const ts = time === undefined ? undefined : /^\d+$/.test(time) ? Number(time) : Date.parse(time);
  const known = ts !== undefined && !Number.isNaN(ts);
  return {
    line,
    lineCount: 1,
    ...(known ? { ts } : {}),
    time: known ? localTime(ts) : (time ?? ''),
    level: levelOf(level),
    category,
    message: message ?? '',
    ...(exception ? { exception } : {}),
    correlation: correlationOf(props, ''),
    properties: props,
  };
}

/** Text formats: the header of an event, its columns. */
interface TextFormat {
  id: string;
  header: RegExp;
  read(match: RegExpExecArray): {
    time: string;
    level?: string;
    category: string;
    message: string;
    properties: LogProperty[];
  };
}

const TEXT_FORMATS: TextFormat[] = [
  {
    id: 'aspnetcore',
    header: /^(trce|dbug|info|warn|fail|crit): ([^\s[]+)\[(\d+)\]/,
    read: (m) => ({
      time: '',
      level: levelOf(m[1]),
      category: m[2],
      message: '',
      properties: [{ name: 'eventId', value: m[3] }],
    }),
  },
  {
    id: 'serilog-console',
    header:
      /^\[(\d{2}:\d{2}:\d{2}(?:[.,]\d+)?) (VRB|DBG|INF|WRN|ERR|FTL)\] (?:([A-Za-z_][\w`]*(?:\.[A-Za-z_][\w`]*)+): )?(.*)$/,
    read: (m) => ({
      time: m[1],
      level: levelOf(m[2]),
      category: m[3] ?? '',
      message: m[4],
      properties: [],
    }),
  },
  {
    id: 'serilog',
    header:
      /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+ [+-]\d{2}:\d{2}) \[(VRB|DBG|INF|WRN|ERR|FTL)\] (.*)$/,
    read: (m) => ({
      time: m[1],
      level: levelOf(m[2]),
      category: '',
      message: m[3],
      properties: [],
    }),
  },
];

const EXCEPTION_START = /^\s*(?:(?:[A-Za-z_][\w`]*\.)*\w*(?:Exception|Error)\b(?::|\s*$)|at\s+\S)/;

/** Events of text lines in a text format (multi-line: the next lines join their event). */
function textEvents(format: TextFormat, lines: string[], first: number): DemoEvent[] {
  const events: DemoEvent[] = [];
  let current: { event: DemoEvent; extra: string[] } | null = null;
  const close = () => {
    if (!current) return;
    const { event, extra } = current;
    event.lineCount = 1 + extra.length;
    // ASP.NET Core: the message is on the next lines, indented by six spaces.
    const body = extra.map((l) => l.replace(/^ {6}/, ''));
    const scopes = body.filter((l) => l.startsWith('=> '));
    const rest = body.filter((l) => !l.startsWith('=> '));
    if (scopes.length)
      event.properties.push({ name: 'scope', value: scopes.map((s) => s.slice(3)).join(' => ') });
    const split = rest.findIndex((l, i) => (i > 0 || event.message) && EXCEPTION_START.test(l));
    const messageLines = split < 0 ? rest : rest.slice(0, split);
    if (messageLines.length)
      event.message = [event.message, ...messageLines].filter(Boolean).join('\n');
    if (split >= 0) event.exception = rest.slice(split).join('\n');
    event.correlation = correlationOf(event.properties, [event.message, ...scopes].join('\n'));
    events.push(event);
    current = null;
  };
  lines.forEach((text, i) => {
    const match = format.header.exec(text);
    if (match) {
      close();
      const read = format.read(match);
      current = { event: { line: first + i, lineCount: 1, ...read }, extra: [] };
    } else if (current) {
      current.extra.push(text);
    } else {
      events.push({
        line: first + i,
        lineCount: 1,
        time: '',
        category: '',
        message: text,
        properties: [],
      });
    }
  });
  close();
  return events;
}

/** Profile of some lines: JSON, a text format, or plain text (a few banner lines skipped). */
function detect(lines: string[]): string {
  const sample = lines.filter((l) => l.trim()).slice(0, 200);
  if (!sample.length) return 'raw';
  const json = sample.filter((l) => l.trim().startsWith('{')).length;
  if (json / sample.length > 0.5) return 'json';
  for (const format of TEXT_FORMATS)
    if (sample.slice(0, 9).some((l) => format.header.test(l))) return format.id;
  return 'raw';
}

function decode(profile: string, lines: string[]): DemoEvent[] {
  if (profile === 'json')
    return lines.flatMap((l, i) => (l.trim() ? [jsonEvent(l.trim(), i + 1)] : []));
  const format = TEXT_FORMATS.find((f) => f.id === profile);
  if (format) return textEvents(format, lines, 1);
  return lines.map((message, i) => ({
    line: i + 1,
    lineCount: 1,
    time: '',
    category: '',
    message,
    correlation: correlationOf([], message),
    properties: [],
  }));
}

/* ── The generated file of 1 000 000 events (scrolling measure) ─────────── */

const PERF_CATEGORIES = [
  'Microsoft.AspNetCore.Hosting.Diagnostics',
  'Microsoft.AspNetCore.Routing.EndpointMiddleware',
  'Microsoft.EntityFrameworkCore.Database.Command',
  'Contoso.Shop.Api.Controllers.OrdersController',
  'Contoso.Shop.Api.Services.PaymentService',
  'System.Net.Http.HttpClient.Default.LogicalHandler',
];
export const PERF_FILE = { path: 'logs/generated/perf-1m.log', events: 1_000_000 };
const PERF_START = Date.UTC(2026, 10, 3, 8, 0, 0);

function perfEvent(i: number): DemoEvent {
  const failed = i % 500 === 499;
  const level = failed ? 'ERROR' : i % 50 === 7 ? 'WARN' : i % 50 === 3 ? 'DEBUG' : 'INFO';
  const trace = (Math.floor(i / 8) + 0x10000000).toString(16).padStart(32, '0');
  const ts = PERF_START + i * 10;
  return {
    line: i + 1,
    lineCount: 1,
    ts,
    time: localTime(ts),
    level,
    category: PERF_CATEGORIES[i % PERF_CATEGORIES.length],
    message: failed
      ? `Order ${i} could not be paid`
      : `Request ${i} handled in ${i % 997} ms for customer ${i % 13}`,
    ...(failed
      ? {
          exception:
            'System.InvalidOperationException: Payment refused\n   at Contoso.Shop.Api.Services.PaymentService.Pay(Order order) in /src/Contoso.Shop.Api/Services/PaymentService.cs:line 42',
        }
      : {}),
    correlation: trace,
    properties: [
      { name: 'EventId', value: String(i % 30) },
      { name: 'OrderId', value: String(i) },
      { name: 'TraceId', value: trace },
      { name: 'RequestPath', value: '/api/orders' },
    ],
  };
}

/** Text of the generated file for the text editor: its start only. */
export function perfFileText(lines = 1_000) {
  const out: string[] = [];
  for (let i = 0; i < lines; i++) {
    const e = perfEvent(i);
    out.push(
      JSON.stringify({
        Timestamp: e.time,
        LogLevel: e.level,
        Category: e.category,
        Message: e.message,
      }),
    );
  }
  return `${out.join('\n')}\n`;
}

/* ── Documents ──────────────────────────────────────────────────────────── */

interface Doc {
  id: string;
  tabId: string;
  profile: string;
  detected: boolean;
  /** Lines of a channel, or of a file. */
  lines: string[];
  count(): number;
  at(i: number): DemoEvent;
  events: DemoEvent[];
  query: LogQuery;
  matched: number[];
  /** Lowercased text of each event (search), made on first use. */
  texts: (string | undefined)[];
  timer?: ReturnType<typeof setInterval>;
}

const docs = new Map<string, Doc>();
const listeners = new Set<(update: LogUpdate) => void>();
let nextId = 1;

const EMPTY_QUERY: LogQuery = { levels: [], category: '', text: '', correlation: null };

function searchText(doc: Doc, i: number) {
  let text = doc.texts[i];
  if (text === undefined) {
    const e = doc.at(i);
    text = [e.message, e.exception ?? '', e.category, e.time, ...e.properties.map((p) => p.value)]
      .join('\n')
      .toLowerCase();
    if (doc.events.length) doc.texts[i] = text;
  }
  return text;
}

function matches(doc: Doc, i: number): boolean {
  const { levels, category, text, correlation } = doc.query;
  const e = doc.at(i);
  if (levels.length && !levels.includes(e.level ?? 'INFO')) return false;
  if (category && !e.category.toLowerCase().startsWith(category.toLowerCase())) return false;
  if (correlation && e.correlation !== correlation) return false;
  return !text.trim() || searchText(doc, i).includes(text.trim().toLowerCase());
}

function refilter(doc: Doc, from = 0) {
  const kept = doc.matched.filter((i) => i < from);
  for (let i = from; i < doc.count(); i++) if (matches(doc, i)) kept.push(i);
  doc.matched = kept;
}

const info = (doc: Doc): LogInfo => ({
  id: doc.id,
  profile: doc.profile,
  detected: doc.detected,
  total: doc.count(),
  matched: doc.matched.length,
  lines: doc.lines.length,
});

function newDoc(tabId: string, profile: string | null, lines: string[]): Doc {
  const chosen = profile ?? detect(lines);
  const events = decode(chosen, lines);
  const doc: Doc = {
    id: `demo-log-${nextId++}`,
    tabId,
    profile: chosen,
    detected: !profile,
    lines,
    events,
    count: () => doc.events.length,
    at: (i) => doc.events[i],
    query: EMPTY_QUERY,
    matched: [],
    texts: [],
  };
  refilter(doc);
  docs.set(doc.id, doc);
  return doc;
}

/** Lines added to a document: decoded again (demo documents are small), filtered from the end. */
function grow(doc: Doc, lines: string[]): LogUpdate {
  const before = doc.count();
  doc.lines.push(...lines);
  let reset = false;
  if (doc.detected && doc.lines.length <= 200) {
    const profile = detect(doc.lines);
    reset = profile !== doc.profile;
    doc.profile = profile;
  }
  doc.events = decode(doc.profile, doc.lines);
  doc.texts = [];
  const first = reset ? 0 : Math.max(0, before - 1);
  refilter(doc, first);
  const from = doc.matched.findIndex((i) => i >= first);
  return {
    id: doc.id,
    total: doc.count(),
    matched: doc.matched.length,
    from: reset ? 0 : from < 0 ? doc.matched.length : from,
    reset,
    profile: doc.profile,
  };
}

function rowOf(doc: Doc, index: number): LogRow {
  const e = doc.at(index);
  const needle = doc.query.text.trim().toLowerCase();
  const highlights: [number, number][] = [];
  if (needle) {
    const lower = e.message.toLowerCase();
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length))
      highlights.push([at, at + needle.length]);
  }
  return {
    index,
    line: e.line,
    lineCount: e.lineCount,
    ...(e.ts !== undefined ? { ts: e.ts } : {}),
    time: e.time,
    ...(e.level ? { level: e.level } : {}),
    category: e.category,
    message: e.message,
    ...(e.exception ? { exception: e.exception } : {}),
    ...(e.correlation ? { correlation: e.correlation } : {}),
    properties: e.properties,
    ...(highlights.length ? { highlights } : {}),
  };
}

const get = (id: string) => {
  const doc = docs.get(id);
  if (!doc) throw { code: 'not-found', subject: id };
  return doc;
};

/* ── Followed file: a request of the front-end every few seconds ────────── */

let tick = 0;
function liveRequest(): string[] {
  tick++;
  const trace = `4bf92f3577b34da6a3ce929d0e0e${(4736 + tick).toString(16)}`;
  const request = `0HN7KQ2B4J1QG:0000${(10 + tick).toString(16).toUpperCase()}`;
  const t = new Date(Date.UTC(2026, 10, 3, 8, 45, 0) + tick * 3_100).toISOString();
  const t2 = new Date(Date.parse(t) + 23).toISOString();
  const base = { RequestId: request, RequestPath: '/api/products', '@tr': trace };
  return [
    JSON.stringify({
      '@t': t,
      '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
      RequestMethod: 'GET',
      StatusCode: 200,
      Elapsed: 18.2 + (tick % 7),
      SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
      ...base,
    }),
    JSON.stringify({
      '@t': t2,
      '@mt': 'Catalogue read from the cache ({Count} products)',
      Count: 42,
      SourceContext: 'Contoso.Shop.Api.Controllers.ProductsController',
      ...base,
    }),
  ];
}

/** File followed in the demo (new requests appended while it is open). */
export const LIVE_FILE = 'logs/api-20261103.clef';

export const demoLogs = {
  async openFile(tabId: string, root: string, path: string, profile: string | null) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (path === PERF_FILE.path) {
      const doc: Doc = {
        id: `demo-log-${nextId++}`,
        tabId,
        profile: profile ?? 'json',
        detected: !profile,
        lines: [],
        events: [],
        count: () => PERF_FILE.events,
        at: perfEvent,
        query: EMPTY_QUERY,
        matched: Array.from({ length: PERF_FILE.events }, (_, i) => i),
        texts: [],
      };
      docs.set(doc.id, doc);
      return { ...info(doc), lines: PERF_FILE.events };
    }
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    const doc = newDoc(tabId, profile, text.replace(/\n$/, '').split('\n'));
    if (path === LIVE_FILE)
      doc.timer = setInterval(() => {
        const update = grow(doc, liveRequest());
        for (const listener of listeners) listener(update);
      }, 3_100);
    return info(doc);
  },
  async create(tabId: string, profile: string | null) {
    return info(newDoc(tabId, profile, []));
  },
  async append(id: string, lines: string[]) {
    return grow(get(id), lines);
  },
  async query(id: string, query: LogQuery) {
    const doc = get(id);
    doc.query = { ...EMPTY_QUERY, ...query };
    refilter(doc);
    return info(doc);
  },
  async rows(id: string, start: number, count: number) {
    const doc = get(id);
    return doc.matched.slice(start, start + Math.min(count, 2_000)).map((i) => rowOf(doc, i));
  },
  async facets(id: string): Promise<LogFacets> {
    const doc = get(id);
    const levels = new Map<string, number>();
    const categories = new Map<string, number>();
    const sample = Math.min(doc.count(), 200_000);
    for (let i = 0; i < sample; i++) {
      const e = doc.at(i);
      levels.set(e.level ?? '', (levels.get(e.level ?? '') ?? 0) + 1);
      if (e.category) categories.set(e.category, (categories.get(e.category) ?? 0) + 1);
    }
    const scale = doc.count() / Math.max(1, sample);
    const counted = (name: string): LogCount => ({
      name,
      count: Math.round((levels.get(name) ?? 0) * scale),
    });
    return {
      levels: [...LEVELS.map(counted), counted('')],
      categories: [...categories]
        .map(([name, count]) => ({ name, count: Math.round(count * scale) }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
  },
  async close(id: string) {
    const doc = docs.get(id);
    if (doc?.timer) clearInterval(doc.timer);
    docs.delete(id);
  },
  async closeTab(tabId: string) {
    for (const doc of [...docs.values()]) if (doc.tabId === tabId) await demoLogs.close(doc.id);
  },
  listen(listener: (update: LogUpdate) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/* ── Contoso.Shop.Api run as a task: JSON console or Serilog console ────── */

const SHOP = '/demo/contoso-shop';
const ORDER_CS = `${SHOP}/src/Contoso.Shop.Domain/Orders/Order.cs`;
const CONTROLLER_CS = `${SHOP}/src/Contoso.Shop.Api/Controllers/OrdersController.cs`;

/** Stack of the failed order (frames of the demo files, then framework frames). */
export const ORDER_STACK = [
  "System.ArgumentOutOfRangeException: quantity ('0') must be a non-negative and non-zero value. (Parameter 'quantity')",
  'Actual value was 0.',
  '   at System.ArgumentOutOfRangeException.ThrowNegativeOrZero[T](T value, String paramName)',
  `   at Contoso.Shop.Domain.Orders.Order.AddLine(Guid productId, Int32 quantity, Decimal unitPrice) in ${ORDER_CS}:line 35`,
  `   at Contoso.Shop.Api.Controllers.OrdersController.Create(CreateOrderRequest request, CancellationToken cancellationToken) in ${CONTROLLER_CS}:line 45`,
  '   at lambda_method42(Closure, Object, Object[])',
  '   at Microsoft.AspNetCore.Mvc.Infrastructure.ActionMethodExecutor.AwaitableObjectResultExecutor.Execute(ActionContext actionContext, IActionResultTypeMapper mapper, ObjectMethodExecutor executor, Object controller, Object[] arguments)',
  '   at Microsoft.AspNetCore.Mvc.Infrastructure.ControllerActionInvoker.<InvokeActionMethodAsync>g__Awaited|12_0(ControllerActionInvoker invoker, ValueTask`1 actionResultValueTask)',
  '   at Microsoft.AspNetCore.Routing.EndpointMiddleware.<Invoke>g__AwaitRequestTask|7_0(Endpoint endpoint, Task requestTask, ILogger logger)',
  '   at Microsoft.AspNetCore.Diagnostics.DeveloperExceptionPageMiddlewareImpl.Invoke(HttpContext context)',
];

interface Request {
  trace: string;
  span: string;
  id: string;
  method: string;
  path: string;
}

const requests: Request[] = [
  {
    trace: '0af7651916cd43dd8448eb211c80319c',
    span: 'b7ad6b7169203331',
    id: '0HN7KQ2B4J1QF:00000001',
    method: 'GET',
    path: '/api/products',
  },
  {
    trace: '4bf92f3577b34da6a3ce929d0e0e4736',
    span: '00f067aa0ba902b7',
    id: '0HN7KQ2B4J1QF:00000002',
    method: 'POST',
    path: '/api/orders',
  },
  {
    trace: '9a4c2d7e5f1b4c3a8e6d0b2f7a9c1e3d',
    span: '53995c3f42cd8ad8',
    id: '0HN7KQ2B4J1QF:00000003',
    method: 'POST',
    path: '/api/orders',
  },
];

let melEvents = 0;

function melJson(
  level: string,
  category: string,
  eventId: number,
  message: string,
  state: Record<string, Value>,
  request?: Request,
  exception?: string,
): string {
  // `Logging__Console__FormatterOptions__TimestampFormat`: the time of each event.
  const now = new Date(Date.UTC(2026, 10, 3, 8, 41, 0) + 137 * ++melEvents);
  return JSON.stringify({
    Timestamp: `${localTime(now.getTime())}`,
    EventId: eventId,
    LogLevel: level,
    Category: category,
    Message: message,
    ...(exception ? { Exception: exception } : {}),
    State: { Message: message, ...state },
    ...(request
      ? {
          Scopes: [
            {
              Message: `SpanId:${request.span}, TraceId:${request.trace}, ParentId:0000000000000000`,
              SpanId: request.span,
              TraceId: request.trace,
              ParentId: '0000000000000000',
            },
            { Message: 'ConnectionId:0HN7KQ2B4J1QF', ConnectionId: '0HN7KQ2B4J1QF' },
            {
              Message: `RequestPath:${request.path} RequestId:${request.id}`,
              RequestId: request.id,
              RequestPath: request.path,
            },
          ],
        }
      : {}),
  });
}

const plain = (text: string): OutputEntry => demoLine([text]);

/** `dotnet run` of the API with `Logging__Console__FormatterName=json` and scopes. */
function apiJson(): DemoSimulation {
  const [products, created, failed] = requests;
  const lifetime = 'Microsoft.Hosting.Lifetime';
  const hosting = 'Microsoft.AspNetCore.Hosting.Diagnostics';
  const controller = 'Contoso.Shop.Api.Controllers.OrdersController';
  const ef = 'Microsoft.EntityFrameworkCore.Database.Command';
  const start = (r: Request) =>
    melJson(
      'Information',
      hosting,
      1,
      `Request starting HTTP/2 ${r.method} https://localhost:7043${r.path} - - -`,
      { Protocol: 'HTTP/2', Method: r.method, Path: r.path },
      r,
    );
  const finish = (r: Request, status: number, ms: string) =>
    melJson(
      'Information',
      hosting,
      2,
      `Request finished HTTP/2 ${r.method} https://localhost:7043${r.path} - ${status} - application/json;+charset=utf-8 ${ms}ms`,
      { ElapsedMilliseconds: Number(ms), StatusCode: status },
      r,
    );
  return {
    steps: [
      { lines: [plain('Building...')], wait: 700 },
      {
        lines: [
          melJson('Information', lifetime, 14, 'Now listening on: https://localhost:7043', {
            address: 'https://localhost:7043',
            '{OriginalFormat}': 'Now listening on: {address}',
          }),
          melJson(
            'Information',
            lifetime,
            0,
            'Application started. Press Ctrl+C to shut down.',
            {},
          ),
          melJson('Information', lifetime, 0, 'Hosting environment: Development', {
            EnvName: 'Development',
            '{OriginalFormat}': 'Hosting environment: {EnvName}',
          }),
          melJson('Information', lifetime, 0, `Content root path: ${SHOP}/src/Contoso.Shop.Api`, {
            ContentRoot: `${SHOP}/src/Contoso.Shop.Api`,
          }),
        ].map(plain),
        wait: 900,
      },
      {
        lines: [
          start(products),
          melJson(
            'Information',
            ef,
            20101,
            "Executed DbCommand (4ms) [Parameters=[], CommandType='Text', CommandTimeout='30']\nSELECT [p].[Id], [p].[Name], [p].[Price] FROM [Products] AS [p]",
            { elapsed: '4', commandType: 'Text' },
            products,
          ),
          finish(products, 200, '38.4127'),
        ].map(plain),
        wait: 800,
      },
      {
        lines: [
          start(created),
          melJson(
            'Information',
            controller,
            0,
            'Order 3f2b9c1e-7a44-4d0b-9a51-2c8e5b7d6f10 created with 2 lines',
            {
              OrderId: '3f2b9c1e-7a44-4d0b-9a51-2c8e5b7d6f10',
              Count: 2,
              '{OriginalFormat}': 'Order {OrderId} created with {Count} lines',
            },
            created,
          ),
          finish(created, 201, '61.0883'),
        ].map(plain),
        wait: 900,
      },
      {
        lines: [
          start(failed),
          melJson(
            'Warning',
            controller,
            3,
            'Order line with quantity 0 for product 17',
            {
              ProductId: 17,
              Quantity: 0,
              '{OriginalFormat}': 'Order line with quantity {Quantity} for product {ProductId}',
            },
            failed,
          ),
          melJson(
            'Error',
            'Microsoft.AspNetCore.Diagnostics.DeveloperExceptionPageMiddleware',
            1,
            'An unhandled exception has occurred while executing the request.',
            {},
            failed,
            ORDER_STACK.join('\n'),
          ),
          finish(failed, 500, '12.7703'),
        ].map(plain),
        wait: 600,
      },
    ],
    exit: null,
  };
}

/** `dotnet run` of the API with Serilog's console (`[HH:mm:ss LVL] Source: message`). */
function apiSerilog(): DemoSimulation {
  const s = (time: string, level: string, text: string) => plain(`[${time} ${level}] ${text}`);
  return {
    steps: [
      { lines: [plain('Building...')], wait: 600 },
      {
        lines: [
          s(
            '09:41:01',
            'INF',
            'Microsoft.Hosting.Lifetime: Now listening on: https://localhost:7043',
          ),
          s(
            '09:41:01',
            'INF',
            'Microsoft.Hosting.Lifetime: Application started. Press Ctrl+C to shut down.',
          ),
          s('09:41:01', 'INF', 'Microsoft.Hosting.Lifetime: Hosting environment: Development'),
        ],
        wait: 800,
      },
      {
        lines: [
          s(
            '09:41:03',
            'INF',
            'Serilog.AspNetCore.RequestLoggingMiddleware: HTTP GET /api/products responded 200 in 38.4127 ms (RequestId: 0HN7KQ2B4J1QF:00000001)',
          ),
          s(
            '09:41:04',
            'INF',
            'Contoso.Shop.Api.Controllers.OrdersController: Order 3f2b9c1e-7a44-4d0b-9a51-2c8e5b7d6f10 created with 2 lines (RequestId: 0HN7KQ2B4J1QF:00000002)',
          ),
          s(
            '09:41:04',
            'INF',
            'Serilog.AspNetCore.RequestLoggingMiddleware: HTTP POST /api/orders responded 201 in 61.0883 ms (RequestId: 0HN7KQ2B4J1QF:00000002)',
          ),
        ],
        wait: 900,
      },
      {
        lines: [
          s(
            '09:41:06',
            'WRN',
            'Contoso.Shop.Api.Controllers.OrdersController: Order line with quantity 0 for product 17 (RequestId: 0HN7KQ2B4J1QF:00000003)',
          ),
          s(
            '09:41:06',
            'ERR',
            'Serilog.AspNetCore.RequestLoggingMiddleware: HTTP POST /api/orders responded 500 in 12.7703 ms (RequestId: 0HN7KQ2B4J1QF:00000003)',
          ),
          ...ORDER_STACK.map(plain),
        ],
      },
    ],
    exit: null,
  };
}

addDemoSimulation((spec: ProcessSpec) => {
  if (spec.program !== 'dotnet' || spec.args[0] !== 'run') return null;
  return spec.args.includes('--serilog') ? apiSerilog : apiJson;
});
