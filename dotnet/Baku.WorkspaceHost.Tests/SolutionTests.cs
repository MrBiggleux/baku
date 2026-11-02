namespace Baku.WorkspaceHost.Tests;

public class SolutionTests
{
    [Fact]
    public async Task Loads_a_slnx_with_folders_items_projects_and_configurations()
    {
        using var workspace = Fixture.Create();
        var solution = await SolutionLoader.LoadAsync(Path.Combine(workspace.Root, "Contoso.slnx"), default);
        Assert.Equal("slnx", solution.Format);
        var items = Assert.Single(solution.Folders, f => f.Name == "Solution Items");
        Assert.Equal(["Directory.Build.props", "Directory.Packages.props"], items.Files);
        var app = Assert.Single(solution.Projects, p => p.Name == "Contoso.App");
        Assert.Equal("src/Contoso.App/Contoso.App.csproj", app.Path);
        Assert.Equal("/src/", app.Parent);
        Assert.Contains("Debug", solution.BuildTypes);
        Assert.Contains("x64", solution.Platforms);
        Assert.Contains("Release|Any CPU", solution.Configurations);
    }

    [Fact]
    public async Task Loads_a_sln_with_nested_projects_and_type_ids()
    {
        using var workspace = Fixture.Create();
        var solution = await SolutionLoader.LoadAsync(Path.Combine(workspace.Root, "Contoso.sln"), default);
        Assert.Equal("sln", solution.Format);
        Assert.Equal(2, solution.Projects.Count);
        var core = Assert.Single(solution.Projects, p => p.Name == "Contoso.Core");
        // Backslashes of the .sln are normalised.
        Assert.Equal("src/Contoso.Core/Contoso.Core.csproj", core.Path);
        Assert.Equal("/src/", core.Parent);
        Assert.Equal("fae04ec0-301f-11d3-bf4b-00c04f79efbc", core.TypeId);
        Assert.Equal(["Debug|Any CPU", "Release|Any CPU"], solution.Configurations);
    }

    [Fact]
    public async Task Rejects_missing_and_unknown_files()
    {
        using var workspace = Fixture.Create();
        await Assert.ThrowsAsync<Protocol.RpcException>(() =>
            SolutionLoader.LoadAsync(Path.Combine(workspace.Root, "none.sln"), default));
        var text = workspace.Write("notes.txt", "");
        await Assert.ThrowsAsync<Protocol.RpcException>(() => SolutionLoader.LoadAsync(text, default));
    }
}
