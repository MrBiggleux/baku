// Profiler (ADR 0012): what the panel shows from the diagnostics host's data. Pure, tested in
// profiler.test.ts:
// - the live counters worth a card (CPU, memory, GC, exceptions, thread pool, contention), with
//   their values in readable units;
// - the comparison of two GC heap snapshots (growth by type) and the types that look like a
//   leak;
// - the hot spots of a CPU profile (self and total time by method), its flame graph input;
// - the compact summaries given to the AI (never a whole profile or heap: top lists only).
import type { CounterSeries, CpuProfile, DiagProcess, HeapSnapshot } from './types';

/** The counters shown as cards, in this order (System.Runtime names). */
export const KEY_COUNTERS = [
  'cpu-usage',
  'working-set',
  'gc-heap-size',
  'alloc-rate',
  'time-in-gc',
  'gen-0-gc-count',
  'gen-1-gc-count',
  'gen-2-gc-count',
  'exception-count',
  'threadpool-thread-count',
  'threadpool-queue-length',
  'monitor-lock-contention-count',
] as const;
export type KeyCounter = (typeof KEY_COUNTERS)[number];

/** How a counter's value reads: a share, megabytes, bytes per second or a count. */
export type CounterFormat = 'percent' | 'megabytes' | 'bytesPerSecond' | 'count';

export function counterFormat(name: string): CounterFormat {
  if (name === 'cpu-usage' || name === 'time-in-gc') return 'percent';
  if (name === 'working-set' || name === 'gc-heap-size') return 'megabytes';
  if (name === 'alloc-rate') return 'bytesPerSecond';
  return 'count';
}

/** A value in its unit, for a card or a table (`12.4 %`, `128 MB`, `9.1 MB/s`, `3`). */
export function formatCounter(name: string, value: number, locale: string): string {
  const number = (n: number, digits: number) =>
    n.toLocaleString(locale, { maximumFractionDigits: digits });
  switch (counterFormat(name)) {
    case 'percent':
      return `${number(value, 1)} %`;
    case 'megabytes':
      return `${number(value, value < 10 ? 1 : 0)} MB`;
    case 'bytesPerSecond':
      return formatBytes(value, locale) + '/s';
    default:
      return number(value, 0);
  }
}

/** `1536` → `1.5 KB`, in powers of 1024. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.abs(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = value.toLocaleString(locale, { maximumFractionDigits: value < 10 && unit ? 1 : 0 });
  return `${bytes < 0 ? '−' : ''}${text} ${units[unit]}`;
}

/** The key counters found in a read, in the order of `KEY_COUNTERS`. */
export function keyCounters(series: readonly CounterSeries[]): CounterSeries[] {
  const byName = new Map(
    series.filter((s) => s.provider === 'System.Runtime').map((s) => [s.name, s]),
  );
  return KEY_COUNTERS.flatMap((name) => byName.get(name) ?? []);
}

