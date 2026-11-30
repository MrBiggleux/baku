using System.Globalization;
using Microsoft.VisualStudio.SolutionPersistence.Model;
using Microsoft.VisualStudio.SolutionPersistence.Serializer;

namespace Baku.WorkspaceHost.Tests;

public class EvaluationTests
{
    private static async Task<IReadOnlyList<EvaluatedProject>> EvaluateAsync(TempWorkspace workspace, params EvaluateParams[] projects)
    {
        var request = new EvaluateManyParams(projects, SolutionPath: Path.Combine(workspace.Root, "Contoso.slnx"));
        var result = await ProjectEvaluator.EvaluateManyAsync(request, workspace.Root, default);
        Assert.Equal(projects.Length, result.Projects.Count);
        return result.Projects;
    }

    [Theory]
    [InlineData("Shop.sln")]
    [InlineData("Shop.slnx")]
    public async Task Evaluates_each_project_in_the_configuration_the_solution_maps_it_to(string name)
    {
        // The solution's Debug|Any CPU builds App in its own Resources configuration: its output
        // (what Run and Debug start) is bin/Resources, Lib's bin/Debug.
        using var workspace = new TempWorkspace();
        foreach (var project in new[] { "App", "Lib" })
            workspace.Write($"{project}/{project}.csproj", """
                <Project Sdk="Microsoft.NET.Sdk">
                  <PropertyGroup>
                    <TargetFramework>net8.0</TargetFramework>
                    <Configurations>Debug;Release;Resources</Configurations>
                  </PropertyGroup>
                </Project>
                """);
        var solution = Path.Combine(workspace.Root, name);
        var model = new SolutionModel();
        model.AddBuildType("Debug");
        model.AddBuildType("Release");
        model.AddPlatform("Any CPU");
        var app = model.AddProject("App/App.csproj");
        model.AddProject("Lib/Lib.csproj");
        app.AddProjectConfigurationRule(new ConfigurationRule(BuildDimension.BuildType, "Debug", "*", "Resources"));
        await SolutionSerializers.GetSerializerByMoniker(solution)!.SaveAsync(solution, model, default);

        var request = new EvaluateManyParams(
            [new EvaluateParams("App/App.csproj"), new EvaluateParams("Lib/Lib.csproj"), new EvaluateParams("App/App.csproj", Configuration: "Release")],
            Configuration: "Debug",
            SolutionPath: solution);
        var result = await ProjectEvaluator.EvaluateManyAsync(request, workspace.Root, default);
        string Folder(EvaluatedProject project) =>
            Path.GetFileName(Path.GetDirectoryName(Path.GetDirectoryName(project.TargetPath))!);
        Assert.Equal("Resources", Folder(result.Projects[0]));
        Assert.Equal("Debug", Folder(result.Projects[1]));
        // A configuration given for the project wins.
        Assert.Equal("Release", Folder(result.Projects[2]));
    }

