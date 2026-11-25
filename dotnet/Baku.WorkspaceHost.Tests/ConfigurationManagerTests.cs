using System.Diagnostics;
using Microsoft.VisualStudio.SolutionPersistence.Model;
using Microsoft.VisualStudio.SolutionPersistence.Serializer;

namespace Baku.WorkspaceHost.Tests;

/// <summary>
/// The configuration manager on both formats: build types and platforms added (copying another,
/// created in the projects), renamed and removed, a project's mapping changed; the solution then
/// builds in the new configuration with <c>dotnet build</c>.
/// </summary>
public class ConfigurationManagerTests
{
    private static async Task<string> CreateAsync(TempWorkspace workspace, string name)
    {
        workspace.Write("Lib/Lib.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <PropertyGroup Condition="'$(Configuration)' == 'Release'">
                <DefineConstants>$(DefineConstants);SHIPPED</DefineConstants>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("Lib/Greeter.cs", """
            namespace Lib;
            public static class Greeter
            {
            #if SHIPPED
                public const string Hello = "shipped";
            #else
                public const string Hello = "dev";
            #endif
            }
            """);
        workspace.Write("App/App.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <OutputType>Exe</OutputType>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <ItemGroup>
                <ProjectReference Include="../Lib/Lib.csproj" />
              </ItemGroup>
            </Project>
            """);
        workspace.Write("App/Program.cs", "System.Console.WriteLine(Lib.Greeter.Hello);");
        var path = Path.Combine(workspace.Root, name);
        var model = new SolutionModel();
        model.AddBuildType("Debug");
        model.AddBuildType("Release");
        model.AddPlatform("Any CPU");
        model.AddProject("App/App.csproj");
        model.AddProject("Lib/Lib.csproj");
        var serializer = SolutionSerializers.GetSerializerByMoniker(path)!;
        await serializer.SaveAsync(path, model, default);
        return path;
    }

    private static Task<ConfigurationsResult> EditAsync(string solution, params ConfigurationOperation[] operations) =>
        ConfigurationManager.EditAsync(new ConfigurationsEditParams(solution, operations), default);

    private static ConfigurationCell Cell(ConfigurationsResult result, string project, string buildType, string platform) =>
        Assert.Single(Assert.Single(result.Projects, p => p.Name == project).Cells, c => c.BuildType == buildType && c.Platform == platform);

    [Theory]
    [InlineData("Shop.sln")]
    [InlineData("Shop.slnx")]
    public async Task Adds_a_build_type_and_a_platform_that_build(string name)
    {
        using var workspace = new TempWorkspace();
        var solution = await CreateAsync(workspace, name);
        var before = await ConfigurationManager.ReadAsync(new ConfigurationsParams(solution), default);
        Assert.Equal(["Debug", "Release"], before.BuildTypes);
        var lib = Assert.Single(before.Projects, p => p.Name == "Lib");
        Assert.Equal(["Release", "Debug"], lib.BuildTypes.Order().Reverse());
        Assert.Equal(["AnyCPU"], lib.Platforms);

        var result = await EditAsync(
            solution,
            new ConfigurationOperation("addBuildType", Name: "Staging", CopyFrom: "Release", CreateInProjects: true),
            new ConfigurationOperation("addPlatform", Name: "x64", CopyFrom: "Any CPU", CreateInProjects: true),
            new ConfigurationOperation("setProject", Project: "App/App.csproj", BuildType: "Debug", Platform: "Any CPU", Build: false));
        Assert.Equal(["Debug", "Release", "Staging"], result.BuildTypes);
        Assert.Contains("x64", result.Platforms);
        Assert.False(Cell(result, "App", "Debug", "Any CPU").Build);
        Assert.True(Cell(result, "Lib", "Debug", "Any CPU").Build);
        var staging = Cell(result, "Lib", "Staging", "x64");
        Assert.Equal("Staging", staging.ProjectBuildType);
        Assert.Equal("x64", staging.ProjectPlatform);
        Assert.Contains("Staging", Assert.Single(result.Projects, p => p.Name == "Lib").BuildTypes);

        // The projects declare them, and the release settings were copied for Staging.
        var libFile = File.ReadAllText(Path.Combine(workspace.Root, "Lib", "Lib.csproj"));
        Assert.Contains("<Configurations>Debug;Release;Staging</Configurations>", libFile);
        Assert.Contains("<Platforms>AnyCPU;x64</Platforms>", libFile);
        Assert.Contains("'$(Configuration)' == 'Staging'", libFile);
        Assert.Contains("'$(Configuration)' == 'Release'", libFile);

        // Read again from the file: the same.
        var again = await ConfigurationManager.ReadAsync(new ConfigurationsParams(solution), default);
        Assert.False(Cell(again, "App", "Debug", "Any CPU").Build);
        Assert.Equal("x64", Cell(again, "App", "Release", "x64").ProjectPlatform);

        // dotnet builds the new configuration, with the copied settings.
        var (code, output) = Run(workspace.Root, "build", solution, "-c", "Staging", "-p:Platform=x64", "-nologo", "-v", "q");
        Assert.True(code == 0, output);
        var (_, printed) = Run(workspace.Root, "run", "--project", "App/App.csproj", "-c", "Staging", "-p:Platform=x64", "--no-build");
        Assert.Contains("shipped", printed);
    }

    [Theory]
    [InlineData("Shop.sln")]
    [InlineData("Shop.slnx")]
    public async Task Renames_and_removes_build_types_and_platforms(string name)
    {
        using var workspace = new TempWorkspace();
        var solution = await CreateAsync(workspace, name);
        var result = await EditAsync(
            solution,
            new ConfigurationOperation("addBuildType", Name: "Staging", CopyFrom: "Release"),
            new ConfigurationOperation("setProject", Project: "Lib/Lib.csproj", BuildType: "Staging", Platform: "Any CPU", Build: false),
            new ConfigurationOperation("renameBuildType", Name: "Staging", To: "QA"),
            new ConfigurationOperation("addPlatform", Name: "ARM64"));
        Assert.Equal(["Debug", "Release", "QA"], result.BuildTypes);
        // The rename keeps the mapping: Release's configuration (not created), Lib not built.
        Assert.Equal("Release", Cell(result, "App", "QA", "Any CPU").ProjectBuildType);
        Assert.False(Cell(result, "Lib", "QA", "Any CPU").Build);
        // Not created in the projects: the files are unchanged.
        Assert.DoesNotContain("Configurations", File.ReadAllText(Path.Combine(workspace.Root, "Lib", "Lib.csproj")));

        result = await EditAsync(
            solution,
            new ConfigurationOperation("removeBuildType", Name: "QA"),
            new ConfigurationOperation("renamePlatform", Name: "ARM64", To: "arm64x"),
            new ConfigurationOperation("removePlatform", Name: "arm64x"));
        Assert.Equal(["Debug", "Release"], result.BuildTypes);
        Assert.Equal(["Any CPU"], result.Platforms);
        await Assert.ThrowsAsync<Protocol.RpcException>(() => EditAsync(solution, new ConfigurationOperation("removePlatform", Name: "Any CPU")));
    }

    [Fact]
    public async Task Copies_the_platform_groups_of_a_legacy_project()
    {
        using var workspace = new TempWorkspace();
        workspace.Write("Legacy/Legacy.csproj", """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="15.0" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
                <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
                <OutputType>Library</OutputType>
                <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
              </PropertyGroup>
              <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' ">
                <DebugSymbols>true</DebugSymbols>
                <OutputPath>bin\Debug\</OutputPath>
                <PlatformTarget>AnyCPU</PlatformTarget>
              </PropertyGroup>
              <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Release|AnyCPU' ">
                <Optimize>true</Optimize>
                <OutputPath>bin\Release\</OutputPath>
              </PropertyGroup>
            </Project>
            """);
        var path = Path.Combine(workspace.Root, "Legacy.sln");
        var model = new SolutionModel();
        model.AddBuildType("Debug");
        model.AddBuildType("Release");
        model.AddPlatform("Any CPU");
        model.AddProject("Legacy/Legacy.csproj");
        await SolutionSerializers.SlnFileV12.SaveAsync(path, model, default);
        var before = await ConfigurationManager.ReadAsync(new ConfigurationsParams(path), default);
        var legacy = Assert.Single(before.Projects);
        Assert.Equal(["Debug", "Release"], legacy.BuildTypes);
        Assert.Equal(["AnyCPU"], legacy.Platforms);

        var result = await EditAsync(path, new ConfigurationOperation("addPlatform", Name: "x64", CopyFrom: "Any CPU", CreateInProjects: true));
        Assert.Equal(["AnyCPU", "x64"], Assert.Single(result.Projects).Platforms);
        var file = File.ReadAllText(Path.Combine(workspace.Root, "Legacy", "Legacy.csproj"));
        // No <Platforms> in a legacy project: its groups say it, PlatformTarget follows.
        Assert.DoesNotContain("<Platforms>", file);
        Assert.Contains("'$(Configuration)|$(Platform)' == 'Debug|x64'", file);
        Assert.Contains("'$(Configuration)|$(Platform)' == 'Release|x64'", file);
        Assert.Contains("<PlatformTarget>x64</PlatformTarget>", file);
        Assert.Contains("<PlatformTarget>AnyCPU</PlatformTarget>", file);
    }

    private static (int Code, string Output) Run(string directory, params string[] arguments)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = directory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        start.Environment["DOTNET_CLI_TELEMETRY_OPTOUT"] = "1";
        start.Environment["DOTNET_NOLOGO"] = "1";
        // No MSBuild node or build server left behind holding the output pipes.
        start.Environment["MSBUILDDISABLENODEREUSE"] = "1";
        start.Environment["DOTNET_CLI_USE_MSBUILD_SERVER"] = "0";
        start.Environment["UseSharedCompilation"] = "false";
        using var process = Process.Start(start)!;
        var output = process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, output);
    }
}
