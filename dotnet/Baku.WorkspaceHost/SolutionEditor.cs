using Baku.WorkspaceHost.Protocol;
using Microsoft.VisualStudio.SolutionPersistence;
using Microsoft.VisualStudio.SolutionPersistence.Model;
using Microsoft.VisualStudio.SolutionPersistence.Serializer;

namespace Baku.WorkspaceHost;

/// <summary>
/// Solution editing (issue #34) with Microsoft.VisualStudio.SolutionPersistence, the library of
/// Visual Studio and of the .NET CLI: the model is read, changed and written back in its format
/// (<c>.sln</c> or <c>.slnx</c>), keeping project ids, types and configurations. Project files
/// are never touched here: removing a project only removes it from the solution.
/// </summary>
internal static class SolutionEditor
{
    public static async Task<SolutionResult> EditAsync(SolutionEditParams request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        var (full, serializer, model) = await OpenAsync(request.Path, cancellationToken).ConfigureAwait(false);
        var directory = Path.GetDirectoryName(full)!;
        try
        {
            foreach (var operation in request.Operations ?? [])
            {
                cancellationToken.ThrowIfCancellationRequested();
                Apply(model, operation, directory);
            }
        }
        catch (Exception e) when (e is SolutionException or ArgumentException or InvalidOperationException)
        {
            throw new RpcException(RpcErrorCodes.InvalidParams, e.Message);
        }
        await serializer.SaveAsync(full, model, cancellationToken).ConfigureAwait(false);
        return await SolutionLoader.LoadAsync(full, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Writes a <c>.sln</c> again as a <c>.slnx</c> next to it (the <c>.sln</c> stays); returns the new solution.</summary>
    public static async Task<SolutionResult> MigrateAsync(SolutionMigrateParams request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Path))
            throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
        var (full, serializer, model) = await OpenAsync(request.Path, cancellationToken).ConfigureAwait(false);
        if (serializer == SolutionSerializers.SlnXml)
            throw new RpcException(RpcErrorCodes.InvalidParams, $"already a .slnx: {full}");
        var target = Path.ChangeExtension(full, ".slnx");
        if (File.Exists(target))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"already exists: {target}");
        await SolutionSerializers.SlnXml.SaveAsync(target, model, cancellationToken).ConfigureAwait(false);
        return await SolutionLoader.LoadAsync(target, cancellationToken).ConfigureAwait(false);
    }

    internal static async Task<(string Full, ISolutionSerializer Serializer, SolutionModel Model)> OpenAsync(string path, CancellationToken cancellationToken)
    {
        var full = Path.GetFullPath(path);
        if (!File.Exists(full))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"solution not found: {full}");
        var serializer = SolutionSerializers.GetSerializerByMoniker(full)
            ?? throw new RpcException(RpcErrorCodes.InvalidParams, $"not a .sln or .slnx file: {full}");
        try
        {
            return (full, serializer, await serializer.OpenAsync(full, cancellationToken).ConfigureAwait(false));
        }
        catch (SolutionException e)
        {
            throw new RpcException(RpcErrorCodes.InvalidData, e.Message);
        }
    }

    private static void Apply(SolutionModel model, SolutionOperation operation, string directory)
    {
        switch (operation.Op)
        {
            case "addProject":
            {
                var path = Relative(directory, Required(operation.Project, "project"));
                if (FindProject(model, path) is not null)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"already in the solution: {path}");
                model.AddProject(path, null, Folder(model, operation.To, create: true));
                break;
            }
            case "removeProject":
                model.RemoveProject(Project(model, directory, operation.Project));
                break;
            case "addFolder":
            {
                var path = FolderPath(Required(operation.Folder, "folder"));
                if (model.FindFolder(path) is not null)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"folder already exists: {path}");
                model.AddFolder(path);
                break;
            }
            case "renameFolder":
            {
                var folder = Folder(model, operation.Folder, create: false)!;
                var name = Required(operation.Name, "name").Trim();
                if (name.Length == 0 || name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) >= 0)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"invalid folder name: {name}");
                var taken = model.SolutionItems.Any(i => i != folder && i.Parent == folder.Parent && i is SolutionFolderModel f && string.Equals(f.Name, name, StringComparison.OrdinalIgnoreCase));
                if (taken)
                    throw new RpcException(RpcErrorCodes.InvalidParams, $"folder already exists: {name}");
                folder.Name = name;
                break;
            }
            case "removeFolder":
                model.RemoveFolder(Folder(model, operation.Folder, create: false)!);
                break;
            case "move":
            {
                SolutionItemModel item = operation.Project is not null
                    ? Project(model, directory, operation.Project)
                    : Folder(model, operation.Folder, create: false)!;
                var to = Folder(model, operation.To, create: false);
                for (var ancestor = to; ancestor is not null; ancestor = ancestor.Parent)
                {
                    if (ancestor == item)
                        throw new RpcException(RpcErrorCodes.InvalidParams, "a folder cannot move into itself");
                }
                item.MoveToFolder(to);
                break;
            }
            case "addFile":
            {
                // Neither format has a place for a file at the root: a solution folder is needed.
                var folder = Folder(model, Required(operation.Folder, "folder"), create: true)
                    ?? throw new RpcException(RpcErrorCodes.InvalidParams, "a solution item needs a solution folder");
                var file = Relative(directory, Required(operation.File, "file"));
                if (folder.Files?.Any(f => Same(f, file)) != true)
                    folder.AddFile(file);
                break;
            }
            case "removeFile":
            {
                var folder = Folder(model, operation.Folder, create: false)!;
                var file = Relative(directory, Required(operation.File, "file"));
                var existing = folder.Files?.FirstOrDefault(f => Same(f, file))
                    ?? throw new RpcException(RpcErrorCodes.InvalidParams, $"not in the folder: {file}");
                folder.RemoveFile(existing);
                break;
            }
            case "setDependencies":
            {
                // Visual Studio's "Project Dependencies": the projects built before this one.
                var project = Project(model, directory, operation.Project);
                var wanted = (operation.Dependencies ?? [])
                    .Select(d => Project(model, directory, d))
                    .Distinct()
                    .ToList();
                if (wanted.Contains(project))
                    throw new RpcException(RpcErrorCodes.InvalidParams, "a project cannot depend on itself");
                foreach (var existing in (project.Dependencies ?? []).ToList())
                {
                    if (!wanted.Contains(existing))
                        project.RemoveDependency(existing);
                }
                foreach (var dependency in wanted)
                {
                    if (project.Dependencies?.Contains(dependency) != true)
                        project.AddDependency(dependency);
                }
                break;
            }
            default:
                throw new RpcException(RpcErrorCodes.InvalidParams, $"unknown operation: {operation.Op}");
        }
    }

    private static string Required(string? value, string name) =>
        string.IsNullOrWhiteSpace(value) ? throw new RpcException(RpcErrorCodes.InvalidParams, $"missing {name}") : value;

    /// <summary><c>src/Shared</c>, <c>/src/Shared</c> → <c>/src/Shared/</c>.</summary>
    internal static string FolderPath(string path)
    {
        var trimmed = path.Replace('\\', '/').Trim('/');
        return trimmed.Length == 0 ? "/" : $"/{trimmed}/";
    }

    /// <summary>A folder of the solution (created on demand), or null for the root.</summary>
    private static SolutionFolderModel? Folder(SolutionModel model, string? path, bool create)
    {
        if (string.IsNullOrWhiteSpace(path) || FolderPath(path) == "/")
            return null;
        var full = FolderPath(path);
        return model.FindFolder(full)
            ?? (create ? model.AddFolder(full) : throw new RpcException(RpcErrorCodes.InvalidParams, $"no such solution folder: {full}"));
    }

    private static SolutionProjectModel Project(SolutionModel model, string directory, string? project)
    {
        var path = Relative(directory, Required(project, "project"));
        return FindProject(model, path) ?? throw new RpcException(RpcErrorCodes.InvalidParams, $"not in the solution: {path}");
    }

    private static SolutionProjectModel? FindProject(SolutionModel model, string path) =>
        model.FindProject(path) ?? model.SolutionProjects.FirstOrDefault(p => Same(p.FilePath, path));

    /// <summary>Path relative to the solution directory with <c>/</c> separators: the serializer
    /// writes it in the form of its format (<c>\</c> in a <c>.sln</c>, as Visual Studio).</summary>
    internal static string Relative(string directory, string path)
    {
        var native = path.Replace('\\', Path.DirectorySeparatorChar).Replace('/', Path.DirectorySeparatorChar);
        var full = Path.GetFullPath(Path.IsPathRooted(native) ? native : Path.Combine(directory, native));
        return Path.GetRelativePath(directory, full).Replace('\\', '/');
    }

    private static bool Same(string a, string b) =>
        string.Equals(SolutionLoader.Normalize(a), SolutionLoader.Normalize(b), StringComparison.OrdinalIgnoreCase);
}
