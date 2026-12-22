using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost.Tests;

/// <summary>Solution editing (issue #34) on both formats: ids, types and configurations kept.</summary>
public class SolutionEditTests
{
    private static Task<SolutionResult> EditAsync(TempWorkspace workspace, string solution, params SolutionOperation[] operations) =>
        SolutionEditor.EditAsync(new SolutionEditParams(Path.Combine(workspace.Root, solution), operations), default);

    private static void AddDataProject(TempWorkspace workspace) =>
        workspace.Write("src/Contoso.Data/Contoso.Data.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
            </Project>
            """);

    [Theory]
    [InlineData("Contoso.sln")]
    [InlineData("Contoso.slnx")]
    public async Task Adds_moves_and_removes_projects_and_folders(string solution)
    {
        using var workspace = Fixture.Create();
        AddDataProject(workspace);

        var result = await EditAsync(
            workspace,
            solution,
            new SolutionOperation("addFolder", Folder: "/src/Data/"),
            new SolutionOperation("addProject", Project: "src/Contoso.Data/Contoso.Data.csproj", To: "/src/Data/"));
        var data = Assert.Single(result.Projects, p => p.Name == "Contoso.Data");
        Assert.Equal("src/Contoso.Data/Contoso.Data.csproj", data.Path);
        Assert.Equal("/src/Data/", data.Parent);
        Assert.Contains(result.Folders, f => f.Path == "/src/Data/" && f.Parent == "/src/");

        // Moved to the root, the folder renamed, then the project moved back into it.
        result = await EditAsync(
            workspace,
            solution,
            new SolutionOperation("move", Project: "src/Contoso.App/Contoso.App.csproj", To: null),
            new SolutionOperation("renameFolder", Folder: "/src/Data/", Name: "Storage"),
            new SolutionOperation("move", Project: "src\\Contoso.Data\\Contoso.Data.csproj", To: "/src/Storage/"));
        Assert.Null(Assert.Single(result.Projects, p => p.Name == "Contoso.App").Parent);
        Assert.Equal("/src/Storage/", Assert.Single(result.Projects, p => p.Name == "Contoso.Data").Parent);
        Assert.DoesNotContain(result.Folders, f => f.Path == "/src/Data/");

        // A folder moved to the root, then removed with what it holds (files stay on disk).
        result = await EditAsync(
            workspace,
            solution,
            new SolutionOperation("move", Folder: "/src/Storage/", To: "/"),
            new SolutionOperation("removeProject", Project: "src/Contoso.Core/Contoso.Core.csproj"));
        Assert.Contains(result.Folders, f => f.Path == "/Storage/" && f.Parent is null);
        Assert.DoesNotContain(result.Projects, p => p.Name == "Contoso.Core");
        result = await EditAsync(workspace, solution, new SolutionOperation("removeFolder", Folder: "/Storage/"));
        Assert.DoesNotContain(result.Projects, p => p.Name == "Contoso.Data");
        Assert.True(File.Exists(Path.Combine(workspace.Root, "src", "Contoso.Data", "Contoso.Data.csproj")));
        Assert.True(File.Exists(Path.Combine(workspace.Root, "src", "Contoso.Core", "Contoso.Core.csproj")));
        Assert.Single(result.Projects);
    }

    [Theory]
    [InlineData("Contoso.sln")]
    [InlineData("Contoso.slnx")]
    public async Task Adds_and_removes_solution_items(string solution)
    {
        using var workspace = Fixture.Create();
        workspace.Write("global.json", "{}");
        var result = await EditAsync(
            workspace,
            solution,
            new SolutionOperation("addFile", Folder: "/Solution Items/", File: "global.json"),
            new SolutionOperation("addFile", Folder: "/Solution Items/", File: Path.Combine(workspace.Root, "Directory.Build.props")));
        var items = Assert.Single(result.Folders, f => f.Name == "Solution Items");
        Assert.Contains("global.json", items.Files);
        Assert.Contains("Directory.Build.props", items.Files);

        result = await EditAsync(workspace, solution, new SolutionOperation("removeFile", Folder: "/Solution Items/", File: "global.json"));
        Assert.DoesNotContain("global.json", Assert.Single(result.Folders, f => f.Name == "Solution Items").Files);
        Assert.True(File.Exists(Path.Combine(workspace.Root, "global.json")));
    }

    [Fact]
    public async Task Keeps_the_ids_types_and_configurations_of_a_sln()
    {
        using var workspace = Fixture.Create();
        AddDataProject(workspace);
        await EditAsync(workspace, "Contoso.sln", new SolutionOperation("addProject", Project: "src/Contoso.Data/Contoso.Data.csproj", To: "/src/"));
        var text = File.ReadAllText(Path.Combine(workspace.Root, "Contoso.sln"));
        // Existing project ids and types kept; the new project's path in Visual Studio's form.
        Assert.Contains("{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A01}", text, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A02}", text, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("{8C4BA2C0-5F1A-4B8B-9C0C-5B0E5E7C1D10}", text, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("= \"Contoso.Data\", \"src\\Contoso.Data\\Contoso.Data.csproj\"", text, StringComparison.Ordinal);
        Assert.Contains("Release|Any CPU = Release|Any CPU", text, StringComparison.Ordinal);
        Assert.Contains(".Release|Any CPU.Build.0 = Release|Any CPU", text, StringComparison.Ordinal);

        var solution = await SolutionLoader.LoadAsync(Path.Combine(workspace.Root, "Contoso.sln"), default);
        Assert.Equal(["Debug|Any CPU", "Release|Any CPU"], solution.Configurations);
        Assert.Equal("9a19103f-16f7-4668-be54-9a1e7a4f7556", Assert.Single(solution.Projects, p => p.Name == "Contoso.App").TypeId);
    }

    [Fact]
    public async Task Converts_a_sln_to_slnx()
    {
        using var workspace = Fixture.Create();
        File.Delete(Path.Combine(workspace.Root, "Contoso.slnx"));
        var result = await SolutionEditor.MigrateAsync(new SolutionMigrateParams(Path.Combine(workspace.Root, "Contoso.sln")), default);
        Assert.Equal("slnx", result.Format);
        Assert.Equal(Path.Combine(workspace.Root, "Contoso.slnx"), result.Path);
        Assert.Equal(2, result.Projects.Count);
        Assert.All(result.Projects, p => Assert.Equal("/src/", p.Parent));
        Assert.True(File.Exists(Path.Combine(workspace.Root, "Contoso.sln")));
        // Never over an existing .slnx.
        await Assert.ThrowsAsync<RpcException>(() =>
            SolutionEditor.MigrateAsync(new SolutionMigrateParams(Path.Combine(workspace.Root, "Contoso.sln")), default));
    }

    [Fact]
    public async Task Refuses_invalid_operations_without_writing()
    {
        using var workspace = Fixture.Create();
        var path = Path.Combine(workspace.Root, "Contoso.slnx");
        var before = File.ReadAllText(path);
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("addProject", Project: "src/Contoso.App/Contoso.App.csproj")));
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("addFolder", Folder: "/src/")));
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("removeProject", Project: "none/None.csproj")));
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("renameFolder", Folder: "/src/", Name: "Solution Items")));
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("frobnicate")));
        // Neither format has a place for a file at the root.
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(workspace, "Contoso.slnx", new SolutionOperation("addFile", Folder: "/", File: "Directory.Build.props")));
        await Assert.ThrowsAsync<RpcException>(() =>
            EditAsync(workspace, "Contoso.slnx", new SolutionOperation("addFolder", Folder: "/src/Inner/"), new SolutionOperation("move", Folder: "/src/", To: "/src/Inner/")));
        Assert.Equal(before, File.ReadAllText(path));
    }

    [Theory]
    [InlineData("src/Shared", "/src/Shared/")]
    [InlineData("/src/Shared/", "/src/Shared/")]
    [InlineData("\\a\\b", "/a/b/")]
    [InlineData("/", "/")]
    public void Normalises_folder_paths(string path, string expected) =>
        Assert.Equal(expected, SolutionEditor.FolderPath(path));

    [Theory]
    [InlineData("Contoso.sln")]
    [InlineData("Contoso.slnx")]
    public async Task Sets_the_project_dependencies_of_the_build_order(string solution)
    {
        using var workspace = Fixture.Create();
        const string app = "src/Contoso.App/Contoso.App.csproj";
        const string core = "src/Contoso.Core/Contoso.Core.csproj";
        var result = await EditAsync(
            workspace,
            solution,
            new SolutionOperation("setDependencies", Project: app, Dependencies: [core]));
        Assert.Equal([core], Assert.Single(result.Projects, p => p.Path == app).Dependencies);
        // Written in the file: loaded again as it is.
        var loaded = await SolutionLoader.LoadAsync(Path.Combine(workspace.Root, solution), default);
        Assert.Equal([core], Assert.Single(loaded.Projects, p => p.Path == app).Dependencies);
        var text = await File.ReadAllTextAsync(Path.Combine(workspace.Root, solution));
        Assert.Contains(solution.EndsWith(".slnx", StringComparison.Ordinal) ? "BuildDependency" : "ProjectDependencies", text, StringComparison.Ordinal);

        result = await EditAsync(workspace, solution, new SolutionOperation("setDependencies", Project: app, Dependencies: []));
        Assert.Empty(Assert.Single(result.Projects, p => p.Path == app).Dependencies!);
        await Assert.ThrowsAsync<RpcException>(() => EditAsync(
            workspace,
            solution,
            new SolutionOperation("setDependencies", Project: app, Dependencies: [app])));
    }
}
