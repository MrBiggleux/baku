// Profiling in the demo engine (ADR 0012): two simulated .NET processes of Contoso.Shop, live
// counters computed from the time (the API's heap grows: a leak of order snapshots kept by an
// event handler), CPU samples of plausible stacks (a hot price calculation) and GC heap
// snapshots whose leaking types grow from one to the next.
import type {
  CounterRead,
  CounterSeries,
  CpuProfile,
  CpuStatus,
  DiagProcess,
  DiagUnsupported,
  GpuSample,
  HeapSnapshot,
} from '../types';

const API = 4242;
const WORKER = 4318;

/** When the demo started: the processes' start times are told from it. */
const LOADED = Date.now();
const MB = 1024 * 1024;
const minutesAgo = (n: number) => LOADED - n * 60_000;

/** Processes stopped from the profiler (gone from the list). */
const killed = new Set<number>();

/**
 * The .NET processes of the demo: the applications, and the tools a real machine shows next to
 * them while one builds and edits (MSBuild nodes kept for reuse, the compiler server, the C#
 * language server, Baku's workspace host), which the picker tells apart.
 */
export async function processes(): Promise<DiagProcess[]> {
  const all: DiagProcess[] = [
    {
      pid: API,
      name: 'Contoso.Shop.Api',
      memory: 249 * MB,
      started: minutesAgo(2),
      commandLine: 'dotnet Contoso.Shop.Api.dll --urls https://localhost:7091',
    },
    {
      pid: WORKER,
      name: 'Contoso.Shop.Worker',
      memory: 96 * MB,
      started: minutesAgo(41),
      commandLine: 'dotnet Contoso.Shop.Worker.dll',
    },
    {
      pid: 5310,
      name: 'dotnet',
      memory: 182 * MB,
      started: minutesAgo(18),
      commandLine:
        'dotnet /usr/share/dotnet/sdk/10.0.100/MSBuild.dll -maxcpucount -nodemode:1 -nodeReuse:true -low:false',
    },
    {
      pid: 5311,
      name: 'dotnet',
      memory: 175 * MB,
      started: minutesAgo(18),
      commandLine:
        'dotnet /usr/share/dotnet/sdk/10.0.100/MSBuild.dll -maxcpucount -nodemode:1 -nodeReuse:true -low:false',
    },
    {
      pid: 5322,
      name: 'dotnet',
      memory: 310 * MB,
      started: minutesAgo(18),
      commandLine:
        'dotnet /usr/share/dotnet/sdk/10.0.100/Roslyn/bincore/VBCSCompiler.dll "-pipename:Q9kK1x"',
    },
    {
      pid: 5340,
      name: 'dotnet',
      memory: 640 * MB,
      started: minutesAgo(55),
      commandLine:
        'dotnet /home/demo/.local/share/baku/tools/roslyn/Microsoft.CodeAnalysis.LanguageServer.dll --logLevel Information',
    },
    {
      pid: 5351,
      name: 'dotnet',
      memory: 88 * MB,
      started: minutesAgo(55),
      commandLine: 'dotnet /opt/baku/hosts/Baku.WorkspaceHost.dll --stdio',
    },
  ];
  return all.filter((p) => !killed.has(p.pid));
}

/** "Stop the process" in the demo: the process leaves the list. */
export async function kill(pid: number): Promise<void> {
  killed.add(pid);
}

/** The demo's .NET processes the profiler cannot follow: one of each kind of reason shown. */
export async function unsupported(supported: number[]): Promise<DiagUnsupported[]> {
  const seen: DiagUnsupported[] = [
    {
      pid: 6120,
      name: 'Tailspin.Intranet.Jobs',
      commandLine: 'C:\\Services\\Tailspin\\Tailspin.Intranet.Jobs.exe',
      reason: 'netfx',
    },
    {
      pid: 7344,
      name: 'Fabrikam.Ingest',
      commandLine: 'dotnet Fabrikam.Ingest.dll',
      reason: 'diagnostics-disabled',
    },
  ];
  return seen.filter((p) => !supported.includes(p.pid));
}

const sessions = new Map<string, { pid: number; started: number; meters?: string[] }>();
let next = 0;
const notFound = (pid: number) => ({
  code: 'diagnostics-failed',
  subject: 'processNotFound',
  detail: String(pid),
});

