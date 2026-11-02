using Microsoft.Build.Construction;
using Microsoft.Build.Evaluation;
using Microsoft.Build.Evaluation.Context;
using Microsoft.Build.Exceptions;
using NuGet.Frameworks;
using NuGet.Packaging;
using NuGet.Protocol.Core.Types;
using NuGet.Versioning;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>What an evaluation tells about a project before it is edited.</summary>
internal sealed record ProjectPlan(
    string Requested,
    string FullPath,
    string Style,
    IReadOnlyList<InstalledPackage> Packages,
    IReadOnlySet<string> WorkspaceFiles,
    string? CentralFile,
    NuGetFramework? Framework,
    string? ConfigFile);

/// <summary>
/// Install, update and uninstall (<c>nuget/edit</c>), written with MSBuild's construction API
/// (<c>ProjectRootElement</c>, formatting and comments kept, like the properties window):
/// <list type="bullet">
/// <item><c>PackageReference</c>: the <c>Version</c> of the reference where it is written (the
/// project, or a file of the workspace such as <c>Directory.Build.props</c>), else a new
/// reference in the project;</item>
/// <item>central package management: the <c>PackageVersion</c> of <c>Directory.Packages.props</c>
/// (one version for every project), or the <c>VersionOverride</c> of a project that has one; the
/// project gets a reference without version;</item>
/// <item><c>packages.config</c>: see <see cref="PackagesConfig"/>.</item>
/// </list>
/// All or nothing: every file is written once at the end, after every operation succeeded.
/// </summary>
internal static class Edits
{
    public static async Task<EditResult> ApplyAsync(EditParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (request.Operations is not { Count: > 0 })
            throw new NuGetException(NuGetException.InvalidParams, "no operation");
        foreach (var operation in request.Operations)
            Validate(operation);

        var plans = Plan(request, baseDirectory, cancellationToken);
        var notes = new List<EditNote>();
        var restore = new List<string>();
        using var collection = new ProjectCollection();
        var files = new ProjectFiles(collection);
        var configs = new ConfigFiles();
        PackagesConfig.Session? session = null;
        try
        {
            foreach (var group in request.Operations.GroupBy(o => plans[o.Project].FullPath, Projects.PathComparer))
            {
                cancellationToken.ThrowIfCancellationRequested();
                var plan = plans[group.First().Project];
                if (plan.Style == "packagesConfig")
                {
                    session ??= new PackagesConfig.Session(request.SolutionPath, plan.FullPath, request.Sources);
                    await session.ApplyAsync(plan, group.ToList(), files, configs, notes, cancellationToken).ConfigureAwait(false);
                    continue;
                }
                var changed = false;
                foreach (var operation in group)
                    changed |= ApplyReference(plan, operation, files, notes);
                if (changed)
                    restore.Add(plan.Requested);
            }
            var written = files.Save();
            written.AddRange(configs.Save());
            return new EditResult(written, restore, notes);
        }
        finally
        {
            session?.Dispose();
            collection.UnloadAllProjects();
        }
    }

    private static void Validate(PackageOperation operation)
    {
        if (string.IsNullOrWhiteSpace(operation.Project))
            throw new NuGetException(NuGetException.InvalidParams, "missing project");
        if (!PackageIdValidator.IsValidPackageId(operation.Id ?? ""))
            throw new NuGetException(NuGetException.InvalidParams, $"invalid package id: {operation.Id}");
        switch (operation.Action)
        {
            case "install" or "update":
                if (!NuGetVersion.TryParse(operation.Version ?? "", out _))
                    throw new NuGetException(NuGetException.InvalidParams, $"invalid version: {operation.Version}");
                break;
            case "uninstall":
                break;
            default:
                throw new NuGetException(NuGetException.InvalidParams, $"unknown action: {operation.Action}");
        }
    }

