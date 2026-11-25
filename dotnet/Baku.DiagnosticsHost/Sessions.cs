using System.Collections.Concurrent;
using Baku.WorkspaceHost.Protocol;
using Bestiaire.Diagnostics;

namespace Baku.DiagnosticsHost;

/// <summary>
/// Running counter and CPU sessions, by id. A session runs on the thread pool until stopped (or
/// until its process ends: <c>ended</c>); Baku polls it.
/// </summary>
internal sealed class Sessions : IDisposable
{
    /// <summary>Points kept per counter series (10 minutes at one point a second).</summary>
    private const int MaxPoints = 600;

    private readonly ConcurrentDictionary<string, Session> running = new();
    private int next;

    private abstract class Session(int pid)
    {
        public int Pid { get; } = pid;
        public CancellationTokenSource Stop { get; } = new();
        public Task Task { get; set; } = Task.CompletedTask;
        public object? Error { get; set; }
        public List<object> Notices { get; } = [];
    }

    private sealed class CounterRun(int pid) : Session(pid)
    {
        public ConcurrentDictionary<string, Series> Series { get; } = new();
    }

    private sealed class Series(string provider, string name, string displayName, string unit, string kind, string tags)
    {
        public string Provider { get; } = provider;
        public string Name { get; } = name;
        public string DisplayName { get; } = displayName;
        public string Unit { get; } = unit;
        public string Kind { get; } = kind;
        /// <summary>Tags of a meter's series (`http.route=/api/orders,…`), empty without.</summary>
        public string Tags { get; } = tags;
        public Queue<double[]> Points { get; } = new();
    }

    private sealed class CpuRun(int pid) : Session(pid)
    {
        public string Process { get; set; } = "";
        public Dictionary<string, (long Samples, double Weight)> Stacks { get; } = new(StringComparer.Ordinal);
        public long Samples { get; set; }
        public int Windows { get; set; }
        public DateTime Started { get; } = DateTime.UtcNow;
    }

    /// <summary>
    /// The value plotted: a histogram's 95th percentile (`http.server.request.duration`: the
    /// slow requests), else its mean, else the value itself (a rate per interval, a gauge).
    /// </summary>
    private static double PointOf(CounterValue value)
    {
        if (value.Kind != CounterKind.Histogram) return value.Value;
        foreach (var quantile in value.Quantiles)
            if (Math.Abs(quantile.Percentile - 0.95) < 0.001) return quantile.Value;
        return value.Count is > 0 ? value.Value / value.Count.Value : 0;
    }

    private string NewId(string prefix) => $"{prefix}{Interlocked.Increment(ref next)}";

    private static HostError ErrorOf(Exception e) => e is DiagnosticsException d
        ? new HostError(d.Code, d.Subject, d.Detail)
        : new HostError("internal", null, e.Message);

    /// <summary>An error of a session (a kit code, or <c>internal</c>).</summary>
    private sealed record HostError(string Code, string? Subject, string? Detail);

