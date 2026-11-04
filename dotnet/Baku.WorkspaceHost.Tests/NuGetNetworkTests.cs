using System.Diagnostics;
using System.Text.Json;

namespace Baku.WorkspaceHost.Tests;

/// <summary>A test that talks to nuget.org: skipped unless <c>BAKU_NUGET_NETWORK=1</c>
/// (<c>BAKU_NUGET_NETWORK=1 dotnet test dotnet/ --filter NuGetNetwork</c>).</summary>
public sealed class NetworkFactAttribute : FactAttribute
{
    public NetworkFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("BAKU_NUGET_NETWORK") != "1")
            Skip = "nuget.org: set BAKU_NUGET_NETWORK=1";
    }
}

/// <summary>The NuGet manager against nuget.org (issue #35): search, metadata with known
/// vulnerabilities, install into an SDK project restored by <c>dotnet restore</c>, and into a
/// <c>packages.config</c> project.</summary>
public class NuGetNetworkTests
{
    private static async Task<JsonElement> CallAsync(string method, object parameters)
    {
        var json = JsonSerializer.SerializeToElement(parameters, Protocol.JsonRpcServer.Json);
        return Assert.IsType<JsonElement>(await NuGetPlugin.InvokeAsync(method, json, default));
    }

    private static void NuGetOrg(TempWorkspace workspace) =>
        workspace.Write("nuget.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <configuration>
              <packageSources>
                <clear />
                <add key="nuget.org" value="https://api.nuget.org/v3/index.json" protocolVersion="3" />
              </packageSources>
            </configuration>
            """);

    [NetworkFact]
    public async Task Searches_reads_and_installs_from_nuget_org()
    {
        using var workspace = new TempWorkspace();
        NuGetOrg(workspace);
        var search = await CallAsync("nuget/search", new { root = workspace.Root, query = "Newtonsoft.Json", take = 5 });
        var first = search.GetProperty("packages")[0];
        Assert.Equal("Newtonsoft.Json", first.GetProperty("id").GetString());
        Assert.True(first.GetProperty("verified").GetBoolean());

        var metadata = await CallAsync("nuget/metadata", new { root = workspace.Root, packages = new[] { new { id = "Newtonsoft.Json", versions = new[] { "12.0.3" } } } });
        var package = metadata.GetProperty("packages")[0];
        Assert.Contains(package.GetProperty("versions").EnumerateArray(), v => v.GetString() == "13.0.3");
        var state = package.GetProperty("states")[0];
        Assert.NotEqual(0, state.GetProperty("vulnerabilities").GetArrayLength());

        var details = await CallAsync("nuget/details", new { root = workspace.Root, id = "Newtonsoft.Json", version = "13.0.3", targetFrameworks = new[] { "net8.0", "net472" } });
        Assert.Equal("MIT", details.GetProperty("license").GetString());
        Assert.All(details.GetProperty("compatibility").EnumerateArray(), c => Assert.True(c.GetProperty("compatible").GetBoolean()));

        // SDK-style project, then `dotnet restore` as Baku runs it.
        var sdk = workspace.Write("Sdk/Sdk.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
            </Project>
            """);
        var edit = await CallAsync("nuget/edit", new { operations = new[] { new { project = sdk, action = "install", id = "Newtonsoft.Json", version = "13.0.3" } } });
        Assert.Equal(sdk, edit.GetProperty("restore")[0].GetString());
        using (var restore = Process.Start(new ProcessStartInfo("dotnet", ["restore", sdk]) { RedirectStandardOutput = true })!)
        {
            await restore.StandardOutput.ReadToEndAsync();
            await restore.WaitForExitAsync();
            Assert.Equal(0, restore.ExitCode);
        }
        Assert.Contains("Newtonsoft.Json/13.0.3", File.ReadAllText(Path.Combine(workspace.Root, "Sdk", "obj", "project.assets.json")), StringComparison.Ordinal);

        // packages.config project.
        var legacy = workspace.Write("Legacy/Legacy.csproj", """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <OutputType>Library</OutputType>
                <TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion>
              </PropertyGroup>
              <ItemGroup>
                <Reference Include="System" />
              </ItemGroup>
              <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
            </Project>
            """);
        // Without packages.config a legacy project gets PackageReference items (as Visual
        // Studio's default); with one, packages.config.
        workspace.Write("Legacy/packages.config", "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<packages>\n</packages>\n");
        var solution = workspace.Write("Legacy.sln", "");
        await CallAsync("nuget/edit", new { solutionPath = solution, operations = new[] { new { project = legacy, action = "install", id = "Newtonsoft.Json", version = "13.0.3" } } });
        Assert.Contains(@"<HintPath>..\packages\Newtonsoft.Json.13.0.3\lib\net45\Newtonsoft.Json.dll</HintPath>", File.ReadAllText(legacy), StringComparison.Ordinal);
        Assert.Contains("Newtonsoft.Json, Version=13.0.0.0, Culture=neutral, PublicKeyToken=30ad4fe6b2a6aeed", File.ReadAllText(legacy), StringComparison.Ordinal);
        Assert.True(File.Exists(Path.Combine(workspace.Root, "packages", "Newtonsoft.Json.13.0.3", "lib", "net45", "Newtonsoft.Json.dll")));
    }
}
