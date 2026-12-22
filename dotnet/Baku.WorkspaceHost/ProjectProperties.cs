using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Baku.WorkspaceHost.Protocol;
using Microsoft.Build.Construction;
using Microsoft.Build.Definition;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Evaluation.Context;
using Microsoft.Build.Exceptions;

namespace Baku.WorkspaceHost;

/// <summary>
/// Properties window of a project (issue #33): values evaluated by MSBuild with where each one is
/// defined (<c>project/properties</c>), and writes with MSBuild's construction API
/// (<c>project/setProperties</c>), formatting and comments kept, in the file that defines the
/// property (project or <c>Directory.Build.props</c>), per configuration when asked. SDK-style
/// and legacy projects alike.
/// </summary>
internal static partial class ProjectProperties
{
    /// <summary>Properties of the window, by section (src/lib/projectProperties.ts lists the same).</summary>
    public static readonly IReadOnlyList<string> DefaultNames =
    [
        // Application.
        "AssemblyName", "RootNamespace", "OutputType", "StartupObject", "ApplicationIcon", "ApplicationManifest",
        "UseWPF", "UseWindowsForms",
        "GenerateAssemblyInfo", "AssemblyVersion", "FileVersion", "InformationalVersion", "Company", "Product",
        "Copyright", "NeutralLanguage",
        // Build.
        "TargetFramework", "TargetFrameworks", "Configurations", "Platforms", "PlatformTarget", "Prefer32Bit",
        "Nullable", "ImplicitUsings", "LangVersion", "AllowUnsafeBlocks", "CheckForOverflowUnderflow", "Deterministic",
        "TreatWarningsAsErrors", "WarningsAsErrors", "NoWarn", "WarningLevel", "DefineConstants", "Optimize",
        "OutputPath", "BaseOutputPath", "GenerateDocumentationFile", "DocumentationFile", "DebugType", "DebugSymbols",
        "EnableNETAnalyzers", "AnalysisLevel", "EnforceCodeStyleInBuild",
        // Package.
        "PackageId", "Version", "Title", "Authors", "Description", "PackageTags", "PackageProjectUrl",
        "PackageLicenseExpression", "PackageLicenseFile", "PackageRequireLicenseAcceptance", "PackageIcon",
        "PackageReadmeFile", "PackageReleaseNotes", "RepositoryUrl", "RepositoryType", "GeneratePackageOnBuild",
        "IncludeSymbols", "SymbolPackageFormat",
        // Signing.
        "SignAssembly", "AssemblyOriginatorKeyFile", "DelaySign", "PublicSign",
        // Web (legacy ASP.NET projects; the address in ProjectExtensions, WebProjectSettings.cs).
        "ProjectTypeGuids", "IISUrl", "UseIIS", "DevelopmentServerPort", "UseIISExpress", "IISExpressSSLPort",
        "Use64BitIISExpress", "IISExpressAnonymousAuthentication", "IISExpressWindowsAuthentication",
    ];

