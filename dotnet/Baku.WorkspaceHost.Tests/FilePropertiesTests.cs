using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost.Tests;

/// <summary>
/// Properties of a file (build action, copy, custom tool, resource name): what is read, and the
/// few elements written in SDK-style and classic projects.
/// </summary>
public class FilePropertiesTests
{
    private const string App = "src/Contoso.App/Contoso.App.csproj";
    private const string Classic = "legacy/Legacy.csproj";

    private static Task<FilePropertiesResult> ReadAsync(TempWorkspace workspace, string file, string project = App) =>
        FileProperties.ReadAsync(new FilePropertiesParams(Path.Combine(workspace.Root, project), file), workspace.Root, default);

    private static async Task<FilePropertiesResult> WriteAsync(TempWorkspace workspace, string file, string? action, string project = App, params (string Name, string? Value)[] metadata)
    {
        var result = await FileProperties.WriteAsync(
            new SetFilePropertiesParams(Path.Combine(workspace.Root, project), file, action, metadata.ToDictionary(m => m.Name, m => m.Value)),
            workspace.Root,
            default);
        // What is answered is what a new reading of the disk says.
        var again = await ReadAsync(workspace, file, project);
        Assert.Equal(again.Actions, result.Properties.Actions);
        Assert.Equal(again with { Actions = result.Properties.Actions }, result.Properties);
        return result.Properties;
    }

    private static string Text(TempWorkspace workspace, string project = App) =>
        File.ReadAllText(Path.Combine(workspace.Root, project)).ReplaceLineEndings("\n");

    private static TempWorkspace Create()
    {
        var workspace = Fixture.Create();
        workspace.Write("src/Contoso.App/Assets/2x/my-logo.svg", "<svg />");
        workspace.Write("src/Contoso.App/data.json", "{}");
        workspace.Write("src/Contoso.App/Strings.resx", "<root />");
        return workspace;
    }

    private static TempWorkspace CreateClassic()
    {
        var workspace = new TempWorkspace();
        workspace.Write(Classic, """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <OutputType>Library</OutputType>
                <RootNamespace>Legacy</RootNamespace>
                <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
              </PropertyGroup>
              <ItemGroup>
                <Reference Include="System" />
              </ItemGroup>
              <ItemGroup>
                <Compile Include="Order.cs" />
                <!-- The template of the mails. -->
                <None Include="Mails\Order.html">
                  <SubType>Designer</SubType>
                </None>
              </ItemGroup>
              <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
            </Project>
            """);
        workspace.Write("legacy/Order.cs", "class Order { }");
        workspace.Write("legacy/New.cs", "class New { }");
        workspace.Write("legacy/New.resx", "<root />");
        workspace.Write("legacy/Mails/Order.html", "<p />");
        workspace.Write("legacy/Mails/100% (new).txt", "");
        return workspace;
    }

    [Fact]
    public async Task Reads_what_the_globs_of_the_sdk_give()
    {
        using var workspace = Create();
        var source = await ReadAsync(workspace, "Program.cs");
        Assert.True(source.SdkStyle);
        Assert.Equal("Compile", source.BuildAction);
        Assert.Equal("sdk", source.Origin.Kind);
        Assert.Null(source.CopyToOutputDirectory);
        Assert.Contains("EmbeddedResource", source.Actions);
        Assert.DoesNotContain("Page", source.Actions);
        Assert.Equal("None", (await ReadAsync(workspace, "data.json")).BuildAction);
        Assert.Equal("EmbeddedResource", (await ReadAsync(workspace, "Strings.resx")).BuildAction);
        // Multi-targeted: the items of the first framework.
        Assert.Equal("Compile", (await ReadAsync(workspace, "Order.cs", "src/Contoso.Core/Contoso.Core.csproj")).BuildAction);
        await Assert.ThrowsAsync<RpcException>(() => ReadAsync(workspace, "Missing.cs"));
    }

