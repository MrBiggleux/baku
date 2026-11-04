using System.Reflection;
using System.Text;
using System.Xml.Linq;
using Microsoft.Build.Construction;
using NuGet.Common;
using NuGet.Configuration;
using NuGet.Frameworks;
using NuGet.Packaging;
using NuGet.Packaging.Core;
using NuGet.Packaging.Signing;
using NuGet.Protocol.Core.Types;
using NuGet.Versioning;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>An entry of <c>packages.config</c>.</summary>
internal sealed record ConfigEntry(string Id, string Version, string? TargetFramework);

/// <summary>
/// <c>packages.config</c> projects (.NET Framework), as NuGet in Visual Studio does it for the
/// common cases:
/// <list type="bullet">
/// <item>the package and its dependencies (lowest version of each range, as NuGet's default) are
/// downloaded and extracted into the solution's <c>packages/</c> folder (<c>repositoryPath</c> of
/// <c>nuget.config</c>, else next to the solution);</item>
/// <item><c>packages.config</c> gets one entry per package, sorted by id, with the project's
/// framework;</item>
/// <item>the project gets a <c>Reference</c> with its <c>HintPath</c> for each assembly of the
/// nearest <c>lib/</c> group (or the <c>&lt;references&gt;</c> of the nuspec), the framework
/// assemblies the package asks for, and the <c>build/</c> <c>.props</c> / <c>.targets</c> imports
/// with the <c>EnsureNuGetPackageBuildImports</c> check;</item>
/// <item>an update removes what the previous version added; an uninstall removes the package
/// only (its dependencies stay, as with <c>Uninstall-Package</c> without <c>-RemoveDependencies</c>).</item>
/// </list>
/// Not supported (reported as a <c>content-skipped</c> note): <c>content/</c> files,
/// <c>install.ps1</c> / <c>uninstall.ps1</c> scripts and <c>.transform</c> / <c>.xdt</c> config
/// transformations. The <c>packages/</c> folder is never cleaned (another project may use it).
/// </summary>
internal static class PackagesConfig
{
    public static List<ConfigEntry> Read(string path)
    {
        try
        {
            return XDocument.Load(path).Root?.Elements("package")
                .Select(p => new ConfigEntry((string?)p.Attribute("id") ?? "", (string?)p.Attribute("version") ?? "", (string?)p.Attribute("targetFramework")))
                .Where(p => p.Id.Length > 0)
                .ToList() ?? [];
        }
        catch (System.Xml.XmlException)
        {
            return [];
        }
    }

    /// <summary>Folder name of a package in <c>packages/</c>: <c>Newtonsoft.Json.13.0.3</c>.</summary>
    internal static string FolderName(string id, NuGetVersion version) => $"{id}.{version.ToNormalizedString()}";

    /// <summary>Settings, sources and caches of one edit or restore.</summary>
    internal sealed class Session : IDisposable
    {
        private readonly SourceCacheContext cache = new();
        private readonly ILogger logger;

        public ISettings Settings { get; }
        public string SolutionDirectory { get; }
        public string PackagesFolder { get; }
        public List<SourceRepository> Repositories { get; }
        public PackagePathResolver Resolver { get; }

        public Session(string? solutionPath, string projectFile, IReadOnlyList<string>? sources, ILogger? logger = null)
        {
            SolutionDirectory = solutionPath is not null
                ? Path.GetDirectoryName(Path.GetFullPath(solutionPath))!
                : Path.GetDirectoryName(projectFile)!;
            Settings = Feeds.Settings(SolutionDirectory);
            PackagesFolder = Feeds.RepositoryPath(Settings, SolutionDirectory);
            Repositories = Feeds.Repositories(Settings, sources);
            Resolver = new PackagePathResolver(PackagesFolder);
            this.logger = logger ?? Feeds.Logger;
        }

        public void Dispose() => cache.Dispose();