    /// <summary>Properties that usually differ by configuration: read for each one.</summary>
    public static readonly IReadOnlySet<string> PerConfiguration = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "DefineConstants", "Optimize", "TreatWarningsAsErrors", "WarningsAsErrors", "NoWarn", "DebugType", "DebugSymbols",
        "PlatformTarget", "Prefer32Bit", "CheckForOverflowUnderflow", "OutputPath",
    };

    public static Task<ProjectPropertiesResult> ReadAsync(PropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        Ensure();
        return Task.Run(() => MsBuildProperties.Read(request, baseDirectory, cancellationToken), cancellationToken);
    }

    public static Task<SetPropertiesResult> WriteAsync(SetPropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        Ensure();
        return Task.Run(() => MsBuildProperties.Write(request, baseDirectory, cancellationToken), cancellationToken);
    }

    private static void Ensure()
    {
        // As ProjectEvaluator: MSBuild is registered before the class using its types is compiled.
        if (MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
    }

    /// <summary><c>Debug</c> of <c>'$(Configuration)|$(Platform)' == 'Debug|AnyCPU'</c> or
    /// <c>'$(Configuration)'=='Debug'</c>; <c>null</c> for any other condition.</summary>
    internal static string? ConfigurationOf(string? condition)
    {
        if (string.IsNullOrWhiteSpace(condition))
            return null;
        var match = ConfigurationCondition().Match(condition);
        return match.Success ? match.Groups["configuration"].Value.Trim() : null;
    }

    /// <summary>
    /// Condition written for a property group of one configuration (as the .NET templates), or of
    /// one configuration and platform (<c>Debug|x64</c>, as Visual Studio).
    /// </summary>
    internal static string ConditionFor(string configuration) => configuration.Contains('|')
        ? $"'$(Configuration)|$(Platform)' == '{configuration}'"
        : $"'$(Configuration)' == '{configuration}'";

    /// <summary><c>Debug|x64</c> of <c>'$(Configuration)|$(Platform)' == 'Debug|x64'</c>; <c>null</c> otherwise.</summary>
    internal static string? PairOf(string? condition)
    {
        if (string.IsNullOrWhiteSpace(condition))
            return null;
        var match = PairCondition().Match(condition);
        return match.Success ? $"{match.Groups["configuration"].Value.Trim()}|{match.Groups["platform"].Value.Trim()}" : null;
    }

    /// <summary>The same scope: <c>Debug</c> and <c>debug</c>, <c>Debug|Any CPU</c> and <c>Debug|AnyCPU</c>.</summary>
    internal static bool SameScope(string? a, string? b) =>
        a is not null && b is not null
        && string.Equals(a.Replace(" ", "", StringComparison.Ordinal), b.Replace(" ", "", StringComparison.Ordinal), StringComparison.OrdinalIgnoreCase);

    [GeneratedRegex(@"^\s*'\s*\$\(Configuration\)\s*\|\s*\$\(Platform\)\s*'\s*==\s*'(?<configuration>[^'|]+)\|(?<platform>[^']+)'\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex PairCondition();

    /// <summary><c>a;b;;c </c> → <c>[a, b, c]</c>.</summary>
    internal static List<string> SplitList(string? value) =>
        (value ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    [GeneratedRegex(@"^\s*'\s*\$\(Configuration\)\s*(\|\s*\$\(Platform\)\s*)?'\s*==\s*'(?<configuration>[^'|]+)(\|[^']*)?'\s*$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex ConfigurationCondition();
}

/// <summary>The only class of the properties touching MSBuild types (see <see cref="MsBuildLocation"/>).</summary>
internal static class MsBuildProperties
{
    internal const ProjectLoadSettings LoadSettings =
        ProjectLoadSettings.IgnoreMissingImports
        | ProjectLoadSettings.IgnoreInvalidImports
        | ProjectLoadSettings.IgnoreEmptyImports
        | ProjectLoadSettings.RecordDuplicateButNotCircularImports;

    private static readonly StringComparison PathComparison =
        OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;

    private static readonly StringComparer PathComparer =
        OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;

    // ── Reading ───────────────────────────────────────────────────────────────────────────

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static ProjectPropertiesResult Read(PropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var full = Resolve(request.Path, request.SolutionPath, baseDirectory);
        return Read(full, request.SolutionPath, request.Names ?? ProjectProperties.DefaultNames, cancellationToken);
    }

    private static ProjectPropertiesResult Read(string full, string? solutionPath, IReadOnlyList<string> names, CancellationToken cancellationToken)
    {
        var watch = Stopwatch.StartNew();
        if (!File.Exists(full))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"project not found: {full}");
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        try
        {
            var project = Load(collection, context, full, solutionPath, null);
            var sdk = new SdkFiles(project);
            var configurations = Configurations(project);
            // One evaluation per configuration for the properties that depend on it.
            var perConfiguration = new Dictionary<string, Project>(StringComparer.OrdinalIgnoreCase);
            if (names.Any(ProjectProperties.PerConfiguration.Contains))
            {
                foreach (var configuration in configurations)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    perConfiguration[configuration] = Load(collection, context, full, solutionPath, configuration);
                }
            }

            var properties = new List<PropertyInfo>();
            foreach (var name in names)
            {
                if (WebProjectSettings.Names.Contains(name))
                {
                    var setting = WebProjectSettings.Read(full, name);
                    properties.Add(setting is { } found
                        ? new PropertyInfo(name, found.Value.Length == 0 ? null : found.Value, found.Value, new PropertyOrigin("project", full, found.Line, null), null)
                        : new PropertyInfo(name, null, null, new PropertyOrigin("none"), null));
                    continue;
                }
                var value = Describe(project, name, sdk);
                IReadOnlyDictionary<string, PropertyValue>? byConfiguration = null;
                if (ProjectProperties.PerConfiguration.Contains(name) && perConfiguration.Count > 0)
                    byConfiguration = perConfiguration.ToDictionary(p => p.Key, p => Describe(p.Value, name, sdk), StringComparer.OrdinalIgnoreCase);
                properties.Add(new PropertyInfo(name, value.Value, value.Raw, value.Origin, byConfiguration));
            }

            var directory = Path.GetDirectoryName(full)!;
            var references = project.GetItems("ProjectReference")
                .Select(item => new ReferenceInfo(
                    SolutionLoader.Normalize(item.EvaluatedInclude),
                    item.Xml is not null && SamePath(item.Xml.ContainingProject.FullPath, full)))
                .DistinctBy(r => r.Path, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var packagesConfig = Path.Combine(directory, "packages.config");
            var legacyPackages = File.Exists(packagesConfig);
            var packages = legacyPackages ? ReadPackagesConfig(packagesConfig) : PackageReferences(project);

            var imports = project.Imports
                .Select(i => i.ImportedProject.FullPath)
                .Where(path => !string.IsNullOrEmpty(path) && !sdk.Contains(path))
                .Distinct(PathComparer)
                .ToList();

            var sdkName = project.Xml.Sdk;
            if (string.IsNullOrWhiteSpace(sdkName))
                sdkName = project.Xml.Children.OfType<ProjectSdkElement>().FirstOrDefault()?.Name;
            var sdkStyle = !string.IsNullOrWhiteSpace(sdkName)
                || project.Xml.Imports.Any(i => !string.IsNullOrWhiteSpace(i.Sdk));
            return new ProjectPropertiesResult(
                full,
                sdkStyle,
                string.IsNullOrWhiteSpace(sdkName) ? null : sdkName,
                configurations,
                properties,
                references,
                packages,
                legacyPackages,
                imports,
                watch.ElapsedMilliseconds);
        }
        catch (InvalidProjectFileException e)
        {
            throw new RpcException(RpcErrorCodes.InvalidData, e.BaseMessage);
        }
        finally
        {
            collection.UnloadAllProjects();
        }
    }

    /// <summary>The properties a build of the solution gives its projects (some depend on them).</summary>
    internal static Dictionary<string, string> SolutionProperties(string? solutionPath)
    {
        var global = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (solutionPath is null)
            return global;
        var solution = Path.GetFullPath(solutionPath);
        global["SolutionPath"] = solution;
        global["SolutionDir"] = Path.GetDirectoryName(solution) + Path.DirectorySeparatorChar;
        global["SolutionFileName"] = Path.GetFileName(solution);
        global["SolutionName"] = Path.GetFileNameWithoutExtension(solution);
        global["SolutionExt"] = Path.GetExtension(solution);
        return global;
    }

    internal static Project Load(ProjectCollection collection, EvaluationContext context, string full, string? solutionPath, string? configuration)
    {
        var global = SolutionProperties(solutionPath);
        if (configuration is not null)
        {
            // `Debug|x64`: the configuration and the platform.
            var bar = configuration.IndexOf('|');
            global["Configuration"] = bar < 0 ? configuration : configuration[..bar];
            if (bar >= 0)
                global["Platform"] = configuration[(bar + 1)..];
        }
        return Project.FromFile(full, new ProjectOptions
        {
            ProjectCollection = collection,
            GlobalProperties = global,
            LoadSettings = LoadSettings,
            EvaluationContext = context,
        });
    }

    /// <summary>Value and origin of a property in one evaluation.</summary>
    private static PropertyValue Describe(Project project, string name, SdkFiles sdk)
    {
        var property = project.GetProperty(name);
        var value = property?.EvaluatedValue.Trim();
        if (string.IsNullOrEmpty(value))
            value = null;
        if (property is null)
            return new PropertyValue(null, null, new PropertyOrigin("none"));
        if (property.IsGlobalProperty)
            return new PropertyValue(value, null, new PropertyOrigin("global"));
        if (property.IsEnvironmentProperty)
            return new PropertyValue(value, null, new PropertyOrigin("environment"));
        // The SDK appends to some properties after the project (`$(DefineConstants);DEBUG`,
        // `$(NoWarn);1701`): the definition the user wrote is the one before.
        var defining = property;
        while (defining.Xml is { } own && sdk.Contains(own.ContainingProject.FullPath)
            && own.Value.Contains($"$({name})", StringComparison.OrdinalIgnoreCase)
            && defining.Predecessor is { Xml: not null } previous)
            defining = previous;
        if (defining.Xml is not null && sdk.Contains(defining.Xml.ContainingProject.FullPath))
            defining = property;
        var xml = defining.Xml;
        if (xml is null)
            return new PropertyValue(value, null, new PropertyOrigin("sdk"));
        var file = xml.ContainingProject.FullPath;
        var kind = SamePath(file, project.FullPath) ? "project" : sdk.Contains(file) ? "sdk" : "import";
        var condition = string.Join(" and ", new[] { xml.Parent?.Condition, xml.Condition }.Where(c => !string.IsNullOrWhiteSpace(c)));
        return new PropertyValue(
            value,
            kind == "sdk" ? null : xml.Value,
            new PropertyOrigin(kind, file, xml.Location.Line > 0 ? xml.Location.Line : null, condition.Length == 0 ? null : condition));
    }

    /// <summary>Build types: <c>Configurations</c> (SDK projects), else those the conditions of the
    /// project file name (legacy projects), else Debug and Release.</summary>
    private static List<string> Configurations(Project project)
    {
        var found = new List<string>();
        void Add(string? configuration)
        {
            if (!string.IsNullOrWhiteSpace(configuration) && !found.Contains(configuration, StringComparer.OrdinalIgnoreCase))
                found.Add(configuration);
        }
        foreach (var group in project.Xml.PropertyGroups)
            Add(ProjectProperties.ConfigurationOf(group.Condition));
        foreach (var configuration in ProjectProperties.SplitList(project.GetPropertyValue("Configurations")))
            Add(configuration);
        if (found.Count == 0)
        {
            Add("Debug");
            Add("Release");
        }
        // Several platforms: each configuration of each platform is a scope too (`Debug|x64`).
        var platforms = new List<string>();
        void AddPlatform(string? platform)
        {
            if (!string.IsNullOrWhiteSpace(platform) && !platform.Contains('$') && !platforms.Any(p => ProjectProperties.SameScope(p, platform)))
                platforms.Add(platform.Trim());
        }
        foreach (var group in project.Xml.PropertyGroups)
            AddPlatform(ProjectProperties.PairOf(group.Condition)?.Split('|')[1]);
        foreach (var platform in ProjectProperties.SplitList(project.GetPropertyValue("Platforms")))
            AddPlatform(platform);
        if (platforms.Count > 1)
            found.AddRange(found.ToList().SelectMany(c => platforms.Select(p => $"{c}|{p}")));
        return found;
    }

    private static List<PackageInfo> PackageReferences(Project project)
    {
        var central = string.Equals(project.GetPropertyValue("ManagePackageVersionsCentrally"), "true", StringComparison.OrdinalIgnoreCase);
        var versions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var version in project.GetItems("PackageVersion"))
            versions[version.EvaluatedInclude] = version.GetMetadataValue("Version");
        var packages = new List<PackageInfo>();
        foreach (var package in project.GetItems("PackageReference").DistinctBy(p => p.EvaluatedInclude, StringComparer.OrdinalIgnoreCase))
        {
            var own = NonEmpty(package.GetMetadataValue("VersionOverride")) ?? NonEmpty(package.GetMetadataValue("Version"));
            var fromCentral = own is null && central && versions.ContainsKey(package.EvaluatedInclude);
            packages.Add(new PackageInfo(
                package.EvaluatedInclude,
                own ?? (fromCentral ? NonEmpty(versions[package.EvaluatedInclude]) : null),
                fromCentral,
                string.Equals(package.GetMetadataValue("IsImplicitlyDefined"), "true", StringComparison.OrdinalIgnoreCase)));
        }
        return packages;
    }

    /// <summary>Packages of a legacy project: <c>&lt;package id="…" version="…" /&gt;</c>.</summary>
    internal static List<PackageInfo> ReadPackagesConfig(string path)
    {
        try
        {
            return XDocument.Load(path).Root?.Elements("package")
                .Select(p => new PackageInfo((string?)p.Attribute("id") ?? "", NonEmpty((string?)p.Attribute("version"))))
                .Where(p => p.Name.Length > 0)
                .ToList() ?? [];
        }
        catch (System.Xml.XmlException)
        {
            return [];
        }
    }

    // ── Writing ───────────────────────────────────────────────────────────────────────────

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static SetPropertiesResult Write(SetPropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var written = WriteFiles(request, baseDirectory, cancellationToken);
        var full = Resolve(request.Path, request.SolutionPath, baseDirectory);
        var properties = Read(full, request.SolutionPath, ProjectProperties.DefaultNames, cancellationToken);
        return new SetPropertiesResult(written, properties);
    }

    /// <summary>The writes of <see cref="Write"/> without the reading that follows (also used
    /// by the retargeting of issue #36); answers the files written.</summary>
    internal static List<string> WriteFiles(SetPropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var full = Resolve(request.Path, request.SolutionPath, baseDirectory);
        if (!File.Exists(full))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"project not found: {full}");
        var changes = request.Changes ?? [];
        var written = new List<string>();

        // Where each change goes, from an evaluation of the project as it is now.
        var targets = new List<(PropertyChange Change, string File)>();
        using (var collection = new ProjectCollection())
        {
            var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
            try
            {
                var evaluations = new Dictionary<string, Project>(StringComparer.OrdinalIgnoreCase);
                Project Evaluation(string? configuration)
                {
                    var key = configuration ?? "";
                    if (!evaluations.TryGetValue(key, out var project))
                        evaluations[key] = project = Load(collection, context, full, request.SolutionPath, configuration);
                    return project;
                }
                var main = Evaluation(null);
                var sdk = new SdkFiles(main);
                var allowed = new HashSet<string>(main.Imports.Select(i => i.ImportedProject.FullPath).Where(p => !sdk.Contains(p)), PathComparer) { full };
                foreach (var change in changes)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    if (string.IsNullOrWhiteSpace(change.Name) || !IsPropertyName(change.Name))
                        throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid property name: {change.Name}");
                    string file;
                    if (WebProjectSettings.Names.Contains(change.Name))
                    {
                        if (change.Configuration is not null)
                            throw new RpcException(RpcErrorCodes.InvalidParams, $"{change.Name} is not per configuration");
                        file = full;
                    }
                    else if (change.File is not null)
                    {
                        file = Path.GetFullPath(change.File);
                        if (!allowed.Contains(file))
                            throw new RpcException(RpcErrorCodes.InvalidParams, $"not a file of this project: {file}");
                    }
                    else
                    {
                        file = full;
                        var xml = Evaluation(change.Configuration).GetProperty(change.Name)?.Xml;
                        var defining = xml?.ContainingProject.FullPath;
                        if (defining is not null && allowed.Contains(defining))
                        {
                            // A change for one configuration stays where it is defined only when
                            // that definition is already for this configuration.
                            var forConfiguration = change.Configuration is null
                                || InScope(xml!, change.Configuration);
                            if (forConfiguration)
                                file = defining;
                        }
                    }
                    targets.Add((change, file));
                }
            }
            catch (InvalidProjectFileException e)
            {
                throw new RpcException(RpcErrorCodes.InvalidData, e.BaseMessage);
            }
            finally
            {
                collection.UnloadAllProjects();
            }
        }

        // The writes, each file opened once with its formatting kept.
        using (var collection = new ProjectCollection())
        {
            var roots = new Dictionary<string, ProjectRootElement>(PathComparer);
            ProjectRootElement Root(string file)
            {
                if (!roots.TryGetValue(file, out var root))
                {
                    try
                    {
                        roots[file] = root = ProjectRootElement.Open(file, collection, preserveFormatting: true);
                    }
                    catch (InvalidProjectFileException e)
                    {
                        throw new RpcException(RpcErrorCodes.InvalidData, e.BaseMessage);
                    }
                }
                return root;
            }
            // Single ↔ multi-targeting (one set, the other removed): the element is renamed in
            // place first, keeping its line and its comments.
            foreach (var (change, file) in targets)
            {
                var counterpart = Counterpart(change.Name);
                if (counterpart is not null && change.Value is not null && change.Configuration is null
                    && targets.Any(t => t.Change.Value is null && t.Change.Configuration is null && SamePath(t.File, file)
                        && string.Equals(t.Change.Name, counterpart, StringComparison.OrdinalIgnoreCase)))
                    Rename(Root(file), counterpart, change.Name);
            }
            foreach (var (change, file) in targets)
            {
                if (WebProjectSettings.Names.Contains(change.Name))
                    WebProjectSettings.Write(Root(file), change.Name, change.Value);
                else
                    SetProperty(Root(file), change.Name, change.Value, change.Configuration);
            }
            var directory = Path.GetDirectoryName(full)!;
            foreach (var reference in request.RemoveReferences ?? [])
                RemoveReference(Root(full), directory, reference);
            foreach (var reference in request.AddReferences ?? [])
                AddReference(Root(full), directory, reference);
            // Assembly and COM references (issue #65).
            foreach (var include in request.RemoveAssemblies ?? [])
                RemoveAssembly(Root(full), include);
            foreach (var file in request.AddAssemblies ?? [])
                AddAssembly(Root(full), directory, file);
            foreach (var (file, root) in roots)
            {
                if (!root.HasUnsavedChanges)
                    continue;
                root.Save();
                written.Add(file);
            }
            collection.UnloadAllProjects();
        }
        return written;
    }

    /// <summary>Sets (or removes, <paramref name="value"/> null) a property in a file, for every
    /// configuration or for one.</summary>
    internal static void SetProperty(ProjectRootElement root, string name, string? value, string? configuration)
    {
        var elements = root.Properties
            .Where(p => string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase) && p.Parent is ProjectPropertyGroupElement { Parent: ProjectRootElement })
            .ToList();
        if (configuration is null)
        {
            var unconditioned = elements.Where(p => p.Condition.Length == 0 && p.Parent.Condition.Length == 0).ToList();
            // Every configuration: the definitions conditioned on one follow too.
            var conditioned = elements.Where(p => ConfigurationOfElement(p) is not null).ToList();
            if (value is null)
            {
                foreach (var element in unconditioned.Concat(conditioned))
                    Remove(element);
                return;
            }
            foreach (var element in conditioned)
                element.Value = value;
            if (unconditioned.Count > 0)
            {
                unconditioned[^1].Value = value;
                return;
            }
            var group = root.PropertyGroups.FirstOrDefault(g => g.Condition.Length == 0 && g.Parent is ProjectRootElement)
                ?? Insert(root, null);
            group.AddProperty(name, value);
            return;
        }

        var matching = elements.Where(p => InScope(p, configuration)).ToList();
        if (value is null)
        {
            foreach (var element in matching)
                Remove(element);
            return;
        }
        if (matching.Count > 0)
        {
            foreach (var element in matching)
                element.Value = value;
            return;
        }
        // Groups of this configuration (one per platform in legacy projects), else a new one.
        var groups = configuration.Contains('|')
            ? root.PropertyGroups
                .Where(g => g.Parent is ProjectRootElement && ProjectProperties.SameScope(ProjectProperties.PairOf(g.Condition), configuration))
                .ToList()
            : GroupsOfConfiguration(root, configuration);
        if (groups.Count == 0)
            groups.Add(Insert(root, ProjectProperties.ConditionFor(configuration)));
        foreach (var group in groups)
            group.AddProperty(name, value);
    }

    /// <summary>
    /// The groups a value of one configuration (every platform) goes in: those conditioned on the
    /// configuration alone; else those of each of its platforms when they cover all of the
    /// project's platforms (a legacy project: one group per <c>Configuration|Platform</c>); else
    /// none (a group of the configuration alone is created).
    /// </summary>
    private static List<ProjectPropertyGroupElement> GroupsOfConfiguration(ProjectRootElement root, string configuration)
    {
        var top = root.PropertyGroups.Where(g => g.Parent is ProjectRootElement).ToList();
        var alone = top.Where(g => ProjectProperties.PairOf(g.Condition) is null
            && string.Equals(ProjectProperties.ConfigurationOf(g.Condition), configuration, StringComparison.OrdinalIgnoreCase)).ToList();
        if (alone.Count > 0)
            return alone;
        var pairs = top.Where(g => ProjectProperties.PairOf(g.Condition) is { } pair
            && string.Equals(pair.Split('|')[0], configuration, StringComparison.OrdinalIgnoreCase)).ToList();
        var platforms = top.Select(g => ProjectProperties.PairOf(g.Condition)?.Split('|')[1])
            .Concat(root.Properties.Where(p => p.Name == "Platforms").SelectMany(p => ProjectProperties.SplitList(p.Value)))
            .OfType<string>()
            .Select(p => p.Replace(" ", "", StringComparison.Ordinal))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var covered = pairs.Select(g => ProjectProperties.PairOf(g.Condition)!.Split('|')[1].Replace(" ", "", StringComparison.Ordinal));
        return platforms.All(p => covered.Contains(p, StringComparer.OrdinalIgnoreCase)) ? pairs : [];
    }

    private static string? Counterpart(string name) =>
        string.Equals(name, "TargetFramework", StringComparison.OrdinalIgnoreCase) ? "TargetFrameworks"
        : string.Equals(name, "TargetFrameworks", StringComparison.OrdinalIgnoreCase) ? "TargetFramework"
        : null;

    /// <summary>Renames the last unconditioned definition of <paramref name="from"/>, when the
    /// file has none of <paramref name="to"/>.</summary>
    private static void Rename(ProjectRootElement root, string from, string to)
    {
        bool Unconditioned(ProjectPropertyElement p) =>
            p.Condition.Length == 0 && p.Parent is ProjectPropertyGroupElement { Condition.Length: 0, Parent: ProjectRootElement };
        if (root.Properties.Any(p => Unconditioned(p) && string.Equals(p.Name, to, StringComparison.OrdinalIgnoreCase)))
            return;
        var element = root.Properties.LastOrDefault(p => Unconditioned(p) && string.Equals(p.Name, from, StringComparison.OrdinalIgnoreCase));
        if (element is not null)
            element.Name = to;
    }

    /// <summary>A new property group after the last one (first in the file if there is none).</summary>
    private static ProjectPropertyGroupElement Insert(ProjectRootElement root, string? condition)
    {
        var group = root.CreatePropertyGroupElement();
        var last = root.PropertyGroups.LastOrDefault(g => g.Parent is ProjectRootElement);
        if (last is null)
            root.PrependChild(group);
        else
            root.InsertAfterChild(group, last);
        if (condition is not null)
            group.Condition = condition;
        return group;
    }

    /// <summary>Removes an element, and its group when nothing is left in it.</summary>
    private static void Remove(ProjectElement element)
    {
        var parent = element.Parent;
        parent.RemoveChild(element);
        if (parent is (ProjectPropertyGroupElement or ProjectItemGroupElement) && parent.Count == 0 && parent.Parent is { } grand)
            grand.RemoveChild(parent);
    }

    /// <summary>Configuration a definition is for (its condition or its group's), or null.</summary>
    private static string? ConfigurationOfElement(ProjectPropertyElement element) =>
        ProjectProperties.ConfigurationOf(element.Condition) ?? ProjectProperties.ConfigurationOf(element.Parent?.Condition);

    private static string? PairOfElement(ProjectPropertyElement element) =>
        ProjectProperties.PairOf(element.Condition) ?? ProjectProperties.PairOf(element.Parent?.Condition);

    /// <summary>
    /// A definition for a scope: a configuration (<c>Debug</c>, every platform of it) or a
    /// configuration of one platform (<c>Debug|x64</c>, that pair only).
    /// </summary>
    private static bool InScope(ProjectPropertyElement element, string scope) => scope.Contains('|')
        ? ProjectProperties.SameScope(PairOfElement(element), scope)
        : string.Equals(ConfigurationOfElement(element), scope, StringComparison.OrdinalIgnoreCase);

    private static void AddReference(ProjectRootElement root, string directory, string reference)
    {
        var target = Path.GetFullPath(Path.IsPathRooted(reference) ? reference : Path.Combine(directory, reference));
        if (root.Items.Any(i => i.ItemType == "ProjectReference" && SamePath(Path.GetFullPath(Path.Combine(directory, Native(i.Include))), target)))
            return;
        // Backslashes, as `dotnet add reference` and Visual Studio write them (MSBuild reads both).
        var relative = Path.GetRelativePath(directory, target).Replace('/', '\\');
        root.AddItem("ProjectReference", relative);
    }

    private static void RemoveReference(ProjectRootElement root, string directory, string reference)
    {
        var target = Path.GetFullPath(Path.IsPathRooted(reference) ? reference : Path.Combine(directory, Native(reference)));
        foreach (var item in root.Items.Where(i => i.ItemType == "ProjectReference").ToList())
        {
            if (SamePath(Path.GetFullPath(Path.Combine(directory, Native(item.Include))), target))
                Remove(item);
        }
    }

    // ── Assembly and COM references (issue #65) ─────────────────────────────────────────────

    /// <summary>Item types of the assembly and COM references.</summary>
    private static readonly string[] AssemblyItemTypes = ["Reference", "COMReference", "COMFileReference"];

    /// <summary>Files an assembly reference can point to.</summary>
    private static readonly string[] AssemblyExtensions = [".dll", ".exe", ".winmd"];

    /// <summary>
    /// The assembly and COM references of an evaluated project written in the workspace (the
    /// project or its imports), not those the SDK or MSBuild add; absent when there is none.
    /// </summary>
    internal static List<EvaluatedAssembly>? AssemblyReferences(Project project)
    {
        var sdk = new SdkFiles(project);
        var directory = project.DirectoryPath;
        List<EvaluatedAssembly>? found = null;
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var type in AssemblyItemTypes)
        {
            foreach (var item in project.GetItems(type))
            {
                var file = item.Xml?.ContainingProject.FullPath;
                if (string.IsNullOrEmpty(file) || sdk.Contains(file) || !seen.Add(item.EvaluatedInclude))
                    continue;
                var hint = NonEmpty(item.GetMetadataValue("HintPath"));
                (found ??= []).Add(new EvaluatedAssembly(
                    item.EvaluatedInclude,
                    hint is null ? null : SolutionLoader.Normalize(Path.GetRelativePath(directory, Path.GetFullPath(Path.Combine(directory, Native(hint))))),
                    type != "Reference",
                    SamePath(file, project.FullPath)));
            }
        }
        return found;
    }

    /// <summary>
    /// References an assembly file: <c>&lt;Reference Include="Name"&gt;</c> with its
    /// <c>HintPath</c> relative to the project (backslashes, as Visual Studio writes it). The
    /// name is the assembly's own (its metadata), else the file name; a reference of the same
    /// name gets the new path.
    /// </summary>
    private static void AddAssembly(ProjectRootElement root, string directory, string file)
    {
        var full = Path.GetFullPath(Path.IsPathRooted(file) ? file : Path.Combine(directory, Native(file)));
        if (!AssemblyExtensions.Contains(Path.GetExtension(full), StringComparer.OrdinalIgnoreCase))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"not an assembly: {full}");
        if (!File.Exists(full))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"file not found: {full}");
        var name = AssemblyNameOf(full);
        var hint = Path.GetRelativePath(directory, full).Replace('/', '\\');
        var existing = root.Items.FirstOrDefault(i => i.ItemType == "Reference"
            && string.Equals(SimpleName(i.Include), name, StringComparison.OrdinalIgnoreCase));
        if (existing is not null)
        {
            var metadata = existing.Metadata.FirstOrDefault(m => m.Name == "HintPath");
            if (metadata is null)
                existing.AddMetadata("HintPath", hint);
            else
                metadata.Value = hint;
            return;
        }
        root.AddItem("Reference", name, [new KeyValuePair<string, string>("HintPath", hint)]);
    }

    /// <summary>Removes the assembly or COM references written as <paramref name="include"/>
    /// (or with its simple name) in the project file.</summary>
    private static void RemoveAssembly(ProjectRootElement root, string include)
    {
        var name = SimpleName(include);
        foreach (var item in root.Items.Where(i => AssemblyItemTypes.Contains(i.ItemType)).ToList())
        {
            if (string.Equals(item.Include.Trim(), include.Trim(), StringComparison.OrdinalIgnoreCase)
                || string.Equals(SimpleName(item.Include), name, StringComparison.OrdinalIgnoreCase))
                Remove(item);
        }
    }

    /// <summary><c>Newtonsoft.Json, Version=13.0.0.0, Culture=neutral</c> → <c>Newtonsoft.Json</c>.</summary>
    internal static string SimpleName(string include) => include.Split(',')[0].Trim();

    /// <summary>Name in the assembly's metadata, else the file name without its extension.</summary>
    private static string AssemblyNameOf(string file)
    {
        try
        {
            return System.Reflection.AssemblyName.GetAssemblyName(file).Name ?? Path.GetFileNameWithoutExtension(file);
        }
        catch (Exception e) when (e is BadImageFormatException or IOException or ArgumentException or System.Security.SecurityException)
        {
            return Path.GetFileNameWithoutExtension(file);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────────────────

    internal static string Resolve(string path, string? solutionPath, string baseDirectory)
    {
        var root = solutionPath is null ? baseDirectory : Path.GetDirectoryName(Path.GetFullPath(solutionPath)) ?? baseDirectory;
        return Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(root, path));
    }

    private static string Native(string path) => path.Replace('\\', Path.DirectorySeparatorChar).Replace('/', Path.DirectorySeparatorChar);

    internal static bool SamePath(string? a, string? b) => a is not null && b is not null && string.Equals(a, b, PathComparison);

    private static bool IsPropertyName(string name) =>
        char.IsAsciiLetter(name[0]) || name[0] == '_'
            ? name.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.')
            : false;

    private static string? NonEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Folders of the SDK, of MSBuild and of the NuGet cache: what they define is a default.</summary>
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

        public bool Contains(string path) => prefixes.Any(prefix => path.StartsWith(prefix, PathComparison));
    }
}