/** The trend of a series over its last minute: the slope per minute of a least-squares line. */
export function trendPerMinute(points: readonly [number, number][]): number {
  const recent = points.slice(-60);
  if (recent.length < 5) return 0;
  const n = recent.length;
  const mx = recent.reduce((s, [t]) => s + t, 0) / n;
  const my = recent.reduce((s, [, v]) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (const [t, v] of recent) {
    num += (t - mx) * (v - my);
    den += (t - mx) ** 2;
  }
  return den ? (num / den) * 60 : 0;
}

/** The SVG path of a sparkline (`width` × `height`, the values scaled to the series' range). */
export function sparkline(
  points: readonly [number, number][],
  width: number,
  height: number,
): string {
  if (points.length < 2) return '';
  const values = points.map(([, v]) => v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const t0 = points[0][0];
  const span = points[points.length - 1][0] - t0 || 1;
  return points
    .map(([t, v], i) => {
      const x = ((t - t0) / span) * width;
      const y = height - ((v - min) / range) * (height - 2) - 1;
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** One type of a snapshot comparison. */
export interface TypeGrowth {
  type: string;
  module: string;
  countBefore: number;
  countAfter: number;
  bytesBefore: number;
  bytesAfter: number;
  countDelta: number;
  bytesDelta: number;
}

/** The types of two snapshots, the largest growth in bytes first (unchanged types left out). */
export function compareSnapshots(before: HeapSnapshot, after: HeapSnapshot): TypeGrowth[] {
  const rows = new Map<string, TypeGrowth>();
  const row = (type: string, module: string) => {
    const key = `${module}\n${type}`;
    let found = rows.get(key);
    if (!found) {
      found = {
        type,
        module,
        countBefore: 0,
        countAfter: 0,
        bytesBefore: 0,
        bytesAfter: 0,
        countDelta: 0,
        bytesDelta: 0,
      };
      rows.set(key, found);
    }
    return found;
  };
  for (const t of before.types)
    Object.assign(row(t.type, t.module), { countBefore: t.count, bytesBefore: t.bytes });
  for (const t of after.types)
    Object.assign(row(t.type, t.module), { countAfter: t.count, bytesAfter: t.bytes });
  return [...rows.values()]
    .map((r) => ({
      ...r,
      countDelta: r.countAfter - r.countBefore,
      bytesDelta: r.bytesAfter - r.bytesBefore,
    }))
    .filter((r) => r.countDelta !== 0 || r.bytesDelta !== 0)
    .sort((a, b) => b.bytesDelta - a.bytesDelta || b.countDelta - a.countDelta);
}

/**
 * Types that look like a leak: more objects in the second snapshot, at least 5 % of the heap's
 * growth, and not only the framework's buffers when an application type grows with them (the
 * application type is the one to look at). Biggest first, at most `limit`.
 */
export function leakSuspects(growth: readonly TypeGrowth[], limit = 8): TypeGrowth[] {
  const total = growth.reduce((sum, r) => sum + Math.max(0, r.bytesDelta), 0);
  if (total <= 0) return [];
  const growing = growth.filter((r) => r.countDelta > 0 && r.bytesDelta >= total * 0.05);
  const framework = (r: TypeGrowth) => /^(System|Microsoft)\./.test(r.type);
  const application = growing.filter((r) => !framework(r));
  return [...application, ...growing.filter(framework)].slice(0, limit);
}

/** A method of a CPU profile: its own time and its time with what it calls. */
export interface Hotspot {
  name: string;
  self: number;
  total: number;
  /** Share of the profile, 0–1. */
  selfShare: number;
  totalShare: number;
}

/** Folded stack → frames (`a;b;c`, root first). */
export const framesOf = (stack: string) => stack.split(';').filter(Boolean);

/** Hot spots of a profile (weight in ms), by self time then total time, at most `limit`. */
export function hotspots(profile: Pick<CpuProfile, 'stacks'>, limit = 25): Hotspot[] {
  const self = new Map<string, number>();
  const total = new Map<string, number>();
  let sum = 0;
  for (const { frames, weight } of profile.stacks) {
    const list = framesOf(frames);
    if (!list.length) continue;
    sum += weight;
    const leaf = list[list.length - 1];
    self.set(leaf, (self.get(leaf) ?? 0) + weight);
    for (const name of new Set(list)) total.set(name, (total.get(name) ?? 0) + weight);
  }
  if (!sum) return [];
  return [...total.entries()]
    .map(([name, t]) => ({
      name,
      self: self.get(name) ?? 0,
      total: t,
      selfShare: (self.get(name) ?? 0) / sum,
      totalShare: t / sum,
    }))
    .sort((a, b) => b.self - a.self || b.total - a.total)
    .slice(0, limit);
}

/** Input of the kit's `flameFromSamples`. */
export const flameSamples = (profile: Pick<CpuProfile, 'stacks'>) =>
  profile.stacks.map((s) => ({ frames: framesOf(s.frames), weight: s.weight, count: s.samples }));

/** Methods of the application (not the runtime, the framework or `[external]`). */
export const isApplicationFrame = (name: string) =>
  !/^(System|Microsoft|Interop|\[)/.test(name) && name.includes('.');

const percent = (share: number) => `${(share * 100).toFixed(1)} %`;
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

/**
 * What the AI gets for a CPU profile: the application's hot spots and its heaviest stacks
 * (shortened to their application frames), never the whole profile.
 */
export function cpuSummary(profile: CpuProfile): string {
  const spots = hotspots(profile, 40);
  const app = spots.filter((s) => isApplicationFrame(s.name)).slice(0, 15);
  const stacks = profile.stacks.slice(0, 8).map((s) => {
    const frames = framesOf(s.frames);
    const kept = frames.filter(isApplicationFrame);
    return `- ${percent(
      s.weight /
        Math.max(
          1,
          profile.stacks.reduce((n, x) => n + x.weight, 0),
        ),
    )}: ${(kept.length ? kept : frames.slice(-3)).join(' → ')}`;
  });
  return [
    `Process ${profile.process} (pid ${profile.pid}), ${profile.seconds.toFixed(0)} s sampled, ${profile.samples} samples.`,
    '',
    'Hot spots of the application (self time, total time):',
    ...app.map((s) => `- ${s.name}: self ${percent(s.selfShare)}, total ${percent(s.totalShare)}`),
    '',
    'Top methods overall (self time):',
    ...spots.slice(0, 10).map((s) => `- ${s.name}: ${percent(s.selfShare)}`),
    '',
    'Heaviest stacks (application frames):',
    ...stacks,
  ].join('\n');
}

/** What the AI gets for a memory comparison: the growth, the suspects, the counters' trend. */
export function memorySummary(
  before: HeapSnapshot,
  after: HeapSnapshot,
  growth: readonly TypeGrowth[],
  heapTrendMbPerMinute?: number,
): string {
  const seconds = (Date.parse(after.timeUtc) - Date.parse(before.timeUtc)) / 1000;
  const suspects = leakSuspects(growth);
  return [
    `Process ${after.process} (pid ${after.pid}): two GC heap snapshots ${seconds.toFixed(0)} s apart.`,
    `Heap: ${mb(before.totalBytes)} → ${mb(after.totalBytes)} (${before.objects} → ${after.objects} objects)${after.sampled ? ', sampled (estimates)' : ''}.`,
    ...(heapTrendMbPerMinute !== undefined
      ? [
          `GC heap size trend over the last minute: ${heapTrendMbPerMinute >= 0 ? '+' : ''}${heapTrendMbPerMinute.toFixed(1)} MB/min.`,
        ]
      : []),
    '',
    'Types that grew the most (count before → after, bytes before → after):',
    ...growth
      .slice(0, 20)
      .map(
        (r) =>
          `- ${r.type} [${r.module}]: ${r.countBefore} → ${r.countAfter}, ${mb(r.bytesBefore)} → ${mb(r.bytesAfter)}`,
      ),
    '',
    `Leak suspects: ${suspects.map((s) => s.type).join(', ') || 'none'}.`,
  ].join('\n');
}

/** A program "Run without debugging" started (store/run.ts): its name and command. */
export interface StartedProgram {
  name: string;
  program?: string;
  args?: readonly string[];
}

const baseName = (path: string) =>
  (path.split(/[\\/]/).pop() ?? path).replace(/\.(dll|exe)$/i, '').toLowerCase();

/**
 * The .NET process of a program Baku started, to profile it as soon as it runs: a process named
 * like the program (an apphost: `Shop.Api`), or whose command line holds its assembly
 * (`dotnet Shop.Api.dll`); one that was not running before the start wins.
 */
export function findStartedProcess(
  processes: readonly DiagProcess[],
  before: ReadonlySet<number>,
  programs: readonly StartedProgram[],
): DiagProcess | null {
  const names = new Set<string>();
  for (const program of programs) {
    names.add(program.name.toLowerCase());
    if (program.program && !/^dotnet(\.exe)?$/i.test(baseName(program.program)))
      names.add(baseName(program.program));
    for (const arg of program.args ?? []) if (/\.(dll|exe)$/i.test(arg)) names.add(baseName(arg));
  }
  const matches = (process: DiagProcess) =>
    names.has(process.name.toLowerCase()) ||
    process.commandLine
      .split(/\s+/)
      .some((part) => /\.(dll|exe)"?$/i.test(part) && names.has(baseName(part.replace(/"/g, ''))));
  const found = processes.filter(matches);
  return found.find((p) => !before.has(p.pid)) ?? found[0] ?? null;
}

/**
 * What a .NET process is, from its command line: an application, or one of the tools that run
 * next to it (MSBuild nodes kept for reuse, the compiler server, language servers, Baku's own
 * hosts, test hosts, the .NET CLI). The picker names them and hides the tools by default.
 */
export type ProcessRole =
  | 'app'
  | 'msbuild-node'
  | 'msbuild'
  | 'compiler-server'
  | 'csharp-server'
  | 'razor-server'
  | 'baku'
  | 'test-host'
  | 'watch'
  | 'cli';

export interface ProcessDescription {
  role: ProcessRole;
  /** A tool rather than the user's program. */
  tool: boolean;
  /** What it runs: the application's name, or the assembly of a tool. */
  label: string;
}

/** The assembly a command line starts (`dotnet App.dll`, `App.exe`), without folder or extension. */
function assemblyOf(commandLine: string): string | null {
  for (const part of commandLine.match(/"[^"]+"|\S+/g) ?? []) {
    const clean = part.replace(/"/g, '');
    if (/\.(dll|exe)$/i.test(clean) && !/(^|[\\/])dotnet(\.exe)?$/i.test(clean))
      return (clean.split(/[\\/]/).pop() ?? clean).replace(/\.(dll|exe)$/i, '');
  }
  return null;
}

export function describeProcess(
  process: Pick<DiagProcess, 'name' | 'commandLine'>,
): ProcessDescription {
  const line = process.commandLine.toLowerCase();
  const assembly = assemblyOf(process.commandLine);
  const tool = (role: ProcessRole): ProcessDescription => ({
    role,
    tool: true,
    label: assembly ?? process.name,
  });
  if (/msbuild\.dll/.test(line))
    return tool(/[-/]nodemode:/.test(line) ? 'msbuild-node' : 'msbuild');
  if (/vbcscompiler\.dll/.test(line)) return tool('compiler-server');
  if (/microsoft\.codeanalysis\.languageserver/.test(line)) return tool('csharp-server');
  if (/rzls|razor\.languageserver/.test(line)) return tool('razor-server');
  if (/[\\/ ]baku\.[\w.]+\.dll|bestiaire\.diagnostics/.test(line)) return tool('baku');
  if (/testhost|vstest\.console|microsoft\.testplatform/.test(line)) return tool('test-host');
  if (/dotnet-watch/.test(line)) return tool('watch');
  if (/[\\/]sdk[\\/][^\\/]+[\\/]dotnet\.dll/.test(line)) return tool('cli');
  const name = process.name.toLowerCase().replace(/\.exe$/, '');
  return {
    role: 'app',
    tool: false,
    label: name === 'dotnet' ? (assembly ?? process.name) : process.name,
  };
}

/** When a process started: its time (with the day when not today) and how long ago. */
export function startedText(
  started: number,
  locale: string,
  now = Date.now(),
): { time: string; ago: string } {
  const date = new Date(started);
  const today = new Date(now).toDateString() === date.toDateString();
  const time = new Intl.DateTimeFormat(locale, {
    ...(today ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
  const seconds = Math.max(0, Math.round((now - started) / 1000));
  const [unit, size]: [Intl.RelativeTimeFormatUnit, number] =
    seconds >= 86_400
      ? ['day', 86_400]
      : seconds >= 3600
        ? ['hour', 3600]
        : seconds >= 60
          ? ['minute', 60]
          : ['second', 1];
  const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    -Math.floor(seconds / size),
    unit,
  );
  return { time, ago };
}

/** Applications newest first (the one just started on top); without a start time, last. */
export const byNewest = (a: { started?: number }, b: { started?: number }) =>
  (b.started ?? 0) - (a.started ?? 0);

/** Meters of .NET 8 and later worth following (`System.Diagnostics.Metrics`), offered first. */
export const METER_SUGGESTIONS = [
  'Microsoft.AspNetCore.Hosting',
  'Microsoft.AspNetCore.Server.Kestrel',
  'Microsoft.AspNetCore.Routing',
  'Microsoft.AspNetCore.Diagnostics',
  'Microsoft.AspNetCore.RateLimiting',
  'System.Net.Http',
  'System.Net.NameResolution',
  'Microsoft.EntityFrameworkCore',
  'Microsoft.Extensions.Diagnostics.ResourceMonitoring',
  'System.Runtime',
] as const;

/** Series of the meters (not the `System.Runtime` EventCounters), by meter, instrument and tags. */
export function metricSeries(series: readonly CounterSeries[]): CounterSeries[] {
  return series
    .filter((s) => s.provider !== 'System.Runtime' || s.name.includes('.'))
    .sort(
      (a, b) =>
        a.provider.localeCompare(b.provider) ||
        a.name.localeCompare(b.name) ||
        (a.tags ?? '').localeCompare(b.tags ?? ''),
    );
}

/** Tags shown first in a metric's label (a route and a status tell a series apart). */
const TAG_ORDER = [
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'error.type',
  'server.address',
  'db.system',
  'network.protocol.version',
];

/** The values of a series' tags that tell it apart (`GET /api/orders 200`), three at most. */
export function metricTags(tags: string | undefined): string {
  if (!tags) return '';
  const pairs = tags.split(',').map((pair) => {
    const at = pair.indexOf('=');
    return at < 0 ? ['', pair] : [pair.slice(0, at), pair.slice(at + 1)];
  });
  const rank = (key: string) => {
    const index = TAG_ORDER.indexOf(key);
    return index < 0 ? TAG_ORDER.length : index;
  };
  return pairs
    .filter(([, value]) => value !== '')
    .sort(([a], [b]) => rank(a) - rank(b))
    .slice(0, 3)
    .map(([, value]) => value)
    .join(' ');
}

/**
 * A meter's value in its unit (UCUM, as .NET writes it): seconds as ms below a second, bytes
 * (`By`), `{request}` and the like as a plain number; a counter's rate per second; a
 * histogram's value is its 95th percentile (the host's choice).
 */
export function formatMetric(series: CounterSeries, value: number, locale: string): string {
  const number = (n: number, digits: number) =>
    n.toLocaleString(locale, { maximumFractionDigits: digits });
  const unit = series.unit;
  const rate = series.kind === 'Rate' ? '/s' : '';
  if (unit === 's')
    return value < 1
      ? `${number(value * 1000, value < 0.01 ? 2 : 1)} ms${rate}`
      : `${number(value, 2)} s${rate}`;
  if (unit === 'ms') return `${number(value, 1)} ms${rate}`;
  if (unit === 'By') return formatBytes(value, locale) + rate;
  if (unit === '%' || unit === '1') return `${number(unit === '1' ? value * 100 : value, 1)} %`;
  const label = /^\{.*\}$/.test(unit) || !unit ? '' : ` ${unit}`;
  return `${number(value, value < 10 ? 2 : 0)}${label}${rate}`;
}