        /// <summary>Folder of an extracted package, downloaded and extracted first if needed.
        /// Answers the folder, and the source when it was downloaded.</summary>
        public async Task<(string Folder, string? Source)> EnsureAsync(PackageIdentity identity, CancellationToken cancellationToken)
        {
            var installed = Resolver.GetInstalledPath(identity);
            if (installed is not null)
                return (installed, null);
            Directory.CreateDirectory(PackagesFolder);
            var temp = Path.Combine(Path.GetTempPath(), $"baku-nuget-{Guid.NewGuid():N}.nupkg");
            await using var stream = new FileStream(temp, FileMode.Create, FileAccess.ReadWrite, FileShare.None, 81920, FileOptions.DeleteOnClose | FileOptions.Asynchronous);
            var source = await Feeds.DownloadAsync(Repositories, cache, identity, stream, cancellationToken).ConfigureAwait(false);
            var context = new PackageExtractionContext(
                PackageSaveMode.Defaultv2,
                XmlDocFileSaveMode.None,
                ClientPolicyContext.GetClientPolicy(Settings, logger),
                logger);
            await PackageExtractor.ExtractPackageAsync(source, stream, Resolver, context, cancellationToken).ConfigureAwait(false);
            return (Resolver.GetInstalledPath(identity) ?? Path.Combine(PackagesFolder, Resolver.GetPackageDirectoryName(identity)), source);
        }

        /// <summary>Lowest listed version in a range (prereleases only when the range asks for one).</summary>
        public async Task<NuGetVersion?> LowestAsync(string id, VersionRange range, CancellationToken cancellationToken)
        {
            var versions = await Feeds.AllVersionsAsync(Repositories, cache, id, cancellationToken).ConfigureAwait(false);
            var prerelease = range.MinVersion?.IsPrerelease == true || range.MaxVersion?.IsPrerelease == true;
            return versions.Where(v => range.Satisfies(v) && (prerelease || !v.IsPrerelease)).OrderBy(v => v).FirstOrDefault();
        }

        // ── Edit ────────────────────────────────────────────────────────────────────────

