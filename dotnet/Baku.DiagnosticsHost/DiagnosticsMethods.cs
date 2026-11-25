using System.Reflection;
using System.Text.Json;
using Baku.WorkspaceHost.Protocol;
using Bestiaire.Diagnostics;

namespace Baku.DiagnosticsHost;

/// <summary>
/// Methods of the diagnostics host (ADR 0012): <c>processes/list</c>; <c>counters/start</c>,
/// <c>counters/read</c>, <c>counters/stop</c>; <c>cpu/start</c>, <c>cpu/status</c>,
/// <c>cpu/stop</c>; <c>requests/start</c>, <c>requests/read</c>, <c>requests/stop</c>; <c>gcdump/collect</c> and <c>gcdump/read</c>; the assembly explorer's
/// <c>assembly/load</c>, <c>assembly/members</c>, <c>assembly/decompile</c> and, for a debugger
/// frame without source, <c>assembly/frame</c>, and debugging symbols, <c>assembly/symbols</c> and
/// <c>assembly/symbolLine</c> (ADR 0015). Sessions are polled by Baku
/// (no notification): a counter session keeps the last points of each series, a CPU session
/// the folded stacks of its windows. Errors of the kit come as <see cref="DiagnosticsError"/>
/// (code, subject, detail), never translated here.
/// </summary>
internal static class DiagnosticsMethods
{
    /// <summary>Error of the kit (<see cref="DiagnosticsException"/>): its code in the data.</summary>
    public const int DiagnosticsError = -32010;

    public static string HostVersion { get; } =
        (typeof(DiagnosticsMethods).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0")
        .Split('+')[0];

    public static IReadOnlyDictionary<string, RpcMethod> Create(Sessions sessions, Decompiler decompiler, RequestSessions requests) => new Dictionary<string, RpcMethod>
    {
        ["initialize"] = (_, _) => Task.FromResult<object?>(new { version = HostVersion, runtime = Environment.Version.ToString() }),
        ["processes/list"] = (_, _) => Run(() => DotnetProcesses.List()
            .Select(p => new ProcessInfo(p.Pid, p.Name, p.CommandLine))
            .OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
            .ToList()),
        ["counters/start"] = (parameters, _) => Run(() => sessions.StartCounters(Parse<CountersStart>(parameters))),
        ["counters/read"] = (parameters, _) => Run(() => sessions.ReadCounters(Parse<SessionRef>(parameters).Id)),
        ["counters/stop"] = (parameters, _) => Run(() => sessions.Stop(Parse<SessionRef>(parameters).Id)),
        ["requests/start"] = (parameters, _) => Run(() => requests.Start(Parse<PidRef>(parameters).Pid)),
        ["requests/read"] = (parameters, _) => Run(() =>
        {
            var request = Parse<RequestsRead>(parameters);
            return requests.Read(request.Id, request.Since);
        }),
        ["requests/stop"] = (parameters, _) => Run(() => requests.Stop(Parse<SessionRef>(parameters).Id)),
        ["cpu/start"] = (parameters, _) => Run(() => sessions.StartCpu(Parse<PidRef>(parameters).Pid)),
        ["cpu/status"] = (parameters, _) => Run(() => sessions.CpuStatus(Parse<SessionRef>(parameters).Id)),
        ["cpu/stop"] = async (parameters, _) => await sessions.StopCpuAsync(Parse<CpuStop>(parameters)).ConfigureAwait(false),
        ["gcdump/collect"] = async (parameters, cancellationToken) =>
        {
            var request = Parse<GcDumpCollect>(parameters);
            Directory.CreateDirectory(request.Directory);
            var path = Path.Combine(request.Directory, $"{DateTime.Now:yyyyMMdd-HHmmss}-{request.Pid}.gcdump");
            try
            {
                var report = await GcDumpCollector.CollectAsync(request.Pid, path, TimeSpan.FromSeconds(60), cancellationToken).ConfigureAwait(false);
                return Snapshot.Of(report, path, request.MaxTypes);
            }
            catch (DiagnosticsException e)
            {
                throw Coded(e);
            }
        },
        ["gcdump/read"] = (parameters, _) => Run(() =>
        {
            var request = Parse<GcDumpRead>(parameters);
            return Snapshot.Of(GcDumpReader.Read(request.Path), request.Path, request.MaxTypes);
        }),
        // Assembly explorer (ADR 0015): off the request loop, a large type takes a moment.
        ["assembly/load"] = (parameters, _) => Task.Run<object?>(() => decompiler.Load(Parse<AssemblyLoad>(parameters).Path)),
        ["assembly/members"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<TypeMembers>(parameters);
            return decompiler.Members(request.Path, request.Type);
        }),
        ["assembly/search"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<SearchRequest>(parameters);
            return decompiler.Search(request.Paths, request.Query, Math.Clamp(request.Limit, 1, 1000));
        }),
        ["assembly/saveProject"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<SaveProjectRequest>(parameters);
            return new { project = decompiler.SaveProject(request.Path, request.Directory) };
        }),
        ["assembly/frame"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<FrameRequest>(parameters);
            return decompiler.Frame(request.Path, request.Frame);
        }),
        ["assembly/symbols"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<SymbolsRequest>(parameters);
            return decompiler.Symbols(request.Path, request.Folder);
        }),
        ["assembly/symbolLine"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<SymbolLineRequest>(parameters);
            return new { line = decompiler.SymbolLine(request.Path, request.Pdb, request.Token) };
        }),
        ["assembly/decompile"] = (parameters, _) => Task.Run<object?>(() =>
        {
            var request = Parse<DecompileRequest>(parameters);
            return new { text = decompiler.Decompile(request.Path, request.Type, request.Member, request.Language) };
        }),
    };

    /// <summary>Runs a call, its kit errors coded for Baku.</summary>
    private static Task<object?> Run<T>(Func<T> call)
    {
        try
        {
            return Task.FromResult<object?>(call());
        }
        catch (DiagnosticsException e)
        {
            throw Coded(e);
        }
    }

    public static RpcException Coded(DiagnosticsException e) =>
        new(DiagnosticsError, e.Message, new { code = e.Code, subject = e.Subject, detail = e.Detail });

    private static T Parse<T>(JsonElement? parameters) =>
        parameters is { } value
            ? value.Deserialize<T>(JsonRpcServer.Json) ?? throw new RpcException(RpcErrorCodes.InvalidParams, "missing parameters")
            : throw new RpcException(RpcErrorCodes.InvalidParams, "missing parameters");
}

internal sealed record ProcessInfo(int Pid, string Name, string CommandLine);
internal sealed record PidRef(int Pid);
internal sealed record SessionRef(string Id);
internal sealed record CountersStart(int Pid, IReadOnlyList<string>? Meters);
internal sealed record CpuStop(string Id, int MaxStacks = 20_000);
internal sealed record GcDumpCollect(int Pid, string Directory, int MaxTypes = 400);
internal sealed record GcDumpRead(string Path, int MaxTypes = 400);

/// <summary>A GC heap snapshot as Baku shows it: the heaviest types first.</summary>
internal sealed record Snapshot(
    string Path,
    string Process,
    int Pid,
    DateTime TimeUtc,
    long TotalBytes,
    int Objects,
    bool Sampled,
    IReadOnlyList<GcDumpType> Types)
{
    public static Snapshot Of(GcDumpReport report, string path, int maxTypes) =>
        new(path, report.ProcessName, report.ProcessId, report.TimeCollectedUtc, report.TotalBytes,
            report.Objects, report.Sampled, report.Types.Take(Math.Clamp(maxTypes, 1, 5000)).ToList());
}
