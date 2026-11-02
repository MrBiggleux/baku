namespace Baku.WorkspaceHost.Tests;

/// <summary>Properties window (issue #33): values with their origin, and writes that keep the file.</summary>
public class PropertiesTests
{
    private static Task<ProjectPropertiesResult> ReadAsync(TempWorkspace workspace, string project) =>
        ProjectProperties.ReadAsync(new PropertiesParams(Path.Combine(workspace.Root, project)), workspace.Root, default);

    private static Task<SetPropertiesResult> WriteAsync(TempWorkspace workspace, string project, params PropertyChange[] changes) =>
        ProjectProperties.WriteAsync(new SetPropertiesParams(Path.Combine(workspace.Root, project), changes), workspace.Root, default);

    private static PropertyInfo Property(ProjectPropertiesResult result, string name) =>
        Assert.Single(result.Properties, p => p.Name == name);

    private static string Read(TempWorkspace workspace, string relative) =>
        File.ReadAllText(Path.Combine(workspace.Root, relative));

    [Fact]
    public async Task Reads_values_with_their_origin()
    {
        using var workspace = Fixture.Create();
        var app = await ReadAsync(workspace, "src/Contoso.App/Contoso.App.csproj");
        Assert.True(app.SdkStyle);
        Assert.Equal("Microsoft.NET.Sdk", app.Sdk);
        Assert.Equal(["Debug", "Release"], app.Configurations);

        var assembly = Property(app, "AssemblyName");
        Assert.Equal("contoso", assembly.Value);
        Assert.Equal("contoso", assembly.Raw);
        Assert.Equal("project", assembly.Origin.Kind);
        Assert.Equal(Path.Combine(workspace.Root, "src", "Contoso.App", "Contoso.App.csproj"), assembly.Origin.File);
        Assert.Equal(5, assembly.Origin.Line);

        // From Directory.Build.props, with its path (the badge of the window links to it).
        var nullable = Property(app, "Nullable");
        Assert.Equal("enable", nullable.Value);
        Assert.Equal("import", nullable.Origin.Kind);
        Assert.Equal(Path.Combine(workspace.Root, "Directory.Build.props"), nullable.Origin.File);

        // Defaults of the SDK, and properties defined nowhere.
        Assert.Equal("sdk", Property(app, "Version").Origin.Kind);
        Assert.Null(Property(app, "Version").Raw);
        Assert.Equal("none", Property(app, "Description").Origin.Kind);
        Assert.Null(Property(app, "Description").Value);

        // Per configuration: Optimize is true in Release only (an SDK default).
        var optimize = Property(app, "Optimize");
        Assert.NotNull(optimize.Configurations);
        Assert.Equal("true", optimize.Configurations!["Release"].Value);
        Assert.NotEqual("true", optimize.Configurations["Debug"].Value);
        Assert.Contains("DEBUG", Property(app, "DefineConstants").Configurations!["Debug"].Value, StringComparison.Ordinal);

        Assert.Equal([new ReferenceInfo("../Contoso.Core/Contoso.Core.csproj", true)], app.ProjectReferences);
        Assert.Contains(app.Imports, i => Path.GetFileName(i) == "Directory.Build.props");

        var core = await ReadAsync(workspace, "src/Contoso.Core/Contoso.Core.csproj");
        Assert.Equal("net8.0;netstandard2.0", Property(core, "TargetFrameworks").Value);
        Assert.Contains(core.Packages, p => p.Name == "Serilog" && p.Version == "4.1.0" && p.Central);
        Assert.False(core.PackagesConfig);
    }

    [Fact]
    public async Task Writes_in_the_project_keeping_comments_and_formatting()
    {
        using var workspace = Fixture.Create();
        const string project = "src/Contoso.Web/Contoso.Web.csproj";
        workspace.Write(project, """
            <Project Sdk="Microsoft.NET.Sdk">

              <!-- Web front: keep this comment. -->
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>   <!-- trailing comment -->
                <OutputType>Exe</OutputType>
              </PropertyGroup>

              <ItemGroup>
                <ProjectReference Include="..\Contoso.Core\Contoso.Core.csproj" />
              </ItemGroup>

            </Project>
            """);
        var result = await WriteAsync(
            workspace,
            project,
            new PropertyChange("OutputType", "Library"),
            new PropertyChange("RootNamespace", "Contoso.Web"),
            new PropertyChange("TargetFramework", null),
            new PropertyChange("TargetFrameworks", "net8.0;net9.0"));
        Assert.Equal([Path.Combine(workspace.Root, "src", "Contoso.Web", "Contoso.Web.csproj")], result.Written);

        var text = Read(workspace, project);
        Assert.Contains("<!-- Web front: keep this comment. -->", text, StringComparison.Ordinal);
        Assert.Contains("    <OutputType>Library</OutputType>", text, StringComparison.Ordinal);
        Assert.DoesNotContain("<TargetFramework>", text, StringComparison.Ordinal);
        // Renamed in place: same line, its comment kept.
        Assert.Contains("    <TargetFrameworks>net8.0;net9.0</TargetFrameworks>   <!-- trailing comment -->", text, StringComparison.Ordinal);
        Assert.Contains("    <RootNamespace>Contoso.Web</RootNamespace>", text, StringComparison.Ordinal);
        // The blank lines between the groups stay.
        Assert.Contains("</PropertyGroup>" + Environment.NewLine + Environment.NewLine + "  <ItemGroup>", text.ReplaceLineEndings(), StringComparison.Ordinal);

        Assert.Equal("Library", Property(result.Properties, "OutputType").Value);
        Assert.Equal("net8.0;net9.0", Property(result.Properties, "TargetFrameworks").Value);
    }