        public async Task ApplyAsync(ProjectPlan plan, IReadOnlyList<PackageOperation> operations, ProjectFiles files, ConfigFiles configs, List<EditNote> notes, CancellationToken cancellationToken)
        {
            var framework = plan.Framework ?? throw new NuGetException(NuGetException.InvalidData, $"no target framework: {plan.FullPath}");
            var configPath = plan.ConfigFile ?? Path.Combine(Path.GetDirectoryName(plan.FullPath)!, "packages.config");
            var config = configs.Open(configPath);
            var project = files.Open(plan.FullPath);
            var projectDirectory = Path.GetDirectoryName(plan.FullPath)!;
            void Note(string id, string code, string? detail = null) => notes.Add(new EditNote(plan.Requested, id, code, detail));

            foreach (var operation in operations)
            {
                var entries = config.Entries();
                var current = entries.FirstOrDefault(e => string.Equals(e.Id, operation.Id, StringComparison.OrdinalIgnoreCase));
                if (operation.Action == "uninstall")
                {
                    if (current is null)
                    {
                        Note(operation.Id, "not-installed");
                        continue;
                    }
                    if (NuGetVersion.TryParse(current.Version, out var installed))
                        RemoveAssets(project, projectDirectory, Path.Combine(PackagesFolder, FolderName(current.Id, installed)));
                    config.Remove(current.Id);
                    continue;
                }

                var version = NuGetVersion.Parse(operation.Version!);
                if (current is not null && NuGetVersion.TryParse(current.Version, out var same) && same == version)
                {
                    Note(operation.Id, "already-installed", version.ToNormalizedString());
                    continue;
                }
                // The package, then each missing dependency (breadth first).
                var queue = new Queue<PackageIdentity>([new PackageIdentity(operation.Id, version)]);
                var planned = new Dictionary<string, PackageIdentity>(StringComparer.OrdinalIgnoreCase);
                while (queue.Count > 0)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var identity = queue.Dequeue();
                    if (planned.ContainsKey(identity.Id))
                        continue;
                    planned[identity.Id] = identity;
                    var (folder, _) = await EnsureAsync(identity, cancellationToken).ConfigureAwait(false);
                    using var reader = Reader(folder, identity);
                    var dependencies = NuGetFrameworkUtility.GetNearest(reader.GetPackageDependencies(), framework, g => g.TargetFramework);
                    foreach (var dependency in dependencies?.Packages ?? [])
                    {
                        var range = dependency.VersionRange ?? VersionRange.All;
                        if (planned.TryGetValue(dependency.Id, out var already) && range.Satisfies(already.Version))
                            continue;
                        var present = entries.FirstOrDefault(e => string.Equals(e.Id, dependency.Id, StringComparison.OrdinalIgnoreCase));
                        if (present is not null && NuGetVersion.TryParse(present.Version, out var presentVersion) && range.Satisfies(presentVersion))
                            continue;
                        var chosen = await LowestAsync(dependency.Id, range, cancellationToken).ConfigureAwait(false)
                            ?? throw new NuGetException(NuGetException.SourceFailed, $"{dependency.Id} {range.PrettyPrint()} (needed by {identity.Id}) was not found on the sources");
                        queue.Enqueue(new PackageIdentity(dependency.Id, chosen));
                    }
                }

                foreach (var identity in planned.Values)
                {
                    var folder = Resolver.GetInstalledPath(identity)!;
                    var previous = entries.FirstOrDefault(e => string.Equals(e.Id, identity.Id, StringComparison.OrdinalIgnoreCase));
                    if (previous is not null && NuGetVersion.TryParse(previous.Version, out var previousVersion))
                        RemoveAssets(project, projectDirectory, Path.Combine(PackagesFolder, FolderName(previous.Id, previousVersion)));
                    using var reader = Reader(folder, identity);
                    var root = string.Equals(identity.Id, operation.Id, StringComparison.OrdinalIgnoreCase);
                    AddAssets(project, projectDirectory, folder, reader, framework, identity, root);
                    if (reader.GetContentItems().Any() || reader.GetToolItems().SelectMany(g => g.Items).Any(i => i.EndsWith(".ps1", StringComparison.OrdinalIgnoreCase)))
                        Note(identity.Id, "content-skipped");
                    config.Set(identity.Id, identity.Version.ToNormalizedString(), framework.GetShortFolderName());
                    if (!root)
                        Note(operation.Id, "dependency-added", $"{identity.Id} {identity.Version.ToNormalizedString()}");
                }
            }
        }

        /// <summary>The <c>.nupkg</c> kept in the package folder (its nuspec is not extracted).</summary>
        private static PackageArchiveReader Reader(string folder, PackageIdentity identity) =>
            new(Path.Combine(folder, $"{FolderName(identity.Id, identity.Version)}.nupkg"));

        // ── Restore ─────────────────────────────────────────────────────────────────────