    /// <summary>One evaluation per project, before anything is written.</summary>
    private static Dictionary<string, ProjectPlan> Plan(EditParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var plans = new Dictionary<string, ProjectPlan>(StringComparer.Ordinal);
        using var collection = new ProjectCollection();
        var context = EvaluationContext.Create(EvaluationContext.SharingPolicy.Shared);
        try
        {
            foreach (var requested in request.Operations.Select(o => o.Project).Distinct(StringComparer.Ordinal))
            {
                cancellationToken.ThrowIfCancellationRequested();
                var full = Projects.Resolve(requested, request.SolutionPath, baseDirectory);
                if (!File.Exists(full))
                    throw new NuGetException(NuGetException.InvalidParams, $"project not found: {full}");
                Project project;
                try
                {
                    project = Projects.Load(collection, context, full, request.SolutionPath, null);
                }
                catch (InvalidProjectFileException e)
                {
                    throw new NuGetException(NuGetException.InvalidData, e.BaseMessage);
                }
                var sdk = new SdkFiles(project);
                var workspace = new HashSet<string>(
                    project.Imports.Select(i => i.ImportedProject.FullPath).Where(p => !sdk.Contains(p)),
                    Projects.PathComparer) { full };
                var read = Projects.Read(new ProjectsParams([full], request.SolutionPath), baseDirectory, cancellationToken).Projects[0];
                if (read.Error is not null)
                    throw new NuGetException(NuGetException.InvalidData, read.Error);
                plans[requested] = new ProjectPlan(
                    requested,
                    full,
                    read.Style,
                    read.Packages,
                    workspace,
                    read.CentralFile,
                    Projects.Framework(project),
                    Projects.PackagesConfigFile(full));
            }
        }
        finally
        {
            collection.UnloadAllProjects();
        }
        return plans;
    }

