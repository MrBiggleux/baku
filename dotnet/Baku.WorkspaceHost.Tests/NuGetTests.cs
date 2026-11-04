using System.IO.Compression;
using System.Text.Json;

namespace Baku.WorkspaceHost.Tests;

/// <summary>A local fake feed (a folder of hand-made <c>.nupkg</c>) and a <c>nuget.config</c>
/// that clears every other source: the tests never touch the network.</summary>
internal static class FakeFeed
{
    /// <summary>A real managed assembly to put in <c>lib/</c> (its name is read for the reference).</summary>
    public static string Assembly => typeof(FactAttribute).Assembly.Location;

    /// <summary>Another one, for the dependency (a reference per assembly name).</summary>
    public static string OtherAssembly => typeof(Xunit.Abstractions.ITestOutputHelper).Assembly.Location;

    public static void Write(TempWorkspace workspace)
    {
        workspace.Write("nuget.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <configuration>
              <packageSources>
                <clear />
                <add key="fake" value="feed" />
              </packageSources>
            </configuration>
            """);
        Package(workspace, "Contoso.Base", "1.0.0", "", lib: true, assembly: OtherAssembly);
        Package(workspace, "Contoso.Base", "1.2.0", "", lib: true, assembly: OtherAssembly);
        Package(workspace, "Contoso.Log", "1.0.0", """
            <group targetFramework=".NETFramework4.5"><dependency id="Contoso.Base" version="1.0.0" /></group>
            <group targetFramework="netstandard2.0"><dependency id="Contoso.Base" version="1.0.0" /></group>
            """, lib: true, build: true);
        Package(workspace, "Contoso.Log", "1.1.0", """
            <group targetFramework=".NETFramework4.5"><dependency id="Contoso.Base" version="1.2.0" /></group>
            <group targetFramework="netstandard2.0"><dependency id="Contoso.Base" version="1.2.0" /></group>
            """, lib: true, build: true);
        Package(workspace, "Contoso.Log", "2.0.0-beta.1", "", lib: true);
        Package(workspace, "Contoso.Modern", "1.0.0", """<group targetFramework="net8.0" />""", lib: false);
    }

    private static void Package(TempWorkspace workspace, string id, string version, string dependencies, bool lib, bool build = false, string? assembly = null)
    {
        var path = Path.Combine(workspace.Root, "feed", $"{id}.{version}.nupkg");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var zip = ZipFile.Open(path, ZipArchiveMode.Create);
        var nuspec = zip.CreateEntry($"{id}.nuspec");
        using (var writer = new StreamWriter(nuspec.Open()))
        {
            writer.Write($"""
                <?xml version="1.0" encoding="utf-8"?>
                <package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd">
                  <metadata>
                    <id>{id}</id>
                    <version>{version}</version>
                    <authors>Contoso</authors>
                    <description>{id} for the tests.</description>
                    <license type="expression">MIT</license>
                    <dependencies>{dependencies}</dependencies>
                  </metadata>
                </package>
                """);
        }
        if (lib)
        {
            assembly ??= Assembly;
            zip.CreateEntryFromFile(assembly, $"lib/net45/{Path.GetFileName(assembly)}");
        }
        if (build)
        {
            using var targets = new StreamWriter(zip.CreateEntry($"build/net45/{id}.targets").Open());
            targets.Write("<Project />");
        }
    }
}

/// <summary>NuGet package manager (issue #35) through the host's plugin, as Baku calls it.</summary>
public class NuGetTests
{
    private static async Task<JsonElement> CallAsync(string method, object parameters)
    {
        var json = JsonSerializer.SerializeToElement(parameters, Protocol.JsonRpcServer.Json);
        var result = await NuGetPlugin.InvokeAsync(method, json, default);
        return Assert.IsType<JsonElement>(result);
    }

    private static string Read(TempWorkspace workspace, string relative) =>
        File.ReadAllText(Path.Combine(workspace.Root, relative));

    [Fact]
    public async Task Reads_the_sources_of_nuget_config()
    {
        using var workspace = new TempWorkspace();
        FakeFeed.Write(workspace);
        var result = await CallAsync("nuget/sources", new { root = workspace.Root });
        var source = Assert.Single(result.GetProperty("sources").EnumerateArray());
        Assert.Equal("fake", source.GetProperty("name").GetString());
        Assert.True(source.GetProperty("local").GetBoolean());
        Assert.False(source.GetProperty("hasCredentials").GetBoolean());
        Assert.Contains(result.GetProperty("configFiles").EnumerateArray(), f => f.GetString() == Path.Combine(workspace.Root, "nuget.config"));
        Assert.Equal(Path.Combine(workspace.Root, "packages"), result.GetProperty("repositoryPath").GetString());
    }

    [Fact]
    public async Task Searches_and_reads_versions_details_and_compatibility()
    {
        using var workspace = new TempWorkspace();
        FakeFeed.Write(workspace);
        var search = await CallAsync("nuget/search", new { root = workspace.Root, query = "contoso", prerelease = false });
        var ids = search.GetProperty("packages").EnumerateArray().Select(p => p.GetProperty("id").GetString()).ToList();
        Assert.Contains("Contoso.Log", ids);
        Assert.Contains("Contoso.Base", ids);
        var log = search.GetProperty("packages").EnumerateArray().First(p => p.GetProperty("id").GetString() == "Contoso.Log");
        Assert.Equal("1.1.0", log.GetProperty("version").GetString());

        var metadata = await CallAsync("nuget/metadata", new
        {
            root = workspace.Root,
            packages = new[] { new { id = "Contoso.Log", versions = new[] { "1.0.0" } }, new { id = "Missing.Package", versions = Array.Empty<string>() } },
        });
        var packages = metadata.GetProperty("packages").EnumerateArray().ToList();
        Assert.Equal(["2.0.0-beta.1", "1.1.0", "1.0.0"], packages[0].GetProperty("versions").EnumerateArray().Select(v => v.GetString()));
        Assert.Equal("1.1.0", packages[0].GetProperty("latestStable").GetString());
        Assert.Equal("2.0.0-beta.1", packages[0].GetProperty("latest").GetString());
        Assert.Equal("1.0.0", Assert.Single(packages[0].GetProperty("states").EnumerateArray()).GetProperty("version").GetString());
        Assert.Equal("not-found", packages[1].GetProperty("error").GetString());

        var details = await CallAsync("nuget/details", new { root = workspace.Root, id = "Contoso.Log", version = "1.1.0", targetFrameworks = new[] { "net472", "net8.0" } });
        Assert.Equal("MIT", details.GetProperty("license").GetString());
        Assert.Equal("Contoso", details.GetProperty("authors").GetString());
        Assert.Equal(2, details.GetProperty("dependencyGroups").GetArrayLength());
        var compatibility = details.GetProperty("compatibility").EnumerateArray().ToList();
        Assert.True(compatibility[0].GetProperty("compatible").GetBoolean());
        Assert.Equal("net45", compatibility[0].GetProperty("nearest").GetString());
        Assert.Equal("netstandard2.0", compatibility[1].GetProperty("nearest").GetString());

        var modern = await CallAsync("nuget/details", new { root = workspace.Root, id = "Contoso.Modern", version = "1.0.0", targetFrameworks = new[] { "net472" } });
        Assert.False(modern.GetProperty("compatibility")[0].GetProperty("compatible").GetBoolean());

        // Latest versions per project framework (the manager's "available version").
        var perFramework = await CallAsync("nuget/metadata", new
        {
            root = workspace.Root,
            packages = new[] { new { id = "Contoso.Log" }, new { id = "Contoso.Modern" } },
            targetFrameworks = new[] { "net472", "net8.0" },
        });
        var logFrameworks = perFramework.GetProperty("packages")[0].GetProperty("frameworks").EnumerateArray().ToList();
        Assert.Equal("net472", logFrameworks[0].GetProperty("targetFramework").GetString());
        Assert.Equal("1.1.0", logFrameworks[0].GetProperty("latestStable").GetString());
        Assert.Equal("2.0.0-beta.1", logFrameworks[0].GetProperty("latest").GetString());
        var modernFrameworks = perFramework.GetProperty("packages")[1].GetProperty("frameworks").EnumerateArray().ToList();
        Assert.False(modernFrameworks[0].TryGetProperty("latestStable", out _));
        Assert.Equal("1.0.0", modernFrameworks[1].GetProperty("latestStable").GetString());
    }

    [Fact]
    public async Task Reads_the_packages_of_central_package_management()
    {
        using var workspace = Fixture.Create();
        var result = await CallAsync("nuget/projects", new { projects = new[] { "src/Contoso.Core/Contoso.Core.csproj", "src/Contoso.App/Contoso.App.csproj" }, solutionPath = Path.Combine(workspace.Root, "Contoso.slnx") });
        var core = result.GetProperty("projects")[0];
        Assert.Equal("central", core.GetProperty("style").GetString());
        Assert.Equal(Path.Combine(workspace.Root, "Directory.Packages.props"), core.GetProperty("centralFile").GetString());
        var packages = core.GetProperty("packages").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!);
        Assert.Equal("4.1.0", packages["Serilog"].GetProperty("version").GetString());
        Assert.True(packages["Serilog"].GetProperty("central").GetBoolean());
        Assert.Equal("2.0.151", packages["Dapper"].GetProperty("version").GetString());
        Assert.True(packages["Dapper"].GetProperty("override").GetBoolean());
        // Conditioned on one framework of the multi-targeted project.
        Assert.Equal(["netstandard2.0"], packages["System.Text.Json"].GetProperty("frameworks").EnumerateArray().Select(f => f.GetString()));
        Assert.Equal(["net8.0", "netstandard2.0"], core.GetProperty("targetFrameworks").EnumerateArray().Select(f => f.GetString()));
    }

    [Fact]
    public async Task Edits_central_versions_overrides_and_references()
    {
        using var workspace = Fixture.Create();
        var solution = Path.Combine(workspace.Root, "Contoso.slnx");
        var result = await CallAsync("nuget/edit", new
        {
            solutionPath = solution,
            operations = new object[]
            {
                new { project = "src/Contoso.Core/Contoso.Core.csproj", action = "update", id = "Serilog", version = "4.2.0" },
                new { project = "src/Contoso.Core/Contoso.Core.csproj", action = "update", id = "Dapper", version = "2.1.35" },
                new { project = "src/Contoso.App/Contoso.App.csproj", action = "install", id = "Humanizer", version = "2.14.1" },
            },
        });
        var props = Read(workspace, "Directory.Packages.props");
        Assert.Contains("""<PackageVersion Include="Serilog" Version="4.2.0" />""", props, StringComparison.Ordinal);
        Assert.Contains("""<PackageVersion Include="Humanizer" Version="2.14.1" />""", props, StringComparison.Ordinal);
        var core = Read(workspace, "src/Contoso.Core/Contoso.Core.csproj");
        Assert.Contains("""<PackageReference Include="Dapper" VersionOverride="2.1.35" />""", core, StringComparison.Ordinal);
        var app = Read(workspace, "src/Contoso.App/Contoso.App.csproj");
        Assert.Contains("""<PackageReference Include="Humanizer" />""", app, StringComparison.Ordinal);
        Assert.Equal(3, result.GetProperty("written").GetArrayLength());
        Assert.Equal(2, result.GetProperty("restore").GetArrayLength());
        Assert.Contains(result.GetProperty("notes").EnumerateArray(), n => n.GetProperty("code").GetString() == "central-shared");

        await CallAsync("nuget/edit", new
        {
            solutionPath = solution,
            operations = new[] { new { project = "src/Contoso.App/Contoso.App.csproj", action = "uninstall", id = "Humanizer" } },
        });
        Assert.DoesNotContain("Humanizer", Read(workspace, "src/Contoso.App/Contoso.App.csproj"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Edits_package_references_keeping_the_file()
    {
        using var workspace = new TempWorkspace();
        var project = workspace.Write("App/App.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <ItemGroup>
                <!-- Logging -->
                <PackageReference Include="Serilog" Version="3.1.1" />
                <PackageReference Include="Dapper">
                  <Version>2.0.151</Version>
                </PackageReference>
              </ItemGroup>
            </Project>
            """);
        var result = await CallAsync("nuget/edit", new
        {
            operations = new object[]
            {
                new { project, action = "update", id = "Serilog", version = "4.1.0" },
                new { project, action = "update", id = "Dapper", version = "2.1.35" },
                new { project, action = "install", id = "Polly", version = "8.4.2" },
                new { project, action = "uninstall", id = "Nothing.Here" },
            },
        });
        var text = File.ReadAllText(project);
        Assert.Contains("<!-- Logging -->", text, StringComparison.Ordinal);
        Assert.Contains("""<PackageReference Include="Serilog" Version="4.1.0" />""", text, StringComparison.Ordinal);
        Assert.Contains("<Version>2.1.35</Version>", text, StringComparison.Ordinal);
        Assert.Contains("""<PackageReference Include="Polly" Version="8.4.2" />""", text, StringComparison.Ordinal);
        Assert.Contains(result.GetProperty("notes").EnumerateArray(), n => n.GetProperty("code").GetString() == "not-installed");

        await CallAsync("nuget/edit", new { operations = new[] { new { project, action = "uninstall", id = "Dapper" } } });
        Assert.DoesNotContain("Dapper", File.ReadAllText(project), StringComparison.Ordinal);

        // Invalid input never writes anything.
        await Assert.ThrowsAsync<Protocol.RpcException>(() => CallAsync("nuget/edit", new { operations = new[] { new { project, action = "install", id = "Bad Id", version = "1.0.0" } } }));
    }

