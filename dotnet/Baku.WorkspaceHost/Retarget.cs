using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using Baku.WorkspaceHost.Protocol;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Evaluation.Context;
using Microsoft.Build.Exceptions;

namespace Baku.WorkspaceHost;

/// <summary>
/// Retargeting of a solution (issue #36): where the target framework of each project is
/// really defined (<c>project/frameworks</c>), and the change of all of them at once
/// (<c>project/retarget</c>), written by the properties writer of issue #33 (the file that
/// defines the property, once, formatting kept; <c>TargetFramework</c> ↔
/// <c>TargetFrameworks</c> switched in place), with the package updates of the NuGet manager
/// (issue #35) and the <c>targetFramework</c> attributes of <c>packages.config</c> in the
/// same operation. All or nothing: every file that may change is kept in memory first and
/// written back if anything fails. The new frameworks are chosen by the UI
/// (src/lib/retarget/preview.ts); the host only reports and writes.
/// </summary>
internal static partial class Retarget
{
    public static Task<FrameworksResult> ReadAsync(FrameworksParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (request.Projects is null)
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing projects");
        Ensure();
        return Task.Run(() => MsBuildRetarget.Read(request, baseDirectory, cancellationToken), cancellationToken);
    }

    public static async Task<RetargetResult> ApplyAsync(RetargetParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (request.Changes is not { Count: > 0 })
            throw new RpcException(RpcErrorCodes.InvalidParams, "no change");
        Ensure();
        var plan = await Task.Run(() => MsBuildRetarget.Plan(request, baseDirectory, cancellationToken), cancellationToken).ConfigureAwait(false);
        var globalJson = request.GlobalJsonVersion is null ? null : GlobalJson(request.SolutionPath, baseDirectory)?.Path
            ?? throw new RpcException(RpcErrorCodes.InvalidParams, "no global.json");
        var snapshot = new Snapshot(globalJson is null ? plan.Files : [.. plan.Files, globalJson]);
        // The plugin gets absolute paths (its working directory may differ), the UI its own back.
        var requested = new Dictionary<string, string>(StringComparer.Ordinal);
        string Full(string path)
        {
            var full = MsBuildProperties.Resolve(path, request.SolutionPath, baseDirectory);
            requested.TryAdd(full, path);
            return full;
        }
        string Requested(string full) => requested.TryGetValue(full, out var path) ? path : full;
        var written = new List<string>();
        var restore = new List<string>(plan.Restore);
        var reinstall = new List<ReinstallInfo>();
        try
        {
            written.AddRange(await Task.Run(() => MsBuildRetarget.Write(plan, baseDirectory, cancellationToken), cancellationToken).ConfigureAwait(false));
            if (globalJson is not null && WriteGlobalJson(globalJson, request.GlobalJsonVersion!))
                written.Add(globalJson);

            // Package updates through the NuGet manager's edits, on the projects as they now are.
            if (request.PackageUpdates is { Count: > 0 } updates)
            {
                var edit = await PluginAsync("nuget/edit", new
                {
                    operations = updates.Select(u => new { project = Full(u.Project), action = "update", id = u.Id, version = u.Version }),
                    solutionPath = request.SolutionPath,
                    sources = request.Sources,
                }, cancellationToken).ConfigureAwait(false);
                written.AddRange(Strings(edit, "written"));
                restore.AddRange(Strings(edit, "restore").Select(Requested));
            }

            // packages.config: the framework of every entry, and the packages to reinstall.
            if (plan.PackagesConfig.Count > 0)
            {
                var updated = request.PackageUpdates ?? [];
                var config = await PluginAsync("nuget/retargetConfig", new
                {
                    solutionPath = request.SolutionPath,
                    projects = plan.PackagesConfig.Select(p => new
                    {
                        path = Full(p.Path),
                        framework = p.Framework,
                        previous = p.Previous,
                        skip = updated.Where(u => u.Project == p.Path).Select(u => u.Id),
                    }),
                }, cancellationToken).ConfigureAwait(false);
                written.AddRange(Strings(config, "written"));
                if (config.TryGetProperty("reinstall", out var list))
                    reinstall.AddRange(list.EnumerateArray().Select(r => new ReinstallInfo(Requested(r.GetProperty("project").GetString()!), r.GetProperty("id").GetString()!)));
            }
        }
        catch
        {
            snapshot.Restore();
            throw;
        }
        var comparer = OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;
        return new RetargetResult(written.Distinct(comparer).ToList(), restore.Distinct(StringComparer.Ordinal).ToList(), reinstall);
    }