        /// <summary>Downloads the packages of a <c>packages.config</c> missing from the folder;
        /// answers how many failed.</summary>
        public async Task<int> RestoreAsync(string configPath, TextWriter output, CancellationToken cancellationToken)
        {
            var failures = 0;
            var restored = 0;
            var entries = Read(configPath);
            foreach (var entry in entries)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (!NuGetVersion.TryParse(entry.Version, out var version))
                {
                    await output.WriteLineAsync($"error: {configPath}: invalid version '{entry.Version}' for {entry.Id}").ConfigureAwait(false);
                    failures++;
                    continue;
                }
                var identity = new PackageIdentity(entry.Id, version);
                if (Resolver.GetInstalledPath(identity) is not null)
                    continue;
                try
                {
                    var (_, source) = await EnsureAsync(identity, cancellationToken).ConfigureAwait(false);
                    restored++;
                    await output.WriteLineAsync($"  Restored {entry.Id} {version.ToNormalizedString()} from {source}").ConfigureAwait(false);
                }
                catch (NuGetException e)
                {
                    failures++;
                    await output.WriteLineAsync($"error: {entry.Id} {version.ToNormalizedString()}: {e.Message}").ConfigureAwait(false);
                }
            }
            await output.WriteLineAsync($"{configPath}: {entries.Count} package(s), {restored} restored into {PackagesFolder}").ConfigureAwait(false);
            return failures;
        }
    }

    // ── Project assets ──────────────────────────────────────────────────────────────────

    private const string EnsureTarget = "EnsureNuGetPackageBuildImports";

    /// <summary>Path relative to the project, with backslashes (as Visual Studio writes them).</summary>
    private static string Relative(string projectDirectory, string path) =>
        Path.GetRelativePath(projectDirectory, path).Replace('/', '\\');

    private static string Native(string path) => path.Replace('\\', Path.DirectorySeparatorChar).Replace('/', Path.DirectorySeparatorChar);

    private static bool Inside(string projectDirectory, string? relative, string folder)
    {
        if (string.IsNullOrWhiteSpace(relative) || relative.Contains("$(", StringComparison.Ordinal))
            return false;
        var full = Path.GetFullPath(Path.Combine(projectDirectory, Native(relative)));
        var prefix = folder.EndsWith(Path.DirectorySeparatorChar) ? folder : folder + Path.DirectorySeparatorChar;
        return full.StartsWith(prefix, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Removes the references, imports and import checks that point into a package folder.</summary>
    internal static void RemoveAssets(ProjectRootElement project, string projectDirectory, string folder)
    {
        foreach (var item in project.Items.Where(i => i.ItemType == "Reference").ToList())
        {
            var hint = item.Metadata.FirstOrDefault(m => m.Name == "HintPath")?.Value;
            if (Inside(projectDirectory, hint, folder))
                Edits.Remove(item);
        }
        foreach (var import in project.Imports.Where(i => i.Parent is ProjectRootElement).ToList())
        {
            if (Inside(projectDirectory, import.Project, folder))
                project.RemoveChild(import);
        }
        var name = Path.GetFileName(folder.TrimEnd(Path.DirectorySeparatorChar));
        foreach (var target in project.Targets.Where(t => t.Name == EnsureTarget).ToList())
        {
            foreach (var error in target.Tasks.Where(t => t.Name == "Error" && t.Condition.Contains($"\\{name}\\", StringComparison.OrdinalIgnoreCase)).ToList())
                target.RemoveChild(error);
            if (target.Tasks.Count == 0)
                project.RemoveChild(target);
        }
    }

    private static void AddAssets(ProjectRootElement project, string projectDirectory, string folder, PackageArchiveReader reader, NuGetFramework framework, PackageIdentity identity, bool requested)
    {
        // Assemblies: the nuspec's <references> when it has some, else every assembly of lib/.
        var references = reader.GetReferenceItems().ToList();
        var nearest = NuGetFrameworkUtility.GetNearest(references, framework, g => g.TargetFramework);
        var build = NuGetFrameworkUtility.GetNearest(reader.GetBuildItems(), framework, g => g.TargetFramework);
        var hasAssemblies = references.Any(g => g.Items.Any(IsAssembly));
        if (requested && hasAssemblies && nearest is null && build is null)
        {
            throw new NuGetException(
                NuGetException.InvalidData,
                $"{identity.Id} {identity.Version.ToNormalizedString()} has no assembly for {framework.GetShortFolderName()} " +
                $"(it supports {string.Join(", ", references.Select(g => g.TargetFramework.GetShortFolderName()))})");
        }
        foreach (var item in nearest?.Items.Where(IsAssembly) ?? [])
        {
            var file = Path.Combine(folder, Native(item));
            string name;
            try
            {
                name = AssemblyName.GetAssemblyName(file).FullName;
            }
            catch (Exception e) when (e is BadImageFormatException or FileLoadException or FileNotFoundException)
            {
                continue;
            }
            var simple = name.Split(',')[0].Trim();
            foreach (var old in project.Items.Where(i => i.ItemType == "Reference" && SimpleName(i.Include) == simple && i.Metadata.Any(m => m.Name == "HintPath")).ToList())
                Edits.Remove(old);
            var reference = Edits.AddItem(project, "Reference", name);
            reference.AddMetadata("HintPath", Relative(projectDirectory, file));
        }

        // Framework assemblies (System.Net.Http…) the package needs.
        var frameworkItems = NuGetFrameworkUtility.GetNearest(reader.GetFrameworkItems(), framework, g => g.TargetFramework);
        foreach (var assembly in frameworkItems?.Items ?? [])
        {
            if (!project.Items.Any(i => i.ItemType == "Reference" && string.Equals(SimpleName(i.Include), assembly, StringComparison.OrdinalIgnoreCase)))
                Edits.AddItem(project, "Reference", assembly);
        }

        // build/<id>.props at the top, build/<id>.targets at the end, each with its check.
        foreach (var item in build?.Items ?? [])
        {
            var fileName = Path.GetFileName(item);
            var extension = Path.GetExtension(item);
            if (!string.Equals(Path.GetFileNameWithoutExtension(item), identity.Id, StringComparison.OrdinalIgnoreCase)
                || !(extension.Equals(".props", StringComparison.OrdinalIgnoreCase) || extension.Equals(".targets", StringComparison.OrdinalIgnoreCase)))
                continue;
            var relative = Relative(projectDirectory, Path.Combine(folder, Native(item)));
            if (project.Imports.Any(i => string.Equals(i.Project, relative, StringComparison.OrdinalIgnoreCase)))
                continue;
            var import = project.CreateImportElement(relative);
            import.Condition = $"Exists('{relative}')";
            if (extension.Equals(".props", StringComparison.OrdinalIgnoreCase) && project.FirstChild is { } first)
                project.InsertBeforeChild(import, first);
            else
                project.AppendChild(import);
            AddCheck(project, relative);
            _ = fileName;
        }
    }

    /// <summary>The <c>EnsureNuGetPackageBuildImports</c> target Visual Studio adds: a clear error
    /// when the packages are not restored.</summary>
    private static void AddCheck(ProjectRootElement project, string relative)
    {
        var target = project.Targets.FirstOrDefault(t => t.Name == EnsureTarget);
        if (target is null)
        {
            target = project.AddTarget(EnsureTarget);
            target.BeforeTargets = "PrepareForBuild";
            var group = project.CreatePropertyGroupElement();
            target.AppendChild(group);
            group.AddProperty("ErrorText",
                "This project references NuGet package(s) that are missing on this computer. Restore them (Baku: NuGet › Restore). The missing file is {0}.");
        }
        var error = target.AddTask("Error");
        error.Condition = $"!Exists('{relative}')";
        error.SetParameter("Text", $"$([System.String]::Format('$(ErrorText)', '{relative}'))");
    }

    private static bool IsAssembly(string path) =>
        path.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)
        || path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
        || path.EndsWith(".winmd", StringComparison.OrdinalIgnoreCase);

    private static string SimpleName(string include) => include.Split(',')[0].Trim();
}

