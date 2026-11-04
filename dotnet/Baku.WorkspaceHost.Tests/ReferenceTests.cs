namespace Baku.WorkspaceHost.Tests;

/// <summary>Assembly and COM references added and removed from the explorer (issue #65): the
/// writes of <c>project/setProperties</c> keep the file, the evaluation reports them.</summary>
public class ReferenceTests
{
    private const string App = "src/Contoso.App/Contoso.App.csproj";

    private static Task<SetPropertiesResult> WriteAsync(TempWorkspace workspace, string project, IReadOnlyList<string>? add = null, IReadOnlyList<string>? remove = null) =>
        ProjectProperties.WriteAsync(
            new SetPropertiesParams(Path.Combine(workspace.Root, project), AddAssemblies: add, RemoveAssemblies: remove),
            workspace.Root,
            default);

    private static async Task<EvaluatedProject> EvaluateAsync(TempWorkspace workspace, string project)
    {
        var result = await ProjectEvaluator.EvaluateManyAsync(new EvaluateManyParams([new EvaluateParams(project)]), workspace.Root, default);
        var evaluated = Assert.Single(result.Projects);
        Assert.Null(evaluated.Error);
        return evaluated;
    }

    private static string Read(TempWorkspace workspace, string relative) =>
        File.ReadAllText(Path.Combine(workspace.Root, relative));

    /// <summary>A real assembly (this test assembly) copied into the workspace.</summary>
    private static string CopyAssembly(TempWorkspace workspace, string relative)
    {
        var target = Path.Combine(workspace.Root, relative.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        File.Copy(typeof(ReferenceTests).Assembly.Location, target);
        return target;
    }

    [Fact]
    public async Task Adds_an_assembly_reference_with_a_relative_hint_path()
    {
        using var workspace = Fixture.Create();
        var dll = CopyAssembly(workspace, "lib/Vendor.Pricing.dll");
        var result = await WriteAsync(workspace, App, add: [dll]);
        Assert.Equal([Path.Combine(workspace.Root, "src", "Contoso.App", "Contoso.App.csproj")], result.Written);

        // The name comes from the assembly's metadata, not the file name; the path is relative.
        var text = Read(workspace, App).ReplaceLineEndings("\n");
        var name = typeof(ReferenceTests).Assembly.GetName().Name;
        Assert.Contains($"<Reference Include=\"{name}\">\n      <HintPath>..\\..\\lib\\Vendor.Pricing.dll</HintPath>\n    </Reference>", text, StringComparison.Ordinal);
        // The rest of the file is kept: its project reference is still there.
        Assert.Contains(@"<ProjectReference Include=""..\Contoso.Core\Contoso.Core.csproj"" />", text, StringComparison.Ordinal);

        var evaluated = await EvaluateAsync(workspace, App);
        var reference = Assert.Single(evaluated.AssemblyReferences!);
        Assert.Equal(new EvaluatedAssembly(name!, "../../lib/Vendor.Pricing.dll", Com: false, InProject: true), reference);

        // Again from another place: the same reference, with the new path.
        var moved = CopyAssembly(workspace, "src/Contoso.App/libs/Vendor.Pricing.dll");
        await WriteAsync(workspace, App, add: ["libs/Vendor.Pricing.dll"]);
        text = Read(workspace, App);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(text, "<Reference "));
        Assert.Contains(@"<HintPath>libs\Vendor.Pricing.dll</HintPath>", text, StringComparison.Ordinal);
        Assert.True(File.Exists(moved));
    }

