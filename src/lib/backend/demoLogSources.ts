/*
 * Demo engine: network reception of logs and Loginu's .NET companion (issue #60), as
 * `baku_core::logs_ingest` and `logs_dotnet` would answer. Nothing listens until the settings
 * turn a port on; then simulated senders write streams:
 *
 * - `Contoso.Shop.Api` (HTTP, Seq's `/api/events/raw`): Serilog CLEF events, a request every
 *   two seconds;
 * - `syslog-10.0.4.12` (syslog over UDP): RFC 5424 lines of the reverse proxy;
 * - `otel-contoso-shop` (OTLP/HTTP): spans and logs of `POST /api/orders` requests, one trace per
 *   request (server span, EF Core query, payment call, and its log events), for the Trace view.
 *
 * The companion is "found": the profiler and the SQL capture write their streams too.
 * Fictitious data. No code of the kit here (check-bundle.mjs).
 */
import type {
  CompanionSession,
  DotnetProcessInfo,
  IngestSettings,
  IngestStatus,
  LogStreamInfo,
  SqlLaunchRequest,
} from '../types';

interface DemoStream {
  info: LogStreamInfo;
  lines: string[];
}

const streams = new Map<string, DemoStream>();
let revision = 0;
/** Changes whenever a stream receives something (views poll it). */
export const streamRevision = () => revision;

export function streamLines(name: string): string[] | undefined {
  return streams.get(name)?.lines;
}

function append(name: string, protocol: string, remote: string, format: string, lines: string[]) {
  let stream = streams.get(name);
  const now = Date.now();
  if (!stream) {
    stream = {
      info: {
        name,
        path: `stream://${name}`,
        format,
        protocol,
        remote,
        events: 0,
        bytes: 0,
        firstSeen: now,
        lastSeen: now,
      },
      lines: [],
    };
    streams.set(name, stream);
  }
  stream.lines.push(...lines);
  stream.info.events += lines.length;
  stream.info.bytes += lines.reduce((sum, l) => sum + l.length + 1, 0);
  stream.info.lastSeen = now;
  revision++;
}

/* ── Simulated senders ───────────────────────────────────────────────────── */

const T0 = Date.UTC(2026, 10, 3, 9, 30, 0);
let request = 0;
const hex = (n: number, size: number) => n.toString(16).padStart(size, '0');

function seqEvents(i: number, at: number): string[] {
  const trace = `7c2e${hex(i, 28)}`;
  const base = { RequestId: `0HN7M3${hex(i, 6).toUpperCase()}`, '@tr': trace };
  const slow = i % 5 === 4;
  return [
    JSON.stringify({
      '@t': new Date(at).toISOString(),
      '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
      RequestMethod: 'GET',
      RequestPath: `/api/products/${10 + (i % 7)}`,
      StatusCode: 200,
      Elapsed: slow ? 812.4 : 14.2 + (i % 9),
      SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
      ...base,
    }),
    ...(slow
      ? [
          JSON.stringify({
            '@t': new Date(at + 2).toISOString(),
            '@l': 'Warning',
            '@mt': 'Catalogue cache missed for product {ProductId}: read from SQL',
            ProductId: 10 + (i % 7),
            SourceContext: 'Contoso.Shop.Api.Services.CatalogueCache',
            ...base,
          }),
        ]
      : []),
  ];
}

function syslogLine(i: number, at: number): string {
  const severity = i % 11 === 10 ? 4 : 6;
  const pri = 16 * 8 + severity;
  const status = severity === 4 ? 502 : 200;
  return `<${pri}>1 ${new Date(at).toISOString()} proxy-01 nginx 2211 - - 10.0.4.${20 + (i % 9)} "GET /api/products HTTP/1.1" ${status} ${512 + i * 3} rt=0.0${(i % 8) + 1}`;
}

