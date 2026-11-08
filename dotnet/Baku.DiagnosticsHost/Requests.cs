using System.Collections.Concurrent;
using System.Diagnostics.Tracing;
using System.Globalization;
using Bestiaire.Diagnostics;
using Microsoft.Diagnostics.NETCore.Client;
using Microsoft.Diagnostics.Tracing;

namespace Baku.DiagnosticsHost;

/// <summary>
/// The requests of an ASP.NET Core process, each with what it did (ADR 0012, "Requests" view):
/// one EventPipe session, no change to the application, no administrator rights. Its events:
/// <list type="bullet">
/// <item><c>Microsoft-Diagnostics-DiagnosticSource</c> with explicit payloads: the request
/// (<c>Microsoft.AspNetCore</c>: method, path, status), the outgoing calls
/// (<c>HttpHandlerDiagnosticListener</c>), EF Core's commands (text, duration, rows, errors),
/// SqlClient's (<c>Microsoft.Data.SqlClient</c> and <c>System.Data.SqlClient</c>), unhandled
/// exceptions;</item>
/// <item>the runtime's exceptions (thrown, caught or not: the "hidden" ones);</item>
/// <item><c>Microsoft-Extensions-Logging</c>: the logs, and the scopes;</item>
/// <item><c>TplEventSource</c>'s activity flow: every event carries the EventSource activity
/// of the scope it ran in, across <c>await</c>s, and each scope names its parent. An event
/// belongs to the request whose activity is the first open request up its parents.</item>
/// </list>
/// Checked against an ASP.NET Core 8 + EF Core application (an N+1 loop, an outgoing call, a
/// caught exception, logs): every event found its request.
/// </summary>
internal sealed class RequestTracer
{
    /// <summary>Calls kept per request, by kind (the others are counted in <c>dropped</c>).</summary>
    private const int MaxPerKind = 300;

    /// <summary>Scope parents kept (the oldest forgotten beyond).</summary>
    private const int MaxScopes = 50_000;

    private static readonly string[] Specs =
    [
        "Microsoft.AspNetCore/Microsoft.AspNetCore.Hosting.HttpRequestIn.Start@Activity1Start:-Method=HttpContext.Request.Method;Path=HttpContext.Request.Path;Query=HttpContext.Request.QueryString;TraceId=*Activity.TraceId;SpanId=*Activity.SpanId",
        "Microsoft.AspNetCore/Microsoft.AspNetCore.Hosting.HttpRequestIn.Stop@Activity1Stop:-Status=HttpContext.Response.StatusCode;SpanId=*Activity.SpanId",
        "Microsoft.AspNetCore/Microsoft.AspNetCore.Diagnostics.UnhandledException:-Type=exception.GetType().FullName;Message=exception.Message",
        "Microsoft.AspNetCore/Microsoft.AspNetCore.Hosting.UnhandledException:-Type=exception.GetType().FullName;Message=exception.Message",
        "HttpHandlerDiagnosticListener/System.Net.Http.HttpRequestOut.Start@Activity2Start:-Method=Request.Method;Uri=Request.RequestUri",
        "HttpHandlerDiagnosticListener/System.Net.Http.HttpRequestOut.Stop@Activity2Stop:-Status=Response.StatusCode;TaskStatus=RequestTaskStatus",
        "Microsoft.EntityFrameworkCore/Microsoft.EntityFrameworkCore.Database.Command.CommandExecuted:-CommandText=Command.CommandText;Duration=Duration;Rows=Result.RecordsAffected",
        "Microsoft.EntityFrameworkCore/Microsoft.EntityFrameworkCore.Database.Command.CommandError:-CommandText=Command.CommandText;Duration=Duration;Error=Exception.Message",
        "SqlClientDiagnosticListener/Microsoft.Data.SqlClient.WriteCommandBefore:-OperationId=OperationId",
        "SqlClientDiagnosticListener/Microsoft.Data.SqlClient.WriteCommandAfter:-OperationId=OperationId;CommandText=Command.CommandText",
        "SqlClientDiagnosticListener/Microsoft.Data.SqlClient.WriteCommandError:-OperationId=OperationId;CommandText=Command.CommandText;Error=Exception.Message",
        "SqlClientDiagnosticListener/System.Data.SqlClient.WriteCommandBefore:-OperationId=OperationId",
        "SqlClientDiagnosticListener/System.Data.SqlClient.WriteCommandAfter:-OperationId=OperationId;CommandText=Command.CommandText",
        "SqlClientDiagnosticListener/System.Data.SqlClient.WriteCommandError:-OperationId=OperationId;CommandText=Command.CommandText;Error=Exception.Message",
    ];