    [Fact]
    public async Task Names_a_file_that_is_not_a_managed_assembly_after_the_file()
    {
        using var workspace = Fixture.Create();
        workspace.Write("lib/Native.Interop.dll", "not a portable executable");
        await WriteAsync(workspace, App, add: ["../../lib/Native.Interop.dll"]);
        Assert.Contains("<Reference Include=\"Native.Interop\">", Read(workspace, App), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Refuses_a_missing_file_or_another_kind_of_file()
    {
        using var workspace = Fixture.Create();
        var before = Read(workspace, App);
        await Assert.ThrowsAsync<Protocol.RpcException>(() => WriteAsync(workspace, App, add: [Path.Combine(workspace.Root, "lib", "Missing.dll")]));
        workspace.Write("lib/notes.txt", "text");
        await Assert.ThrowsAsync<Protocol.RpcException>(() => WriteAsync(workspace, App, add: ["../../lib/notes.txt"]));
        // Nothing written.
        Assert.Equal(before, Read(workspace, App));
    }

    [Fact]
    public async Task Removes_assembly_and_com_references_of_a_legacy_project()
    {
        using var workspace = new TempWorkspace();
        const string project = "Legacy/Legacy.csproj";
        workspace.Write(project, """
            <?xml version="1.0" encoding="utf-8"?>
            <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <OutputType>Library</OutputType>
                <TargetFrameworkVersion>v4.7.2</TargetFrameworkVersion>
              </PropertyGroup>
              <ItemGroup>
                <Reference Include="System" />
                <!-- Third-party assemblies. -->
                <Reference Include="Newtonsoft.Json, Version=13.0.0.0, Culture=neutral, PublicKeyToken=30ad4fe6b2a6aeed">
                  <HintPath>..\packages\Newtonsoft.Json.13.0.3\lib\net45\Newtonsoft.Json.dll</HintPath>
                </Reference>
                <Reference Include="Vendor.Reports">
                  <HintPath>..\lib\Vendor.Reports.dll</HintPath>
                </Reference>
              </ItemGroup>
              <ItemGroup>
                <COMReference Include="Excel">
                  <Guid>{00020813-0000-0000-C000-000000000046}</Guid>
                  <VersionMajor>1</VersionMajor>
                  <VersionMinor>9</VersionMinor>
                  <Lcid>0</Lcid>
                  <WrapperTool>primary</WrapperTool>
                  <Isolated>False</Isolated>
                </COMReference>
              </ItemGroup>
            </Project>
            """);

        var evaluated = await EvaluateAsync(workspace, project);
        Assert.Equal(
            [
                new EvaluatedAssembly("System"),
                new EvaluatedAssembly("Newtonsoft.Json, Version=13.0.0.0, Culture=neutral, PublicKeyToken=30ad4fe6b2a6aeed", "../packages/Newtonsoft.Json.13.0.3/lib/net45/Newtonsoft.Json.dll"),
                new EvaluatedAssembly("Vendor.Reports", "../lib/Vendor.Reports.dll"),
                new EvaluatedAssembly("Excel", Com: true),
            ],
            evaluated.AssemblyReferences);

        // By the full name, by the simple name, and a COM reference: its emptied group goes.
        await WriteAsync(workspace, project, remove: ["Newtonsoft.Json, Version=13.0.0.0, Culture=neutral, PublicKeyToken=30ad4fe6b2a6aeed", "vendor.reports", "Excel"]);
        var text = Read(workspace, project);
        Assert.DoesNotContain("Newtonsoft.Json", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Vendor.Reports", text, StringComparison.Ordinal);
        Assert.DoesNotContain("COMReference", text, StringComparison.Ordinal);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(text, "<ItemGroup>"));
        Assert.Contains("<Reference Include=\"System\" />", text, StringComparison.Ordinal);
        Assert.Contains("<!-- Third-party assemblies. -->", text, StringComparison.Ordinal);
        Assert.Equal([new EvaluatedAssembly("System")], (await EvaluateAsync(workspace, project)).AssemblyReferences);
    }

    [Fact]
    public async Task Reports_no_assembly_reference_for_an_sdk_project_without_any()
    {
        using var workspace = Fixture.Create();
        Assert.Null((await EvaluateAsync(workspace, App)).AssemblyReferences);
    }
}
