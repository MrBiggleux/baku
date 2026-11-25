using System.Text.RegularExpressions;
using Baku.WorkspaceHost.Protocol;
using Microsoft.VisualStudio.SolutionPersistence.Model;

namespace Baku.WorkspaceHost;

/// <summary>
/// Configuration manager of a solution, as Visual Studio's: the solution's build types
/// (<c>Debug</c>, <c>Release</c>…) and platforms (<c>Any CPU</c>, <c>x64</c>…), and for each
/// project the configuration and platform it builds with in each of them, and whether it builds.
/// The solution's model is Microsoft.VisualStudio.SolutionPersistence's (<c>.sln</c> and
/// <c>.slnx</c> alike); a new build type or platform may also be created in the projects
/// (<c>&lt;Configurations&gt;</c> / <c>&lt;Platforms&gt;</c>, and the property groups of the one
/// it copies), through MSBuild's construction API (<see cref="ProjectConfigurationFiles"/>).
/// </summary>
internal static class ConfigurationManager
{
    /// <summary>Platform of the solution and of SDK projects' defaults.</summary>
    private const string AnyCpu = "Any CPU";

    public static async Task<ConfigurationsResult> ReadAsync(ConfigurationsParams request, CancellationToken cancellationToken)
    {
        var (full, _, model) = await SolutionEditor.OpenAsync(request.Path, cancellationToken).ConfigureAwait(false);
        return Describe(model, Path.GetDirectoryName(full)!);
    }

    public static async Task<ConfigurationsResult> EditAsync(ConfigurationsEditParams request, CancellationToken cancellationToken)
    {
        var (full, serializer, model) = await SolutionEditor.OpenAsync(request.Path, cancellationToken).ConfigureAwait(false);
        var directory = Path.GetDirectoryName(full)!;
        var grid = Grid.Of(model);
        var projectChanges = new List<ProjectChange>();
        try
        {
            foreach (var operation in request.Operations ?? [])
            {
                cancellationToken.ThrowIfCancellationRequested();
                Apply(model, grid, operation, directory, projectChanges);
            }
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException)
        {
            throw new RpcException(RpcErrorCodes.InvalidParams, e.Message);
        }
        grid.WriteTo(model);
        if (projectChanges.Count > 0)
        {
            if (MsBuildLocation.EnsureRegistered() is null)
                throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
            ProjectConfigurationFiles.Apply(projectChanges);
        }
        await serializer.SaveAsync(full, model, cancellationToken).ConfigureAwait(false);
        return Describe(model, directory);
    }

    /// <summary>The same platform for MSBuild: <c>Any CPU</c> (solutions) and <c>AnyCPU</c> (projects).</summary>
    public static bool SamePlatform(string a, string b) =>
        string.Equals(a.Replace(" ", "", StringComparison.Ordinal), b.Replace(" ", "", StringComparison.Ordinal), StringComparison.OrdinalIgnoreCase);

    /// <summary>The project platform of a solution platform (<c>Any CPU</c> → <c>AnyCPU</c>).</summary>
    public static string ProjectPlatform(string solutionPlatform) =>
        string.Equals(solutionPlatform, AnyCpu, StringComparison.OrdinalIgnoreCase) ? "AnyCPU" : solutionPlatform;

    private static ConfigurationsResult Describe(SolutionModel model, string directory)
    {
        var projects = model.SolutionProjects
            .Select(project =>
            {
                var path = Path.GetFullPath(Path.Combine(directory, project.FilePath));
                var (buildTypes, platforms) = ProjectConfigurationFiles.Dimensions(path);
                var cells = new List<ConfigurationCell>();
                foreach (var buildType in model.BuildTypes)
                    foreach (var platform in model.Platforms)
                    {
                        var (projectBuildType, projectPlatform, build, deploy) = project.GetProjectConfiguration(buildType, platform);
                        cells.Add(new ConfigurationCell(buildType, platform, projectBuildType, projectPlatform, build, deploy));
                        // A configuration the project file does not list (yet) still shows.
                        if (projectBuildType is not null && !buildTypes.Contains(projectBuildType, StringComparer.OrdinalIgnoreCase))
                            buildTypes.Add(projectBuildType);
                        if (projectPlatform is not null && !platforms.Any(p => SamePlatform(p, projectPlatform)))
                            platforms.Add(projectPlatform);
                    }
                return new ProjectConfigurations(
                    project.FilePath.Replace('\\', '/'),
                    project.ActualDisplayName,
                    buildTypes,
                    platforms,
                    cells);
            })
            .OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return new ConfigurationsResult([.. model.BuildTypes], [.. model.Platforms], projects);
    }