/// <summary><c>packages.config</c> files of an edit, kept in memory and written at the end.</summary>
internal sealed class ConfigFiles
{
    private readonly Dictionary<string, ConfigFile> files = new(Projects.PathComparer);

    public ConfigFile Open(string path)
    {
        if (!files.TryGetValue(path, out var file))
            files[path] = file = new ConfigFile(path);
        return file;
    }

    public List<string> Save() => files.Values.Where(f => f.Save()).Select(f => f.Path).ToList();
}

/// <summary>One <c>packages.config</c>: entries sorted by id, whitespace of the file kept.</summary>
internal sealed class ConfigFile
{
    private readonly XDocument document;
    private bool changed;

    public string Path { get; }

    public ConfigFile(string path)
    {
        Path = path;
        try
        {
            document = File.Exists(path)
                ? XDocument.Load(path, LoadOptions.PreserveWhitespace)
                : new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement("packages"));
        }
        catch (System.Xml.XmlException e)
        {
            throw new NuGetException(NuGetException.InvalidData, $"{path}: {e.Message}");
        }
        if (document.Root is null || document.Root.Name != "packages")
            throw new NuGetException(NuGetException.InvalidData, $"{path}: not a packages.config");
    }

    private XElement Root => document.Root!;

    public List<ConfigEntry> Entries() =>
        Root.Elements("package")
            .Select(p => new ConfigEntry((string?)p.Attribute("id") ?? "", (string?)p.Attribute("version") ?? "", (string?)p.Attribute("targetFramework")))
            .Where(p => p.Id.Length > 0)
            .ToList();

    private XElement? Find(string id) =>
        Root.Elements("package").FirstOrDefault(p => string.Equals((string?)p.Attribute("id"), id, StringComparison.OrdinalIgnoreCase));

    public void Set(string id, string version, string targetFramework)
    {
        changed = true;
        if (Find(id) is { } existing)
        {
            existing.SetAttributeValue("version", version);
            existing.SetAttributeValue("targetFramework", targetFramework);
            return;
        }
        var element = new XElement("package", new XAttribute("id", id), new XAttribute("version", version), new XAttribute("targetFramework", targetFramework));
        var packages = Root.Elements("package").ToList();
        var indent = packages.FirstOrDefault()?.PreviousNode is XText { Value: var text } && string.IsNullOrWhiteSpace(text) ? text : "\n  ";
        var after = packages.LastOrDefault(p => string.Compare((string?)p.Attribute("id"), id, StringComparison.OrdinalIgnoreCase) < 0);
        if (after is not null)
        {
            after.AddAfterSelf(new XText(indent), element);
        }
        else if (packages.FirstOrDefault() is { } first)
        {
            first.AddBeforeSelf(element, new XText(indent));
        }
        else
        {
            Root.RemoveNodes();
            Root.Add(new XText(indent), element, new XText("\n"));
        }
    }

    /// <summary>Retargeting (issue #36): the entry's framework, and <c>requireReinstallation</c>
    /// when its assets change (an existing flag stays).</summary>
    public void Retarget(string id, string targetFramework, bool requireReinstallation)
    {
        if (Find(id) is not { } element)
            return;
        if ((string?)element.Attribute("targetFramework") != targetFramework)
        {
            element.SetAttributeValue("targetFramework", targetFramework);
            changed = true;
        }
        if (requireReinstallation && (string?)element.Attribute("requireReinstallation") != "true")
        {
            element.SetAttributeValue("requireReinstallation", "true");
            changed = true;
        }
    }

    public void Remove(string id)
    {
        if (Find(id) is not { } element)
            return;
        changed = true;
        if (element.PreviousNode is XText { Value: var text } whitespace && string.IsNullOrWhiteSpace(text))
            whitespace.Remove();
        element.Remove();
    }

    /// <summary>Writes the file if it changed (UTF-8 with its declaration, as NuGet writes it).</summary>
    public bool Save()
    {
        if (!changed)
            return false;
        var settings = new System.Xml.XmlWriterSettings
        {
            Encoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
            OmitXmlDeclaration = document.Declaration is null,
        };
        using (var writer = System.Xml.XmlWriter.Create(Path, settings))
            document.Save(writer);
        if (!File.ReadAllText(Path).EndsWith('\n'))
            File.AppendAllText(Path, Environment.NewLine);
        changed = false;
        return true;
    }
}