/** One request of the front-end through the API: its spans and logs (OTLP JSON, as the kit writes them). */
export function otelTrace(i: number, at: number): string[] {
  const trace = `4f1a${hex(i, 28)}`;
  const span = (n: number) => `${hex(i, 8)}${hex(n, 8)}`;
  const failed = i % 4 === 3;
  const common = { traceId: trace, service: 'contoso-shop', 'service.version': '1.4.0' };
  const lines: Record<string, unknown>[] = [
    {
      timestamp: at,
      level: failed ? 'ERROR' : 'INFO',
      logger: 'Microsoft.AspNetCore',
      message: 'POST /api/orders',
      type: 'span',
      name: 'POST /api/orders',
      kind: 'server',
      operation: 'http',
      duration: failed ? 96.4 : 148.7,
      status: failed ? 'error' : '',
      spanId: span(1),
      'http.request.method': 'POST',
      'http.route': '/api/orders',
      'http.response.status_code': failed ? 500 : 201,
      ...common,
    },
    {
      timestamp: at + 4,
      level: 'INFO',
      logger: 'Contoso.Shop.Api.Controllers.OrdersController',
      message: `Creating order for customer ${100 + (i % 13)}`,
      spanId: span(1),
      ...common,
    },
    {
      timestamp: at + 6,
      level: 'INFO',
      logger: 'OpenTelemetry.Instrumentation.EntityFrameworkCore',
      message:
        'SELECT [p].[Id], [p].[Price], [p].[Stock] FROM [Products] AS [p] WHERE [p].[Id] IN (@p0, @p1)',
      type: 'span',
      name: 'shop',
      kind: 'client',
      operation: 'db',
      duration: 11.3,
      status: '',
      spanId: span(2),
      parentSpanId: span(1),
      'db.system': 'mssql',
      'db.name': 'shop',
      ...common,
    },
    {
      timestamp: at + 21,
      level: failed ? 'ERROR' : 'INFO',
      logger: 'System.Net.Http.HttpClient',
      message: 'POST https://payments.contoso.test/v2/charges',
      type: 'span',
      name: 'POST',
      kind: 'client',
      operation: 'http',
      duration: failed ? 61.9 : 92.5,
      status: failed ? 'error' : '',
      spanId: span(3),
      parentSpanId: span(1),
      'http.response.status_code': failed ? 503 : 200,
      'server.address': 'payments.contoso.test',
      ...common,
    },
  ];
  if (failed)
    lines.push({
      timestamp: at + 84,
      level: 'ERROR',
      logger: 'Contoso.Shop.Api.Services.PaymentService',
      message: 'Payment refused: the payment service is unavailable (503)',
      exception:
        'System.Net.Http.HttpRequestException: Response status code does not indicate success: 503 (Service Unavailable).\n   at Contoso.Shop.Api.Services.PaymentService.PayAsync(Order order) in /demo/contoso-shop/src/Contoso.Shop.Api/Services/PaymentService.cs:line 42',
      spanId: span(3),
      ...common,
    });
  else
    lines.push(
      {
        timestamp: at + 116,
        level: 'INFO',
        logger: 'OpenTelemetry.Instrumentation.EntityFrameworkCore',
        message:
          'INSERT INTO [Orders] ([CustomerId], [Total]) OUTPUT INSERTED.[Id] VALUES (@p0, @p1)',
        type: 'span',
        name: 'shop',
        kind: 'client',
        operation: 'db',
        duration: 24.8,
        status: '',
        spanId: span(4),
        parentSpanId: span(1),
        'db.system': 'mssql',
        ...common,
      },
      {
        timestamp: at + 142,
        level: 'INFO',
        logger: 'Contoso.Shop.Api.Controllers.OrdersController',
        message: `Order ${4200 + i} created`,
        spanId: span(1),
        ...common,
      },
    );
  return lines.map((l) => JSON.stringify(l));
}

let timer: ReturnType<typeof setInterval> | undefined;
let settings: IngestSettings | null = null;

