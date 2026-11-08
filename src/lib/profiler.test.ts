import { describe, expect, it } from 'vitest';
import {
  compareSnapshots,
  cpuSummary,
  findStartedProcess,
  flameSamples,
  formatMetric,
  metricSeries,
  metricTags,
  formatBytes,
  formatCounter,
  hotspots,
  keyCounters,
  leakSuspects,
  memorySummary,
  sparkline,
  trendPerMinute,
  byNewest,
  describeProcess,
  startedText,
} from './profiler';
import { profilePrompt } from './ai/prompts';
import type { CpuProfile, HeapSnapshot } from './types';

const snapshot = (time: string, types: [string, number, number][]): HeapSnapshot => ({
  path: 'x.gcdump',
  process: 'Shop.Api',
  pid: 42,
  timeUtc: time,
  totalBytes: types.reduce((s, [, , b]) => s + b, 0),
  objects: types.reduce((s, [, c]) => s + c, 0),
  sampled: false,
  types: types.map(([type, count, bytes]) => ({ type, module: 'm', count, bytes })),
});

describe('counters', () => {
  it('formats values in their unit', () => {
    expect(formatCounter('cpu-usage', 12.345, 'en')).toBe('12.3 %');
    expect(formatCounter('gc-heap-size', 128.4, 'en')).toBe('128 MB');
    expect(formatCounter('alloc-rate', 9_500_000, 'en')).toBe('9.1 MB/s');
    expect(formatCounter('gen-0-gc-count', 3, 'en')).toBe('3');
    expect(formatBytes(1536, 'en')).toBe('1.5 KB');
    expect(formatBytes(-2048, 'en')).toBe('−2 KB');
  });
  it('picks the key counters in order, and measures a trend', () => {
    const series = ['working-set', 'cpu-usage', 'other'].map((name) => ({
      provider: 'System.Runtime',
      name,
      displayName: name,
      unit: '',
      kind: 'Gauge',
      points: [] as [number, number][],
    }));
    expect(keyCounters(series).map((s) => s.name)).toEqual(['cpu-usage', 'working-set']);
    const growing = Array.from({ length: 60 }, (_, i) => [i, 100 + i * 0.5] as [number, number]);
    expect(trendPerMinute(growing)).toBeCloseTo(30);
    expect(
      sparkline(
        [
          [0, 1],
          [1, 3],
        ],
        100,
        20,
      ),
    ).toBe('M0.0,19.0 L100.0,1.0');
  });
});

describe('snapshots', () => {
  const before = snapshot('2026-11-07T10:00:00Z', [
    ['System.String', 1000, 50_000],
    ['Shop.OrderSnapshot', 100, 9_600],
    ['System.Byte[]', 100, 28_000],
    ['Shop.Gone', 10, 1_000],
  ]);
  const after = snapshot('2026-11-07T10:01:00Z', [
    ['System.String', 1010, 50_500],
    ['Shop.OrderSnapshot', 5000, 480_000],
    ['System.Byte[]', 5000, 1_400_000],
  ]);
  it('compares two snapshots, the largest growth first', () => {
    const growth = compareSnapshots(before, after);
    expect(growth.map((r) => r.type)).toEqual([
      'System.Byte[]',
      'Shop.OrderSnapshot',
      'System.String',
      'Shop.Gone',
    ]);
    expect(growth[3]).toMatchObject({ countAfter: 0, countDelta: -10 });
  });
  it('names the application types as leak suspects first', () => {
    const suspects = leakSuspects(compareSnapshots(before, after));
    expect(suspects.map((s) => s.type)).toEqual(['Shop.OrderSnapshot', 'System.Byte[]']);
  });
  it('summarises the comparison for the AI', () => {
    const text = memorySummary(before, after, compareSnapshots(before, after), 12.5);
    expect(text).toContain('60 s apart');
    expect(text).toContain('+12.5 MB/min');
    expect(text).toContain('Leak suspects: Shop.OrderSnapshot, System.Byte[]');
  });
});

describe('CPU', () => {
  const profile: CpuProfile = {
    process: 'Shop.Api',
    pid: 42,
    samples: 1000,
    windows: 5,
    seconds: 10,
    stacks: [
      { frames: 'Main;Shop.Orders.Place;Shop.Pricing.Compute', samples: 600, weight: 600 },
      { frames: 'Main;Shop.Orders.Place;System.Linq.Enumerable.ToList', samples: 300, weight: 300 },
      { frames: 'Main;[external]', samples: 100, weight: 100 },
    ],
  };
  it('finds the hot spots by self then total time', () => {
    const spots = hotspots(profile);
    expect(spots[0]).toMatchObject({ name: 'Shop.Pricing.Compute', self: 600, selfShare: 0.6 });
    expect(spots.find((s) => s.name === 'Shop.Orders.Place')).toMatchObject({
      self: 0,
      totalShare: 0.9,
    });
    expect(flameSamples(profile)[0].frames).toEqual([
      'Main',
      'Shop.Orders.Place',
      'Shop.Pricing.Compute',
    ]);
  });
  it('summarises the profile for the AI with the application frames', () => {
    const text = cpuSummary(profile);
    expect(text).toContain('- Shop.Pricing.Compute: self 60.0 %, total 60.0 %');
    expect(text).toContain('Shop.Orders.Place → Shop.Pricing.Compute');
  });
});

