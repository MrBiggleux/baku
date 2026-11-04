using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using System.Text;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost;

/// <summary>
/// <c>pdb/sources</c> (issue #78, ADR 0015): the source files of a type of an assembly, read from
/// its portable PDB (embedded in the assembly, or beside it), with the SourceLink map of the
/// module. Baku's engine turns them into addresses and downloads the original source
/// (<c>baku_core::sourcelink</c>), only from well-known hosts and only when the user agreed:
/// nothing here touches the network.
/// </summary>
internal static class PdbSources
{
    /// <summary>SourceLink JSON of the module (Portable PDB custom debug information).</summary>
    private static readonly Guid SourceLinkKind = new("CC110556-A091-4D38-9FEC-25AB9A351A6A");

    /// <summary>Documents of a type without method bodies (interfaces, enums…).</summary>
    private static readonly Guid TypeDocumentsKind = new("932E74BC-DBA9-4478-8D46-0F32A7BAB3D3");

    public static PdbSourcesResult Read(PdbSourcesParams request)
    {
        if (string.IsNullOrWhiteSpace(request.Assembly) || !Path.IsPathFullyQualified(request.Assembly))
            throw new RpcException(RpcErrorCodes.InvalidParams, "assembly must be an absolute path");
        using var stream = File.OpenRead(request.Assembly);
        using var pe = new PEReader(stream);
        if (!pe.HasMetadata)
            return new PdbSourcesResult(null, null, []);
        // The PDB embedded in the assembly, else the one its debug directory names, else the
        // one beside it (a missing file is not an error: no PDB).
        if (!pe.TryOpenAssociatedPortablePdb(request.Assembly, OpenIfExists, out var provider, out var pdbPath) || provider is null)
            return new PdbSourcesResult(null, null, []);
        using (provider)
        {
            var pdb = provider.GetMetadataReader();
            var metadata = pe.GetMetadataReader();
            var documents = new List<DocumentHandle>();
            foreach (var type in TypesNamed(metadata, request.Type ?? ""))
                AddDocuments(metadata, pdb, type, documents);
            var names = documents.Distinct().Select(d => pdb.GetString(pdb.GetDocument(d).Name)).ToList();
            return new PdbSourcesResult(pdbPath ?? "embedded", SourceLink(pdb), names);
        }
    }

    private static Stream? OpenIfExists(string path) => File.Exists(path) ? File.OpenRead(path) : null;

    /// <summary>Top-level types of that full metadata name (<c>System.Collections.Generic.List`1</c>);
    /// without the arity, every arity.</summary>
    private static IEnumerable<TypeDefinitionHandle> TypesNamed(MetadataReader metadata, string fullName)
    {
        var dot = fullName.LastIndexOf('.');
        var space = dot < 0 ? "" : fullName[..dot];
        var name = dot < 0 ? fullName : fullName[(dot + 1)..];
        var anyArity = !name.Contains('`');
        foreach (var handle in metadata.TypeDefinitions)
        {
            var type = metadata.GetTypeDefinition(handle);
            if (!type.GetDeclaringType().IsNil || metadata.GetString(type.Namespace) != space)
                continue;
            var typeName = metadata.GetString(type.Name);
            if (typeName == name || (anyArity && typeName.Split('`')[0] == name))
                yield return handle;
        }
    }

    /// <summary>Documents of the methods of a type and of its nested types, then those the PDB
    /// lists for the type itself.</summary>
    private static void AddDocuments(MetadataReader metadata, MetadataReader pdb, TypeDefinitionHandle handle, List<DocumentHandle> documents)
    {
        var type = metadata.GetTypeDefinition(handle);
        foreach (var method in type.GetMethods())
        {
            var info = pdb.GetMethodDebugInformation(method.ToDebugInformationHandle());
            if (!info.Document.IsNil)
                documents.Add(info.Document);
            else if (!info.SequencePointsBlob.IsNil)
                documents.AddRange(info.GetSequencePoints().Select(p => p.Document).Where(d => !d.IsNil));
        }
        foreach (var cdi in pdb.GetCustomDebugInformation(handle))
        {
            var information = pdb.GetCustomDebugInformation(cdi);
            if (pdb.GetGuid(information.Kind) != TypeDocumentsKind)
                continue;
            var reader = pdb.GetBlobReader(information.Value);
            while (reader.RemainingBytes > 0)
                documents.Add(MetadataTokens.DocumentHandle(reader.ReadCompressedInteger()));
        }
        foreach (var nested in type.GetNestedTypes())
            AddDocuments(metadata, pdb, nested, documents);
    }

    private static string? SourceLink(MetadataReader pdb)
    {
        foreach (var cdi in pdb.GetCustomDebugInformation(EntityHandle.ModuleDefinition))
        {
            var information = pdb.GetCustomDebugInformation(cdi);
            if (pdb.GetGuid(information.Kind) == SourceLinkKind)
                return Encoding.UTF8.GetString(pdb.GetBlobBytes(information.Value));
        }
        return null;
    }
}

/// <summary>Parameters of <c>pdb/sources</c>: the assembly file and the full metadata name of a
/// top-level type.</summary>
internal sealed record PdbSourcesParams(string Assembly, string? Type);

/// <summary>Where the PDB was found (<c>embedded</c>, its path, <c>null</c>: none), the SourceLink
/// JSON of the module, and the paths at build time of the type's source files.</summary>
internal sealed record PdbSourcesResult(string? Pdb, string? SourceLink, IReadOnlyList<string> Documents);
