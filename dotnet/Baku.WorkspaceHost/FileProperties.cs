using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using System.Xml;
using Baku.WorkspaceHost.Protocol;
using Microsoft.Build.Construction;
using Microsoft.Build.Definition;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Exceptions;

namespace Baku.WorkspaceHost;

/// <summary>
/// Properties of a file of a project, as Visual Studio's and Rider's: its build action (the type
/// of its MSBuild item), copy to the output directory, custom tool, name of an embedded resource
/// (<c>project/fileProperties</c>, <c>project/setFileProperties</c>), and the files added to a
/// classic project, which lists each of them (<c>project/includeFiles</c>). The project file gets
/// the fewest elements that give the wanted result: an <c>Update</c> when the SDK's globs already
/// include the file, a <c>Remove</c> and an <c>Include</c> otherwise.
/// </summary>
internal static class FileProperties
{
    /// <summary>Metadata the window edits.</summary>
    public static readonly IReadOnlyList<string> Editable = ["CopyToOutputDirectory", "Generator", "CustomToolNamespace", "LogicalName"];

    public static Task<FilePropertiesResult> ReadAsync(FilePropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        Check(request.Path, [request.File]);
        return Task.Run(() => MsBuildFiles.Read(request, baseDirectory), cancellationToken);
    }

