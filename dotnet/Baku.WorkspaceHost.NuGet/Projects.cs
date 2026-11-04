using Microsoft.Build.Construction;
using Microsoft.Build.Definition;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Evaluation.Context;
using Microsoft.Build.Exceptions;
using NuGet.Frameworks;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>
/// Packages of projects as MSBuild sees them (<c>nuget/projects</c>): <c>PackageReference</c>
/// items of SDK-style and legacy projects (with central package management:
/// <c>PackageVersion</c> of <c>Directory.Packages.props</c>, <c>VersionOverride</c>), or the
/// <c>packages.config</c> of a .NET Framework project. A multi-targeted project is evaluated
/// once per framework too, for the references conditioned on one.
/// </summary>
internal static class Projects
{
    internal const ProjectLoadSettings LoadSettings =
        ProjectLoadSettings.IgnoreMissingImports
        | ProjectLoadSettings.IgnoreInvalidImports
        | ProjectLoadSettings.IgnoreEmptyImports
        | ProjectLoadSettings.RecordDuplicateButNotCircularImports;

    internal static readonly StringComparison PathComparison =
        OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;

    internal static readonly StringComparer PathComparer =
        OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;

    public static ProjectsResult Read(ProjectsParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        try
        {
            var projects = new List<ProjectPackages>();
            foreach (var path in request.Projects)
            {
                cancellationToken.ThrowIfCancellationRequested();
                try
                {
                    projects.Add(ReadOne(collection, context, path, Resolve(path, request.SolutionPath, baseDirectory), request.SolutionPath));
                }
                catch (InvalidProjectFileException e)
                {
                    projects.Add(new ProjectPackages(path, "packageReference", [], [], Error: e.BaseMessage));
                }
                catch (IOException e)
                {
                    projects.Add(new ProjectPackages(path, "packageReference", [], [], Error: e.Message));
                }
            }
            return new ProjectsResult(projects);
        }
        finally
        {
            collection.UnloadAllProjects();
        }
    }