    /// <summary>A <c>PackageReference</c> operation; answers whether a file changed.</summary>
    private static bool ApplyReference(ProjectPlan plan, PackageOperation operation, ProjectFiles files, List<EditNote> notes)
    {
        var id = operation.Id;
        var existing = plan.Packages.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.OrdinalIgnoreCase));
        void Note(string code, string? detail = null) => notes.Add(new EditNote(plan.Requested, id, code, detail));

        if (existing?.Implicit == true)
        {
            Note("implicit");
            return false;
        }
        if (operation.Action == "uninstall")
        {
            if (existing is null)
            {
                Note("not-installed");
                return false;
            }
            var root = files.Open(plan.FullPath);
            var items = Items(root, "PackageReference", id, includeOnly: true).ToList();
            if (items.Count == 0)
            {
                Note("defined-in-import", existing.File);
                return false;
            }
            foreach (var item in items)
                Remove(item);
            return true;
        }

        var version = NuGetVersion.Parse(operation.Version!).ToNormalizedString();
        if (existing is not null && string.Equals(existing.Version, version, StringComparison.OrdinalIgnoreCase))
        {
            Note("already-installed", version);
            return false;
        }
        if (plan.Style == "central")
        {
            if (existing is { Override: true })
                return SetWhereWritten(plan, existing, "VersionOverride", version, files, Note);
            var central = existing is { Central: true, File: { } file } ? file : plan.CentralFile;
            if (central is null || !plan.WorkspaceFiles.Contains(central))
                throw new NuGetException(NuGetException.InvalidData, $"Directory.Packages.props not found for {plan.FullPath}");
            var props = files.Open(central);
            var versions = Items(props, "PackageVersion", id, includeOnly: false).ToList();
            if (versions.Count > 0)
            {
                foreach (var item in versions)
                    SetMetadata(item, "Version", version);
                Note("central-shared", central);
            }
            else
            {
                SetMetadata(AddItem(props, "PackageVersion", id), "Version", version);
            }
            if (existing is null)
                AddItem(files.Open(plan.FullPath), "PackageReference", id);
            return true;
        }
        if (existing is not null)
            return SetWhereWritten(plan, existing, "Version", version, files, Note);
        SetMetadata(AddItem(files.Open(plan.FullPath), "PackageReference", id), "Version", version);
        return true;
    }

    /// <summary>Sets the version metadata of a reference in the file that holds it (the
    /// project or a file of the workspace), else adds the version to the project's reference.</summary>
    private static bool SetWhereWritten(ProjectPlan plan, InstalledPackage existing, string metadata, string version, ProjectFiles files, Action<string, string?> note)
    {
        var file = existing.File is { } f && plan.WorkspaceFiles.Contains(f) ? f : plan.FullPath;
        var root = files.Open(file);
        var items = Items(root, "PackageReference", existing.Id, includeOnly: false).ToList();
        if (items.Count == 0 && !Projects.SamePath(file, plan.FullPath))
        {
            file = plan.FullPath;
            root = files.Open(file);
            items = Items(root, "PackageReference", existing.Id, includeOnly: false).ToList();
        }
        if (items.Count == 0)
            items.Add(AddItem(root, "PackageReference", existing.Id));
        foreach (var item in items)
            SetMetadata(item, metadata, version);
        if (!Projects.SamePath(file, plan.FullPath))
            note("defined-in-import", file);
        return true;
    }

    // ── Construction helpers (also used by PackagesConfig) ──────────────────────────────

    /// <summary>Items of a type for a package, top-level (<c>Include</c>, or <c>Update</c> too).</summary>
    internal static IEnumerable<ProjectItemElement> Items(ProjectRootElement root, string itemType, string id, bool includeOnly) =>
        root.Items.Where(i => string.Equals(i.ItemType, itemType, StringComparison.OrdinalIgnoreCase)
            && i.Parent is ProjectItemGroupElement { Parent: ProjectRootElement }
            && (Names(i.Include, id) || (!includeOnly && Names(i.Update, id))));

    private static bool Names(string? value, string id) =>
        (value ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Any(v => string.Equals(v, id, StringComparison.OrdinalIgnoreCase));

    /// <summary>Sets a metadata where it is (attribute or element), else as an attribute.</summary>
    internal static void SetMetadata(ProjectItemElement item, string name, string value)
    {
        var metadata = item.Metadata.FirstOrDefault(m => string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase));
        if (metadata is not null)
            metadata.Value = value;
        else
            item.AddMetadata(name, value, expressAsAttribute: true);
    }

    /// <summary>A new item in the first unconditioned group of its type, else in a new group
    /// after the last group of the project (before the imports of a legacy project).</summary>
    internal static ProjectItemElement AddItem(ProjectRootElement root, string itemType, string include)
    {
        var group = root.ItemGroups.FirstOrDefault(g => g.Parent is ProjectRootElement && g.Condition.Length == 0
                && g.Items.Any(i => string.Equals(i.ItemType, itemType, StringComparison.OrdinalIgnoreCase)))
            ?? NewGroup(root);
        return group.AddItem(itemType, include);
    }

    private static ProjectItemGroupElement NewGroup(ProjectRootElement root)
    {
        var group = root.CreateItemGroupElement();
        ProjectElement? after = root.ItemGroups.LastOrDefault(g => g.Parent is ProjectRootElement);
        after ??= root.PropertyGroups.LastOrDefault(g => g.Parent is ProjectRootElement);
        if (after is null)
            root.AppendChild(group);
        else
            root.InsertAfterChild(group, after);
        return group;
    }

    /// <summary>Removes an element, and its group when nothing is left in it.</summary>
    internal static void Remove(ProjectElement element)
    {
        var parent = element.Parent;
        parent.RemoveChild(element);
        if (parent is (ProjectItemGroupElement or ProjectPropertyGroupElement or ProjectTargetElement) && parent.Count == 0 && parent.Parent is { } grand)
            grand.RemoveChild(parent);
    }

    /// <summary>Repositories of the sources for a directory.</summary>
    internal static List<SourceRepository> Repositories(string root, IReadOnlyList<string>? sources) =>
        Feeds.Repositories(Feeds.Settings(root), sources);
}