    private static void Apply(SolutionModel model, Grid grid, ConfigurationOperation operation, string directory, List<ProjectChange> projectChanges)
    {
        string Required(string? value, string what) =>
            string.IsNullOrWhiteSpace(value) ? throw new ArgumentException($"missing {what}") : value.Trim();
        switch (operation.Op)
        {
            case "addBuildType":
            {
                var name = Required(operation.Name, "name");
                if (model.BuildTypes.Contains(name, StringComparer.OrdinalIgnoreCase))
                    throw new ArgumentException($"build type already exists: {name}");
                model.AddBuildType(name);
                var from = operation.CopyFrom is { Length: > 0 } copy && model.BuildTypes.Contains(copy) ? copy : null;
                foreach (var project in grid.Projects)
                    foreach (var platform in model.Platforms)
                    {
                        var source = from is null ? null : grid.Get(project, from, platform);
                        grid.Set(project, name, platform, source is null
                            ? new Cell(operation.CreateInProjects ? name : null, null, true, false)
                            : source with { BuildType = operation.CreateInProjects ? name : source.BuildType });
                    }
                if (operation.CreateInProjects)
                    foreach (var project in model.SolutionProjects)
                        projectChanges.Add(new ProjectChange(ProjectPath(directory, project), BuildDimension.BuildType, name, from));
                break;
            }
            case "addPlatform":
            {
                var name = Required(operation.Name, "name");
                if (model.Platforms.Contains(name, StringComparer.OrdinalIgnoreCase))
                    throw new ArgumentException($"platform already exists: {name}");
                model.AddPlatform(name);
                var from = operation.CopyFrom is { Length: > 0 } copy && model.Platforms.Contains(copy) ? copy : null;
                foreach (var project in grid.Projects)
                    foreach (var buildType in model.BuildTypes)
                    {
                        var source = from is null ? null : grid.Get(project, buildType, from);
                        var platform = operation.CreateInProjects ? name : null;
                        grid.Set(project, buildType, name, source is null
                            ? new Cell(null, platform, true, false)
                            : source with { Platform = platform ?? source.Platform });
                    }
                if (operation.CreateInProjects)
                    foreach (var project in model.SolutionProjects)
                        projectChanges.Add(new ProjectChange(ProjectPath(directory, project), BuildDimension.Platform, ProjectPlatform(name),
                            from is null ? null : ProjectPlatform(from)));
                break;
            }
            case "removeBuildType":
            {
                var name = Required(operation.Name, "name");
                if (model.BuildTypes.Count <= 1) throw new ArgumentException("the last build type stays");
                if (!model.RemoveBuildType(name)) throw new ArgumentException($"no build type {name}");
                grid.Forget(name, null);
                break;
            }
            case "removePlatform":
            {
                var name = Required(operation.Name, "name");
                if (model.Platforms.Count <= 1) throw new ArgumentException("the last platform stays");
                if (!model.RemovePlatform(name)) throw new ArgumentException($"no platform {name}");
                grid.Forget(null, name);
                break;
            }
            case "renameBuildType":
            {
                var name = Required(operation.Name, "name");
                var to = Required(operation.To, "new name");
                if (!model.BuildTypes.Contains(name)) throw new ArgumentException($"no build type {name}");
                if (model.BuildTypes.Contains(to, StringComparer.OrdinalIgnoreCase)) throw new ArgumentException($"build type already exists: {to}");
                model.AddBuildType(to);
                foreach (var project in grid.Projects)
                    foreach (var platform in model.Platforms)
                        if (grid.Get(project, name, platform) is { } cell) grid.Set(project, to, platform, cell);
                model.RemoveBuildType(name);
                grid.Forget(name, null);
                break;
            }
            case "renamePlatform":
            {
                var name = Required(operation.Name, "name");
                var to = Required(operation.To, "new name");
                if (!model.Platforms.Contains(name)) throw new ArgumentException($"no platform {name}");
                if (model.Platforms.Contains(to, StringComparer.OrdinalIgnoreCase)) throw new ArgumentException($"platform already exists: {to}");
                model.AddPlatform(to);
                foreach (var project in grid.Projects)
                    foreach (var buildType in model.BuildTypes)
                        if (grid.Get(project, buildType, name) is { } cell) grid.Set(project, buildType, to, cell);
                model.RemovePlatform(name);
                grid.Forget(null, name);
                break;
            }
            case "setProject":
            {
                var path = Required(operation.Project, "project");
                var project = model.SolutionProjects.FirstOrDefault(p => string.Equals(p.FilePath.Replace('\\', '/'), path.Replace('\\', '/'), StringComparison.OrdinalIgnoreCase))
                    ?? throw new ArgumentException($"no project {path}");
                var buildType = Required(operation.BuildType, "build type");
                var platform = Required(operation.Platform, "platform");
                var cell = grid.Get(project, buildType, platform) ?? new Cell(null, null, true, false);
                grid.Set(project, buildType, platform, cell with
                {
                    BuildType = operation.ProjectBuildType ?? cell.BuildType,
                    Platform = operation.ProjectPlatform ?? cell.Platform,
                    Build = operation.Build ?? cell.Build,
                    Deploy = operation.Deploy ?? cell.Deploy,
                });
                break;
            }
            default:
                throw new ArgumentException($"unknown operation {operation.Op}");
        }
    }

