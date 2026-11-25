namespace Baku.WorkspaceHost.Tests;

/// <summary>
/// The Web section of a legacy ASP.NET project: the IIS Express address and the server settings
/// of <c>ProjectExtensions</c>, read and written without touching the rest of the file.
/// </summary>
public class WebProjectSettingsTests
{
    private const string Project = """
        <?xml version="1.0" encoding="utf-8"?>
        <Project ToolsVersion="15.0" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
          <PropertyGroup>
            <Configuration Condition=" '$(Configuration)' == '' ">Debug</Configuration>
            <ProjectTypeGuids>{349c5851-65df-11da-9384-00065b846f21};{fae04ec0-301f-11d3-bf4b-00c04f79efbc}</ProjectTypeGuids>
            <OutputType>Library</OutputType>
            <AssemblyName>Intranet</AssemblyName>
            <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
            <UseIISExpress>true</UseIISExpress>
            <IISExpressSSLPort />
          </PropertyGroup>
          <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
          <ProjectExtensions>
            <VisualStudio>
              <FlavorProperties GUID="{349c5851-65df-11da-9384-00065b846f21}">
                <WebProjectProperties>
                  <UseIIS>True</UseIIS>
                  <AutoAssignPort>True</AutoAssignPort>
                  <DevelopmentServerPort>51834</DevelopmentServerPort>
                  <IISUrl>http://localhost:51834/</IISUrl>
                </WebProjectProperties>
              </FlavorProperties>
            </VisualStudio>
          </ProjectExtensions>
        </Project>
        """;

    [Fact]
    public async Task Reads_and_writes_the_IIS_Express_address()
    {
        using var workspace = new TempWorkspace();
        var project = workspace.Write("Intranet/Intranet.csproj", Project);
        var before = await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default);
        var url = Assert.Single(before.Properties, p => p.Name == "IISUrl");
        Assert.Equal("http://localhost:51834/", url.Value);
        Assert.Equal("project", url.Origin.Kind);
        Assert.Equal(20, url.Origin.Line);
        Assert.Equal("true", Assert.Single(before.Properties, p => p.Name == "UseIISExpress").Value);
        Assert.Contains("349c5851", Assert.Single(before.Properties, p => p.Name == "ProjectTypeGuids").Value);

        await ProjectProperties.WriteAsync(new SetPropertiesParams(project,
        [
            new PropertyChange("IISUrl", "https://localhost:44321/"),
            new PropertyChange("DevelopmentServerPort", "44321"),
            new PropertyChange("AutoAssignPort", null),
            new PropertyChange("DevelopmentServerVPath", "/"),
            new PropertyChange("IISExpressSSLPort", "44321"),
        ]), workspace.Root, default);

        var text = File.ReadAllText(project);
        Assert.Contains("<IISUrl>https://localhost:44321/</IISUrl>", text);
        Assert.Contains("          <DevelopmentServerPort>44321</DevelopmentServerPort>", text.Replace("\r\n", "\n"));
        Assert.Contains("          <DevelopmentServerVPath>/</DevelopmentServerVPath>\n        </WebProjectProperties>", text.Replace("\r\n", "\n"));
        Assert.DoesNotContain("AutoAssignPort", text);
        Assert.DoesNotContain("xmlns=\"http://schemas.microsoft.com/developer/msbuild/2003\" GUID", text);
        Assert.Equal(1, text.Split("xmlns=").Length - 1);
        var after = await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default);
        Assert.Equal("https://localhost:44321/", Assert.Single(after.Properties, p => p.Name == "IISUrl").Value);
        Assert.Equal("44321", Assert.Single(after.Properties, p => p.Name == "IISExpressSSLPort").Value);
    }

    [Fact]
    public async Task Adds_the_web_block_to_a_project_without_one()
    {
        using var workspace = new TempWorkspace();
        var project = workspace.Write("Site/Site.csproj", """
            <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
              <PropertyGroup>
                <OutputType>Library</OutputType>
                <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
              </PropertyGroup>
              <Import Project="$(MSBuildToolsPath)\Microsoft.CSharp.targets" />
            </Project>
            """);
        Assert.Equal("none", Assert.Single(
            (await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default)).Properties,
            p => p.Name == "IISUrl").Origin.Kind);

        await ProjectProperties.WriteAsync(new SetPropertiesParams(project,
            [new PropertyChange("IISUrl", "http://localhost:50000/")]), workspace.Root, default);
        var after = await ProjectProperties.ReadAsync(new PropertiesParams(project), workspace.Root, default);
        Assert.Equal("http://localhost:50000/", Assert.Single(after.Properties, p => p.Name == "IISUrl").Value);
        Assert.Contains($"<FlavorProperties GUID=\"{WebProjectSettings.FlavorGuid}\">", File.ReadAllText(project));
    }
}