    [Fact]
    public async Task Writes_where_the_property_is_defined_or_in_the_project_when_asked()
    {
        using var workspace = Fixture.Create();
        const string app = "src/Contoso.App/Contoso.App.csproj";
        // Defined in Directory.Build.props: written there, for every project under it.
        await WriteAsync(workspace, app, new PropertyChange("LangVersion", "latest"));
        Assert.Contains("<LangVersion>latest</LangVersion>", Read(workspace, "Directory.Build.props"), StringComparison.Ordinal);
        Assert.DoesNotContain("LangVersion", Read(workspace, app), StringComparison.Ordinal);

        // Overridden in the project: the project file, Directory.Build.props unchanged.
        var result = await WriteAsync(workspace, app, new PropertyChange("Nullable", "disable", File: Path.Combine(workspace.Root, app)));
        Assert.Contains("<Nullable>disable</Nullable>", Read(workspace, app), StringComparison.Ordinal);
        Assert.Contains("<Nullable>enable</Nullable>", Read(workspace, "Directory.Build.props"), StringComparison.Ordinal);
        Assert.Equal("project", Property(result.Properties, "Nullable").Origin.Kind);

        // Never a file outside the project and its imports.
        await Assert.ThrowsAsync<Protocol.RpcException>(() =>
            WriteAsync(workspace, app, new PropertyChange("Nullable", "enable", File: Path.Combine(workspace.Root, "Contoso.slnx"))));
    }

    [Fact]
    public async Task Writes_per_configuration_in_conditioned_groups()
    {
        using var workspace = Fixture.Create();
        const string app = "src/Contoso.App/Contoso.App.csproj";
        var result = await WriteAsync(
            workspace,
            app,
            new PropertyChange("DefineConstants", "$(DefineConstants);TRACE_SQL", Configuration: "Debug"),
            new PropertyChange("TreatWarningsAsErrors", "true", Configuration: "Release"));
        var text = Read(workspace, app);
        Assert.Contains("<PropertyGroup Condition=\"'$(Configuration)' == 'Debug'\">", text, StringComparison.Ordinal);
        Assert.Contains("<PropertyGroup Condition=\"'$(Configuration)' == 'Release'\">", text, StringComparison.Ordinal);
        var defines = Property(result.Properties, "DefineConstants").Configurations!;
        Assert.Contains("TRACE_SQL", defines["Debug"].Value, StringComparison.Ordinal);
        Assert.DoesNotContain("TRACE_SQL", defines["Release"].Value ?? "", StringComparison.Ordinal);
        Assert.Equal("$(DefineConstants);TRACE_SQL", defines["Debug"].Raw);
        Assert.Equal("project", defines["Debug"].Origin.Kind);
        Assert.Contains("Debug", defines["Debug"].Origin.Condition, StringComparison.Ordinal);
        var warnings = Property(result.Properties, "TreatWarningsAsErrors").Configurations!;
        Assert.Equal("true", warnings["Release"].Value);
        Assert.NotEqual("true", warnings["Debug"].Value);

        // Again in the same configuration: the same group, no second one; removed: the group goes.
        await WriteAsync(workspace, app, new PropertyChange("DefineConstants", "$(DefineConstants);TRACE_HTTP", Configuration: "Debug"));
        text = Read(workspace, app);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(text, "== 'Debug'"));
        Assert.Contains("TRACE_HTTP", text, StringComparison.Ordinal);
        await WriteAsync(workspace, app, new PropertyChange("DefineConstants", null, Configuration: "Debug"));
        Assert.DoesNotContain("== 'Debug'", Read(workspace, app), StringComparison.Ordinal);