/** Writes what the senders would have sent by now (one tick of 2 s). */
function tick() {
  if (!settings) return;
  request++;
  const at = T0 + request * 2_000;
  if (settings.http !== null)
    append('Contoso.Shop.Api', 'http', '127.0.0.1:52144', 'json', seqEvents(request, at));
  if (settings.syslog !== null)
    append('syslog-10.0.4.12', 'udp', '10.0.4.12:39012', 'syslog5424', [
      syslogLine(request * 2, at + 300),
      syslogLine(request * 2 + 1, at + 1_100),
    ]);
  if (settings.otlp !== null && request % 2 === 0)
    append('otel-contoso-shop', 'otlp', '127.0.0.1:52190', 'json', otelTrace(request / 2, at));
  for (const session of sessions.values())
    if (session.running && session.kind === 'sql')
      append(session.stream, 'http', '127.0.0.1:52201', 'json', [
        JSON.stringify({
          '@t': new Date(at).toISOString(),
          '@mt': 'Executed DbCommand ({Elapsed} ms) {CommandText}',
          Elapsed: 3 + (request % 6),
          CommandText: 'SELECT TOP(1) [o].[Id] FROM [Orders] AS [o] WHERE [o].[Id] = @p0',
          SourceContext: 'Microsoft.EntityFrameworkCore.Database.Command',
        }),
      ]);
}

const listening = (s: IngestSettings | null): IngestStatus => {
  const host = s?.network ? '0.0.0.0' : '127.0.0.1';
  const at = (port: number | null | undefined) =>
    port === null || port === undefined ? null : `${host}:${port}`;
  return {
    http: at(s?.http),
    udp: at(s?.udp),
    syslog: at(s?.syslog),
    syslogTcp: at(s?.syslog),
    otlp: at(s?.otlp),
    error: null,
    failures: [],
  };
};

/* ── .NET companion ──────────────────────────────────────────────────────── */

const sessions = new Map<number, CompanionSession>();
let nextSession = 1;

const PROCESSES: DotnetProcessInfo[] = [
  {
    pid: 48211,
    name: 'Contoso.Shop.Api',
    commandLine:
      'dotnet /demo/contoso-shop/src/Contoso.Shop.Api/bin/Debug/net8.0/Contoso.Shop.Api.dll',
  },
  { pid: 48377, name: 'Contoso.Shop.Worker', commandLine: 'Contoso.Shop.Worker.exe' },
];

const ingestOff = () => ({ code: 'ingest-off' });

export const demoLogSources = {
  async configure(next: IngestSettings): Promise<IngestStatus> {
    const on =
      next.http !== null || next.udp !== null || next.syslog !== null || next.otlp !== null;
    settings = on ? next : null;
    if (on && !timer) {
      // A few requests already received when the panel opens.
      for (let i = 0; i < 6; i++) tick();
      timer = setInterval(tick, 2_000);
    } else if (!on && timer) {
      clearInterval(timer);
      timer = undefined;
    }
    return listening(settings);
  },
  async status(): Promise<IngestStatus> {
    return listening(settings);
  },
  async streams(): Promise<LogStreamInfo[]> {
    return [...streams.values()].map((s) => ({ ...s.info }));
  },
  async removeStream(name: string) {
    const removed = streams.delete(name);
    if (removed) revision++;
    return removed;
  },
  async processes(): Promise<DotnetProcessInfo[]> {
    return PROCESSES;
  },
  async profile(_path: string, pid: number, name: string): Promise<CompanionSession> {
    if (settings?.http == null) throw ingestOff();
    const session: CompanionSession = {
      id: nextSession++,
      kind: 'profiler',
      name,
      pid,
      stream: `profile-${name}-${pid}`,
      running: true,
      message: `Profiling ${name} (${pid}): windows of 2 s sent to the HTTP reception.`,
    };
    sessions.set(session.id, session);
    return session;
  },
  async launch(_path: string, request: SqlLaunchRequest): Promise<CompanionSession> {
    if (settings?.http == null) throw ingestOff();
    const name =
      request.target
        .replace(/[/\\]+$/, '')
        .split(/[/\\]/)
        .pop()
        ?.replace(/\.(csproj|dll|exe)$/i, '') || 'app';
    const session: CompanionSession = {
      id: nextSession++,
      kind: 'sql',
      name,
      target: request.target,
      stream: `sql-${name}`,
      ...(request.console ? { console: `console-${name}` } : {}),
      running: true,
      message: `Started ${request.target} with SQL capture.`,
    };
    sessions.set(session.id, session);
    return session;
  },
  async stop(id: number) {
    const session = sessions.get(id);
    if (session) sessions.set(id, { ...session, running: false, message: 'Stopped.' });
  },
  async sessions(): Promise<CompanionSession[]> {
    return [...sessions.values()];
  },
};
