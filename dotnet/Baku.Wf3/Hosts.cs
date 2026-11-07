// The host contract (ADR 0020, WF-M4, decision W8) as Baku.Wf3 reads and writes it:
// `src/lib/wf3/host.ts`, mirrored in `crates/baku-core/src/wf3/`. Keep the three aligned. Same
// JSON rules as the model (Model.cs): camelCase, enums in kebab-case, absent optional members
// omitted, lists always written.
using System.Text.Json;

namespace Baku.Wf3;

/// <summary>`Wf3HostsRequest`: every C# project of the solution (absolute paths), WF3 or not.</summary>
internal sealed class Wf3HostsRequest
{
    public List<string> Projects { get; set; } = [];
}

/// <summary>`Wf3HostKind`: what a piece of host code does (see `host.ts` for each kind).</summary>
internal enum Wf3HostKind
{
    Runtime,
    StartRuntime,
    StopRuntime,
    CreateWorkflow,
    StartInstance,
    InstanceControl,
    RuntimeEvent,
    AddService,
    ExternalDataExchange,
    LocalServiceEvent,
    SqlPersistence,
    SqlTracking,
    Scheduler,
    DynamicUpdate,
    Config,
    WcfWorkflow,
}

/// <summary>`Wf3HostsResult`.</summary>
internal sealed class Wf3HostsResult
{
    public int FormatVersion { get; set; } = Program.FormatVersion;
    public List<Wf3HostUsage> Usages { get; set; } = [];
    public Wf3Persistence? Persistence { get; set; }
    public List<Wf3Problem> Problems { get; set; } = [];
    public long DurationMs { get; set; }
}

/// <summary>One usage: 1-based line and column, the trimmed source line (secrets masked).</summary>
internal sealed record Wf3HostUsage(
    Wf3HostKind Kind, string Project, string File, int Line, int Column, string Code,
    string? Workflow = null, string? Detail = null);

/// <summary>What the SQL services need: never a connection string's value, only names.</summary>
internal sealed class Wf3Persistence
{
    public bool Persistence { get; set; }
    public bool Tracking { get; set; }
    public List<string> ConnectionStrings { get; set; } = [];
}

internal static class HostsJson
{
    public static string Serialize(Wf3HostsResult result) => JsonSerializer.Serialize(result, Json.Options);

    /// <summary>The request of a file; null (with why) when it is not a valid request.</summary>
    public static Wf3HostsRequest? ReadRequest(string text, out string? error)
    {
        Wf3HostsRequest? request;
        try
        {
            request = JsonSerializer.Deserialize<Wf3HostsRequest>(text, Json.Options);
        }
        catch (JsonException e)
        {
            error = e.Message;
            return null;
        }
        if (request is null)
        {
            error = "the request is empty.";
            return null;
        }
        request.Projects ??= [];
        if (request.Projects.Any(string.IsNullOrWhiteSpace))
        {
            error = "the request has an empty project path.";
            return null;
        }
        error = null;
        return request;
    }
}
