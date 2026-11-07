// The conversion contract (ADR 0020, WF-M2, decisions W6 to W8) as Baku.Wf3 reads and writes it:
// `src/lib/wf3/conversion.ts`, mirrored in `crates/baku-core/src/wf3/`. Keep the three aligned.
// Same JSON rules as the model (Model.cs): camelCase, enums in kebab-case, absent optional
// members omitted, lists always written.
using System.Text.Json;

namespace Baku.Wf3;

/// <summary>`Wf3ConvertRequest`: what to convert, and where.</summary>
internal sealed class Wf3ConvertRequest
{
    public string Project { get; set; } = "";
    public List<string> Workflows { get; set; } = [];
    public Wf3Target Target { get; set; }
    public Wf3ConvertOutput Output { get; set; } = new();
}

/// <summary>The new SDK-style project (decision W6).</summary>
internal sealed class Wf3ConvertOutput
{
    public string Name { get; set; } = "";
    public string Directory { get; set; } = "";
    public string TargetFramework { get; set; } = "net8.0";
    public string RootNamespace { get; set; } = "";
}

/// <summary>`Wf3Conversion`: the files to write, nothing written by Baku.Wf3 itself.</summary>
internal sealed class Wf3Conversion
{
    public int FormatVersion { get; set; } = Program.FormatVersion;
    public Wf3Target Target { get; set; }
    public Wf3ProjectText Project { get; set; } = new("", "");
    public List<Wf3GeneratedFile> Files { get; set; } = [];
    public List<Wf3ConvertedWorkflow> Workflows { get; set; } = [];
    public long DurationMs { get; set; }
}

internal sealed record Wf3ProjectText(string Path, string Text);

internal enum Wf3FileKind { Workflow, Rules, Events, Activity, Support }

internal sealed class Wf3GeneratedFile
{
    public string Path { get; set; } = "";
    public string Text { get; set; } = "";
    public Wf3FileKind Kind { get; set; }
    public string? Workflow { get; set; }
    public string? Source { get; set; }
}

internal sealed class Wf3ConvertedWorkflow
{
    public string FullName { get; set; } = "";
    public string GeneratedName { get; set; } = "";
    public List<string> Files { get; set; } = [];
    public List<Wf3Todo> Todos { get; set; } = [];
}

/// <summary>A step left to the developer, written as `// TODO(wf3): …` at `line` (1-based) of `file`.</summary>
internal sealed record Wf3Todo(string Code, string File, int Line, string? Activity = null, string? Detail = null);

internal static class ConversionJson
{
    public static string Serialize(Wf3Conversion conversion) => JsonSerializer.Serialize(conversion, Json.Options);

    /// <summary>The request of a file; null (with why) when it is not a valid request.</summary>
    public static Wf3ConvertRequest? ReadRequest(string text, out string? error)
    {
        Wf3ConvertRequest? request;
        try
        {
            request = JsonSerializer.Deserialize<Wf3ConvertRequest>(text, Json.Options);
        }
        catch (JsonException e)
        {
            error = e.Message;
            return null;
        }
        error = request switch
        {
            null => "the request is empty.",
            { Project.Length: 0 } => "the request has no `project`.",
            { Output.Directory.Length: 0 } => "the request has no `output.directory`.",
            { Output.Name.Length: 0 } => "the request has no `output.name`.",
            { Output.RootNamespace.Length: 0 } => "the request has no `output.rootNamespace`.",
            _ => null,
        };
        if (error is not null)
            return null;
        request!.Workflows ??= [];
        if (string.IsNullOrWhiteSpace(request.Output.TargetFramework))
            request.Output.TargetFramework = "net8.0";
        return request;
    }
}
