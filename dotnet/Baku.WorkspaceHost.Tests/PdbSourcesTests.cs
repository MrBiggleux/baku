using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost.Tests;

/// <summary><c>pdb/sources</c> (issue #78): source files of a type, read from the portable PDB
/// of an assembly (the host's own, built beside it).</summary>
public class PdbSourcesTests
{
    private static readonly string Host = typeof(PdbSources).Assembly.Location;

    [Fact]
    public void Lists_the_source_files_of_a_type()
    {
        var result = PdbSources.Read(new PdbSourcesParams(Host, "Baku.WorkspaceHost.PdbSources"));
        Assert.NotNull(result.Pdb);
        Assert.EndsWith(".pdb", result.Pdb, StringComparison.OrdinalIgnoreCase);
        var document = Assert.Single(result.Documents);
        Assert.EndsWith("PdbSources.cs", document, StringComparison.Ordinal);
    }

    [Fact]
    public void Includes_nested_types_and_types_without_bodies()
    {
        // `JsonRpcServer` and its nested types; `RpcErrorCodes` only has constants (documents
        // listed for the type itself).
        var server = PdbSources.Read(new PdbSourcesParams(Host, "Baku.WorkspaceHost.Protocol.JsonRpcServer"));
        Assert.Contains(server.Documents, d => d.EndsWith("JsonRpcServer.cs", StringComparison.Ordinal));
        var codes = PdbSources.Read(new PdbSourcesParams(Host, typeof(RpcErrorCodes).FullName));
        Assert.NotEmpty(codes.Documents);
        Assert.Empty(PdbSources.Read(new PdbSourcesParams(Host, "Baku.WorkspaceHost.Missing")).Documents);
    }

    [Fact]
    public void Answers_without_a_pdb()
    {
        // The runtime's own assembly: no PDB beside it.
        var result = PdbSources.Read(new PdbSourcesParams(typeof(object).Assembly.Location, "System.Object"));
        Assert.Null(result.Pdb);
        Assert.Null(result.SourceLink);
        Assert.Empty(result.Documents);
        Assert.Throws<RpcException>(() => PdbSources.Read(new PdbSourcesParams("relative.dll", "A")));
    }
}