    /// <summary>The providers of a requests session.</summary>
    public static IReadOnlyList<EventPipeProvider> Providers() =>
    [
        new("Microsoft-Diagnostics-DiagnosticSource", EventLevel.Verbose, 0x3,
            new Dictionary<string, string> { ["FilterAndPayloadSpecs"] = string.Join("\n", Specs) }),
        new("Microsoft-Windows-DotNETRuntime", EventLevel.Informational, 0x8000),
        new("Microsoft-Extensions-Logging", EventLevel.Informational, 0x4),
        new("System.Threading.Tasks.TplEventSource", EventLevel.Informational, 0x80),
        // A trickle of events every second: without it, the last events of a quiet process stay
        // held between the runtime's buffers and the reader's ordering until others come.
        new("System.Runtime", EventLevel.Informational, 0,
            new Dictionary<string, string> { ["EventCounterIntervalSec"] = "1" }),
    ];

    private sealed class Open(string method, string path, string query, string? traceId, DateTime start)
    {
        public string Method { get; } = method;
        public string Path { get; } = path;
        public string Query { get; } = query;
        public string? TraceId { get; } = traceId;
        public DateTime Start { get; } = start;
        public string? SpanId { get; init; }
        public List<SqlCall> Sql { get; } = [];
        public List<HttpCall> Http { get; } = [];
        public List<ExceptionInfo> Exceptions { get; } = [];
        public List<LogEntry> Logs { get; } = [];
        public int Dropped { get; set; }

        public double Offset(DateTime at) => Math.Max(0, (at - Start).TotalMilliseconds);

        public void Add<T>(List<T> list, T item)
        {
            if (list.Count < MaxPerKind) list.Add(item);
            else Dropped++;
        }
    }

    private readonly Action<TracedRequest> completed;
    private readonly Dictionary<Guid, Open> open = [];
    private readonly Dictionary<Guid, Guid> parents = [];
    private readonly Queue<Guid> scopes = new();
    private readonly Dictionary<Guid, (string Method, string Uri, DateTime Start)> outgoing = [];
    private readonly Dictionary<string, DateTime> sqlStarts = new(StringComparer.Ordinal);

    public RequestTracer(Action<TracedRequest> completed) => this.completed = completed;

    /// <summary>Follows the events of a source (call before <c>Process</c>).</summary>
    public void Attach(TraceEventSource source)
    {
        source.Dynamic.All += OnEvent;
        source.Clr.ExceptionStart += e =>
        {
            try
            {
                OnException(e.ActivityID, e.TimeStamp, e.ExceptionType, e.ExceptionMessage);
            }
            catch (Exception error) when (error is not OutOfMemoryException)
            {
                Console.Error.WriteLine($"requests: exception event skipped: {error.Message}");
            }
        };
    }

    private void OnEvent(TraceEvent e)
    {
        try
        {
            switch (e.ProviderName)
            {
                case "Microsoft-Diagnostics-DiagnosticSource":
                    OnDiagnosticSource(e);
                    break;
                case "Microsoft-Extensions-Logging":
                    OnLogging(e);
                    break;
            }
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            // An event that does not read (a payload of another shape): skipped, not the session.
            Console.Error.WriteLine($"requests: {e.ProviderName}/{e.EventName} skipped: {error.Message}");
        }
    }

    private void Scope(Guid activity, Guid parent)
    {
        if (activity == Guid.Empty || parent == Guid.Empty || activity == parent) return;
        if (parents.TryAdd(activity, parent))
        {
            scopes.Enqueue(activity);
            while (scopes.Count > MaxScopes) parents.Remove(scopes.Dequeue());
        }
    }

    /// <summary>The open request an event's activity runs in: itself or up its parents.</summary>
    private Open? RequestOf(Guid activity)
    {
        for (var depth = 0; depth < 64 && activity != Guid.Empty; depth++)
        {
            if (open.TryGetValue(activity, out var request)) return request;
            if (!parents.TryGetValue(activity, out activity)) return null;
        }
        return null;
    }

