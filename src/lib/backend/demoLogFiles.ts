/*
 * Log files of the demo workspace Contoso.Shop (issue #57), loaded with the first one opened:
 * the API's Serilog file sinks, in compact JSON (`.clef`: request ids, trace ids, an exception
 * written by a container build, paths under `/src/…`) and in Serilog's text format (`.log`).
 * Fictitious data.
 */
import { ORDER_STACK } from './demoLogs';

const T0 = Date.UTC(2026, 10, 3, 8, 41, 0);
const at = (ms: number) => new Date(T0 + ms).toISOString();

/** Frames as a container build writes them (sources under `/src/`, not the workspace). */
const CONTAINER_STACK = ORDER_STACK.map((l) => l.replace(/\/demo\/contoso-shop\/src\//g, '/src/'));

const request = (n: number, trace: string) => ({
  RequestId: `0HN7KQ2B4J1QF:0000000${n}`,
  ConnectionId: '0HN7KQ2B4J1QF',
  '@tr': trace,
  '@sp': trace.slice(0, 16),
});

const CLEF_EVENTS: Record<string, unknown>[] = [
  {
    '@t': at(0),
    '@mt': 'Now listening on: {address}',
    address: 'http://[::]:8080',
    SourceContext: 'Microsoft.Hosting.Lifetime',
  },
  {
    '@t': at(12),
    '@mt': 'Application started. Press Ctrl+C to shut down.',
    SourceContext: 'Microsoft.Hosting.Lifetime',
  },
  {
    '@t': at(14),
    '@mt': 'Hosting environment: {EnvName}',
    EnvName: 'Production',
    SourceContext: 'Microsoft.Hosting.Lifetime',
  },
  {
    '@t': at(2_310),
    '@mt': 'Catalogue loaded from the database ({Count} products)',
    Count: 42,
    SourceContext: 'Contoso.Shop.Api.Controllers.ProductsController',
    RequestPath: '/api/products',
    ...request(1, '0af7651916cd43dd8448eb211c80319c'),
  },
  {
    '@t': at(2_338),
    '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
    RequestMethod: 'GET',
    RequestPath: '/api/products',
    StatusCode: 200,
    Elapsed: 38.4127,
    SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
    ...request(1, '0af7651916cd43dd8448eb211c80319c'),
  },
  {
    '@t': at(3_904),
    '@mt': 'Order {OrderId} created with {Count} lines',
    OrderId: '3f2b9c1e-7a44-4d0b-9a51-2c8e5b7d6f10',
    Count: 2,
    SourceContext: 'Contoso.Shop.Api.Controllers.OrdersController',
    RequestPath: '/api/orders',
    ...request(2, '4bf92f3577b34da6a3ce929d0e0e4736'),
  },
  {
    '@t': at(3_917),
    '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
    RequestMethod: 'POST',
    RequestPath: '/api/orders',
    StatusCode: 201,
    Elapsed: 61.0883,
    SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
    ...request(2, '4bf92f3577b34da6a3ce929d0e0e4736'),
  },
  {
    '@t': at(6_120),
    '@l': 'Warning',
    '@mt': 'Order line with quantity {Quantity} for product {ProductId}',
    Quantity: 0,
    ProductId: 17,
    SourceContext: 'Contoso.Shop.Api.Controllers.OrdersController',
    RequestPath: '/api/orders',
    ...request(3, '9a4c2d7e5f1b4c3a8e6d0b2f7a9c1e3d'),
  },
  {
    '@t': at(6_131),
    '@l': 'Error',
    '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
    '@x': CONTAINER_STACK.join('\n'),
    RequestMethod: 'POST',
    RequestPath: '/api/orders',
    StatusCode: 500,
    Elapsed: 12.7703,
    SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
    ...request(3, '9a4c2d7e5f1b4c3a8e6d0b2f7a9c1e3d'),
  },
  {
    '@t': at(9_402),
    '@l': 'Debug',
    '@mt':
      'Health check {HealthCheckName} completed after {ElapsedMilliseconds}ms with status {HealthStatus}',
    HealthCheckName: 'database',
    ElapsedMilliseconds: 3.1,
    HealthStatus: 'Healthy',
    SourceContext: 'Microsoft.Extensions.Diagnostics.HealthChecks.DefaultHealthCheckService',
  },
  {
    '@t': at(12_870),
    '@mt': 'HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms',
    RequestMethod: 'GET',
    RequestPath: '/api/orders/3f2b9c1e-7a44-4d0b-9a51-2c8e5b7d6f10',
    StatusCode: 200,
    Elapsed: 9.221,
    SourceContext: 'Serilog.AspNetCore.RequestLoggingMiddleware',
    ...request(4, '1c8e5b7d6f103f2b9c1e7a444d0b9a51'),
  },
];

const local = (ms: number) => {
  const d = new Date(T0 + ms);
  const p = (n: number, size = 2) => String(n).padStart(size, '0');
  return `2026-11-03 ${p(d.getUTCHours() + 1)}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)} +01:00`;
};

const SERILOG_LINES = [
  `${local(0)} [INF] Now listening on: http://[::]:8080`,
  `${local(12)} [INF] Application started. Press Ctrl+C to shut down.`,
  `${local(2_338)} [INF] HTTP GET /api/products responded 200 in 38.4127 ms`,
  `${local(3_917)} [INF] HTTP POST /api/orders responded 201 in 61.0883 ms`,
  `${local(6_120)} [WRN] Order line with quantity 0 for product 17`,
  `${local(6_131)} [ERR] HTTP POST /api/orders responded 500 in 12.7703 ms`,
  ...CONTAINER_STACK,
  `${local(9_402)} [DBG] Health check database completed after 3.1ms with status Healthy`,
];

/**
 * The billing worker's Serilog file (issue #60: a second source of the Logs panel). Its machine's
 * clock is two minutes ahead: an offset of −2 minutes lines its events up with the API's.
 */
const WORKER_EVENTS: Record<string, unknown>[] = [
  [
    5_100,
    'Information',
    'Worker started, polling the order queue every {Interval}',
    { Interval: '00:00:02' },
  ],
  [6_400, 'Information', 'Order {OrderId} received from the queue', { OrderId: 4211 }],
  [
    6_520,
    'Information',
    'Invoice {InvoiceId} created for order {OrderId}',
    { InvoiceId: 'INV-2026-0912', OrderId: 4211 },
  ],
  [
    8_000,
    'Warning',
    'Order {OrderId} waited {Seconds} s in the queue',
    { OrderId: 4212, Seconds: 1.8 },
  ],
  [
    8_200,
    'Error',
    'Payment of order {OrderId} refused by the provider',
    {
      OrderId: 4212,
      '@x': 'Contoso.Billing.PaymentRefusedException: insufficient funds\n   at Contoso.Billing.Worker.ChargeAsync(Order order) in /src/Contoso.Billing/Worker.cs:line 88',
    },
  ],
  [9_900, 'Information', 'Order {OrderId} received from the queue', { OrderId: 4213 }],
].map(([ms, level, template, props]) => ({
  '@t': new Date(T0 + 120_000 + (ms as number)).toISOString(),
  ...(level !== 'Information' ? { '@l': level } : {}),
  '@mt': template,
  SourceContext: 'Contoso.Billing.Worker',
  ...(props as Record<string, unknown>),
}));

/** Contents by path relative to Contoso.Shop's root. */
export const DEMO_LOG_FILES: Record<string, string> = {
  'logs/api-20261103.clef': `${CLEF_EVENTS.map((e) => JSON.stringify(e)).join('\n')}\n`,
  'logs/api-20261103.log': `${SERILOG_LINES.join('\n')}\n`,
  'logs/worker-20261103.clef': `${WORKER_EVENTS.map((e) => JSON.stringify(e)).join('\n')}\n`,
};