    private static ProjectPackages ReadOne(ProjectCollection collection, EvaluationContext context, string requested, string full, string? solutionPath)
    {
        if (!File.Exists(full))
            return new ProjectPackages(requested, "packageReference", [], [], Error: "not-found");
        var project = Load(collection, context, full, solutionPath, null);
        var frameworks = TargetFrameworks(project);
        var config = PackagesConfigFile(full);
        if (config is not null)
        {
            var packages = PackagesConfig.Read(config)
                .Select(p => new InstalledPackage(p.Id, p.Version, File: config))
                .ToList();
            return new ProjectPackages(requested, "packagesConfig", frameworks, packages);
        }

        var central = IsCentral(project);
        var found = new Dictionary<string, InstalledPackage>(StringComparer.OrdinalIgnoreCase);
        var perFramework = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        var evaluations = new List<(string? Framework, Project Project)> { (null, project) };
        var raw = MultiTargets(project).Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (raw.Length > 1)
            evaluations.AddRange(raw.Select(f => ((string?)f, Load(collection, context, full, solutionPath, f))));
        foreach (var (framework, evaluation) in evaluations)
        {
            foreach (var package in Packages(evaluation, central))
            {
                found.TryAdd(package.Id, package);
                if (framework is not null)
                {
                    if (!perFramework.TryGetValue(package.Id, out var set))
                        perFramework[package.Id] = set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    set.Add(framework);
                }
            }
        }
        var list = found.Values
            .Select(p => perFramework.TryGetValue(p.Id, out var set) && set.Count < raw.Length
                ? p with { Frameworks = raw.Where(set.Contains).ToList() }
                : p)
            .OrderBy(p => p.Id, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return new ProjectPackages(requested, central ? "central" : "packageReference", frameworks, list, central ? CentralFile(project) : null);
    }

    private static string MultiTargets(Project project) => project.GetPropertyValue("TargetFrameworks");

    internal static Project Load(ProjectCollection collection, EvaluationContext context, string full, string? solutionPath, string? targetFramework)
    {
        var global = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (targetFramework is not null)
            global["TargetFramework"] = targetFramework;
        if (solutionPath is not null)
        {
            var solution = Path.GetFullPath(solutionPath);
            global["SolutionPath"] = solution;
            global["SolutionDir"] = Path.GetDirectoryName(solution) + Path.DirectorySeparatorChar;
            global["SolutionFileName"] = Path.GetFileName(solution);
            global["SolutionName"] = Path.GetFileNameWithoutExtension(solution);
            global["SolutionExt"] = Path.GetExtension(solution);
        }
        return Project.FromFile(full, new ProjectOptions
        {
            ProjectCollection = collection,
            GlobalProperties = global,
            LoadSettings = LoadSettings,
            EvaluationContext = context,
        });
    }

    internal static bool IsCentral(Project project) =>
        string.Equals(project.GetPropertyValue("ManagePackageVersionsCentrally"), "true", StringComparison.OrdinalIgnoreCase);

    /// <summary><c>packages.config</c> of a project, or <c>packages.&lt;name&gt;.config</c> (NuGet reads both).</summary>
    internal static string? PackagesConfigFile(string projectFile)
    {
        var directory = Path.GetDirectoryName(projectFile)!;
        var named = Path.Combine(directory, $"packages.{Path.GetFileNameWithoutExtension(projectFile)}.config");
        if (File.Exists(named))
            return named;
        var plain = Path.Combine(directory, "packages.config");
        return File.Exists(plain) ? plain : null;
    }

    /// <summary>Short names of the target frameworks (<c>net8.0</c>; <c>net472</c> for a legacy project).</summary>
    internal static List<string> TargetFrameworks(Project project)
    {
        var list = Split(project.GetPropertyValue("TargetFrameworks"));
        if (list.Count == 0)
            list = Split(project.GetPropertyValue("TargetFramework"));
        if (list.Count == 0 && Framework(project) is { } framework)
            list.Add(framework.GetShortFolderName());
        return list;
    }

    /// <summary>Framework of a legacy project: <c>TargetFrameworkMoniker</c>, else <c>TargetFrameworkVersion</c>.</summary>
    internal static NuGetFramework? Framework(Project project)
    {
        var moniker = project.GetPropertyValue("TargetFrameworkMoniker");
        if (!string.IsNullOrWhiteSpace(moniker))
        {
            var parsed = NuGetFramework.ParseFrameworkName(moniker, DefaultFrameworkNameProvider.Instance);
            if (!parsed.IsUnsupported)
                return parsed;
        }
        var version = project.GetPropertyValue("TargetFrameworkVersion");
        if (!string.IsNullOrWhiteSpace(version))
        {
            var parsed = NuGetFramework.ParseFrameworkName($".NETFramework,Version={version}", DefaultFrameworkNameProvider.Instance);
            if (!parsed.IsUnsupported)
                return parsed;
        }
        var single = project.GetPropertyValue("TargetFramework");
        return string.IsNullOrWhiteSpace(single) ? null : NuGetFramework.Parse(single);
    }

    private static List<InstalledPackage> Packages(Project project, bool central)
    {
        var versions = new Dictionary<string, ProjectItem>(StringComparer.OrdinalIgnoreCase);
        foreach (var version in project.GetItems("PackageVersion"))
            versions[version.EvaluatedInclude] = version;
        var packages = new List<InstalledPackage>();
        foreach (var item in project.GetItems("PackageReference").DistinctBy(p => p.EvaluatedInclude, StringComparer.OrdinalIgnoreCase))
        {
            var id = item.EvaluatedInclude;
            var implicitly = string.Equals(item.GetMetadataValue("IsImplicitlyDefined"), "true", StringComparison.OrdinalIgnoreCase);
            var overridden = Feeds.NonEmpty(item.GetMetadataValue("VersionOverride"));
            var own = Feeds.NonEmpty(item.GetMetadataValue("Version"));
            var file = item.Xml?.ContainingProject.FullPath;
            // `<PackageReference Update="X" Version="…">` of an import: its file holds the version.
            var versionMetadata = item.GetMetadata(overridden is not null ? "VersionOverride" : "Version");
            if (versionMetadata?.Xml is { } metadataXml)
                file = metadataXml.ContainingProject.FullPath;
            if (overridden is not null)
            {
                packages.Add(new InstalledPackage(id, overridden, Override: true, Central: false, implicitly, file));
                continue;
            }
            if (own is null && central && versions.TryGetValue(id, out var centralVersion))
            {
                packages.Add(new InstalledPackage(id, Feeds.NonEmpty(centralVersion.GetMetadataValue("Version")), Central: true, Implicit: implicitly,
                    File: centralVersion.Xml?.ContainingProject.FullPath));
                continue;
            }
            packages.Add(new InstalledPackage(id, own, Implicit: implicitly, File: file));
        }
        return packages;
    }

    /// <summary>The <c>Directory.Packages.props</c> of a project with central package management:
    /// where its first <c>PackageVersion</c> is, else where the property is set.</summary>
    internal static string? CentralFile(Project project)
    {
        var sdk = new SdkFiles(project);
        var item = project.GetItems("PackageVersion").FirstOrDefault(i => i.Xml is not null && !sdk.Contains(i.Xml.ContainingProject.FullPath));
        if (item is not null)
            return item.Xml.ContainingProject.FullPath;
        var property = project.GetProperty("ManagePackageVersionsCentrally")?.Xml?.ContainingProject.FullPath;
        if (property is not null && !sdk.Contains(property))
            return property;
        return project.Imports
            .Select(i => i.ImportedProject.FullPath)
            .FirstOrDefault(p => string.Equals(Path.GetFileName(p), "Directory.Packages.props", StringComparison.OrdinalIgnoreCase));
    }

    internal static List<string> Split(string? value) =>
        (value ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    internal static string Resolve(string path, string? solutionPath, string baseDirectory)
    {
        var root = solutionPath is null ? baseDirectory : Path.GetDirectoryName(Path.GetFullPath(solutionPath)) ?? baseDirectory;
        return Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(root, path));
    }

    internal static bool SamePath(string? a, string? b) => a is not null && b is not null && string.Equals(a, b, PathComparison);
}

/// <summary>Folders of the SDK, of MSBuild and of the NuGet cache: never written by Baku.</summary>
internal sealed class SdkFiles
{
    private readonly List<string> prefixes = [];