/** Counters of a demo process at a time (seconds since its start), the leak growing. */
function valuesAt(pid: number, t: number): Record<string, [number, string, string]> {
  const leak = pid === API ? 1.6 : 0.05;
  const wave = Math.sin(t / 7) * 0.5 + Math.sin(t / 2.3) * 0.5;
  const heap = 42 + leak * t + wave * 3;
  return {
    'cpu-usage': [Math.max(1, 12 + wave * 9 + (t % 11 === 0 ? 25 : 0)), 'CPU Usage', '%'],
    'working-set': [heap * 1.9 + 60, 'Working Set', 'MB'],
    'gc-heap-size': [heap, 'GC Heap Size', 'MB'],
    'alloc-rate': [(9 + wave * 3) * 1e6, 'Allocation Rate', 'B'],
    'gen-0-gc-count': [Math.max(0, Math.round(3 + wave * 2)), 'Gen 0 GC Count', ''],
    'gen-1-gc-count': [t % 9 === 0 ? 1 : 0, 'Gen 1 GC Count', ''],
    'gen-2-gc-count': [t % 30 === 0 ? 1 : 0, 'Gen 2 GC Count', ''],
    'time-in-gc': [
      Math.max(0, 2.5 + wave * 1.5 + leak * t * 0.02),
      '% Time in GC since last GC',
      '%',
    ],
    'exception-count': [t % 13 === 0 ? 2 : 0, 'Exception Count', ''],
    'threadpool-thread-count': [Math.round(9 + wave * 3), 'ThreadPool Thread Count', ''],
    'threadpool-queue-length': [Math.max(0, Math.round(wave * 4)), 'ThreadPool Queue Length', ''],
    'monitor-lock-contention-count': [
      Math.max(0, Math.round(1 + wave * 2)),
      'Monitor Lock Contention Count',
      '',
    ],
  };
}

export async function countersStart(pid: number, meters?: string[]) {
  if (pid !== API && pid !== WORKER) throw notFound(pid);
  const id = `c${++next}`;
  sessions.set(id, { pid, started: Date.now() / 1000 - 30, meters });
  return { id };
}

export async function countersRead(id: string): Promise<CounterRead> {
  const session = sessions.get(id);
  if (!session) throw { code: 'not-found', subject: id };
  const now = Math.floor(Date.now() / 1000);
  const start = Math.floor(session.started);
  const series = new Map<string, CounterSeries>();
  for (let t = Math.max(start, now - 300); t <= now; t++) {
    for (const [name, [value, displayName, unit]] of Object.entries(
      valuesAt(session.pid, t - start),
    )) {
      const entry = series.get(name) ?? {
        provider: 'System.Runtime',
        name,
        displayName,
        unit,
        kind: /count$|rate$/.test(name) && !name.startsWith('threadpool-thread') ? 'Rate' : 'Gauge',
        points: [],
      };
      entry.points.push([t, value]);
      series.set(name, entry);
    }
  }
  // Meters of the API (.NET 8 and later): its requests by route, Kestrel's connections.
  const metrics: [string, string, string, string, string, (t: number) => number][] = [
    [
      'Microsoft.AspNetCore.Hosting',
      'http.server.request.duration',
      's',
      'Histogram',
      'http.request.method=POST,http.response.status_code=201,http.route=api/orders',
      (t) => 0.18 + Math.sin(t / 5) * 0.04 + (t % 17 === 0 ? 0.4 : 0),
    ],
    [
      'Microsoft.AspNetCore.Hosting',
      'http.server.request.duration',
      's',
      'Histogram',
      'http.request.method=GET,http.response.status_code=200,http.route=api/orders',
      (t) => 0.035 + Math.sin(t / 3) * 0.01,
    ],
    [
      'Microsoft.AspNetCore.Hosting',
      'http.server.active_requests',
      '{request}',
      'UpDownCounter',
      'http.request.method=GET,url.scheme=https',
      (t) => Math.max(0, Math.round(3 + Math.sin(t / 2) * 3)),
    ],
    [
      'Microsoft.AspNetCore.Server.Kestrel',
      'kestrel.active_connections',
      '{connection}',
      'UpDownCounter',
      'network.transport=tcp,server.port=7091',
      (t) => Math.round(12 + Math.sin(t / 9) * 4),
    ],
  ];
  for (const [provider, name, unit, kind, tags, value] of metrics) {
    if (session.pid !== API || !session.meters?.includes(provider)) continue;
    const points: [number, number][] = [];
    for (let t = Math.max(start, now - 300); t <= now; t++) points.push([t, value(t - start)]);
    series.set(`${provider}/${name}[${tags}]`, {
      provider,
      name,
      displayName: '',
      unit,
      kind,
      tags,
      points,
    });
  }
  return { series: [...series.values()], ended: false, notices: [] };
}