    [Fact]
    public async Task Embeds_a_file_then_gives_it_back_to_the_globs()
    {
        using var workspace = Create();
        var before = Text(workspace);
        const string file = "Assets/2x/my-logo.svg";
        var embedded = await WriteAsync(workspace, file, "EmbeddedResource");
        Assert.Equal("EmbeddedResource", embedded.BuildAction);
        Assert.Equal("project", embedded.Origin.Kind);
        Assert.Equal("Contoso.App.Assets._2x.my-logo.svg", embedded.ManifestName);
        Assert.Equal(before.Replace("</Project>", """
              <ItemGroup>
                <None Remove="Assets\2x\my-logo.svg" />
                <EmbeddedResource Include="Assets\2x\my-logo.svg" />
              </ItemGroup>
            </Project>
            """.ReplaceLineEndings("\n"), StringComparison.Ordinal), Text(workspace));

        // A second file goes in the same group.
        await WriteAsync(workspace, "data.json", "Content", metadata: ("CopyToOutputDirectory", "PreserveNewest"));
        Assert.Equal(2, Text(workspace).Split("<ItemGroup>").Length - 1);
        await WriteAsync(workspace, "data.json", "None", metadata: ("CopyToOutputDirectory", null));

        var named = await WriteAsync(workspace, file, null, metadata: ("LogicalName", "logo"));
        Assert.Equal("logo", named.ManifestName);
        Assert.Equal("Contoso.App.Assets._2x.my-logo.svg", named.DefaultManifestName);

        // Back to None: nothing of it stays in the project.
        var none = await WriteAsync(workspace, file, "None");
        Assert.Equal("sdk", none.Origin.Kind);
        Assert.Null(none.LogicalName);
        Assert.Equal(before, Text(workspace));
    }

    [Fact]
    public async Task Copies_a_file_with_an_update()
    {
        using var workspace = Create();
        var before = Text(workspace);
        var copied = await WriteAsync(workspace, "data.json", null, metadata: ("CopyToOutputDirectory", "PreserveNewest"));
        Assert.Equal(("None", "PreserveNewest", "project"), (copied.BuildAction, copied.CopyToOutputDirectory, copied.Origin.Kind));
        Assert.Contains("""
              <ItemGroup>
                <None Update="data.json">
                  <CopyToOutputDirectory>PreserveNewest</CopyToOutputDirectory>
                </None>
              </ItemGroup>
            """.ReplaceLineEndings("\n"), Text(workspace), StringComparison.Ordinal);

        // The copy follows the file to another action, and back.
        Assert.Equal("PreserveNewest", (await WriteAsync(workspace, "data.json", "Content")).CopyToOutputDirectory);
        Assert.DoesNotContain("Update", Text(workspace), StringComparison.Ordinal);
        Assert.Equal("PreserveNewest", (await WriteAsync(workspace, "data.json", "None")).CopyToOutputDirectory);

        await WriteAsync(workspace, "data.json", null, metadata: ("CopyToOutputDirectory", "Never"));
        Assert.Equal(before, Text(workspace));
    }

    [Fact]
    public async Task Excludes_a_file_and_takes_it_back()
    {
        using var workspace = Create();
        var before = Text(workspace);
        var excluded = await WriteAsync(workspace, "Program.cs", "");
        Assert.Null(excluded.BuildAction);
        Assert.Equal("none", excluded.Origin.Kind);
        Assert.Contains("<Compile Remove=\"Program.cs\" />", Text(workspace), StringComparison.Ordinal);
        await Assert.ThrowsAsync<RpcException>(() => WriteAsync(workspace, "Program.cs", null, metadata: ("CopyToOutputDirectory", "Always")));
        Assert.Equal("Compile", (await WriteAsync(workspace, "Program.cs", "Compile")).BuildAction);
        Assert.Equal(before, Text(workspace));
    }

