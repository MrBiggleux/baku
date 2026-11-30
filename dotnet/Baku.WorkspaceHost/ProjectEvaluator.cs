using System.Diagnostics;
using System.Runtime.CompilerServices;
using Baku.WorkspaceHost.Protocol;
using Microsoft.Build.Construction;
using Microsoft.Build.Definition;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Evaluation.Context;
using Microsoft.Build.Exceptions;

namespace Baku.WorkspaceHost;

/// <summary>
/// MSBuild evaluation of project files (no build, no restore): properties, references and item
/// counts after conditions, imports and <c>Directory.*.props</c>. This is the second, slower
/// stage of the explorer (ADR 0008); Baku caches its results on disk.
/// </summary>
internal static class ProjectEvaluator
{
    /// <summary>Evaluates a batch of projects in parallel, one result per project, in order.</summary>
    /// <param name="baseDirectory">Directory of relative paths when the batch has no solution.</param>
    public static async Task<EvaluateManyResult> EvaluateManyAsync(EvaluateManyParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (request.Projects is null)
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing projects");
        // MSBuild must be registered before any of its types is loaded: the evaluation itself is
        // in another class, compiled only after this check.
        if (MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
        request = await WithProjectConfigurationsAsync(request, cancellationToken).ConfigureAwait(false);
        return await MsBuildEvaluator.EvaluateManyAsync(request, baseDirectory, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// The batch's configuration is the solution's (<c>Debug</c> and <c>x64</c>, or <c>Any CPU</c>
    /// when no platform is given): each project is evaluated with the configuration and platform
    /// the solution maps it to, as a build of the solution does (a project's <c>Resources|AnyCPU</c>
    /// in the solution's <c>Debug|Any CPU</c>). Projects the solution does not list, or a batch
    /// without a solution, keep the batch's values.
    /// </summary>
    internal static async Task<EvaluateManyParams> WithProjectConfigurationsAsync(EvaluateManyParams request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Configuration) || request.SolutionPath is not { Length: > 0 } solution)
            return request;
        var extension = Path.GetExtension(solution);
        if (!extension.Equals(".sln", StringComparison.OrdinalIgnoreCase) && !extension.Equals(".slnx", StringComparison.OrdinalIgnoreCase))
            return request;
        string directory;
        Microsoft.VisualStudio.SolutionPersistence.Model.SolutionModel model;
        try
        {
            var (full, _, opened) = await SolutionEditor.OpenAsync(solution, cancellationToken).ConfigureAwait(false);
            directory = Path.GetDirectoryName(full)!;
            model = opened;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            return request;
        }
        var buildType = model.BuildTypes.FirstOrDefault(b => b.Equals(request.Configuration, StringComparison.OrdinalIgnoreCase));
        var wanted = request.Platform ?? "Any CPU";
        var platform = model.Platforms.FirstOrDefault(p => ConfigurationManager.SamePlatform(p, wanted));
        if (buildType is null || platform is null)
            return request;
        var projects = request.Projects.Select(item =>
        {
            if (item.Configuration is not null || item.Platform is not null)
                return item;
            var full = Path.GetFullPath(Path.IsPathRooted(item.Path) ? item.Path : Path.Combine(directory, item.Path));
            var project = model.SolutionProjects.FirstOrDefault(p =>
                string.Equals(Path.GetFullPath(Path.Combine(directory, p.FilePath.Replace('\\', Path.DirectorySeparatorChar))), full, StringComparison.OrdinalIgnoreCase));
            if (project is null)
                return item;
            var (projectBuildType, projectPlatform, _, _) = project.GetProjectConfiguration(buildType, platform);
            return item with
            {
                Configuration = projectBuildType ?? request.Configuration,
                Platform = projectPlatform is null ? request.Platform : ConfigurationManager.ProjectPlatform(projectPlatform),
            };
        }).ToList();
        return request with { Projects = projects };
    }
}

/// <summary>The only class touching MSBuild types (see <see cref="MsBuildLocation"/>).</summary>
internal static class MsBuildEvaluator
{
    // An unresolved SDK fails the evaluation with MSBuild's message (`FailOnUnresolvedSdk`): with
    // missing imports ignored, it was skipped silently, and the project failed further on with an
    // error of a package that relies on the SDK (`[System.Version]::Parse('')` of coverlet).
    private const ProjectLoadSettings LoadSettings =
        ProjectLoadSettings.IgnoreMissingImports
        | ProjectLoadSettings.IgnoreInvalidImports
        | ProjectLoadSettings.IgnoreEmptyImports
        | ProjectLoadSettings.RecordDuplicateButNotCircularImports
        | ProjectLoadSettings.FailOnUnresolvedSdk;

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static async Task<EvaluateManyResult> EvaluateManyAsync(EvaluateManyParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var watch = Stopwatch.StartNew();
        var results = new EvaluatedProject[request.Projects.Count];
        // One collection per request: its XML cache shares the imports (Directory.Build.props,
        // the SDK's targets) between the projects of the batch, and nothing outlives the request.
        // The shared evaluation context also caches file system lookups and SDK resolution.
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        var options = new ParallelOptions
        {
            MaxDegreeOfParallelism = Math.Max(1, Math.Min(Environment.ProcessorCount, 8)),
            CancellationToken = cancellationToken,
        };
        try
        {
            await Parallel.ForEachAsync(Enumerable.Range(0, results.Length), options, (index, token) =>
            {
                token.ThrowIfCancellationRequested();
                results[index] = Evaluate(collection, context, request, request.Projects[index], baseDirectory);
                return ValueTask.CompletedTask;
            }).ConfigureAwait(false);
        }
        finally
        {
            collection.UnloadAllProjects();
        }
        return new EvaluateManyResult(results, watch.ElapsedMilliseconds);
    }