    public SdkFiles(Project project)
    {
        var tools = project.GetPropertyValue("MSBuildToolsPath");
        if (!string.IsNullOrEmpty(tools))
            Add(Directory.GetParent(Path.GetFullPath(tools).TrimEnd(Path.DirectorySeparatorChar))?.Parent?.FullName ?? tools);
        Add(project.GetPropertyValue("MSBuildExtensionsPath"));
        Add(project.GetPropertyValue("MSBuildSDKsPath"));
        Add(project.GetPropertyValue("NuGetPackageRoot"));
    }

    private void Add(string? directory)
    {
        if (string.IsNullOrWhiteSpace(directory))
            return;
        var full = Path.GetFullPath(directory);
        prefixes.Add(full.EndsWith(Path.DirectorySeparatorChar) ? full : full + Path.DirectorySeparatorChar);
    }

    public bool Contains(string path) => prefixes.Any(prefix => path.StartsWith(prefix, Projects.PathComparison));
}

/// <summary>Project files opened once each for writing, formatting and comments kept.</summary>
internal sealed class ProjectFiles(ProjectCollection collection)
{
    private readonly Dictionary<string, ProjectRootElement> roots = new(Projects.PathComparer);

    public ProjectRootElement Open(string file)
    {
        if (!roots.TryGetValue(file, out var root))
        {
            try
            {
                roots[file] = root = ProjectRootElement.Open(file, collection, preserveFormatting: true);
            }
            catch (InvalidProjectFileException e)
            {
                throw new NuGetException(NuGetException.InvalidData, e.BaseMessage);
            }
        }
        return root;
    }

    /// <summary>Saves the files that changed; answers their paths.</summary>
    public List<string> Save()
    {
        var written = new List<string>();
        foreach (var (file, root) in roots)
        {
            if (!root.HasUnsavedChanges)
                continue;
            root.Save();
            written.Add(file);
        }
        return written;
    }
}