export async function cpuStart(pid: number) {
  if (pid !== API && pid !== WORKER) throw notFound(pid);
  const id = `p${++next}`;
  sessions.set(id, { pid, started: Date.now() / 1000 });
  return { id };
}

export async function cpuStatus(id: string): Promise<CpuStatus> {
  const session = sessions.get(id);
  const seconds = session ? Date.now() / 1000 - session.started : 0;
  return {
    samples: Math.round(seconds * 1000),
    windows: Math.floor(seconds / 2),
    seconds,
    ended: false,
  };
}

const REQUEST =
  'System.Threading.ThreadPoolWorkQueue.Dispatch;Microsoft.AspNetCore.Server.Kestrel.Core.Internal.Http.HttpProtocol.ProcessRequestsAsync;Microsoft.AspNetCore.Routing.EndpointMiddleware.Invoke';
const STACKS: [string, number][] = [
  [
    `${REQUEST};Contoso.Shop.Api.Controllers.OrdersController.Post;Contoso.Shop.Domain.Orders.OrderService.PlaceOrder;Contoso.Shop.Domain.Pricing.PriceCalculator.Compute;System.Linq.Enumerable.ToList`,
    31,
  ],
  [
    `${REQUEST};Contoso.Shop.Api.Controllers.OrdersController.Post;Contoso.Shop.Domain.Orders.OrderService.PlaceOrder;Contoso.Shop.Domain.Pricing.PriceCalculator.Compute;Contoso.Shop.Domain.Pricing.PriceCalculator.ApplyDiscounts`,
    18,
  ],
  [
    `${REQUEST};Contoso.Shop.Api.Controllers.OrdersController.Post;Contoso.Shop.Domain.Orders.OrderService.PlaceOrder;Contoso.Shop.Infrastructure.OrderRepository.AddAsync;Microsoft.EntityFrameworkCore.DbContext.SaveChangesAsync`,
    14,
  ],
  [
    `${REQUEST};Contoso.Shop.Api.Controllers.OrdersController.Get;Contoso.Shop.Infrastructure.OrderRepository.ListAsync;Microsoft.EntityFrameworkCore.Query.Internal.QueryCompiler.Execute`,
    11,
  ],
  [
    `${REQUEST};Microsoft.AspNetCore.Mvc.Infrastructure.SystemTextJsonOutputFormatter.WriteResponseBodyAsync;System.Text.Json.JsonSerializer.SerializeAsync`,
    9,
  ],
  [
    `${REQUEST};Contoso.Shop.Api.Controllers.ProductsController.Get;Contoso.Shop.Domain.Products.ProductCatalog.Search;System.String.Contains`,
    6,
  ],
  [
    'System.Threading.TimerQueue.FireNextTimers;Contoso.Shop.Domain.Orders.OrderSnapshotCache.OnOrderPlaced;System.Collections.Generic.List`1.Add',
    5,
  ],
  ['System.GC.RunFinalizers', 3],
  ['[external]', 3],
];

export async function cpuStop(id: string): Promise<CpuProfile> {
  const session = sessions.get(id);
  sessions.delete(id);
  const seconds = session ? Date.now() / 1000 - session.started : 1;
  const samples = Math.round(seconds * 1000);
  return {
    process: session?.pid === WORKER ? 'Contoso.Shop.Worker' : 'Contoso.Shop.Api',
    pid: session?.pid ?? API,
    samples,
    windows: Math.max(1, Math.floor(seconds / 2)),
    seconds,
    stacks: STACKS.map(([frames, share]) => ({
      frames,
      samples: Math.round((samples * share) / 100),
      weight: Math.round(seconds * 10 * share) / 1,
    })),
  };
}

