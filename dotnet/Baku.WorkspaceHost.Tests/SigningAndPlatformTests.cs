using System.Diagnostics;
using System.Reflection;

namespace Baku.WorkspaceHost.Tests;

/// <summary>
/// The Signing section (a key generated as <c>sn -k</c> does, an assembly built signed with it)
/// and the per-platform scopes of the properties (<c>Release|x64</c>).
/// </summary>
public class SigningAndPlatformTests
{
    private const string Project = """
        <Project Sdk="Microsoft.NET.Sdk">
          <PropertyGroup>
            <TargetFramework>net8.0</TargetFramework>
            <Platforms>AnyCPU;x64</Platforms>
            <Copyright>© Contoso</Copyright>
          </PropertyGroup>
        </Project>
        """;

    [Fact]
    public async Task Signs_an_assembly_with_a_generated_key()
    {
        using var workspace = new TempWorkspace();
        var project = workspace.Write("Lib/Lib.csproj", Project);
        workspace.Write("Lib/Greeter.cs", "namespace Lib; public static class Greeter { public const string Hello = \"hi\"; }");

        var key = StrongNameKey.Write(new CreateKeyParams(project, "Lib"));
        Assert.Equal("Lib.snk", key.Name);
        // RSA 1024 in a PRIVATEKEYBLOB: 8 + 12 + 128 + 5 × 64 + 128 bytes, as sn -k.
        Assert.Equal(596, new FileInfo(key.Path).Length);
        Assert.Throws<Protocol.RpcException>(() => StrongNameKey.Write(new CreateKeyParams(project, "Lib.snk")));

        await ProjectProperties.WriteAsync(new SetPropertiesParams(project,
        [
            new PropertyChange("SignAssembly", "true"),
            new PropertyChange("AssemblyOriginatorKeyFile", "Lib.snk"),
        ]), workspace.Root, default);
        var properties = await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default);
        Assert.Equal("true", Assert.Single(properties.Properties, p => p.Name == "SignAssembly").Value);
        Assert.Equal("© Contoso", Assert.Single(properties.Properties, p => p.Name == "Copyright").Value);

        var (code, output) = Dotnet(workspace.Root, "build", project, "-c", "Release", "-nologo", "-v", "q", "-o", Path.Combine(workspace.Root, "out"));
        Assert.True(code == 0, output);
        var token = AssemblyName.GetAssemblyName(Path.Combine(workspace.Root, "out", "Lib.dll")).GetPublicKeyToken();
        Assert.NotNull(token);
        Assert.Equal(8, token!.Length);
    }

    [Fact]
    public async Task Edits_a_property_for_one_configuration_of_one_platform()
    {
        using var workspace = new TempWorkspace();
        var project = workspace.Write("Lib/Lib.csproj", Project);
        var before = await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default);
        Assert.Equal(["Debug", "Release", "Debug|AnyCPU", "Debug|x64", "Release|AnyCPU", "Release|x64"], before.Configurations);

        var after = await ProjectProperties.WriteAsync(new SetPropertiesParams(project,
        [
            new PropertyChange("PlatformTarget", "x64", "Release|x64"),
            new PropertyChange("Prefer32Bit", "false", "Release|x64"),
            new PropertyChange("DefineConstants", "$(DefineConstants);SHIPPED", "Release"),
        ]), workspace.Root, default);
        var file = File.ReadAllText(project);
        Assert.Contains("'$(Configuration)|$(Platform)' == 'Release|x64'", file);
        Assert.Contains("<PlatformTarget>x64</PlatformTarget>", file);
        Assert.Contains("'$(Configuration)' == 'Release'", file);

        var platformTarget = Assert.Single(after.Properties.Properties, p => p.Name == "PlatformTarget").Configurations!;
        Assert.Equal("x64", platformTarget["Release|x64"].Value);
        Assert.NotEqual("x64", platformTarget["Release|AnyCPU"].Value);
        // Debug|x64 is x64 too, but by the SDK (Platform → PlatformTarget), not by the project.
        Assert.Equal("project", platformTarget["Release|x64"].Origin.Kind);
        Assert.NotEqual("project", platformTarget["Debug|x64"].Origin.Kind);
        var symbols = Assert.Single(after.Properties.Properties, p => p.Name == "DefineConstants").Configurations!;
        // The configuration's group applies to each of its platforms.
        Assert.Contains("SHIPPED", symbols["Release|x64"].Value, StringComparison.Ordinal);
        Assert.Contains("SHIPPED", symbols["Release|AnyCPU"].Value, StringComparison.Ordinal);
        Assert.DoesNotContain("SHIPPED", symbols["Debug|x64"].Value ?? "", StringComparison.Ordinal);
    }

    private static (int Code, string Output) Dotnet(string directory, params string[] arguments)
    {
        var start = new ProcessStartInfo("dotnet") { WorkingDirectory = directory, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        start.Environment["DOTNET_CLI_TELEMETRY_OPTOUT"] = "1";
        start.Environment["MSBUILDDISABLENODEREUSE"] = "1";
        start.Environment["DOTNET_CLI_USE_MSBUILD_SERVER"] = "0";
        start.Environment["UseSharedCompilation"] = "false";
        using var process = Process.Start(start)!;
        var output = process.StandardOutput.ReadToEnd() + process.StandardError.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, output);
    }
}