    private const string LegacyProject = """
        <?xml version="1.0" encoding="utf-8"?>
        <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
          <PropertyGroup>
            <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
            <OutputType>Library</OutputType>
            <AssemblyName>Legacy</AssemblyName>
            <TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion>
          </PropertyGroup>
          <ItemGroup>
            <Reference Include="System" />
          </ItemGroup>
          <ItemGroup>
            <Compile Include="Class1.cs" />
            <None Include="packages.config" />
          </ItemGroup>
          <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
        </Project>
        """;

    [Fact]
    public async Task Installs_updates_and_removes_packages_config_packages()
    {
        using var workspace = new TempWorkspace();
        FakeFeed.Write(workspace);
        var solution = workspace.Write("Legacy.sln", "");
        var project = workspace.Write("Legacy/Legacy.csproj", LegacyProject);
        workspace.Write("Legacy/packages.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <packages>
            </packages>
            """);
        var read = await CallAsync("nuget/projects", new { projects = new[] { project } });
        Assert.Equal("packagesConfig", read.GetProperty("projects")[0].GetProperty("style").GetString());
        Assert.Equal("net472", read.GetProperty("projects")[0].GetProperty("targetFrameworks")[0].GetString());

        var result = await CallAsync("nuget/edit", new
        {
            solutionPath = solution,
            operations = new[] { new { project, action = "install", id = "Contoso.Log", version = "1.0.0" } },
        });
        Assert.Equal(0, result.GetProperty("restore").GetArrayLength());
        Assert.True(File.Exists(Path.Combine(workspace.Root, "packages", "Contoso.Log.1.0.0", "Contoso.Log.1.0.0.nupkg")));
        Assert.True(File.Exists(Path.Combine(workspace.Root, "packages", "Contoso.Base.1.0.0", "Contoso.Base.1.0.0.nupkg")));
        var config = Read(workspace, "Legacy/packages.config");
        Assert.Contains("""<package id="Contoso.Base" version="1.0.0" targetFramework="net472" />""", config, StringComparison.Ordinal);
        Assert.Contains("""<package id="Contoso.Log" version="1.0.0" targetFramework="net472" />""", config, StringComparison.Ordinal);
        Assert.True(config.IndexOf("Contoso.Base", StringComparison.Ordinal) < config.IndexOf("Contoso.Log", StringComparison.Ordinal));
        var csproj = File.ReadAllText(project);
        var dll = Path.GetFileName(FakeFeed.Assembly);
        Assert.Contains($@"<HintPath>..\packages\Contoso.Log.1.0.0\lib\net45\{dll}</HintPath>", csproj, StringComparison.Ordinal);
        Assert.Contains("""<Import Project="..\packages\Contoso.Log.1.0.0\build\net45\Contoso.Log.targets" Condition="Exists('..\packages\Contoso.Log.1.0.0\build\net45\Contoso.Log.targets')" />""", csproj, StringComparison.Ordinal);
        Assert.Contains("EnsureNuGetPackageBuildImports", csproj, StringComparison.Ordinal);
        Assert.Contains(@"<HintPath>..\packages\Contoso.Base.1.0.0\lib\net45\", csproj, StringComparison.Ordinal);
        Assert.Contains(result.GetProperty("notes").EnumerateArray(), n => n.GetProperty("code").GetString() == "dependency-added");

        // Update: the previous version's references and imports go, the dependency follows.
        await CallAsync("nuget/edit", new
        {
            solutionPath = solution,
            operations = new[] { new { project, action = "update", id = "Contoso.Log", version = "1.1.0" } },
        });
        csproj = File.ReadAllText(project);
        Assert.DoesNotContain("Contoso.Log.1.0.0", csproj, StringComparison.Ordinal);
        Assert.Contains("Contoso.Log.1.1.0", csproj, StringComparison.Ordinal);
        config = Read(workspace, "Legacy/packages.config");
        Assert.Contains("""<package id="Contoso.Base" version="1.2.0" targetFramework="net472" />""", config, StringComparison.Ordinal);

        // Restore: the packages folder deleted, then brought back by the command line.
        Directory.Delete(Path.Combine(workspace.Root, "packages"), recursive: true);
        using var output = new StringWriter();
        var code = await NuGetPlugin.RestorePackagesConfigAsync(["--solution", solution, project], output);
        Assert.Equal(0, code);
        Assert.Contains("Restored Contoso.Log 1.1.0", output.ToString(), StringComparison.Ordinal);
        Assert.True(Directory.Exists(Path.Combine(workspace.Root, "packages", "Contoso.Base.1.2.0")));

        // Uninstall: the package and what it added (its dependency stays).
        await CallAsync("nuget/edit", new
        {
            solutionPath = solution,
            operations = new[] { new { project, action = "uninstall", id = "Contoso.Log" } },
        });
        csproj = File.ReadAllText(project);
        Assert.DoesNotContain("Contoso.Log", csproj, StringComparison.Ordinal);
        Assert.DoesNotContain("EnsureNuGetPackageBuildImports", csproj, StringComparison.Ordinal);
        config = Read(workspace, "Legacy/packages.config");
        Assert.DoesNotContain("Contoso.Log", config, StringComparison.Ordinal);
        Assert.Contains("Contoso.Base", config, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Refuses_a_package_without_assembly_for_the_framework()
    {
        using var workspace = new TempWorkspace();
        FakeFeed.Write(workspace);
        var project = workspace.Write("Legacy/Legacy.csproj", LegacyProject.Replace("v4.7.2", "v4.0", StringComparison.Ordinal));
        workspace.Write("Legacy/packages.config", "<packages />");
        var error = await Assert.ThrowsAsync<Protocol.RpcException>(() => CallAsync("nuget/edit", new
        {
            operations = new[] { new { project, action = "install", id = "Contoso.Base", version = "1.0.0" } },
        }));
        Assert.Contains("no assembly for net40", error.Message, StringComparison.Ordinal);
        Assert.Equal("<packages />", File.ReadAllText(Path.Combine(workspace.Root, "Legacy", "packages.config")));
    }
}