    private static EvaluatedProject Evaluate(ProjectCollection collection, EvaluationContext context, EvaluateManyParams batch, EvaluateParams item, string baseDirectory)
    {
        var watch = Stopwatch.StartNew();
        var solution = item.SolutionPath ?? batch.SolutionPath;
        var root = solution is null ? baseDirectory : Path.GetDirectoryName(Path.GetFullPath(solution)) ?? baseDirectory;
        var full = Path.GetFullPath(Path.IsPathRooted(item.Path) ? item.Path : Path.Combine(root, item.Path));
        if (!File.Exists(full))
            return new EvaluatedProject(item.Path, Error: $"project not found: {full}");

        var global = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        void Set(string name, string? value)
        {
            if (!string.IsNullOrWhiteSpace(value))
                global[name] = value;
        }
        Set("Configuration", item.Configuration ?? batch.Configuration);
        Set("Platform", item.Platform ?? batch.Platform);
        Set("TargetFramework", item.TargetFramework);
        if (solution is not null)
        {
            // As Visual Studio and `dotnet build x.sln` do: some projects depend on them.
            var solutionFull = Path.GetFullPath(solution);
            Set("SolutionPath", solutionFull);
            Set("SolutionDir", Path.GetDirectoryName(solutionFull) + Path.DirectorySeparatorChar);
            Set("SolutionFileName", Path.GetFileName(solutionFull));
            Set("SolutionName", Path.GetFileNameWithoutExtension(solutionFull));
            Set("SolutionExt", Path.GetExtension(solutionFull));
        }

        Project Load() => Project.FromFile(full, new ProjectOptions
        {
            ProjectCollection = collection,
            GlobalProperties = global,
            LoadSettings = LoadSettings,
            EvaluationContext = context,
        });
        try
        {
            Project project;
            try
            {
                project = Load();
            }
            catch (InvalidProjectFileException e) when (ParsesEmptyVersion(e) && MsBuildLocation.Info?.SdkVersion is { Length: > 0 } sdk && !global.ContainsKey("NETCoreSdkVersion"))
            {
                // coverlet.collector and Microsoft.CodeCoverage parse `$(NETCoreSdkVersion)`
                // without a guard: where the SDK did not set it, the registered SDK's version.
                global["NETCoreSdkVersion"] = sdk;
                project = Load();
            }
            return Describe(item.Path, project, root, watch);
        }
        catch (InvalidProjectFileException e)
        {
            return new EvaluatedProject(item.Path, Error: e.BaseMessage, DurationMs: watch.ElapsedMilliseconds);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or ArgumentException)
        {
            return new EvaluatedProject(item.Path, Error: e.Message, DurationMs: watch.ElapsedMilliseconds);
        }
    }

    /// <summary>MSB4184 on <c>[System.Version]::Parse('')</c>: a package read an empty SDK version.</summary>
    internal static bool ParsesEmptyVersion(InvalidProjectFileException e) =>
        e.ErrorCode == "MSB4184" && e.BaseMessage.Contains("[System.Version]::Parse('')", StringComparison.Ordinal);

    private static EvaluatedProject Describe(string requested, Project project, string root, Stopwatch watch)
    {
        string? Property(string name)
        {
            var value = project.GetPropertyValue(name).Trim();
            return value.Length == 0 ? null : value;
        }

        var targetFramework = Property("TargetFramework");
        var frameworks = (Property("TargetFrameworks") ?? targetFramework ?? "")
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var central = string.Equals(Property("ManagePackageVersionsCentrally"), "true", StringComparison.OrdinalIgnoreCase);
        var centralVersions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var version in project.GetItems("PackageVersion"))
            centralVersions[version.EvaluatedInclude] = version.GetMetadataValue("Version");