let snapshots = 0;
const TYPES: [string, string, number, number, number][] = [
  // type, module, base count, growth per snapshot, bytes per object
  ['System.String', 'System.Private.CoreLib', 48210, 900, 58],
  ['Contoso.Shop.Domain.Orders.OrderSnapshot', 'Contoso.Shop.Domain', 1200, 18500, 96],
  ['System.Byte[]', 'System.Private.CoreLib', 9650, 18400, 280],
  [
    'System.EventHandler<Contoso.Shop.Domain.Orders.OrderPlacedEventArgs>',
    'System.Private.CoreLib',
    40,
    1850,
    64,
  ],
  ['Contoso.Shop.Domain.Orders.OrderLine', 'Contoso.Shop.Domain', 6400, 40, 72],
  ['System.Object[]', 'System.Private.CoreLib', 5120, 60, 140],
  [
    'Microsoft.EntityFrameworkCore.ChangeTracking.Internal.InternalEntityEntry',
    'Microsoft.EntityFrameworkCore',
    3200,
    30,
    120,
  ],
  [
    'System.Collections.Generic.Dictionary<System.String, System.Object>',
    'System.Private.CoreLib',
    2100,
    10,
    80,
  ],
  ['System.Text.Json.JsonDocument', 'System.Text.Json', 410, -20, 160],
  ['System.Threading.Tasks.Task<System.Int32>', 'System.Private.CoreLib', 1900, 5, 64],
];

export async function gcdump(pid: number): Promise<HeapSnapshot> {
  if (pid !== API && pid !== WORKER) throw notFound(pid);
  await new Promise((resolve) => setTimeout(resolve, 600));
  const n = snapshots++;
  const growth = pid === API ? 1 : 0.02;
  const types = TYPES.map(([type, module, base, grow, size]) => {
    const count = Math.max(0, Math.round(base + grow * n * growth));
    return { type, module, count, bytes: count * size };
  }).sort((a, b) => b.bytes - a.bytes);
  return {
    path: `/home/dev/.cache/baku/snapshots/demo-${n}.gcdump`,
    process: pid === API ? 'Contoso.Shop.Api' : 'Contoso.Shop.Worker',
    pid,
    timeUtc: new Date().toISOString(),
    totalBytes: types.reduce((sum, t) => sum + t.bytes, 0),
    objects: types.reduce((sum, t) => sum + t.count, 0),
    sampled: false,
    types,
  };
}

/** The API renders charts server-side (a GPU in use); the worker uses none. */
export async function gpu(pid: number): Promise<GpuSample | null> {
  if (pid !== API) return null;
  const t = Date.now() / 1000;
  return {
    percent: Math.max(0, 14 + Math.sin(t / 4) * 9 + (Math.floor(t) % 13 === 0 ? 30 : 0)),
    perProcess: true,
    memoryMb: 182,
    source: 'windows',
  };
}

/** A CPU profile of the demo's Node side (contoso-ui's dev server rendering a page). */
export async function jsProfile(): Promise<CpuProfile> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  const stacks: [string, number][] = [
    [
      '(root);processTicksAndRejections;handleRequest src/server.ts;renderPage src/render.tsx;renderToString react-dom/server;OrderList src/OrderList.tsx;formatPrice src/format.ts',
      420,
    ],
    [
      '(root);processTicksAndRejections;handleRequest src/server.ts;renderPage src/render.tsx;renderToString react-dom/server;OrderList src/OrderList.tsx',
      160,
    ],
    [
      '(root);processTicksAndRejections;handleRequest src/server.ts;loadOrders src/api.ts;JSON.parse',
      210,
    ],
    ['(root);processTicksAndRejections;handleRequest src/server.ts;compress node:zlib', 90],
    ['(root);(garbage collector)', 70],
    ['(root);(idle)', 50],
  ];
  const samples = stacks.reduce((sum, [, n]) => sum + n, 0);
  return {
    process: 'contoso-ui (node)',
    pid: 0,
    samples,
    windows: 1,
    seconds: samples / 1000,
    stacks: stacks.map(([frames, n]) => ({ frames, samples: n, weight: n })),
  };
}
