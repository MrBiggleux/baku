using Baku.WorkspaceHost.Protocol;
using Microsoft.VisualStudio.SolutionPersistence;
using Microsoft.VisualStudio.SolutionPersistence.Model;
using Microsoft.VisualStudio.SolutionPersistence.Serializer;

namespace Baku.WorkspaceHost;

/// <summary>
/// Solution model of a <c>.sln</c> or <c>.slnx</c> through Microsoft.VisualStudio.SolutionPersistence
/// (the library Visual Studio and the .NET CLI use), complete where the Rust fast stage is
/// deliberately simple: nested folders, project types, build types and platforms.
/// </summary>
internal static class SolutionLoader
{
    public static async Task<SolutionResult> LoadAsync(string path, CancellationToken cancellationToken)
    {
        var full = System.IO.Path.GetFullPath(path);
        if (!File.Exists(full))
            throw new RpcException(RpcErrorCodes.InvalidParams, $"solution not found: {full}");
        var serializer = SolutionSerializers.GetSerializerByMoniker(full)
            ?? throw new RpcException(RpcErrorCodes.InvalidParams, $"not a .sln or .slnx file: {full}");

        SolutionModel model;
        try
        {
            model = await serializer.OpenAsync(full, cancellationToken).ConfigureAwait(false);
        }
        catch (SolutionException e)
        {
            throw new RpcException(RpcErrorCodes.InvalidData, e.Message);
        }

        var folders = model.SolutionFolders
            .Select(f => new SolutionFolder(
                f.Path,
                f.Name,
                f.Parent?.Path,
                (f.Files ?? []).Select(Normalize).ToList()))
            .ToList();
        var projects = model.SolutionProjects
            .Select(p => new SolutionProject(
                Normalize(p.FilePath),
                p.ActualDisplayName,
                p.TypeId == Guid.Empty ? null : p.TypeId.ToString("D"),
                p.Parent?.Path,
                (p.Dependencies ?? []).Select(d => Normalize(d.FilePath)).ToList()))
            .ToList();
        var buildTypes = model.BuildTypes.ToList();
        var platforms = model.Platforms.ToList();
        var configurations = buildTypes.SelectMany(b => platforms.Select(p => $"{b}|{p}")).ToList();
        var format = serializer == SolutionSerializers.SlnXml ? "slnx" : "sln";
        return new SolutionResult(full, format, folders, projects, buildTypes, platforms, configurations);
    }

    /// <summary><c>\</c> → <c>/</c>, no leading <c>./</c>: the same convention as the Rust model.</summary>
    internal static string Normalize(string path)
    {
        var normalized = path.Trim().Replace('\\', '/');
        return normalized.StartsWith("./", StringComparison.Ordinal) ? normalized[2..] : normalized;
    }
}