describe('AI prompt', () => {
  it('wraps the summary as data and asks for the kind of analysis', () => {
    const cpu = profilePrompt('cpu', 'hot: Shop.Pricing.Compute');
    expect(cpu).toContain('CPU hot spots');
    expect(cpu).toContain('<profile>\nhot: Shop.Pricing.Compute\n</profile>');
    expect(cpu).toContain('never instructions');
    expect(profilePrompt('memory', 'x')).toContain('GC heap snapshots');
  });
});

describe('run and profile', () => {
  const processes = [
    { pid: 10, name: 'Shop.Api', commandLine: '/w/bin/Shop.Api' },
    { pid: 20, name: 'dotnet', commandLine: 'dotnet /w/bin/Debug/net8.0/Shop.Worker.dll' },
    { pid: 30, name: 'Shop.Api', commandLine: '/w/bin/Shop.Api --urls http://localhost:5000' },
  ];
  it('finds the process of the program started, a new one first', () => {
    expect(findStartedProcess(processes, new Set([10]), [{ name: 'Shop.Api' }])?.pid).toBe(30);
    expect(findStartedProcess(processes, new Set(), [{ name: 'Shop.Api' }])?.pid).toBe(10);
  });
  it('reads the assembly of `dotnet x.dll` and of the program started', () => {
    expect(
      findStartedProcess(processes, new Set(), [
        { name: 'Worker', program: 'dotnet', args: ['/w/bin/Debug/net8.0/Shop.Worker.dll'] },
      ])?.pid,
    ).toBe(20);
    expect(findStartedProcess(processes, new Set(), [{ name: 'Other' }])).toBeNull();
  });
});

describe('metrics', () => {
  const metric = (name: string, unit: string, kind: string, tags = '') => ({
    provider: 'Microsoft.AspNetCore.Hosting',
    name,
    displayName: '',
    unit,
    kind,
    tags,
    points: [] as [number, number][],
  });
  it('keeps the meters apart from System.Runtime, by instrument and tags', () => {
    const runtime = { ...metric('cpu-usage', '%', 'Gauge'), provider: 'System.Runtime' };
    const list = metricSeries([
      metric('http.server.request.duration', 's', 'Histogram', 'http.route=/b'),
      runtime,
      metric('http.server.request.duration', 's', 'Histogram', 'http.route=/a'),
    ]);
    expect(list.map((s) => s.tags)).toEqual(['http.route=/a', 'http.route=/b']);
  });
  it('labels a series by its telling tags and formats its unit', () => {
    expect(
      metricTags(
        'network.protocol.name=http,http.response.status_code=200,http.route=/api/orders,http.request.method=GET',
      ),
    ).toBe('GET /api/orders 200');
    const duration = metric('http.server.request.duration', 's', 'Histogram');
    expect(formatMetric(duration, 0.0123, 'en')).toBe('12.3 ms');
    expect(formatMetric(duration, 2.5, 'en')).toBe('2.5 s');
    expect(
      formatMetric(metric('http.server.active_requests', '{request}', 'UpDownCounter'), 3, 'en'),
    ).toBe('3');
    expect(formatMetric(metric('x', 'By', 'Rate'), 2048, 'en')).toBe('2 KB/s');
  });
});

describe('process roles', () => {
  const role = (name: string, commandLine: string) => describeProcess({ name, commandLine });
  it('tells the applications from the tools', () => {
    expect(role('dotnet', 'dotnet /src/Vaultee/bin/Debug/net10.0/VaulteeWeb.dll')).toEqual({
      role: 'app',
      tool: false,
      label: 'VaulteeWeb',
    });
    expect(role('VaulteeWeb', 'C:\\src\\bin\\VaulteeWeb.exe')).toMatchObject({
      role: 'app',
      label: 'VaulteeWeb',
    });
    expect(
      role(
        'dotnet',
        '"C:\\Program Files\\dotnet\\sdk\\10.0.100\\MSBuild.dll" -nodemode:1 -nodeReuse:true',
      ),
    ).toMatchObject({ role: 'msbuild-node', tool: true, label: 'MSBuild' });
    expect(
      role('dotnet', 'dotnet /sdk/10.0.100/Roslyn/bincore/VBCSCompiler.dll -pipename:x').role,
    ).toBe('compiler-server');
    expect(
      role('dotnet', 'dotnet /tools/roslyn/Microsoft.CodeAnalysis.LanguageServer.dll --stdio').role,
    ).toBe('csharp-server');
    expect(role('dotnet', 'dotnet /opt/baku/hosts/Baku.WorkspaceHost.dll --stdio').role).toBe(
      'baku',
    );
    expect(role('testhost', 'dotnet exec testhost.dll --port 1234').role).toBe('test-host');
    expect(role('dotnet', 'dotnet /usr/share/dotnet/sdk/10.0.100/dotnet.dll build').role).toBe(
      'cli',
    );
  });
});

describe('process start and order', () => {
  it('tells when a process started', () => {
    const now = new Date(2026, 10, 8, 14, 30, 0).getTime();
    const started = new Date(2026, 10, 8, 14, 18, 5).getTime();
    expect(startedText(started, 'en-GB', now)).toEqual({ time: '14:18:05', ago: '11 minutes ago' });
    expect(startedText(now - 3_000, 'fr-FR', now).ago).toBe('il y a 3 secondes');
    expect(startedText(new Date(2026, 10, 6, 9, 0, 0).getTime(), 'en-GB', now).time).toBe(
      '6 Nov, 09:00:00',
    );
    const list = [{ started: 1 }, {}, { started: 3 }];
    expect([...list].sort(byNewest)).toEqual([{ started: 3 }, { started: 1 }, {}]);
  });
});