    public object StartCounters(CountersStart request)
    {
        var run = new CounterRun(request.Pid);
        var id = NewId("c");
        var session = new CounterSession(new CounterOptions
        {
            Pid = request.Pid,
            IntervalSeconds = 1,
            EventCounterProviders = [CounterOptions.SystemRuntime],
            Meters = request.Meters ?? [],
        })
        {
            OnNotice = notice => { lock (run.Notices) run.Notices.Add(notice); },
        };
        run.Task = Task.Run(async () =>
        {
            try
            {
                await session.RunAsync(value =>
                {
                    if (value.Kind == CounterKind.Ended) return;
                    var key = string.IsNullOrEmpty(value.Tags) ? $"{value.Provider}/{value.Name}" : $"{value.Provider}/{value.Name}[{value.Tags}]";
                    var series = run.Series.GetOrAdd(key, _ => new Series(value.Provider, value.Name, value.DisplayName, value.Unit, value.Kind.ToString(), value.Tags));
                    var seconds = new DateTimeOffset(value.TimestampUtc).ToUnixTimeMilliseconds() / 1000.0;
                    lock (series.Points)
                    {
                        series.Points.Enqueue([seconds, PointOf(value)]);
                        while (series.Points.Count > MaxPoints) series.Points.Dequeue();
                    }
                }, run.Stop.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { }
            catch (Exception e) { run.Error = ErrorOf(e); }
        });
        running[id] = run;
        return new { id };
    }

    public object ReadCounters(string id)
    {
        if (!running.TryGetValue(id, out var session) || session is not CounterRun run)
            throw new RpcException(RpcErrorCodes.InvalidParams, $"no counter session {id}");
        var series = run.Series.Values
            .Select(s =>
            {
                double[][] points;
                lock (s.Points) points = s.Points.ToArray();
                return new { provider = s.Provider, name = s.Name, displayName = s.DisplayName, unit = s.Unit, kind = s.Kind, tags = s.Tags, points };
            })
            .OrderBy(s => s.provider, StringComparer.Ordinal)
            .ThenBy(s => s.name, StringComparer.Ordinal)
            .ToList();
        List<object> notices;
        lock (run.Notices) notices = [.. run.Notices];
        return new { series, ended = run.Task.IsCompleted, error = run.Error, notices };
    }

    public object StartCpu(int pid)
    {
        var run = new CpuRun(pid);
        var id = NewId("p");
        var profiler = new CpuProfiler(new CpuProfilerOptions { Pid = pid, Window = TimeSpan.FromSeconds(2) })
        {
            OnNotice = notice => { lock (run.Notices) run.Notices.Add(notice); },
        };
        run.Task = Task.Run(async () =>
        {
            try
            {
                await profiler.RunAsync((window, _) =>
                {
                    lock (run.Stacks)
                    {
                        run.Process = window.Process;
                        run.Windows++;
                        run.Samples += window.Samples;
                        foreach (var row in window.Rows)
                        {
                            run.Stacks.TryGetValue(row.Frames, out var known);
                            run.Stacks[row.Frames] = (known.Samples + row.Samples, known.Weight + row.WeightMs);
                        }
                    }
                    return Task.CompletedTask;
                }, run.Stop.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { }
            catch (Exception e) { run.Error = ErrorOf(e); }
        });
        running[id] = run;
        return new { id };
    }

    public object CpuStatus(string id)
    {
        if (!running.TryGetValue(id, out var session) || session is not CpuRun run)
            throw new RpcException(RpcErrorCodes.InvalidParams, $"no CPU session {id}");
        lock (run.Stacks)
            return new { samples = run.Samples, windows = run.Windows, seconds = (DateTime.UtcNow - run.Started).TotalSeconds, ended = run.Task.IsCompleted, error = run.Error };
    }

    /// <summary>Stops a CPU session after its current window, then gives its heaviest stacks.</summary>
    public async Task<object?> StopCpuAsync(CpuStop request)
    {
        if (!running.TryRemove(request.Id, out var session) || session is not CpuRun run)
            throw new RpcException(RpcErrorCodes.InvalidParams, $"no CPU session {request.Id}");
        await run.Stop.CancelAsync().ConfigureAwait(false);
        await Task.WhenAny(run.Task, Task.Delay(TimeSpan.FromSeconds(10))).ConfigureAwait(false);
        lock (run.Stacks)
        {
            var stacks = run.Stacks
                .OrderByDescending(s => s.Value.Weight)
                .Take(Math.Clamp(request.MaxStacks, 100, 100_000))
                .Select(s => new { frames = s.Key, samples = s.Value.Samples, weight = s.Value.Weight })
                .ToList();
            return new { process = run.Process, pid = run.Pid, samples = run.Samples, windows = run.Windows, seconds = (DateTime.UtcNow - run.Started).TotalSeconds, stacks, error = run.Error };
        }
    }

    public object? Stop(string id)
    {
        if (running.TryRemove(id, out var session)) session.Stop.Cancel();
        return null;
    }

    public void Dispose()
    {
        foreach (var session in running.Values) session.Stop.Cancel();
        running.Clear();
    }
}