    private void OnDiagnosticSource(TraceEvent e)
    {
        var args = Arguments(e);
        switch (e.EventName)
        {
            case "Activity1/Start":
                open[e.ActivityID] = new Open(
                    args.GetValueOrDefault("Method", ""), args.GetValueOrDefault("Path", ""),
                    args.GetValueOrDefault("Query", ""), NullIfEmpty(args.GetValueOrDefault("TraceId")), e.TimeStamp)
                {
                    SpanId = NullIfEmpty(args.GetValueOrDefault("SpanId")),
                };
                break;
            case "Activity1/Stop":
                // By its EventSource activity, else by its span: an outgoing call whose start was
                // missed (its listener created meanwhile) unbalances the activities of the scope.
                var key = open.ContainsKey(e.ActivityID)
                    ? e.ActivityID
                    : open.FirstOrDefault(r => r.Value.SpanId is { } span && span == args.GetValueOrDefault("SpanId")).Key;
                if (open.Remove(key, out var done))
                {
                    int? status = int.TryParse(args.GetValueOrDefault("Status"), out var code) ? code : null;
                    completed(new TracedRequest(0, done.Method, done.Path, done.Query, status,
                        new DateTimeOffset(done.Start).ToUnixTimeMilliseconds(), done.Offset(e.TimeStamp), done.TraceId,
                        done.Sql, done.Http, done.Exceptions, done.Logs, done.Dropped));
                }
                break;
            case "Activity2/Start":
                Scope(e.ActivityID, e.RelatedActivityID);
                outgoing[e.ActivityID] = (args.GetValueOrDefault("Method", ""), args.GetValueOrDefault("Uri", ""), e.TimeStamp);
                break;
            case "Activity2/Stop":
                if (outgoing.Remove(e.ActivityID, out var call) && RequestOf(e.ActivityID) is { } caller)
                {
                    var status = NullIfEmpty(args.GetValueOrDefault("Status"))
                        ?? (args.GetValueOrDefault("TaskStatus") is { Length: > 0 } task && task != "RanToCompletion" ? task : null);
                    caller.Add(caller.Http, new HttpCall(call.Method, call.Uri, status,
                        (e.TimeStamp - call.Start).TotalMilliseconds, caller.Offset(call.Start)));
                }
                break;
            case "Event":
                OnSourceEvent(e, args);
                break;
        }
    }

    private void OnSourceEvent(TraceEvent e, Dictionary<string, string> args)
    {
        var name = args.GetValueOrDefault("EventName", "");
        if (name.EndsWith(".WriteCommandBefore", StringComparison.Ordinal))
        {
            if (args.GetValueOrDefault("OperationId") is { Length: > 0 } id) sqlStarts[id] = e.TimeStamp;
            if (sqlStarts.Count > 10_000) sqlStarts.Clear();
            return;
        }
        if (RequestOf(e.ActivityID) is not { } request) return;
        var text = args.GetValueOrDefault("CommandText", "");
        if (name.StartsWith("Microsoft.EntityFrameworkCore.Database.Command.", StringComparison.Ordinal))
        {
            var duration = TimeSpan.TryParse(args.GetValueOrDefault("Duration"), CultureInfo.InvariantCulture, out var span) ? span.TotalMilliseconds : 0;
            int? rows = int.TryParse(args.GetValueOrDefault("Rows"), out var count) && count >= 0 ? count : null;
            request.Add(request.Sql, new SqlCall(text, duration, request.Offset(e.TimeStamp.AddMilliseconds(-duration)), rows, "ef",
                NullIfEmpty(args.GetValueOrDefault("Error"))));
        }
        else if (name.EndsWith(".WriteCommandAfter", StringComparison.Ordinal) || name.EndsWith(".WriteCommandError", StringComparison.Ordinal))
        {
            var started = args.GetValueOrDefault("OperationId") is { Length: > 0 } id && sqlStarts.Remove(id, out var at) ? at : e.TimeStamp;
            request.Add(request.Sql, new SqlCall(text, (e.TimeStamp - started).TotalMilliseconds, request.Offset(started), null, "ado",
                NullIfEmpty(args.GetValueOrDefault("Error"))));
        }
        else if (name.EndsWith(".UnhandledException", StringComparison.Ordinal))
        {
            request.Add(request.Exceptions, new ExceptionInfo(args.GetValueOrDefault("Type", ""), args.GetValueOrDefault("Message", ""),
                request.Offset(e.TimeStamp), Unhandled: true));
        }
    }

    private void OnLogging(TraceEvent e)
    {
        switch (e.EventName)
        {
            case "Activity/Start":
                Scope(e.ActivityID, e.RelatedActivityID);
                break;
            case "FormattedMessage":
                if (RequestOf(e.ActivityID) is not { } request) return;
                var level = Convert.ToInt32(e.PayloadByName("Level") ?? 2, CultureInfo.InvariantCulture);
                request.Add(request.Logs, new LogEntry(level, e.PayloadByName("LoggerName") as string ?? "",
                    e.PayloadByName("FormattedMessage") as string ?? "", request.Offset(e.TimeStamp)));
                break;
        }
    }

    private void OnException(Guid activity, DateTime at, string type, string message)
    {
        if (RequestOf(activity) is { } request)
            request.Add(request.Exceptions, new ExceptionInfo(type, message, request.Offset(at), Unhandled: false));
    }