        var packages = new List<EvaluatedPackage>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var package in project.GetItems("PackageReference"))
        {
            var name = package.EvaluatedInclude;
            if (!seen.Add(name))
                continue;
            var overridden = NonEmpty(package.GetMetadataValue("VersionOverride"));
            var own = NonEmpty(package.GetMetadataValue("Version"));
            var fromCentral = overridden is null && own is null && central && centralVersions.ContainsKey(name);
            var version = overridden ?? own ?? (fromCentral ? NonEmpty(centralVersions[name]) : null);
            var isImplicit = string.Equals(package.GetMetadataValue("IsImplicitlyDefined"), "true", StringComparison.OrdinalIgnoreCase);
            packages.Add(new EvaluatedPackage(name, version, fromCentral, isImplicit));
        }

        var references = project.GetItems("ProjectReference")
            .Select(r => SolutionLoader.Normalize(r.EvaluatedInclude))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        // Outer evaluation of a multi-targeted project: default items are not defined there.
        var outer = targetFramework is null && frameworks.Count > 1;
        var items = outer
            ? null
            : new ItemCounts(
                project.GetItems("Compile").Count,
                project.GetItems("None").Count,
                project.GetItems("Content").Count);

        return new EvaluatedProject(
            requested,
            Sdk: NonEmpty(project.Xml.Sdk) ?? project.Xml.Children.OfType<ProjectSdkElement>().FirstOrDefault()?.Name,
            TargetFramework: targetFramework,
            TargetFrameworks: frameworks,
            OutputType: Property("OutputType"),
            // Legacy web application (IIS Express) among the startup projects (issue #67).
            ProjectTypeGuids: Property("ProjectTypeGuids"),
            AssemblyName: Property("AssemblyName"),
            // Output assembly of the inner (or single-target) evaluation: the program the debugger
            // launches (issue #42); MSBuild defines it at evaluation time.
            TargetPath: outer ? null : Property("TargetPath"),
            RootNamespace: Property("RootNamespace"),
            LangVersion: Property("LangVersion"),
            Nullable: Property("Nullable"),
            PackageReferences: packages,
            ProjectReferences: references,
            AssemblyReferences: MsBuildProperties.AssemblyReferences(project),
            Items: items,
            Imports: UserImports(project),
            DependentUpon: outer ? null : DependentFiles(project, root),
            DurationMs: watch.ElapsedMilliseconds);
    }

    /// <summary>
    /// Items with a <c>DependentUpon</c> parent (file nesting of the explorer, issue #61), paths
    /// relative to <paramref name="root"/> (the solution directory), <c>/</c> separators. The
    /// parent is relative to the item's folder, as Visual Studio reads it.
    /// </summary>
    private static List<DependentFile>? DependentFiles(Project project, string root)
    {
        var directory = project.DirectoryPath;
        List<DependentFile>? files = null;
        foreach (var item in project.Items)
        {
            var parent = item.GetMetadataValue("DependentUpon");
            if (string.IsNullOrWhiteSpace(parent) || item.EvaluatedInclude.Contains('*', StringComparison.Ordinal))
                continue;
            var file = Path.GetFullPath(Path.Combine(directory, item.EvaluatedInclude.Replace('\\', Path.DirectorySeparatorChar)));
            var parentPath = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(file) ?? directory, parent.Trim().Replace('\\', Path.DirectorySeparatorChar)));
            (files ??= []).Add(new DependentFile(
                SolutionLoader.Normalize(Path.GetRelativePath(root, file)),
                SolutionLoader.Normalize(Path.GetRelativePath(root, parentPath))));
        }
        return files;
    }

    /// <summary>
    /// Imported files that belong to the workspace (<c>Directory.Build.props</c>,
    /// <c>Directory.Packages.props</c>, <c>obj/*.nuget.g.props</c>…): not those of the SDK, of
    /// MSBuild or of the NuGet cache. Baku watches them to invalidate its cache.
    /// </summary>
    private static List<string> UserImports(Project project)
    {
        var excluded = new List<string>();
        void Exclude(string? directory)
        {
            if (string.IsNullOrWhiteSpace(directory))
                return;
            var full = Path.GetFullPath(directory);
            excluded.Add(full.EndsWith(Path.DirectorySeparatorChar) ? full : full + Path.DirectorySeparatorChar);
        }
        // <dotnet>/sdk/<version>/ → <dotnet>/ (sdk, packs, sdk-manifests…).
        var tools = project.GetPropertyValue("MSBuildToolsPath");
        if (!string.IsNullOrEmpty(tools))
            Exclude(Directory.GetParent(Path.GetFullPath(tools).TrimEnd(Path.DirectorySeparatorChar))?.Parent?.FullName ?? tools);
        Exclude(project.GetPropertyValue("MSBuildExtensionsPath"));
        Exclude(project.GetPropertyValue("MSBuildSDKsPath"));
        Exclude(project.GetPropertyValue("NuGetPackageRoot"));

        var comparison = OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;
        return project.Imports
            .Select(i => i.ImportedProject.FullPath)
            .Where(path => !string.IsNullOrEmpty(path) && !excluded.Any(prefix => path.StartsWith(prefix, comparison)))
            .Distinct(OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static string? NonEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