    private static string ProjectPath(string directory, SolutionProjectModel project) =>
        Path.GetFullPath(Path.Combine(directory, project.FilePath));

    /// <summary>What a project builds with in one configuration of the solution.</summary>
    private sealed record Cell(string? BuildType, string? Platform, bool Build, bool Deploy);

    /// <summary>
    /// The mapping of every project in every configuration, explicit while edited, written back
    /// as one rule per value then distilled by the library (the shortest rules that say it).
    /// </summary>
    private sealed class Grid
    {
        private readonly Dictionary<SolutionProjectModel, Dictionary<(string, string), Cell>> cells = [];

        public IEnumerable<SolutionProjectModel> Projects => cells.Keys;

        public static Grid Of(SolutionModel model)
        {
            var grid = new Grid();
            foreach (var project in model.SolutionProjects)
            {
                var map = grid.cells[project] = [];
                foreach (var buildType in model.BuildTypes)
                    foreach (var platform in model.Platforms)
                    {
                        var (projectBuildType, projectPlatform, build, deploy) = project.GetProjectConfiguration(buildType, platform);
                        map[(buildType, platform)] = new Cell(projectBuildType, projectPlatform, build, deploy);
                    }
            }
            return grid;
        }

        public Cell? Get(SolutionProjectModel project, string buildType, string platform) =>
            cells.TryGetValue(project, out var map) && map.TryGetValue((buildType, platform), out var cell) ? cell : null;

        public void Set(SolutionProjectModel project, string buildType, string platform, Cell cell) =>
            cells[project][(buildType, platform)] = cell;

        public void Forget(string? buildType, string? platform)
        {
            foreach (var map in cells.Values)
                foreach (var key in map.Keys.Where(k => (buildType is null || k.Item1 == buildType) && (platform is null || k.Item2 == platform)).ToList())
                    map.Remove(key);
        }

        public void WriteTo(SolutionModel model)
        {
            foreach (var (project, map) in cells)
            {
                var rules = new List<ConfigurationRule>();
                foreach (var ((buildType, platform), cell) in map)
                {
                    if (!model.BuildTypes.Contains(buildType) || !model.Platforms.Contains(platform)) continue;
                    rules.Add(new ConfigurationRule(BuildDimension.BuildType, buildType, platform, cell.BuildType ?? buildType));
                    rules.Add(new ConfigurationRule(BuildDimension.Platform, buildType, platform, cell.Platform ?? platform));
                    if (!cell.Build) rules.Add(new ConfigurationRule(BuildDimension.Build, buildType, platform, bool.FalseString));
                    if (cell.Deploy) rules.Add(new ConfigurationRule(BuildDimension.Deploy, buildType, platform, bool.TrueString));
                }
                project.ProjectConfigurationRules = rules;
            }
            model.DistillProjectConfigurations();
        }
    }
}

/// <summary>A build type or platform to create in a project file, copying <c>From</c>'s property groups.</summary>
internal sealed record ProjectChange(string Path, BuildDimension Dimension, string Name, string? From);