    /// <summary>The <c>Arguments</c> of a DiagnosticSource event (key/value pairs), and its names.</summary>
    private static Dictionary<string, string> Arguments(TraceEvent e)
    {
        var args = new Dictionary<string, string>(StringComparer.Ordinal);
        if (e.PayloadByName("EventName") is string eventName) args["EventName"] = eventName;
        if (e.PayloadByName("Arguments") is System.Collections.IEnumerable pairs)
            foreach (var pair in pairs)
                if (pair is IDictionary<string, object> kv && kv.TryGetValue("Key", out var key) && key is string name)
                    args[name] = kv.TryGetValue("Value", out var value) ? value?.ToString() ?? "" : "";
        return args;
    }

    private static string? NullIfEmpty(string? value) => string.IsNullOrEmpty(value) ? null : value;
}

/// <summary>Running requests sessions, by id (polled by Baku, like the counter sessions).</summary>
internal sealed class RequestSessions : IDisposable
{
    /// <summary>Requests kept per session (the oldest dropped beyond).</summary>
    private const int MaxRequests = 1000;

    private sealed class Run(int pid)
    {
        public int Pid { get; } = pid;
        public CancellationTokenSource Stop { get; } = new();
        public Task Task { get; set; } = Task.CompletedTask;
        public object? Error { get; set; }
        public List<TracedRequest> Requests { get; } = [];
        public long Next { get; set; }
    }

    private readonly ConcurrentDictionary<string, Run> running = new();
    private int next;

    public object Start(int pid)
    {
        var run = new Run(pid);
        var id = $"r{Interlocked.Increment(ref next)}";
        EventPipeSession session;
        try
        {
            session = new DiagnosticsClient(pid).StartEventPipeSession(RequestTracer.Providers(), requestRundown: false);
        }
        catch (Exception e) when (e is ServerNotAvailableException or UnsupportedCommandException or IOException or TimeoutException)
        {
            throw DiagnosticsMethods.Coded(new DiagnosticsException(
                e is UnsupportedCommandException ? DiagnosticsErrors.UnsupportedRuntime : DiagnosticsErrors.AttachFailed,
                pid.ToString(CultureInfo.InvariantCulture), e.Message, e));
        }
        var tracer = new RequestTracer(request =>
        {
            lock (run.Requests)
            {
                run.Requests.Add(request with { Seq = ++run.Next });
                if (run.Requests.Count > MaxRequests) run.Requests.RemoveRange(0, run.Requests.Count - MaxRequests);
            }
        });
        run.Task = Task.Run(() =>
        {
            using var stop = run.Stop.Token.Register(() =>
            {
                try { session.Stop(); } catch (Exception) { /* the process may be gone */ }
            });
            try
            {
                using var source = new EventPipeEventSource(session.EventStream);
                tracer.Attach(source);
                source.Process();
            }
            catch (Exception e) when (!run.Stop.IsCancellationRequested)
            {
                run.Error = new { code = "internal", subject = (string?)null, detail = e.Message };
            }
            finally
            {
                session.Dispose();
            }
        });
        running[id] = run;
        return new { id };
    }

    /// <summary>The requests finished since <paramref name="since"/> (their <c>seq</c>), 200 at most.</summary>
    public object Read(string id, long since)
    {
        if (!running.TryGetValue(id, out var run))
            throw new Baku.WorkspaceHost.Protocol.RpcException(Baku.WorkspaceHost.Protocol.RpcErrorCodes.InvalidParams, $"no requests session {id}");
        List<TracedRequest> requests;
        lock (run.Requests) requests = run.Requests.Where(r => r.Seq > since).Take(200).ToList();
        return new { requests, ended = run.Task.IsCompleted, error = run.Error };
    }

    public object? Stop(string id)
    {
        if (running.TryRemove(id, out var run)) run.Stop.Cancel();
        return null;
    }

    public void Dispose()
    {
        foreach (var run in running.Values) run.Stop.Cancel();
        running.Clear();
    }
}

/// <summary>
/// A finished request: when (Unix ms), how long (ms), and its calls with their offsets from its
/// start (ms). <c>Source</c> of a SQL call: <c>ef</c> (EF Core) or <c>ado</c> (SqlClient).
/// </summary>
internal sealed record TracedRequest(
    long Seq,
    string Method,
    string Path,
    string Query,
    int? Status,
    long Start,
    double Duration,
    string? TraceId,
    IReadOnlyList<SqlCall> Sql,
    IReadOnlyList<HttpCall> Http,
    IReadOnlyList<ExceptionInfo> Exceptions,
    IReadOnlyList<LogEntry> Logs,
    int Dropped);

internal sealed record SqlCall(string Text, double Duration, double Offset, int? Rows, string Source, string? Error);
internal sealed record HttpCall(string Method, string Uri, string? Status, double Duration, double Offset);
internal sealed record ExceptionInfo(string Type, string Message, double Offset, bool Unhandled);
internal sealed record LogEntry(int Level, string Category, string Message, double Offset);
internal sealed record RequestsRead(string Id, long Since = 0);
