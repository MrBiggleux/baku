using System.IO.Compression;
using System.Text.Json;

namespace Baku.WorkspaceHost.Tests;

/// <summary>Retargeting of a solution (issue #36): where the frameworks are defined, the writes
/// (central definition once, multi-targeting in place, classic projects, packages.config), the
/// packages against the new frameworks, and the rollback of a failed operation.</summary>
public class RetargetTests
{
    private const string LegacyProject = """
        <?xml version="1.0" encoding="utf-8"?>
        <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
          <PropertyGroup>
            <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
            <OutputType>Library</OutputType>
            <AssemblyName>Legacy</AssemblyName>
            <!-- Framework of the service. -->
            <TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion>
          </PropertyGroup>
          <ItemGroup>
            <Reference Include="System" />
            <None Include="packages.config" />
          </ItemGroup>
          <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
        </Project>
        """;

    /// <summary>Projects whose framework is in <c>Directory.Build.props</c> (two directly, one
    /// through <c>$(AppTarget)</c>), a multi-targeted library with its own, a classic project
    /// with <c>packages.config</c>, and a <c>global.json</c>.</summary>
    private static TempWorkspace Solution()
    {
        var workspace = new TempWorkspace();
        workspace.Write("nuget.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <configuration>
              <packageSources>
                <clear />
              </packageSources>
            </configuration>
            """);
        workspace.Write("global.json", """
            {
              // Pinned for the build agents.
              "sdk": { "version": "8.0.100", "rollForward": "latestFeature" }
            }
            """);
        workspace.Write("src/Directory.Build.props", """
            <Project>
              <!-- Shared by the applications. -->
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
                <AppTarget>net8.0</AppTarget>
                <LangVersion>12.0</LangVersion>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("src/Shop.Api/Shop.Api.csproj", """<Project Sdk="Microsoft.NET.Sdk.Web" />""");
        workspace.Write("src/Shop.Worker/Shop.Worker.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <OutputType>Exe</OutputType>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("src/Shop.Jobs/Shop.Jobs.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>$(AppTarget)</TargetFramework>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("lib/Shop.Core/Shop.Core.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFrameworks>net8.0;netstandard2.0</TargetFrameworks>   <!-- keep this comment -->
                <Nullable>enable</Nullable>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("Shop.slnx", "<Solution />");
        workspace.Write("legacy/Legacy.csproj", LegacyProject);
        workspace.Write("legacy/packages.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <packages>
              <package id="Contoso.Plain" version="1.0.0" targetFramework="net472" />
              <package id="Contoso.Multi" version="1.0.0" targetFramework="net472" />
            </packages>
            """);
        // Extracted into the solution's packages/ folder, as NuGet does for packages.config.
        Extracted(workspace, "packages/Contoso.Plain.1.0.0", "Contoso.Plain", "1.0.0", "lib/net45/Plain.dll");
        Extracted(workspace, "packages/Contoso.Multi.1.0.0", "Contoso.Multi", "1.0.0", "lib/net45/Multi.dll", "lib/net48/Multi.dll");
        return workspace;
    }

    private static void Extracted(TempWorkspace workspace, string folder, string id, string version, params string[] files)
    {
        workspace.Write($"{folder}/{id}.{version}.nupkg", "");
        workspace.Write($"{folder}/{id}.nuspec", $"""
            <?xml version="1.0" encoding="utf-8"?>
            <package><metadata><id>{id}</id><version>{version}</version><authors>Contoso</authors><description>{id}</description></metadata></package>
            """);
        foreach (var file in files)
            workspace.Write($"{folder}/{file}", "");
    }

    private static readonly string[] Paths =
        ["src/Shop.Api/Shop.Api.csproj", "src/Shop.Worker/Shop.Worker.csproj", "src/Shop.Jobs/Shop.Jobs.csproj", "lib/Shop.Core/Shop.Core.csproj", "legacy/Legacy.csproj"];

    private static string Read(TempWorkspace workspace, string relative) => File.ReadAllText(Path.Combine(workspace.Root, relative));

    private static string SolutionPath(TempWorkspace workspace) => Path.Combine(workspace.Root, "Shop.slnx");

    private static Task<RetargetResult> ApplyAsync(TempWorkspace workspace, params RetargetChange[] changes) =>
        Retarget.ApplyAsync(new RetargetParams(changes, SolutionPath(workspace)), workspace.Root, default);

    [Fact]
    public async Task Reads_where_each_framework_is_defined()
    {
        using var workspace = Solution();
        var result = await Retarget.ReadAsync(new FrameworksParams([.. Paths, "missing/Missing.csproj"]), workspace.Root, default);
        var byPath = result.Projects.ToDictionary(p => p.Path);
        var props = Path.Combine(workspace.Root, "src", "Directory.Build.props");

        var api = byPath["src/Shop.Api/Shop.Api.csproj"];
        Assert.True(api.SdkStyle);
        Assert.Equal("TargetFramework", api.Property);
        Assert.Equal(["net8.0"], api.Frameworks);
        Assert.Equal(new FrameworkDefinition("TargetFramework", props, 4, "net8.0", null), api.Definition);
        Assert.Null(api.Problem);
        Assert.Equal("12.0", api.LangVersion);
        Assert.True(api.LangVersionExplicit);
        // The same element for the worker: one definition shared by both.
        Assert.Equal(api.Definition, byPath["src/Shop.Worker/Shop.Worker.csproj"].Definition);
        // `$(AppTarget)`: the property it points to.
        Assert.Equal(new FrameworkDefinition("AppTarget", props, 5, "net8.0", null), byPath["src/Shop.Jobs/Shop.Jobs.csproj"].Definition);

        var core = byPath["lib/Shop.Core/Shop.Core.csproj"];
        Assert.Equal("TargetFrameworks", core.Property);
        Assert.Equal(["net8.0", "netstandard2.0"], core.Frameworks);
        Assert.Equal(Path.Combine(workspace.Root, "lib", "Shop.Core", "Shop.Core.csproj"), core.Definition!.File);
        Assert.False(core.LangVersionExplicit);
        Assert.Equal("enable", core.Nullable);

        var legacy = byPath["legacy/Legacy.csproj"];
        Assert.False(legacy.SdkStyle);
        Assert.Equal("TargetFrameworkVersion", legacy.Property);
        Assert.Equal(["net472"], legacy.Frameworks);
        Assert.Equal("v4.7.2", legacy.Definition!.Raw);
        Assert.Equal(Path.Combine(workspace.Root, "legacy", "packages.config"), legacy.PackagesConfig);

        Assert.Equal("not-found", byPath["missing/Missing.csproj"].Error);
        Assert.Equal(new GlobalJsonInfo(Path.Combine(workspace.Root, "global.json"), "8.0.100", "latestFeature"), result.GlobalJson);
    }

    [Fact]
    public async Task Writes_a_central_definition_once_and_refuses_two_values_for_it()
    {
        using var workspace = Solution();
        var before = Read(workspace, "src/Directory.Build.props");
        // Two values for one shared element: nothing is written.
        await Assert.ThrowsAsync<Protocol.RpcException>(() => ApplyAsync(workspace,
            new RetargetChange("src/Shop.Api/Shop.Api.csproj", ["net10.0"]),
            new RetargetChange("src/Shop.Worker/Shop.Worker.csproj", ["net9.0"])));
        Assert.Equal(before, Read(workspace, "src/Directory.Build.props"));

        var result = await ApplyAsync(workspace,
            new RetargetChange("src/Shop.Api/Shop.Api.csproj", ["net10.0"]),
            new RetargetChange("src/Shop.Worker/Shop.Worker.csproj", ["net10.0"]),
            new RetargetChange("src/Shop.Jobs/Shop.Jobs.csproj", ["net10.0"]));
        Assert.Equal([Path.Combine(workspace.Root, "src", "Directory.Build.props")], result.Written);
        Assert.Equal(before.Replace("<TargetFramework>net8.0<", "<TargetFramework>net10.0<", StringComparison.Ordinal)
            .Replace("<AppTarget>net8.0<", "<AppTarget>net10.0<", StringComparison.Ordinal), Read(workspace, "src/Directory.Build.props"));
        Assert.Equal("""<Project Sdk="Microsoft.NET.Sdk.Web" />""", Read(workspace, "src/Shop.Api/Shop.Api.csproj"));
        Assert.Contains("$(AppTarget)", Read(workspace, "src/Shop.Jobs/Shop.Jobs.csproj"), StringComparison.Ordinal);
        Assert.Equal(["src/Shop.Api/Shop.Api.csproj", "src/Shop.Worker/Shop.Worker.csproj", "src/Shop.Jobs/Shop.Jobs.csproj"], result.Restore);

        var read = await Retarget.ReadAsync(new FrameworksParams(Paths), workspace.Root, default);
        Assert.All(read.Projects.Take(3), p => Assert.Equal(["net10.0"], p.Frameworks));
    }

    [Fact]
    public async Task Changes_multi_targeting_in_place()
    {
        using var workspace = Solution();
        const string core = "lib/Shop.Core/Shop.Core.csproj";
        await ApplyAsync(workspace, new RetargetChange(core, ["net10.0", "netstandard2.0"]));
        Assert.Contains("<TargetFrameworks>net10.0;netstandard2.0</TargetFrameworks>   <!-- keep this comment -->", Read(workspace, core), StringComparison.Ordinal);

        // One framework left: TargetFrameworks becomes TargetFramework on the same line.
        await ApplyAsync(workspace, new RetargetChange(core, ["net10.0"]));
        var text = Read(workspace, core);
        Assert.Contains("<TargetFramework>net10.0</TargetFramework>   <!-- keep this comment -->", text, StringComparison.Ordinal);
        Assert.DoesNotContain("TargetFrameworks", text, StringComparison.Ordinal);

        // And back to multi-targeting.
        await ApplyAsync(workspace, new RetargetChange(core, ["net10.0", "net48"]));
        Assert.Contains("<TargetFrameworks>net10.0;net48</TargetFrameworks>   <!-- keep this comment -->", Read(workspace, core), StringComparison.Ordinal);
        Assert.DoesNotContain("<TargetFramework>", Read(workspace, core), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Retargets_a_classic_project_and_its_packages_config()
    {
        using var workspace = Solution();
        const string legacy = "legacy/Legacy.csproj";
        var project = Read(workspace, legacy);

        // No conversion to SDK-style: a .NET Framework project stays one.
        await Assert.ThrowsAsync<Protocol.RpcException>(() => ApplyAsync(workspace, new RetargetChange(legacy, ["net8.0"])));
        await Assert.ThrowsAsync<Protocol.RpcException>(() => ApplyAsync(workspace, new RetargetChange(legacy, ["net481", "net48"])));
        Assert.Equal(project, Read(workspace, legacy));

        // Before: what Visual Studio would ask to reinstall (assets for net481 differ from net472).
        var check = await CallAsync("nuget/frameworkCheck", new
        {
            root = workspace.Root,
            solutionPath = SolutionPath(workspace),
            projects = new[] { new { path = Path.Combine(workspace.Root, legacy), frameworks = new[] { "net481" }, previous = new[] { "net472" } } },
        });
        var packages = check.GetProperty("projects")[0].GetProperty("packages").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!);
        Assert.Equal("packagesConfig", check.GetProperty("projects")[0].GetProperty("style").GetString());
        Assert.True(packages["Contoso.Multi"].GetProperty("reinstall").GetBoolean());
        Assert.Equal("net48", packages["Contoso.Multi"].GetProperty("nearest").GetString());
        Assert.False(packages["Contoso.Plain"].GetProperty("reinstall").GetBoolean());
        Assert.Equal("compatible", packages["Contoso.Plain"].GetProperty("status").GetString());

        var result = await ApplyAsync(workspace, new RetargetChange(legacy, ["net481"]));
        Assert.Equal(project.Replace("v4.7.2", "v4.8.1", StringComparison.Ordinal), Read(workspace, legacy));
        Assert.Equal("""
            <?xml version="1.0" encoding="utf-8"?>
            <packages>
              <package id="Contoso.Plain" version="1.0.0" targetFramework="net481" />
              <package id="Contoso.Multi" version="1.0.0" targetFramework="net481" requireReinstallation="true" />
            </packages>
            """.ReplaceLineEndings(), Read(workspace, "legacy/packages.config").TrimEnd().ReplaceLineEndings());
        Assert.Equal([new ReinstallInfo(legacy, "Contoso.Multi")], result.Reinstall);
        Assert.Empty(result.Restore);
        Assert.Contains(Path.Combine(workspace.Root, "legacy", "packages.config"), result.Written);
    }

    [Fact]
    public async Task Puts_every_file_back_when_a_step_fails()
    {
        using var workspace = Solution();
        var props = Read(workspace, "src/Directory.Build.props");
        var core = Read(workspace, "lib/Shop.Core/Shop.Core.csproj");
        // The frameworks are written, then the package update is refused: both files come back.
        await Assert.ThrowsAsync<Protocol.RpcException>(() => Retarget.ApplyAsync(new RetargetParams(
            [new RetargetChange("src/Shop.Api/Shop.Api.csproj", ["net10.0"]), new RetargetChange("lib/Shop.Core/Shop.Core.csproj", ["net10.0"])],
            PackageUpdates: [new PackageUpdate("lib/Shop.Core/Shop.Core.csproj", "Contoso.Plain", "not-a-version")]), workspace.Root, default));
        Assert.Equal(props, Read(workspace, "src/Directory.Build.props"));
        Assert.Equal(core, Read(workspace, "lib/Shop.Core/Shop.Core.csproj"));
    }

    [Fact]
    public async Task Proposes_the_sdk_of_global_json()
    {
        using var workspace = Solution();
        var result = await Retarget.ApplyAsync(new RetargetParams(
            [new RetargetChange("src/Shop.Api/Shop.Api.csproj", ["net10.0"])], GlobalJsonVersion: "10.0.100"), workspace.Root, default);
        Assert.Contains(Path.Combine(workspace.Root, "global.json"), result.Written);
        Assert.Equal("""
            {
              // Pinned for the build agents.
              "sdk": { "version": "10.0.100", "rollForward": "latestFeature" }
            }
            """, Read(workspace, "global.json"));
        await Assert.ThrowsAsync<Protocol.RpcException>(() => Retarget.ApplyAsync(new RetargetParams(
            [new RetargetChange("src/Shop.Api/Shop.Api.csproj", ["net10.0"])], GlobalJsonVersion: "latest"), workspace.Root, default));
    }

    /// <summary>A Windows Workflow Foundation 3 project of Visual Studio 2008 (ADR 0020): read
    /// although its <c>Workflow.Targets</c> is missing, flagged as a workflow project, and
    /// retargeted from v3.5 to v4.8 (its import of the WF 3.5 targets left as it is).</summary>
    [Fact]
    public async Task Retargets_a_workflow_foundation_3_project_from_v35()
    {
        using var workspace = new TempWorkspace();
        const string workflow = """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="3.5" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <ProjectTypeGuids>{14822709-B5A1-4724-98CA-57A101D1B079};{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}</ProjectTypeGuids>
                <OutputType>Library</OutputType>
                <TargetFrameworkVersion>v3.5</TargetFrameworkVersion>
              </PropertyGroup>
              <ItemGroup>
                <Compile Include="Order.cs" />
                <EmbeddedResource Include="Order.rules" />
              </ItemGroup>
              <Import Project="$(MSBuildBinPath)\Microsoft.CSharp.targets" />
              <Import Project="$(MSBuildExtensionsPath)\Microsoft\Windows Workflow Foundation\v3.5\Workflow.Targets" />
            </Project>
            """;
        workspace.Write("wf/Flows.csproj", workflow);
        workspace.Write("host/Host.csproj", LegacyProject.Replace("""<Reference Include="System" />""", """<Reference Include="System.Workflow.Runtime, Version=3.0.0.0" />""", StringComparison.Ordinal));
        workspace.Write("legacy/Legacy.csproj", LegacyProject);

        var result = await Retarget.ReadAsync(new FrameworksParams(["wf/Flows.csproj", "host/Host.csproj", "legacy/Legacy.csproj"]), workspace.Root, default);
        var byPath = result.Projects.ToDictionary(p => p.Path);
        var flows = byPath["wf/Flows.csproj"];
        Assert.Null(flows.Error);
        Assert.Null(flows.Problem);
        Assert.Equal(["net35"], flows.Frameworks);
        Assert.True(flows.Workflow);
        Assert.True(byPath["host/Host.csproj"].Workflow);
        Assert.False(byPath["legacy/Legacy.csproj"].Workflow);
        // Sent to the UI in camelCase.
        Assert.True(JsonSerializer.SerializeToElement(flows, Protocol.JsonRpcServer.Json).GetProperty("workflow").GetBoolean());

        await Retarget.ApplyAsync(new RetargetParams([new RetargetChange("wf/Flows.csproj", ["net48"])]), workspace.Root, default);
        Assert.Equal(
            workflow.Replace("<TargetFrameworkVersion>v3.5<", "<TargetFrameworkVersion>v4.8<", StringComparison.Ordinal),
            Read(workspace, "wf/Flows.csproj"));
    }

    [Fact]
    public void Converts_framework_versions()
    {
        Assert.Equal("net35", Retarget.ShortName("v3.5"));
        Assert.Equal("net472", Retarget.ShortName("v4.7.2"));
        Assert.Equal("net48", Retarget.ShortName("v4.8"));
        Assert.Null(Retarget.ShortName("v8.0x"));
        Assert.Equal("v4.8.1", Retarget.VersionOf("net481"));
        Assert.Equal("v4.0", Retarget.VersionOf("net40"));
        Assert.Null(Retarget.VersionOf("net8.0"));
        Assert.True(Retarget.IsFramework("net10.0"));
        Assert.True(Retarget.IsFramework("net8.0-windows10.0.19041.0"));
        Assert.True(Retarget.IsFramework("netstandard2.0"));
        Assert.False(Retarget.IsFramework("net8.0;evil"));
        Assert.False(Retarget.IsFramework("$(Other)"));
    }

    // ── Packages against the new frameworks (fake feed, no network) ─────────────────────

    private static async Task<JsonElement> CallAsync(string method, object parameters)
    {
        var json = JsonSerializer.SerializeToElement(parameters, Protocol.JsonRpcServer.Json);
        return Assert.IsType<JsonElement>(await NuGetPlugin.InvokeAsync(method, json, default));
    }

    /// <summary>A package of the fake feed: dependency groups, one empty file per lib folder.</summary>
    private static void Package(TempWorkspace workspace, string id, string version, params string[] frameworks)
    {
        var path = Path.Combine(workspace.Root, "feed", $"{id}.{version}.nupkg");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var zip = ZipFile.Open(path, ZipArchiveMode.Create);
        using (var writer = new StreamWriter(zip.CreateEntry($"{id}.nuspec").Open()))
        {
            var groups = string.Concat(frameworks.Select(f => $"""<group targetFramework="{f}" />"""));
            writer.Write($"""
                <?xml version="1.0" encoding="utf-8"?>
                <package xmlns="http://schemas.microsoft.com/packaging/2013/05/nuspec.xsd">
                  <metadata><id>{id}</id><version>{version}</version><authors>Contoso</authors><description>{id}</description><dependencies>{groups}</dependencies></metadata>
                </package>
                """);
        }
        foreach (var framework in frameworks)
            zip.CreateEntry($"lib/{framework}/{id}.dll");
    }

    [Fact]
    public async Task Checks_packages_against_the_new_frameworks()
    {
        using var workspace = new TempWorkspace();
        workspace.Write("nuget.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <configuration>
              <config><add key="globalPackagesFolder" value="gpf" /></config>
              <packageSources>
                <clear />
                <add key="fake" value="feed" />
              </packageSources>
            </configuration>
            """);
        Package(workspace, "Contoso.Old", "1.0.0", "net45");
        Package(workspace, "Contoso.Old", "2.0.0", "net45", "net8.0");
        Package(workspace, "Contoso.Modern", "1.0.0", "net8.0");
        Package(workspace, "Microsoft.Extensions.Logging", "8.0.1", "net8.0");
        Package(workspace, "Microsoft.Extensions.Logging", "10.0.2", "net8.0", "net10.0");
        Package(workspace, "Microsoft.Extensions.Logging", "11.0.0-preview.1", "net10.0");
        workspace.Write("App/App.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <ItemGroup>
                <PackageReference Include="Contoso.Old" Version="1.0.0" />
                <PackageReference Include="Contoso.Modern" Version="1.0.0" />
                <PackageReference Include="Microsoft.Extensions.Logging" Version="8.0.1" />
              </ItemGroup>
            </Project>
            """);
        async Task<Dictionary<string, JsonElement>> Check(params string[] frameworks)
        {
            var result = await CallAsync("nuget/frameworkCheck", new
            {
                root = workspace.Root,
                projects = new[] { new { path = Path.Combine(workspace.Root, "App", "App.csproj"), frameworks, previous = new[] { "net8.0" } } },
            });
            return result.GetProperty("projects")[0].GetProperty("packages").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!);
        }

        // net10.0: .NET Framework assets only (NU1701), with a newer version that has net8.0;
        // the platform package proposed in the version of .NET 10.
        var upgrade = await Check("net10.0");
        Assert.Equal("fallback", upgrade["Contoso.Old"].GetProperty("status").GetString());
        Assert.Equal("2.0.0", upgrade["Contoso.Old"].GetProperty("update").GetString());
        Assert.Equal("compatible", upgrade["Contoso.Modern"].GetProperty("status").GetString());
        Assert.Equal("compatible", upgrade["Microsoft.Extensions.Logging"].GetProperty("status").GetString());
        Assert.Equal("10.0.2", upgrade["Microsoft.Extensions.Logging"].GetProperty("aligned").GetString());

        // netstandard2.0: nothing for it in Contoso.Modern, and no version that has it.
        var down = await Check("netstandard2.0");
        Assert.Equal("incompatible", down["Contoso.Modern"].GetProperty("status").GetString());
        Assert.Equal(["netstandard2.0"], down["Contoso.Modern"].GetProperty("frameworks").EnumerateArray().Select(f => f.GetString()));
        Assert.False(down["Contoso.Modern"].TryGetProperty("update", out _));
        Assert.False(down["Microsoft.Extensions.Logging"].TryGetProperty("aligned", out _));
    }
}