/// <summary>The project files' side of the configuration manager (MSBuild types only here).</summary>
internal static partial class ProjectConfigurationFiles
{
    /// <summary>
    /// The configurations and platforms a project file declares: <c>&lt;Configurations&gt;</c> and
    /// <c>&lt;Platforms&gt;</c> (an SDK project's defaults otherwise: <c>Debug;Release</c>,
    /// <c>AnyCPU</c>), and those its property groups are conditioned on (a legacy project).
    /// Read without evaluation (no MSBuild needed: the XML is enough).
    /// </summary>
    public static (List<string> BuildTypes, List<string> Platforms) Dimensions(string path)
    {
        var buildTypes = new List<string>();
        var platforms = new List<string>();
        void Add(List<string> list, string value)
        {
            value = value.Trim();
            if (value.Length > 0 && !value.Contains('$') && !list.Any(v => ConfigurationManager.SamePlatform(v, value))) list.Add(value);
        }
        System.Xml.Linq.XDocument document;
        try
        {
            document = System.Xml.Linq.XDocument.Load(path);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Xml.XmlException)
        {
            return (buildTypes, platforms);
        }
        var root = document.Root;
        if (root is null) return (buildTypes, platforms);
        var sdk = root.Attribute("Sdk") is not null || root.Elements().Any(e => e.Name.LocalName == "Sdk" || (e.Name.LocalName == "Import" && e.Attribute("Sdk") is not null));
        // An SDK project's defaults, unless it lists its own.
        if (sdk)
        {
            if (!root.Descendants().Any(e => e.Name.LocalName == "Configurations"))
                foreach (var value in new[] { "Debug", "Release" }) Add(buildTypes, value);
            if (!root.Descendants().Any(e => e.Name.LocalName == "Platforms")) Add(platforms, "AnyCPU");
        }
        foreach (var property in root.Descendants().Where(e => e.Parent?.Name.LocalName == "PropertyGroup"))
        {
            if (property.Name.LocalName == "Configurations")
                foreach (var value in property.Value.Split(';')) Add(buildTypes, value);
            else if (property.Name.LocalName == "Platforms")
                foreach (var value in property.Value.Split(';')) Add(platforms, value);
        }
        foreach (var condition in root.Descendants().Select(e => e.Attribute("Condition")?.Value).OfType<string>())
        {
            var match = PairCondition().Match(condition);
            if (match.Success)
            {
                Add(buildTypes, match.Groups["configuration"].Value);
                Add(platforms, match.Groups["platform"].Value);
                continue;
            }
            if (ConfigurationCondition().Match(condition) is { Success: true } configuration) Add(buildTypes, configuration.Groups["value"].Value);
            if (PlatformCondition().Match(condition) is { Success: true } platform) Add(platforms, platform.Groups["value"].Value);
        }
        return (buildTypes, platforms);
    }

    /// <summary>Creates build types and platforms in project files (each file saved once).</summary>
    public static void Apply(IReadOnlyList<ProjectChange> changes)
    {
        foreach (var group in changes.GroupBy(c => c.Path, StringComparer.OrdinalIgnoreCase))
        {
            if (!File.Exists(group.Key)) continue;
            Files.Apply(group.Key, group.ToList());
        }
    }

    [GeneratedRegex(@"'\s*\$\(Configuration\)\s*\|\s*\$\(Platform\)\s*'\s*==\s*'(?<configuration>[^'|]*)\|(?<platform>[^']*)'", RegexOptions.IgnoreCase)]
    internal static partial Regex PairCondition();

    [GeneratedRegex(@"'\s*\$\(Configuration\)\s*'\s*==\s*'(?<value>[^']*)'", RegexOptions.IgnoreCase)]
    internal static partial Regex ConfigurationCondition();

    [GeneratedRegex(@"'\s*\$\(Platform\)\s*'\s*==\s*'(?<value>[^']*)'", RegexOptions.IgnoreCase)]
    internal static partial Regex PlatformCondition();

    /// <summary>MSBuild's construction API, loaded only once MSBuild is registered.</summary>
    private static class Files
    {
        public static void Apply(string path, IReadOnlyList<ProjectChange> changes)
        {
            using var collection = new Microsoft.Build.Evaluation.ProjectCollection();
            var root = Microsoft.Build.Construction.ProjectRootElement.Open(path, collection, preserveFormatting: true);
            var sdk = !string.IsNullOrEmpty(root.Sdk) || root.Imports.Any(i => !string.IsNullOrEmpty(i.Sdk));
            foreach (var change in changes)
            {
                var (declared, platforms) = Dimensions(path);
                var list = change.Dimension == Microsoft.VisualStudio.SolutionPersistence.Model.BuildDimension.BuildType ? declared : platforms;
                if (list.Any(v => ConfigurationManager.SamePlatform(v, change.Name))) continue;
                if (sdk)
                {
                    // `<Configurations>` / `<Platforms>`: the SDK's defaults written out first.
                    var property = change.Dimension == Microsoft.VisualStudio.SolutionPersistence.Model.BuildDimension.BuildType ? "Configurations" : "Platforms";
                    MsBuildProperties.SetProperty(root, property, string.Join(';', list.Append(change.Name)), null);
                }
                if (change.From is { } from) CopyGroups(root, change, from);
                root.Save();
            }
        }