    private static async Task<JsonElement> PluginAsync(string method, object parameters, CancellationToken cancellationToken)
    {
        var json = JsonSerializer.SerializeToElement(parameters, JsonRpcServer.Json);
        var result = await NuGetPlugin.InvokeAsync(method, json, cancellationToken).ConfigureAwait(false);
        return result is JsonElement element ? element : default;
    }

    private static IEnumerable<string> Strings(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var list) && list.ValueKind == JsonValueKind.Array
            ? list.EnumerateArray().Select(e => e.GetString()).OfType<string>()
            : [];

    private static void Ensure()
    {
        if (MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
    }

    // ── Frameworks ──────────────────────────────────────────────────────────────────────

    /// <summary><c>v4.7.2</c> → <c>net472</c>; null for anything else.</summary>
    internal static string? ShortName(string? version)
    {
        var match = FrameworkVersion().Match(version ?? "");
        return match.Success ? "net" + match.Groups[1].Value + match.Groups[2].Value + match.Groups[3].Value : null;
    }

    /// <summary><c>net481</c> → <c>v4.8.1</c>, <c>net40</c> → <c>v4.0</c>; null for anything else.</summary>
    internal static string? VersionOf(string framework)
    {
        var match = NetFramework().Match(framework);
        if (!match.Success)
            return null;
        var digits = match.Groups[1].Value;
        return "v" + string.Join('.', digits.ToCharArray());
    }

    /// <summary>A target framework moniker Baku writes (short form: <c>net10.0</c>,
    /// <c>net8.0-windows</c>, <c>netstandard2.0</c>, <c>net481</c>).</summary>
    internal static bool IsFramework(string framework) => Moniker().IsMatch(framework);

    [GeneratedRegex(@"^\s*v(\d)\.(\d)(?:\.(\d))?\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex FrameworkVersion();

    [GeneratedRegex(@"^net(4\d{1,2})$", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase)]
    private static partial Regex NetFramework();

    [GeneratedRegex(@"^(net\d+\.\d+(-[a-z]+[\d.]*)?|netcoreapp\d\.\d|netstandard\d\.\d|net[1-4]\d{1,2})$", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase)]
    private static partial Regex Moniker();

    // ── global.json ─────────────────────────────────────────────────────────────────────

    /// <summary>The <c>global.json</c> that applies to the solution (its directory, then the parents).</summary>
    internal static GlobalJsonInfo? GlobalJson(string? solutionPath, string baseDirectory)
    {
        var directory = solutionPath is null ? baseDirectory : Path.GetDirectoryName(Path.GetFullPath(solutionPath));
        for (var dir = directory is null ? null : new DirectoryInfo(directory); dir is not null; dir = dir.Parent)
        {
            var path = Path.Combine(dir.FullName, "global.json");
            if (!File.Exists(path))
                continue;
            try
            {
                using var document = JsonDocument.Parse(File.ReadAllText(path), new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
                if (document.RootElement.ValueKind == JsonValueKind.Object && document.RootElement.TryGetProperty("sdk", out var sdk) && sdk.ValueKind == JsonValueKind.Object)
                    return new GlobalJsonInfo(path, Text(sdk, "version"), Text(sdk, "rollForward"));
                return new GlobalJsonInfo(path, null, null);
            }
            catch (JsonException)
            {
                return new GlobalJsonInfo(path, null, null);
            }
        }
        return null;
    }

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    /// <summary>Replaces <c>sdk.version</c> in the text of <c>global.json</c> (the rest of the
    /// file untouched); answers whether the file changed.</summary>
    internal static bool WriteGlobalJson(string path, string version)
    {
        if (!SdkVersion().IsMatch(version))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid SDK version: {version}");
        var text = File.ReadAllText(path);
        var sdk = SdkObject().Match(text);
        if (!sdk.Success)
            throw new RpcException(RpcErrorCodes.InvalidData, $"{path}: no sdk.version");
        var end = text.IndexOf('}', sdk.Index + sdk.Length);
        var body = text[(sdk.Index + sdk.Length)..(end < 0 ? text.Length : end)];
        var current = VersionValue().Match(body);
        if (!current.Success)
            throw new RpcException(RpcErrorCodes.InvalidData, $"{path}: no sdk.version");
        if (current.Groups[2].Value == version)
            return false;
        var at = sdk.Index + sdk.Length + current.Groups[2].Index;
        File.WriteAllText(path, text[..at] + version + text[(at + current.Groups[2].Length)..]);
        return true;
    }

    [GeneratedRegex(@"""sdk""\s*:\s*\{", RegexOptions.CultureInvariant)]
    private static partial Regex SdkObject();

    [GeneratedRegex(@"(""version""\s*:\s*"")([^""]*)""", RegexOptions.CultureInvariant)]
    private static partial Regex VersionValue();

    [GeneratedRegex(@"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$", RegexOptions.CultureInvariant)]
    private static partial Regex SdkVersion();

    /// <summary>The files an operation may write, kept in memory to put them back on a failure.</summary>
    internal sealed class Snapshot
    {
        private readonly Dictionary<string, byte[]?> files;

        public Snapshot(IEnumerable<string> paths)
        {
            files = new Dictionary<string, byte[]?>(OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase);
            foreach (var path in paths)
                files.TryAdd(path, File.Exists(path) ? File.ReadAllBytes(path) : null);
        }

        public void Restore()
        {
            foreach (var (path, content) in files)
            {
                try
                {
                    if (content is null)
                        File.Delete(path);
                    else if (!File.Exists(path) || !File.ReadAllBytes(path).AsSpan().SequenceEqual(content))
                        File.WriteAllBytes(path, content);
                }
                catch (IOException e)
                {
                    Console.Error.WriteLine($"retarget: could not restore {path}: {e.Message}");
                }
                catch (UnauthorizedAccessException e)
                {
                    Console.Error.WriteLine($"retarget: could not restore {path}: {e.Message}");
                }
            }
        }
    }
}

/// <summary>The only class of the retargeting touching MSBuild types (see <see cref="MsBuildLocation"/>).</summary>
internal static partial class MsBuildRetarget
{
    private static readonly StringComparer PathComparer =
        OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static FrameworksResult Read(FrameworksParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var watch = Stopwatch.StartNew();
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        try
        {
            var projects = new List<ProjectFrameworks>();
            foreach (var path in request.Projects)
            {
                cancellationToken.ThrowIfCancellationRequested();
                projects.Add(Describe(collection, context, path, request.SolutionPath, baseDirectory).Facts);
            }
            return new FrameworksResult(projects, Retarget.GlobalJson(request.SolutionPath, baseDirectory), watch.ElapsedMilliseconds);
        }
        finally
        {
            collection.UnloadAllProjects();
        }
    }

    /// <summary>What a project says of its frameworks, and the files of the workspace it reads.</summary>
    private sealed record Described(ProjectFrameworks Facts, string? Full, IReadOnlyList<string> Files);

    private static Described Describe(ProjectCollection collection, EvaluationContext context, string requested, string? solutionPath, string baseDirectory)
    {
        var full = MsBuildProperties.Resolve(requested, solutionPath, baseDirectory);
        ProjectFrameworks Failed(string error) => new(requested, false, "", [], Error: error);
        if (!File.Exists(full))
            return new Described(Failed("not-found"), null, []);
        Project project;
        try
        {
            project = MsBuildProperties.Load(collection, context, full, solutionPath, null);
        }
        catch (InvalidProjectFileException e)
        {
            return new Described(Failed(e.BaseMessage), null, []);
        }
        var sdk = new MsBuildProperties.SdkFiles(project);
        var sdkStyle = !string.IsNullOrWhiteSpace(project.Xml.Sdk)
            || project.Xml.Children.OfType<Microsoft.Build.Construction.ProjectSdkElement>().Any()
            || project.Xml.Imports.Any(i => !string.IsNullOrWhiteSpace(i.Sdk));

        string property;
        List<string> frameworks;
        string? problem = null;
        if (sdkStyle)
        {
            property = string.IsNullOrWhiteSpace(project.GetPropertyValue("TargetFrameworks")) ? "TargetFramework" : "TargetFrameworks";
            frameworks = ProjectProperties.SplitList(project.GetPropertyValue(property));
        }
        else
        {
            property = "TargetFrameworkVersion";
            var identifier = project.GetPropertyValue("TargetFrameworkIdentifier");
            frameworks = Retarget.ShortName(project.GetPropertyValue("TargetFrameworkVersion")) is { } name ? [name] : [];
            if (!string.IsNullOrEmpty(identifier) && !string.Equals(identifier, ".NETFramework", StringComparison.OrdinalIgnoreCase))
                problem = "not-netfx";
        }
        var (definition, definitionProblem) = Definition(project, property, sdk, 0);
        problem ??= definitionProblem;

        var lang = project.GetProperty("LangVersion");
        var langExplicit = lang?.Xml is { } langXml && !sdk.Contains(langXml.ContainingProject.FullPath);
        var directory = Path.GetDirectoryName(full)!;
        var named = Path.Combine(directory, $"packages.{Path.GetFileNameWithoutExtension(full)}.config");
        var plain = Path.Combine(directory, "packages.config");
        var config = File.Exists(named) ? named : File.Exists(plain) ? plain : null;

        var files = project.Imports
            .Select(i => i.ImportedProject.FullPath)
            .Where(p => !string.IsNullOrEmpty(p) && !sdk.Contains(p))
            .Append(full)
            .Concat(config is null ? [] : [config])
            .Distinct(PathComparer)
            .ToList();
        var facts = new ProjectFrameworks(
            requested,
            sdkStyle,
            property,
            frameworks,
            definition,
            problem,
            config,
            NonEmpty(lang?.EvaluatedValue),
            langExplicit,
            NonEmpty(project.GetPropertyValue("Nullable")),
            Workflow: IsWorkflow(project));
        return new Described(facts, full, files);
    }

    /// <summary>The element that holds the value of <paramref name="name"/>, following a value
    /// that is only <c>$(Other)</c> to where <c>Other</c> is defined.</summary>
    private static (FrameworkDefinition? Definition, string? Problem) Definition(Project project, string name, MsBuildProperties.SdkFiles sdk, int depth)
    {
        var property = project.GetProperty(name);
        if (property is null)
            return (null, "not-defined");
        if (property.IsGlobalProperty || property.IsEnvironmentProperty)
            return (null, "global");
        if (property.Xml is not { } xml)
            return (null, "not-defined");
        var file = xml.ContainingProject.FullPath;
        if (sdk.Contains(file))
            return (null, "sdk");
        var raw = xml.Value.Trim();
        var conditions = new[] { xml.Parent?.Condition, xml.Condition }.Where(c => !string.IsNullOrWhiteSpace(c)).ToList();
        var definition = new FrameworkDefinition(
            name,
            file,
            xml.Location.Line > 0 ? xml.Location.Line : null,
            raw,
            conditions.Count == 0 ? null : string.Join(" and ", conditions));
        if (conditions.Any(c => ProjectProperties.ConfigurationOf(c) is null))
            return (definition, "conditioned");
        var reference = Reference().Match(raw);
        if (reference.Success && depth < 4)
            return Definition(project, reference.Groups[1].Value, sdk, depth + 1);
        if (raw.Contains("$(", StringComparison.Ordinal) || raw.Contains("@(", StringComparison.Ordinal) || raw.Contains("%(", StringComparison.Ordinal))
            return (definition, "expression");
        return (definition, null);
    }

    [GeneratedRegex(@"^\$\(([A-Za-z_][\w.-]*)\)$", RegexOptions.CultureInvariant)]
    private static partial Regex Reference();

    /// <summary>Windows Workflow Foundation 3 project (ADR 0020), as the Rust core detects it
    /// (<c>baku_core::dotnet::wf3</c>): its type GUID, a <c>System.Workflow.*</c> or
    /// <c>System.WorkflowServices</c> reference, or a <c>.xoml</c> / <c>.rules</c> item. Its
    /// retargeting to .NET Framework 4.x gets a note: <c>System.Workflow.*</c> is obsolete there.</summary>
    internal static bool IsWorkflow(Project project)
    {
        if (project.GetPropertyValue("ProjectTypeGuids").Contains("14822709-B5A1-4724-98CA-57A101D1B079", StringComparison.OrdinalIgnoreCase))
            return true;
        foreach (var reference in project.GetItems("Reference"))
        {
            var name = reference.EvaluatedInclude.Split(',')[0].Trim();
            if (name.StartsWith("System.Workflow.", StringComparison.OrdinalIgnoreCase)
                || name.Equals("System.WorkflowServices", StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return project.Items.Any(i =>
            i.EvaluatedInclude.EndsWith(".xoml", StringComparison.OrdinalIgnoreCase)
            || i.EvaluatedInclude.EndsWith(".rules", StringComparison.OrdinalIgnoreCase));
    }

    private static string? NonEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    // ── Plan and writes ─────────────────────────────────────────────────────────────────

    internal sealed record ConfigProject(string Path, string Framework, string? Previous);

    internal sealed record RetargetPlan(
        IReadOnlyList<SetPropertiesParams> Writes,
        IReadOnlyList<string> Files,
        IReadOnlyList<string> Restore,
        IReadOnlyList<ConfigProject> PackagesConfig);

    /// <summary>What every change writes, checked before anything is: valid frameworks, a
    /// definition Baku can edit, one value for a definition shared by several projects.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    public static RetargetPlan Plan(RetargetParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var writes = new List<SetPropertiesParams>();
        var files = new List<string>();
        var restore = new List<string>();
        var configs = new List<ConfigProject>();
        var definitions = new Dictionary<string, (string Value, string Project)>(StringComparer.Ordinal);
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        try
        {
            foreach (var change in request.Changes)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (string.IsNullOrWhiteSpace(change.Path))
                    throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
                var described = Describe(collection, context, change.Path, request.SolutionPath, baseDirectory);
                var facts = described.Facts;
                if (facts.Error is not null)
                    throw new RpcException(RpcErrorCodes.InvalidData, $"{change.Path}: {facts.Error}");
                if (facts.Problem is not null || facts.Definition is null)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Path}: target framework not editable ({facts.Problem ?? "not-defined"})");
                var frameworks = (change.Frameworks ?? []).Select(f => f.Trim()).Where(f => f.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                if (frameworks.Count == 0)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Path}: no target framework");
                foreach (var framework in frameworks)
                {
                    if (!Retarget.IsFramework(framework))
                        throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid target framework: {framework}");
                }

                var definition = facts.Definition;
                var changes = new List<PropertyChange>();
                string value;
                if (!facts.SdkStyle)
                {
                    // Classic project: one .NET Framework version; no conversion to SDK-style.
                    if (frameworks.Count != 1 || Retarget.VersionOf(frameworks[0]) is not { } version)
                        throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Path}: a project without SDK targets one .NET Framework version");
                    value = version;
                    changes.Add(new PropertyChange(definition.Property, value, File: definition.File));
                }
                else
                {
                    value = string.Join(';', frameworks);
                    var direct = definition.Property is "TargetFramework" or "TargetFrameworks";
                    if (direct)
                    {
                        var name = frameworks.Count == 1 ? "TargetFramework" : "TargetFrameworks";
                        changes.Add(new PropertyChange(name, value, File: definition.File));
                        if (!string.Equals(name, definition.Property, StringComparison.OrdinalIgnoreCase))
                            changes.Add(new PropertyChange(definition.Property, null, File: definition.File));
                    }
                    else
                    {
                        if (frameworks.Count > 1 && facts.Property == "TargetFramework")
                            throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Path}: $({definition.Property}) gives TargetFramework a single framework");
                        changes.Add(new PropertyChange(definition.Property, value, File: definition.File));
                    }
                }

                // A definition shared by several projects (Directory.Build.props) is written once.
                var key = $"{definition.File}\n{definition.Property}\n{definition.Line}";
                if (definitions.TryGetValue(key, out var seen))
                {
                    if (!string.Equals(seen.Value, value, StringComparison.OrdinalIgnoreCase))
                        throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Path} and {seen.Project} share {definition.Property} of {definition.File}: one value for both");
                }
                else
                {
                    definitions[key] = (value, change.Path);
                    writes.Add(new SetPropertiesParams(described.Full!, changes, SolutionPath: request.SolutionPath));
                }
                files.AddRange(described.Files);
                if (facts.SdkStyle && facts.PackagesConfig is null)
                    restore.Add(change.Path);
                if (facts.PackagesConfig is not null)
                    configs.Add(new ConfigProject(change.Path, frameworks[0], facts.Frameworks.Count > 0 ? facts.Frameworks[0] : null));
            }
        }
        finally
        {
            collection.UnloadAllProjects();
        }
        return new RetargetPlan(
            writes,
            files.Distinct(PathComparer).ToList(),
            restore,
            configs);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static List<string> Write(RetargetPlan plan, string baseDirectory, CancellationToken cancellationToken)
    {
        var written = new List<string>();
        foreach (var write in plan.Writes)
        {
            cancellationToken.ThrowIfCancellationRequested();
            written.AddRange(MsBuildProperties.WriteFiles(write, baseDirectory, cancellationToken));
        }
        return written.Distinct(PathComparer).ToList();
    }
}

// ── Messages (mirrored by src/lib/retarget/types.ts) ────────────────────────────────────

/// <summary>Parameters of <c>project/frameworks</c>: paths relative to the solution directory (else the working directory), or absolute.</summary>
internal sealed record FrameworksParams(IReadOnlyList<string> Projects, string? SolutionPath = null);

/// <summary>The element that holds a project's frameworks.</summary>
/// <param name="Property">Its name: <c>TargetFramework(s)</c>, <c>TargetFrameworkVersion</c>, or
/// the property a <c>$(Name)</c> value points to.</param>
/// <param name="File">Absolute path of the file (the project, <c>Directory.Build.props</c>…).</param>
internal sealed record FrameworkDefinition(string Property, string File, int? Line, string Raw, string? Condition);

/// <summary>Frameworks of a project as MSBuild evaluates them, and where they are defined.</summary>
/// <param name="Property"><c>TargetFramework</c>, <c>TargetFrameworks</c> or <c>TargetFrameworkVersion</c> (classic project).</param>
/// <param name="Frameworks">Short names (<c>net8.0</c>, <c>net472</c>).</param>
/// <param name="Problem">Why the frameworks cannot be written: <c>expression</c>, <c>conditioned</c>,
/// <c>not-defined</c>, <c>sdk</c>, <c>global</c>, <c>not-netfx</c>.</param>
/// <param name="PackagesConfig">The project's <c>packages.config</c>, absolute.</param>
internal sealed record ProjectFrameworks(
    string Path,
    bool SdkStyle,
    string Property,
    IReadOnlyList<string> Frameworks,
    FrameworkDefinition? Definition = null,
    string? Problem = null,
    string? PackagesConfig = null,
    string? LangVersion = null,
    bool LangVersionExplicit = false,
    string? Nullable = null,
    string? Error = null,
    bool Workflow = false);

internal sealed record GlobalJsonInfo(string Path, string? Version, string? RollForward);

internal sealed record FrameworksResult(IReadOnlyList<ProjectFrameworks> Projects, GlobalJsonInfo? GlobalJson, long DurationMs);

/// <summary>The new frameworks of a project.</summary>
internal sealed record RetargetChange(string Path, IReadOnlyList<string> Frameworks);

/// <summary>A package to update in the same operation (<c>nuget/edit</c>).</summary>
internal sealed record PackageUpdate(string Project, string Id, string Version);

/// <summary>Parameters of <c>project/retarget</c>.</summary>
/// <param name="GlobalJsonVersion">New <c>sdk.version</c> of the solution's <c>global.json</c>.</param>
internal sealed record RetargetParams(
    IReadOnlyList<RetargetChange> Changes,
    string? SolutionPath = null,
    IReadOnlyList<PackageUpdate>? PackageUpdates = null,
    string? GlobalJsonVersion = null,
    IReadOnlyList<string>? Sources = null);

/// <summary>A <c>packages.config</c> package marked <c>requireReinstallation</c>.</summary>
internal sealed record ReinstallInfo(string Project, string Id);

/// <param name="Written">Files written, absolute.</param>
/// <param name="Restore">Projects to restore (<c>dotnet restore</c>), as requested.</param>
internal sealed record RetargetResult(IReadOnlyList<string> Written, IReadOnlyList<string> Restore, IReadOnlyList<ReinstallInfo> Reinstall);