    [Fact]
    public async Task Overrides_a_glob_of_the_project()
    {
        using var workspace = Create();
        workspace.Write(App, """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <ItemGroup>
                <EmbeddedResource Include="Assets\**" CopyToOutputDirectory="Always" />
              </ItemGroup>
            </Project>
            """);
        const string file = "Assets/2x/my-logo.svg";
        var read = await ReadAsync(workspace, file);
        Assert.Equal(("EmbeddedResource", "Always", "project"), (read.BuildAction, read.CopyToOutputDirectory, read.Origin.Kind));
        // The glob says Always: Never has to be written.
        Assert.Equal("Never", (await WriteAsync(workspace, file, null, metadata: ("CopyToOutputDirectory", null))).CopyToOutputDirectory);
        Assert.Contains("<EmbeddedResource Update=", Text(workspace), StringComparison.Ordinal);
        Assert.Equal("Content", (await WriteAsync(workspace, file, "Content")).BuildAction);
        var text = Text(workspace);
        Assert.Contains("<EmbeddedResource Include=\"Assets\\**\" CopyToOutputDirectory=\"Always\" />", text, StringComparison.Ordinal);
        Assert.Contains("<EmbeddedResource Remove=\"Assets\\2x\\my-logo.svg\" />", text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Refuses_what_an_import_decides_without_writing()
    {
        using var workspace = Create();
        workspace.Write("Directory.Build.targets", """
            <Project>
              <ItemGroup>
                <Content Include="data.json" />
              </ItemGroup>
            </Project>
            """);
        var before = Text(workspace);
        Assert.Equal("import", (await ReadAsync(workspace, "data.json")).Origin.Kind);
        await Assert.ThrowsAsync<RpcException>(() => WriteAsync(workspace, "data.json", "EmbeddedResource"));
        Assert.Equal(before, Text(workspace));
        await Assert.ThrowsAsync<RpcException>(() => WriteAsync(workspace, "data.json", null, metadata: ("HintPath", "x")));
        await Assert.ThrowsAsync<RpcException>(() => WriteAsync(workspace, "data.json", "a b"));
    }

    [Fact]
    public async Task Changes_an_item_of_a_classic_project_in_place()
    {
        using var workspace = CreateClassic();
        var before = Text(workspace, Classic);
        Assert.Equal("None", (await ReadAsync(workspace, "Mails/Order.html", Classic)).BuildAction);
        var result = await WriteAsync(workspace, "Mails/Order.html", "EmbeddedResource", Classic);
        Assert.False(result.SdkStyle);
        Assert.Equal("Legacy.Mails.Order.html", result.ManifestName);
        Assert.Equal(before
            .Replace("<None Include", "<EmbeddedResource Include", StringComparison.Ordinal)
            .Replace("</None>", "</EmbeddedResource>", StringComparison.Ordinal), Text(workspace, Classic));
        // Out of the project, then back.
        await WriteAsync(workspace, "Mails/Order.html", "", Classic);
        Assert.DoesNotContain("Order.html", Text(workspace, Classic), StringComparison.Ordinal);
        await WriteAsync(workspace, "Mails/Order.html", "Content", Classic, ("CopyToOutputDirectory", "Always"));
        Assert.Contains("<Content Include=\"Mails\\Order.html\">", Text(workspace, Classic), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Includes_new_files_in_a_classic_project_only()
    {
        using var workspace = CreateClassic();
        var result = await FileProperties.IncludeAsync(
            new IncludeFilesParams(Path.Combine(workspace.Root, Classic), ["New.cs", "New.resx", "Order.cs", "Mails/100% (new).txt"]),
            workspace.Root,
            default);
        Assert.Equal(["New.cs", "New.resx", "Mails/100% (new).txt"], result.Included);
        Assert.Single(result.Written);
        Assert.Equal("Compile", (await ReadAsync(workspace, "New.cs", Classic)).BuildAction);
        Assert.Equal("EmbeddedResource", (await ReadAsync(workspace, "New.resx", Classic)).BuildAction);
        // Characters MSBuild reserves are escaped, and found again.
        Assert.Equal("None", (await ReadAsync(workspace, "Mails/100% (new).txt", Classic)).BuildAction);
        Assert.Equal("Content", (await WriteAsync(workspace, "Mails/100% (new).txt", "Content", Classic)).BuildAction);

        using var sdk = Create();
        var before = Text(sdk);
        var untouched = await FileProperties.IncludeAsync(new IncludeFilesParams(Path.Combine(sdk.Root, App), ["data.json"]), sdk.Root, default);
        Assert.Empty(untouched.Written);
        Assert.Equal(before, Text(sdk));
    }

    [Theory]
    [InlineData("a.txt", ".csproj", "App.a.txt")]
    [InlineData("my-dir/x.y/1/a b.txt", ".csproj", "App.my_dir.x.y._1.a b.txt")]
    [InlineData("a b/_/é-ü.txt", ".csproj", "App.a_b.__.é-ü.txt")]
    [InlineData("Sub/a.txt", ".vbproj", "App.a.txt")]
    [InlineData("Sub/Strings.resx", ".csproj", "App.Sub.Strings")]
    [InlineData("Sub/logo.fr.png", ".csproj", null)]
    [InlineData("a.txt", ".fsproj", null)]
    public void Names_the_embedded_resources_as_msbuild(string file, string project, string? expected) =>
        Assert.Equal(expected, FileProperties.ManifestName(file, project, "App", besideSource: false));
}