        /// <summary>The property groups conditioned on <paramref name="from"/>, copied for the new name.</summary>
        private static void CopyGroups(Microsoft.Build.Construction.ProjectRootElement root, ProjectChange change, string from)
        {
            var buildType = change.Dimension == Microsoft.VisualStudio.SolutionPersistence.Model.BuildDimension.BuildType;
            foreach (var group in root.PropertyGroups.Where(g => g.Parent == root).ToList())
            {
                var condition = group.Condition;
                if (condition.Length == 0) continue;
                string? renamed = null;
                if (PairCondition().Match(condition) is { Success: true } pair)
                {
                    var configuration = pair.Groups["configuration"].Value;
                    var platform = pair.Groups["platform"].Value;
                    if (buildType && string.Equals(configuration, from, StringComparison.OrdinalIgnoreCase))
                        renamed = condition.Replace(pair.Value, $"'$(Configuration)|$(Platform)' == '{change.Name}|{platform}'");
                    else if (!buildType && ConfigurationManager.SamePlatform(platform, from))
                        renamed = condition.Replace(pair.Value, $"'$(Configuration)|$(Platform)' == '{configuration}|{change.Name}'");
                }
                else if (buildType && ConfigurationCondition().Match(condition) is { Success: true } single
                    && string.Equals(single.Groups["value"].Value, from, StringComparison.OrdinalIgnoreCase))
                    renamed = condition.Replace(single.Value, $"'$(Configuration)' == '{change.Name}'");
                else if (!buildType && PlatformCondition().Match(condition) is { Success: true } platformOnly
                    && ConfigurationManager.SamePlatform(platformOnly.Groups["value"].Value, from))
                    renamed = condition.Replace(platformOnly.Value, $"'$(Platform)' == '{change.Name}'");
                if (renamed is null) continue;
                var copy = root.CreatePropertyGroupElement();
                root.InsertAfterChild(copy, group);
                copy.Condition = renamed;
                foreach (var property in group.Properties)
                {
                    var value = property.Value;
                    // A legacy project names its platform in the group (x86, x64…).
                    if (!buildType && string.Equals(property.Name, "PlatformTarget", StringComparison.OrdinalIgnoreCase))
                        value = change.Name;
                    var added = copy.AddProperty(property.Name, value);
                    added.Condition = property.Condition;
                }
            }
        }
    }
}

/// <summary>Parameters of <c>solution/configurations</c>.</summary>
internal sealed record ConfigurationsParams(string Path);

/// <summary>
/// An operation of <c>solution/editConfigurations</c>: <c>addBuildType</c> / <c>addPlatform</c>
/// (<c>Name</c>, copying <c>CopyFrom</c>'s mapping, created in the projects with
/// <c>CreateInProjects</c>), <c>removeBuildType</c> / <c>removePlatform</c> (<c>Name</c>),
/// <c>renameBuildType</c> / <c>renamePlatform</c> (<c>Name</c> → <c>To</c>), <c>setProject</c>
/// (<c>Project</c> in <c>BuildType</c>|<c>Platform</c>: its configuration, platform, build, deploy).
/// </summary>
internal sealed record ConfigurationOperation(
    string Op,
    string? Name = null,
    string? To = null,
    string? CopyFrom = null,
    bool CreateInProjects = false,
    string? Project = null,
    string? BuildType = null,
    string? Platform = null,
    string? ProjectBuildType = null,
    string? ProjectPlatform = null,
    bool? Build = null,
    bool? Deploy = null);

internal sealed record ConfigurationsEditParams(string Path, IReadOnlyList<ConfigurationOperation>? Operations);

/// <summary>What a project builds with in one configuration of the solution.</summary>
internal sealed record ConfigurationCell(string BuildType, string Platform, string? ProjectBuildType, string? ProjectPlatform, bool Build, bool Deploy);

/// <summary>A project of the configuration manager: what its file declares, and its mapping.</summary>
internal sealed record ProjectConfigurations(string Path, string Name, IReadOnlyList<string> BuildTypes, IReadOnlyList<string> Platforms, IReadOnlyList<ConfigurationCell> Cells);

internal sealed record ConfigurationsResult(IReadOnlyList<string> BuildTypes, IReadOnlyList<string> Platforms, IReadOnlyList<ProjectConfigurations> Projects);