    [Fact]
    public async Task Reports_an_unresolved_sdk_rather_than_its_side_effects()
    {
        using var workspace = new TempWorkspace();
        workspace.Write("Contoso.slnx", "<Solution />");
        workspace.Write("src/A/A.csproj", """
            <Project Sdk="Contoso.Missing.Sdk/1.0.0">
              <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
            </Project>
            """);
        var project = (await EvaluateAsync(workspace, new EvaluateParams("src/A/A.csproj")))[0];
        Assert.NotNull(project.Error);
        Assert.Contains("Contoso.Missing.Sdk", project.Error, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Evaluates_again_when_a_package_parses_an_empty_sdk_version()
    {
        // coverlet.collector and Microsoft.CodeCoverage parse `$(NETCoreSdkVersion)` without a
        // guard: a project where the SDK did not set it failed with `[System.Version]::Parse('')`.
        using var workspace = new TempWorkspace();
        workspace.Write("Contoso.slnx", "<Solution />");
        workspace.Write("tests/A.Tests/coverage.targets", """
            <Project>
              <PropertyGroup>
                <_SdkVersion>$(NETCoreSdkVersion)</_SdkVersion>
                <_Target Condition="'$([System.Version]::Parse($(_SdkVersion)).CompareTo($([System.Version]::Parse(6.0.100))))' &gt;= '0'">New</_Target>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("tests/A.Tests/A.Tests.csproj", """
            <Project>
              <PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup>
              <ItemGroup><PackageReference Include="coverlet.collector" Version="6.0.4" /></ItemGroup>
              <Import Project="coverage.targets" />
            </Project>
            """);
        var project = (await EvaluateAsync(workspace, new EvaluateParams("tests/A.Tests/A.Tests.csproj")))[0];
        Assert.Null(project.Error);
        Assert.Contains(project.PackageReferences!, p => p.Name == "coverlet.collector");
    }

    [Fact]
    public async Task Evaluates_a_multi_targeted_project_with_central_package_management()
    {
        using var workspace = Fixture.Create();
        var core = (await EvaluateAsync(workspace, new EvaluateParams("src/Contoso.Core/Contoso.Core.csproj")))[0];
        Assert.Null(core.Error);
        Assert.Equal("src/Contoso.Core/Contoso.Core.csproj", core.Path);
        Assert.Equal("Microsoft.NET.Sdk", core.Sdk);
        Assert.Equal(["net8.0", "netstandard2.0"], core.TargetFrameworks);
        // Outer evaluation: no single target framework.
        Assert.Null(core.TargetFramework);
        Assert.Equal("Contoso", core.RootNamespace);
        Assert.Equal("Contoso.Core", core.AssemblyName);
        Assert.Equal("Library", core.OutputType);
        // From Directory.Build.props.
        Assert.Equal("12.0", core.LangVersion);
        Assert.Equal("enable", core.Nullable);

        var packages = core.PackageReferences!.Where(p => !p.Implicit).ToDictionary(p => p.Name);
        Assert.Equal(new EvaluatedPackage("Serilog", "4.1.0", Central: true, Implicit: false), packages["Serilog"]);
        Assert.Equal(new EvaluatedPackage("Dapper", "2.0.151", Central: false, Implicit: false), packages["Dapper"]);
        // Conditioned on the inner target framework.
        Assert.False(packages.ContainsKey("System.Text.Json"));

        // Default items exist only in the per-framework evaluations.
        Assert.Null(core.Items);
        Assert.Null(core.TargetPath);
        Assert.Contains(core.Imports!, i => Path.GetFileName(i) == "Directory.Build.props");
        Assert.Contains(core.Imports!, i => Path.GetFileName(i) == "Directory.Packages.props");
        // Nothing from the SDK itself.
        Assert.DoesNotContain(core.Imports!, i => i.EndsWith("Sdk.props", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Evaluates_one_target_framework_and_references()
    {
        using var workspace = Fixture.Create();
        var projects = await EvaluateAsync(
            workspace,
            new EvaluateParams("src/Contoso.Core/Contoso.Core.csproj", TargetFramework: "netstandard2.0"),
            new EvaluateParams("src/Contoso.App/Contoso.App.csproj", Configuration: "Release"));
        var core = projects[0];
        Assert.Equal("netstandard2.0", core.TargetFramework);
        // Every framework of the project, the evaluated one apart.
        Assert.Equal(["net8.0", "netstandard2.0"], core.TargetFrameworks);
        Assert.Equal(1, core.Items!.Compile);
        Assert.Equal(1, core.Items.None);
        var json = Assert.Single(core.PackageReferences!, p => p.Name == "System.Text.Json");
        Assert.Equal("8.0.5", json.Version);
        // The SDK adds NETStandard.Library itself.
        Assert.Contains(core.PackageReferences!, p => p.Name == "NETStandard.Library" && p.Implicit);

        var app = projects[1];
        Assert.Equal("net8.0", app.TargetFramework);
        Assert.Equal("Exe", app.OutputType);
        Assert.Equal("contoso", app.AssemblyName);
        // What the debugger launches (issue #42): the output of the evaluated configuration.
        Assert.EndsWith(Path.Combine("bin", "Release", "net8.0", "contoso.dll"), app.TargetPath);
        Assert.EndsWith(Path.Combine("netstandard2.0", "Contoso.Core.dll"), core.TargetPath);
        Assert.Equal(["../Contoso.Core/Contoso.Core.csproj"], app.ProjectReferences);
    }

    [Fact]
    public async Task Reports_missing_and_invalid_projects_without_failing_the_batch()
    {
        using var workspace = Fixture.Create();
        workspace.Write("bad/Bad.csproj", "<Project><PropertyGroup>");
        var projects = await EvaluateAsync(
            workspace,
            new EvaluateParams("none/None.csproj"),
            new EvaluateParams("bad/Bad.csproj"),
            new EvaluateParams("src/Contoso.App/Contoso.App.csproj"));
        Assert.Contains("not found", projects[0].Error, StringComparison.Ordinal);
        Assert.NotNull(projects[1].Error);
        Assert.Null(projects[2].Error);
    }

    [Fact]
    public async Task Evaluates_many_projects_in_parallel_in_order()
    {
        using var workspace = Fixture.Create();
        var requests = new List<EvaluateParams>();
        for (var i = 0; i < 24; i++)
        {
            var name = string.Create(CultureInfo.InvariantCulture, $"Gen{i:00}");
            workspace.Write($"gen/{name}/{name}.csproj", $"""
                <Project Sdk="Microsoft.NET.Sdk">
                  <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
                  <ItemGroup><PackageReference Include="Serilog" /></ItemGroup>
                </Project>
                """);
            requests.Add(new EvaluateParams($"gen/{name}/{name}.csproj"));
        }
        var projects = await EvaluateAsync(workspace, [.. requests]);
        for (var i = 0; i < projects.Count; i++)
        {
            Assert.Null(projects[i].Error);
            Assert.Equal(requests[i].Path, projects[i].Path);
            Assert.Equal(string.Create(CultureInfo.InvariantCulture, $"Gen{i:00}"), projects[i].AssemblyName);
            Assert.Equal("4.1.0", projects[i].PackageReferences!.Single(p => p.Name == "Serilog").Version);
        }
    }

    [Fact]
    public async Task Stops_when_cancelled()
    {
        using var workspace = Fixture.Create();
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        var request = new EvaluateManyParams([new EvaluateParams("src/Contoso.App/Contoso.App.csproj")], SolutionPath: Path.Combine(workspace.Root, "Contoso.slnx"));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => ProjectEvaluator.EvaluateManyAsync(request, workspace.Root, cancelled.Token));
    }
}