        // Every configuration: the unconditioned value, and the conditioned ones follow.
        await WriteAsync(workspace, app, new PropertyChange("TreatWarningsAsErrors", "false"));
        var all = await ReadAsync(workspace, app);
        Assert.All(Property(all, "TreatWarningsAsErrors").Configurations!.Values, v => Assert.Equal("false", v.Value));
    }

    [Fact]
    public async Task Adds_and_removes_project_references()
    {
        using var workspace = Fixture.Create();
        const string app = "src/Contoso.App/Contoso.App.csproj";
        workspace.Write("src/Contoso.Data/Contoso.Data.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
            </Project>
            """);
        var added = await ProjectProperties.WriteAsync(
            new SetPropertiesParams(Path.Combine(workspace.Root, app), AddReferences: ["../Contoso.Data/Contoso.Data.csproj"]),
            workspace.Root,
            default);
        Assert.Contains(@"<ProjectReference Include=""..\Contoso.Data\Contoso.Data.csproj"" />", Read(workspace, app), StringComparison.Ordinal);
        Assert.Equal(2, added.Properties.ProjectReferences.Count);

        var removed = await ProjectProperties.WriteAsync(
            new SetPropertiesParams(Path.Combine(workspace.Root, app), RemoveReferences: ["../Contoso.Core/Contoso.Core.csproj", "../Contoso.Data/Contoso.Data.csproj"]),
            workspace.Root,
            default);
        Assert.Empty(removed.Properties.ProjectReferences);
        var text = Read(workspace, app);
        Assert.DoesNotContain("ProjectReference", text, StringComparison.Ordinal);
        // The emptied item group goes too.
        Assert.DoesNotContain("<ItemGroup", text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Reads_and_writes_a_legacy_project_with_packages_config()
    {
        using var workspace = new TempWorkspace();
        const string project = "Legacy/Legacy.csproj";
        workspace.Write(project, """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <Import Project="$(MSBuildExtensionsPath)\$(MSBuildToolsVersion)\Microsoft.Common.props" Condition="Exists('$(MSBuildExtensionsPath)\$(MSBuildToolsVersion)\Microsoft.Common.props')" />
              <PropertyGroup>
                <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
                <Platform Condition=" '$(Platform)' == '' ">AnyCPU</Platform>
                <OutputType>WinExe</OutputType>
                <RootNamespace>Legacy</RootNamespace>
                <AssemblyName>Legacy</AssemblyName>
                <TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion>
              </PropertyGroup>
              <!-- Debug build -->
              <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' ">
                <DebugSymbols>true</DebugSymbols>
                <Optimize>false</Optimize>
                <DefineConstants>DEBUG;TRACE</DefineConstants>
              </PropertyGroup>
              <PropertyGroup Condition=" '$(Configuration)|$(Platform)' == 'Release|AnyCPU' ">
                <Optimize>true</Optimize>
                <DefineConstants>TRACE</DefineConstants>
              </PropertyGroup>
              <ItemGroup>
                <Compile Include="Program.cs" />
                <None Include="packages.config" />
              </ItemGroup>
              <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
            </Project>
            """);
        workspace.Write("Legacy/Program.cs", "class Program { static void Main() {} }");
        workspace.Write("Legacy/packages.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <packages>
              <package id="Newtonsoft.Json" version="13.0.3" targetFramework="net472" />
              <package id="log4net" version="2.0.15" targetFramework="net472" />
            </packages>
            """);

        var result = await ReadAsync(workspace, project);
        Assert.False(result.SdkStyle);
        Assert.Null(result.Sdk);
        Assert.Equal(["Debug", "Release"], result.Configurations);
        Assert.Equal("WinExe", Property(result, "OutputType").Value);
        Assert.True(result.PackagesConfig);
        Assert.Equal([new PackageInfo("Newtonsoft.Json", "13.0.3"), new PackageInfo("log4net", "2.0.15")], result.Packages);
        var defines = Property(result, "DefineConstants").Configurations!;
        Assert.Equal("DEBUG;TRACE", defines["Debug"].Raw);
        Assert.Equal("TRACE", defines["Release"].Raw);

        await WriteAsync(
            workspace,
            project,
            new PropertyChange("DefineConstants", "TRACE;LEGACY", Configuration: "Release"),
            new PropertyChange("AssemblyName", "Legacy.App"));
        var text = Read(workspace, project);
        Assert.StartsWith("<?xml version=\"1.0\" encoding=\"utf-8\"?>", text.TrimStart('﻿'), StringComparison.Ordinal);
        Assert.Contains("<!-- Debug build -->", text, StringComparison.Ordinal);
        Assert.Contains("<DefineConstants>TRACE;LEGACY</DefineConstants>", text, StringComparison.Ordinal);
        Assert.Contains("<DefineConstants>DEBUG;TRACE</DefineConstants>", text, StringComparison.Ordinal);
        Assert.Contains("<AssemblyName>Legacy.App</AssemblyName>", text, StringComparison.Ordinal);
        // No new group: the Release one of the legacy project is reused.
        Assert.Equal(3, System.Text.RegularExpressions.Regex.Matches(text, "<PropertyGroup").Count);
    }

    [Theory]
    [InlineData(" '$(Configuration)|$(Platform)' == 'Debug|AnyCPU' ", "Debug")]
    [InlineData("'$(Configuration)'=='Release'", "Release")]
    [InlineData("'$(Configuration)' == ''", null)]
    [InlineData("'$(TargetFramework)' == 'net8.0'", null)]
    [InlineData(null, null)]
    public void Recognises_configuration_conditions(string? condition, string? expected) =>
        Assert.Equal(expected, ProjectProperties.ConfigurationOf(condition));
}