    public static Task<SetFilePropertiesResult> WriteAsync(SetFilePropertiesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        Check(request.Path, [request.File]);
        foreach (var name in request.Metadata?.Keys ?? [])
        {
            if (!Editable.Contains(name))
                throw new RpcException(RpcErrorCodes.InvalidParams, $"unknown file property: {name}");
        }
        if (request.BuildAction is { Length: > 0 } action && !action.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-'))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid build action: {action}");
        return Task.Run(() => MsBuildFiles.Write(request, baseDirectory), cancellationToken);
    }

    public static Task<IncludeFilesResult> IncludeAsync(IncludeFilesParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        Check(request.Path, request.Files);
        return Task.Run(() => MsBuildFiles.Include(request, baseDirectory), cancellationToken);
    }

    private static void Check(string? path, IReadOnlyList<string>? files)
    {
        if (string.IsNullOrWhiteSpace(path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        if (files is null || files.Any(string.IsNullOrWhiteSpace))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing file");
        // As ProjectEvaluator: MSBuild is registered before the class using its types is compiled.
        if (MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
    }

    /// <summary>
    /// Name of an embedded resource in the assembly (what <c>GetManifestResourceStream</c> takes),
    /// by the rules of MSBuild's <c>CreateCSharpManifestResourceName</c> and its Visual Basic
    /// counterpart (which ignores the folders); <c>null</c> when it depends on more than the path:
    /// a culture in the name (satellite assembly), a <c>.resx</c> named after the class of a source file.
    /// </summary>
    /// <param name="relative">Path (or <c>Link</c>) relative to the project directory.</param>
    /// <param name="besideSource">The <c>.resx</c> depends on a source file, or has one of its name next to it.</param>
    internal static string? ManifestName(string relative, string extension, string? rootNamespace, bool besideSource)
    {
        var visualBasic = extension.Equals(".vbproj", StringComparison.OrdinalIgnoreCase);
        if (!visualBasic && !extension.Equals(".csproj", StringComparison.OrdinalIgnoreCase))
            return null;
        var parts = relative.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
        // A linked or parent file outside the project keeps no usable folder.
        if (parts.Length == 0 || parts.Contains(".."))
            return null;
        var name = parts[^1];
        var stem = Path.GetFileNameWithoutExtension(name);
        if (IsCulture(Path.GetExtension(stem).TrimStart('.')))
            return null;
        var resx = Path.GetExtension(name).Equals(".resx", StringComparison.OrdinalIgnoreCase);
        if (resx && besideSource)
            return null;
        var segments = new List<string>();
        if (!string.IsNullOrWhiteSpace(rootNamespace))
            segments.Add(rootNamespace.Trim());
        if (!visualBasic)
            segments.AddRange(parts[..^1].Select(FolderIdentifier));
        segments.Add(resx ? stem : name);
        return string.Join('.', segments);
    }

    /// <summary>A culture of a file name (<c>logo.fr.png</c>, <c>Strings.pt-BR.resx</c>).</summary>
    private static bool IsCulture(string name)
    {
        if (name.Length < 2)
            return false;
        try
        {
            return CultureInfo.GetCultureInfo(name, predefinedOnly: true).Name.Length > 0;
        }
        catch (CultureNotFoundException)
        {
            return false;
        }
    }

    /// <summary>A folder as MSBuild writes it in the name: <c>my-icons</c> → <c>my_icons</c>, <c>2x</c> → <c>_2x</c>.</summary>
    private static string FolderIdentifier(string folder) => string.Join('.', folder.Split('.').Select(part =>
    {
        if (part.Length == 0)
            return "";
        var builder = new StringBuilder();
        for (var i = 0; i < part.Length; i++)
        {
            var category = CharUnicodeInfo.GetUnicodeCategory(part[i]);
            var starts = category is UnicodeCategory.UppercaseLetter or UnicodeCategory.LowercaseLetter or UnicodeCategory.TitlecaseLetter
                or UnicodeCategory.ModifierLetter or UnicodeCategory.OtherLetter or UnicodeCategory.ConnectorPunctuation;
            var follows = starts || category is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark
                or UnicodeCategory.EnclosingMark or UnicodeCategory.DecimalDigitNumber or UnicodeCategory.LetterNumber;
            if (i == 0 && !starts)
                builder.Append('_');
            if (follows)
                builder.Append(part[i]);
            else if (i > 0)
                builder.Append('_');
        }
        return builder.ToString() is "_" ? "__" : builder.ToString();
    }));
}

/// <summary>The only class of the file properties touching MSBuild types (see <see cref="MsBuildLocation"/>).</summary>
internal static class MsBuildFiles
{
    /// <summary>Build actions of every project, in the order of Visual Studio's list.</summary>
    private static readonly string[] CommonActions = ["None", "Compile", "Content", "EmbeddedResource", "AdditionalFiles"];

    /// <summary>Those of WPF projects.</summary>
    private static readonly string[] WpfActions = ["Resource", "Page", "ApplicationDefinition", "SplashScreen", "DesignData"];

    /// <summary>Actions of some packages and project kinds: recognised, offered when the project has them.</summary>
    private static readonly string[] OtherActions = ["EntityDeploy", "TypeScriptCompile", "Protobuf", "CodeAnalysisDictionary"];

    private const string WpfProjectType = "60dc8134-eba5-43b8-bcc9-bb4bc16c2548";
    private const string WebProjectType = "349c5851-65df-11da-9384-00065b846f21";

    /// <summary>What an evaluation says of a file.</summary>
    /// <param name="Types">Item types holding it, among the build actions.</param>
    /// <param name="Item">The one that counts: <c>None</c> only when it is alone.</param>
    private sealed record FileState(IReadOnlyList<string> Types, ProjectItem? Item)
    {
        public string? Action => Item?.ItemType;

        public string Metadata(string name) => Item?.GetMetadataValue(name).Trim() ?? "";
    }

    // ── Reading ───────────────────────────────────────────────────────────────────────────

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static FilePropertiesResult Read(FilePropertiesParams request, string baseDirectory)
    {
        var full = ProjectFile(request.Path, request.SolutionPath, baseDirectory);
        return Guard(() =>
        {
            using var collection = new ProjectCollection();
            var root = ProjectRootElement.Open(full, collection, preserveFormatting: true);
            return Describe(root.RawXml, full, FileOf(full, request.File), request.SolutionPath);
        });
    }

    private static FilePropertiesResult Describe(string text, string full, string file, string? solutionPath)
    {
        using var evaluation = new Evaluation(text, full, solutionPath);
        var project = evaluation.Project;
        var state = StateOf(project, file);
        var relative = Path.GetRelativePath(Path.GetDirectoryName(full)!, file);

        var origin = new PropertyOrigin("none");
        if (state.Item is { } item)
        {
            // The last element of the workspace that decides: an `Update` of the project (over the
            // SDK's glob), else the `Include` itself.
            var update = ExactElements(project.Xml, full, file).LastOrDefault(e => e.Update.Length > 0 && Same(e.ItemType, item.ItemType));
            var xml = update ?? item.Xml;
            var source = update is not null ? full : xml.ContainingProject.FullPath;
            var kind = MsBuildProperties.SamePath(source, full) ? "project"
                : new MsBuildProperties.SdkFiles(project).Contains(source) ? "sdk" : "import";
            origin = new PropertyOrigin(kind, source, xml.Location.Line > 0 ? xml.Location.Line : null);
        }

        string? Value(string name) => state.Metadata(name) is { Length: > 0 } value ? value : null;
        var logicalName = Value("LogicalName");
        var link = Value("Link");
        string? manifest = null;
        if (state.Action == "EmbeddedResource")
        {
            var besideSource = Value("DependentUpon") is not null
                || File.Exists(Path.ChangeExtension(file, full.EndsWith(".vbproj", StringComparison.OrdinalIgnoreCase) ? ".vb" : ".cs"));
            manifest = logicalName ?? Value("ManifestResourceName")
                ?? FileProperties.ManifestName(link ?? relative, Path.GetExtension(full), project.GetPropertyValue("RootNamespace"), besideSource);
        }
        return new FilePropertiesResult(
            full,
            SolutionLoader.Normalize(relative),
            SdkStyle(project.Xml),
            state.Action,
            Offered(project, state.Action),
            Value("CopyToOutputDirectory"),
            Value("Generator"),
            Value("CustomToolNamespace"),
            logicalName,
            FileProperties.ManifestName(link ?? relative, Path.GetExtension(full), project.GetPropertyValue("RootNamespace"), besideSource: false),
            manifest,
            Value("DependentUpon"),
            origin);
    }

    private static List<string> Offered(Project project, string? current)
    {
        var actions = new List<string>(CommonActions);
        var wpf = Same(project.GetPropertyValue("UseWPF"), "true")
            || project.GetPropertyValue("ProjectTypeGuids").Contains(WpfProjectType, StringComparison.OrdinalIgnoreCase);
        if (wpf)
            actions.AddRange(WpfActions);
        actions.AddRange(project.GetItems("AvailableItemName").Select(i => i.EvaluatedInclude).Where(IsAction).Order(StringComparer.OrdinalIgnoreCase));
        actions.AddRange(OtherActions.Where(a => project.GetItems(a).Count > 0));
        if (current is not null)
            actions.Add(current);
        return actions.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>Item types packages declare for the property grids, except those that are not one file's action.</summary>
    private static bool IsAction(string name) =>
        !name.StartsWith('_') && name is not ("Analyzer" or "COMReference" or "COMFileReference" or "Reference" or "PackageReference"
            or "ProjectReference" or "EditorConfigFiles" or "GlobalAnalyzerConfigFiles" or "Folder");

    // ── Writing ───────────────────────────────────────────────────────────────────────────

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static SetFilePropertiesResult Write(SetFilePropertiesParams request, string baseDirectory)
    {
        var full = ProjectFile(request.Path, request.SolutionPath, baseDirectory);
        var file = FileOf(full, request.File);
        return Guard(() =>
        {
            using var collection = new ProjectCollection();
            var root = ProjectRootElement.Open(full, collection, preserveFormatting: true);
            Apply(root, full, file, request);
            // Checked before anything is written: an imported file, or an item placed after, may
            // decide otherwise.
            var result = Describe(root.RawXml, full, file, request.SolutionPath);
            if (request.BuildAction is { } wanted && !Same(result.BuildAction ?? "", wanted))
                throw new RpcException(RpcErrorCodes.InvalidData, $"another item of the project or of its imports decides the build action of {result.File}");
            var written = new List<string>();
            if (root.HasUnsavedChanges)
            {
                root.Save();
                written.Add(full);
            }
            return new SetFilePropertiesResult(written, result);
        });
    }

    private static void Apply(ProjectRootElement root, string full, string file, SetFilePropertiesParams request)
    {
        var text = root.RawXml;
        string? current;
        var evaluated = new Dictionary<string, string>();
        var known = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var evaluation = new Evaluation(text, full, request.SolutionPath))
        {
            var state = StateOf(evaluation.Project, file);
            current = state.Action;
            known.UnionWith(Known(evaluation.Project));
            foreach (var name in FileProperties.Editable)
                evaluated[name] = state.Metadata(name);
        }
        var target = request.BuildAction switch { null => current, "" => null, var action => action };
        if (target is not null)
            known.Add(target);
        var changes = request.Metadata ?? new Dictionary<string, string?>();
        if (target is null && request.BuildAction is null)
        {
            if (changes.Count > 0)
                throw new RpcException(RpcErrorCodes.InvalidParams, "the file is not in the project: choose a build action first");
            return;
        }
        var changed = !Same(target ?? "", current ?? "");

        // What the file is without the elements of the project written for it alone (the globs of
        // the SDK, of the project and of its imports).
        IReadOnlyList<string> implicitTypes;
        var implicitMetadata = new Dictionary<string, string>();
        using (var evaluation = new Evaluation(text, full, request.SolutionPath, bare =>
        {
            foreach (var element in ExactElements(bare, full, file).Where(e => known.Contains(e.ItemType)).ToList())
                Remove(element);
        }))
        {
            implicitTypes = StateOf(evaluation.Project, file, target).Types;
            if (target is not null && ItemsOf(evaluation.Project, file).LastOrDefault(i => Same(i.ItemType, target)) is { } item)
            {
                foreach (var name in FileProperties.Editable)
                    implicitMetadata[name] = item.GetMetadataValue(name).Trim();
            }
        }

        var own = ExactElements(root, full, file).Where(e => known.Contains(e.ItemType)).ToList();
        var include = own.LastOrDefault(e => e.Include.Length > 0);
        var updates = own.Where(e => e.Update.Length > 0).ToList();
        var given = target is not null && implicitTypes.Contains(target, StringComparer.OrdinalIgnoreCase);
        var relative = ProjectCollection.Escape(Path.GetRelativePath(Path.GetDirectoryName(full)!, file).Replace('/', '\\'));

        ProjectItemElement? element = null;
        if (changed)
        {
            // Types that also hold the file must let it go; the `Remove` already there stay.
            var unwanted = implicitTypes.Where(t => !Same(t, target ?? "")).ToList();
            foreach (var remove in own.Where(e => e.Remove.Length > 0 && !unwanted.Contains(e.ItemType, StringComparer.OrdinalIgnoreCase)))
                Remove(remove);
            foreach (var type in unwanted.Where(t => !own.Any(e => e.Remove.Length > 0 && Same(e.ItemType, t))))
                Append(root, type, e => e.Remove = relative);
        }
        if (target is null)
        {
            foreach (var stale in updates.Concat(own.Where(e => e.Include.Length > 0)))
                Remove(stale);
            return;
        }

        // Metadata written for the file, whatever holds it (`DependentUpon`, `SubType`…): kept.
        var kept = new List<(string Name, string Value)>();
        void Keep(ProjectItemElement from) => kept.AddRange(from.Metadata.Select(m => (m.Name, m.Value)));
        if (given && (changed || include is null))
        {
            // The globs give the wanted item: at most an `Update` for its metadata.
            element = updates.LastOrDefault(u => Same(u.ItemType, target));
            foreach (var other in own.Where(e => e != element && e.Remove.Length == 0))
            {
                Keep(other);
                Remove(other);
            }
        }
        else
        {
            element = include;
            foreach (var update in updates)
            {
                Keep(update);
                Remove(update);
            }
            foreach (var other in own.Where(e => e != include && e.Include.Length > 0))
                Remove(other);
            if (element is null)
                element = Append(root, target, e => e.Include = relative);
            else if (!Same(element.ItemType, target))
                element.ItemType = target;
        }

        void Set(string name, string? value)
        {
            var existing = element?.Metadata.LastOrDefault(m => Same(m.Name, name));
            if (value is null)
            {
                existing?.Parent.RemoveChild(existing);
            }
            else if (existing is not null)
            {
                existing.Value = value;
            }
            else
            {
                element ??= Append(root, target, e => e.Update = relative);
                element.AddMetadata(name, value);
            }
        }
        foreach (var (name, value) in kept)
            Set(name, value);
        foreach (var name in FileProperties.Editable)
        {
            var isChanged = changes.TryGetValue(name, out var asked);
            // A resource name on an item that is not a resource would mislead.
            if (name == "LogicalName" && target != "EmbeddedResource")
            {
                Set(name, null);
                continue;
            }
            // As written (`$(…)` included) when neither the value nor the item changes.
            if (!isChanged && (!changed || element?.Metadata.Any(m => Same(m.Name, name)) == true))
                continue;
            var wanted = (isChanged ? asked : evaluated[name])?.Trim() ?? "";
            var fallback = given && element?.Include is null or "" ? implicitMetadata.GetValueOrDefault(name, "") : "";
            if (wanted == fallback || (name == "CopyToOutputDirectory" && IsNever(wanted) && IsNever(fallback)))
                Set(name, null);
            else
                Set(name, name == "CopyToOutputDirectory" && wanted.Length == 0 ? "Never" : wanted);
        }
        // An `Update` with nothing left to say.
        if (element is { Update.Length: > 0, Count: 0 })
            Remove(element);
    }

    private static bool IsNever(string value) => value.Length == 0 || Same(value, "Never");

    /// <summary>
    /// Adds files to a classic project, which lists each of its files; an SDK-style project already
    /// includes what its globs cover, and is left as it is. Files already in the project are skipped.
    /// </summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    public static IncludeFilesResult Include(IncludeFilesParams request, string baseDirectory)
    {
        var full = ProjectFile(request.Path, request.SolutionPath, baseDirectory);
        return Guard(() =>
        {
            using var collection = new ProjectCollection();
            var root = ProjectRootElement.Open(full, collection, preserveFormatting: true);
            if (SdkStyle(root))
                return new IncludeFilesResult([], []);
            var included = new List<string>();
            using (var evaluation = new Evaluation(root.RawXml, full, request.SolutionPath))
            {
                var project = evaluation.Project;
                var directory = Path.GetDirectoryName(full)!;
                var known = Known(project);
                var present = project.Items.Where(i => known.Contains(i.ItemType)).Select(FullPath).ToHashSet(
                    OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase);
                foreach (var file in request.Files.Select(f => FileOf(full, f)))
                {
                    if (!present.Add(file) || MsBuildProperties.SamePath(file, full))
                        continue;
                    var relative = Path.GetRelativePath(directory, file).Replace('/', '\\');
                    root.AddItem(DefaultAction(project, file), ProjectCollection.Escape(relative));
                    included.Add(SolutionLoader.Normalize(relative));
                }
            }
            if (included.Count == 0)
                return new IncludeFilesResult([], []);
            root.Save();
            return new IncludeFilesResult([full], included);
        });
    }

    /// <summary>Action a file gets when it is added to a classic project, as in Visual Studio.</summary>
    private static string DefaultAction(Project project, string file)
    {
        var extension = Path.GetExtension(file).ToLowerInvariant();
        var source = Path.GetExtension(project.FullPath).ToLowerInvariant() switch
        {
            ".vbproj" => ".vb",
            ".fsproj" => ".fs",
            _ => ".cs",
        };
        var types = project.GetPropertyValue("ProjectTypeGuids");
        if (extension == source)
            return "Compile";
        if (extension == ".resx")
            return "EmbeddedResource";
        if (extension == ".edmx")
            return "EntityDeploy";
        if (extension == ".xaml" && types.Contains(WpfProjectType, StringComparison.OrdinalIgnoreCase))
            return "Page";
        return types.Contains(WebProjectType, StringComparison.OrdinalIgnoreCase) ? "Content" : "None";
    }

    // ── Helpers ───────────────────────────────────────────────────────────────────────────

    /// <summary>
    /// The project evaluated from a text that may not be on the disk yet, in a collection of its
    /// own; a multi-targeted project for its first framework (the SDK defines its default items in
    /// the inner evaluations only).
    /// </summary>
    private sealed class Evaluation : IDisposable
    {
        private readonly ProjectCollection collection = new();

        public Project Project { get; }

        public Evaluation(string text, string full, string? solutionPath, Action<ProjectRootElement>? change = null)
        {
            using var reader = XmlReader.Create(new StringReader(text), new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore });
            var root = ProjectRootElement.Create(reader, collection);
            root.FullPath = full;
            change?.Invoke(root);
            Project = Load(root, solutionPath, null);
            if (Project.GetPropertyValue("TargetFramework").Length == 0
                && ProjectProperties.SplitList(Project.GetPropertyValue("TargetFrameworks")) is [var framework, ..])
                Project = Load(root, solutionPath, framework);
        }

        private Project Load(ProjectRootElement root, string? solutionPath, string? framework)
        {
            var global = MsBuildProperties.SolutionProperties(solutionPath);
            if (framework is not null)
                global["TargetFramework"] = framework;
            return Project.FromProjectRootElement(root, new ProjectOptions
            {
                ProjectCollection = collection,
                GlobalProperties = global,
                LoadSettings = MsBuildProperties.LoadSettings,
            });
        }

        public void Dispose()
        {
            collection.UnloadAllProjects();
            collection.Dispose();
        }
    }

    private static T Guard<T>(Func<T> action)
    {
        try
        {
            return action();
        }
        catch (InvalidProjectFileException e)
        {
            throw new RpcException(RpcErrorCodes.InvalidData, e.BaseMessage);
        }
    }

    private static string ProjectFile(string path, string? solutionPath, string baseDirectory)
    {
        var full = MsBuildProperties.Resolve(path, solutionPath, baseDirectory);
        return File.Exists(full) ? full : throw new RpcException(RpcErrorCodes.InvalidParams, $"project not found: {full}");
    }

    /// <summary>A file given relative to the project directory, or absolute.</summary>
    private static string FileOf(string project, string file)
    {
        var full = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(project)!, Native(file)));
        return File.Exists(full) ? full : throw new RpcException(RpcErrorCodes.InvalidParams, $"file not found: {full}");
    }

    private static HashSet<string> Known(Project project) => new(
        [.. CommonActions, .. WpfActions, .. OtherActions, .. project.GetItems("AvailableItemName").Select(i => i.EvaluatedInclude).Where(IsAction)],
        StringComparer.OrdinalIgnoreCase);

    private static IEnumerable<ProjectItem> ItemsOf(Project project, string file)
    {
        var name = Path.GetFileName(file);
        // The name first: resolving the full path of every item of a large project is slow.
        return project.Items.Where(i => i.EvaluatedInclude.EndsWith(name, StringComparison.OrdinalIgnoreCase)
            && MsBuildProperties.SamePath(FullPath(i), file));
    }

    private static string FullPath(ProjectItem item) =>
        Path.GetFullPath(Path.Combine(item.Project.DirectoryPath, Native(item.EvaluatedInclude)));

    private static FileState StateOf(Project project, string file, string? also = null)
    {
        var known = Known(project);
        if (also is not null)
            known.Add(also);
        var items = ItemsOf(project, file).Where(i => known.Contains(i.ItemType)).ToList();
        return new FileState(
            items.Select(i => i.ItemType).Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
            items.LastOrDefault(i => i.ItemType != "None") ?? items.LastOrDefault());
    }

    /// <summary>
    /// Items of the project file written for this file alone: neither a glob nor a list, without a
    /// condition (on the element or its group).
    /// </summary>
    private static IEnumerable<ProjectItemElement> ExactElements(ProjectRootElement root, string full, string file)
    {
        var directory = Path.GetDirectoryName(full)!;
        return root.Items.Where(e =>
        {
            if (e.Condition.Length > 0 || e.Parent is not ProjectItemGroupElement { Condition.Length: 0, Parent: ProjectRootElement } || e.Exclude.Length > 0)
                return false;
            var spec = e.Include.Length > 0 ? e.Include : e.Update.Length > 0 ? e.Update : e.Remove;
            return spec.Length > 0 && spec.IndexOfAny(['*', '?', ';', '$', '@', '\0']) < 0
                && MsBuildProperties.SamePath(Path.GetFullPath(Path.Combine(directory, Native(ProjectCollection.Unescape(spec.Trim())))), file);
        });
    }

    /// <summary>
    /// A new item at the end of the project's items, so that it comes after the globs it changes:
    /// in the last group when it holds such items already, else in a new one.
    /// </summary>
    private static ProjectItemElement Append(ProjectRootElement root, string type, Action<ProjectItemElement> specify)
    {
        var element = root.CreateItemElement(type);
        specify(element);
        var last = root.ItemGroups.LastOrDefault(g => g.Parent is ProjectRootElement);
        if (last is { Condition.Length: 0, Label.Length: 0 } && last.Items.Any(IsFileItem))
        {
            last.AppendChild(element);
            return element;
        }
        var group = root.CreateItemGroupElement();
        // After the property groups and the items: a project's targets and imports stay at the end.
        var anchor = (ProjectElement?)last ?? root.PropertyGroups.LastOrDefault(g => g.Parent is ProjectRootElement);
        if (anchor is null)
            root.AppendChild(group);
        else
            root.InsertAfterChild(group, anchor);
        group.AppendChild(element);
        return element;
    }

    private static bool IsFileItem(ProjectItemElement item) =>
        CommonActions.Contains(item.ItemType) || WpfActions.Contains(item.ItemType) || OtherActions.Contains(item.ItemType);

    /// <summary>Removes an item, and its group when nothing is left in it.</summary>
    private static void Remove(ProjectItemElement element)
    {
        var group = element.Parent;
        group.RemoveChild(element);
        if (group.Count == 0)
            group.Parent.RemoveChild(group);
    }

    private static bool SdkStyle(ProjectRootElement root) =>
        !string.IsNullOrWhiteSpace(root.Sdk)
        || root.Children.OfType<ProjectSdkElement>().Any()
        || root.Imports.Any(i => !string.IsNullOrWhiteSpace(i.Sdk));

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    private static string Native(string path) => path.Replace('\\', Path.DirectorySeparatorChar).Replace('/', Path.DirectorySeparatorChar);
}
