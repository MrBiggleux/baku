using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>
/// Entry points of the plugin, called by the host through reflection
/// (Baku.WorkspaceHost/NuGetPlugin.cs): only framework types cross the boundary of the
/// AssemblyLoadContext (strings, tasks, a cancellation token, text writers).
/// </summary>
public static class Entry
{
    /// <summary>Methods served (docs/ARCHITECTURE.md, "NuGet package manager").</summary>
    public static IReadOnlyList<string> Methods { get; } =
        ["nuget/sources", "nuget/search", "nuget/metadata", "nuget/details", "nuget/projects", "nuget/edit", "nuget/clearCache", "nuget/frameworkCheck", "nuget/retargetConfig"];

    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    /// <summary>
    /// Runs a method: <paramref name="parameters"/> is the JSON of its parameters, the answer
    /// <c>{"result": …}</c> or <c>{"error": {"code", "message"}}</c>. A cancellation throws
    /// <see cref="OperationCanceledException"/>. MSBuild must be registered by the host before
    /// <c>nuget/projects</c> and <c>nuget/edit</c>.
    /// </summary>
    public static async Task<string> InvokeAsync(string method, string parameters, CancellationToken cancellationToken)
    {
        try
        {
            var result = await DispatchAsync(method, parameters, cancellationToken).ConfigureAwait(false);
            return JsonSerializer.Serialize(new { result }, Json);
        }
        catch (NuGetException e)
        {
            return Error(e.Code, e.Message);
        }
        catch (JsonException e)
        {
            return Error(NuGetException.InvalidParams, e.Message);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (global::NuGet.Packaging.Signing.SignatureException e)
        {
            // A signature that does not verify: the errors of the verification (NU3xxx).
            var issues = (e.Results ?? [])
                .SelectMany(r => r.Issues)
                .Where(i => i.Level == global::NuGet.Common.LogLevel.Error)
                .Select(i => $"{i.Code}: {i.Message}")
                .Distinct()
                .ToList();
            return Error(NuGetException.InvalidData, issues.Count > 0 ? string.Join("\n", issues) : Feeds.Message(e));
        }
        catch (global::NuGet.Packaging.Core.PackagingException e)
        {
            return Error(NuGetException.InvalidData, Feeds.Message(e));
        }
        catch (Exception e) when (e is global::NuGet.Protocol.Core.Types.FatalProtocolException or HttpRequestException or IOException)
        {
            return Error(NuGetException.SourceFailed, Feeds.Message(e));
        }
    }

    private static string Error(int code, string message) => JsonSerializer.Serialize(new { error = new { code, message } }, Json);

    private static async Task<object> DispatchAsync(string method, string parameters, CancellationToken cancellationToken)
    {
        var baseDirectory = Directory.GetCurrentDirectory();
        switch (method)
        {
            case "nuget/sources":
                return Feeds.Sources(Parse<FeedParams>(parameters));
            case "nuget/search":
                return await Feeds.SearchAsync(Parse<SearchParams>(parameters), cancellationToken).ConfigureAwait(false);
            case "nuget/metadata":
                return await Feeds.MetadataAsync(Parse<MetadataParams>(parameters), cancellationToken).ConfigureAwait(false);
            case "nuget/details":
                return await Feeds.DetailsAsync(Parse<DetailsParams>(parameters), cancellationToken).ConfigureAwait(false);
            case "nuget/projects":
                var projects = Parse<ProjectsParams>(parameters);
                return await Task.Run(() => Projects.Read(projects, baseDirectory, cancellationToken), cancellationToken).ConfigureAwait(false);
            case "nuget/edit":
                var edit = Parse<EditParams>(parameters);
                return await Task.Run(() => Edits.ApplyAsync(edit, baseDirectory, cancellationToken), cancellationToken).ConfigureAwait(false);
            case "nuget/clearCache":
                Feeds.ClearCache();
                return new { };
            // Retargeting (issue #36, Retarget.cs): packages against the new frameworks, packages.config.
            case "nuget/frameworkCheck":
                return await Retarget.CheckAsync(Parse<FrameworkCheckParams>(parameters), baseDirectory, cancellationToken).ConfigureAwait(false);
            case "nuget/retargetConfig":
                var config = Parse<RetargetConfigParams>(parameters);
                return await Task.Run(() => Retarget.RetargetConfig(config, baseDirectory, cancellationToken), cancellationToken).ConfigureAwait(false);
            default:
                throw new NuGetException(-32601, $"unknown method: {method}");
        }
    }

    private static T Parse<T>(string parameters) =>
        JsonSerializer.Deserialize<T>(string.IsNullOrWhiteSpace(parameters) ? "{}" : parameters, Json)
            ?? throw new NuGetException(NuGetException.InvalidParams, "missing parameters");

    /// <summary>
    /// <c>Baku.WorkspaceHost restore-packages-config [--solution &lt;path&gt;] &lt;project or packages.config&gt;…</c>:
    /// downloads the missing packages of <c>packages.config</c> projects into the solution's
    /// <c>packages/</c> folder, progress on <paramref name="output"/> (Baku's Output panel).
    /// Answers the exit code (1 when a package failed).
    /// </summary>
    public static async Task<int> RestorePackagesConfigAsync(IReadOnlyList<string> args, TextWriter output, CancellationToken cancellationToken)
    {
        string? solution = null;
        var targets = new List<string>();
        for (var i = 0; i < args.Count; i++)
        {
            if (args[i] == "--solution" && i + 1 < args.Count)
                solution = args[++i];
            else
                targets.Add(args[i]);
        }
        if (targets.Count == 0)
        {
            await output.WriteLineAsync("error: no project given").ConfigureAwait(false);
            return 2;
        }
        Feeds.Logger = new TextLogger(output);
        var failures = 0;
        foreach (var target in targets)
        {
            var full = Path.GetFullPath(target);
            var config = string.Equals(Path.GetExtension(full), ".config", StringComparison.OrdinalIgnoreCase)
                ? full
                : Projects.PackagesConfigFile(full);
            if (config is null || !File.Exists(config))
            {
                await output.WriteLineAsync($"{target}: no packages.config").ConfigureAwait(false);
                continue;
            }
            await output.WriteLineAsync($"Restoring {config}").ConfigureAwait(false);
            try
            {
                using var session = new PackagesConfig.Session(solution, full, null, Feeds.Logger);
                failures += await session.RestoreAsync(config, output, cancellationToken).ConfigureAwait(false);
            }
            catch (NuGetException e)
            {
                failures++;
                await output.WriteLineAsync($"error: {e.Message}").ConfigureAwait(false);
            }
        }
        await output.WriteLineAsync(failures == 0 ? "Restore succeeded." : $"Restore failed: {failures} package(s) not restored.").ConfigureAwait(false);
        return failures == 0 ? 0 : 1;
    }
}
