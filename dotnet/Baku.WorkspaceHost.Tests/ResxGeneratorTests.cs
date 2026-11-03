using System.Diagnostics;

namespace Baku.WorkspaceHost.Tests;

/// <summary>
/// <c>resx/generate</c> and <c>settings/generate</c> (issue #62): the generated files compared with
/// the output of Visual Studio's generators, legacy and SDK-style projects, App.config kept in
/// sync, and a build of a temporary SDK project with the generated files.
/// </summary>
public class ResxGeneratorTests
{
    private const string Header = """
        <?xml version="1.0" encoding="utf-8"?>
        <root>
          <resheader name="resmimetype">
            <value>text/microsoft-resx</value>
          </resheader>
          <resheader name="version">
            <value>2.0</value>
          </resheader>
        """;

    /// <summary>The demo's shared resources: strings, an image, a linked file, a sound, an odd name.</summary>
    private static string SharedResx => Header + """

          <assembly alias="System.Windows.Forms" name="System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" />
          <data name="OrderShipped" xml:space="preserve">
            <value>Your order has shipped.
        Track it from your account &amp; keep the &lt;tracking&gt; number.</value>
          </data>
          <data name="CheckoutTitle" xml:space="preserve">
            <value>Checkout</value>
            <comment>Title of the page</comment>
          </data>
          <data name="Error.NotFound" xml:space="preserve">
            <value>The product "{0}" was not found</value>
          </data>
          <data name="Logo" type="System.Drawing.Bitmap, System.Drawing" mimetype="application/x-microsoft.net.object.bytearray.base64">
            <value>iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==</value>
          </data>
          <data name="Banner" type="System.Resources.ResXFileRef, System.Windows.Forms">
            <value>banner.bin;System.Byte[], mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
          </data>
          <data name="Ping" type="System.Resources.ResXFileRef, System.Windows.Forms">
            <value>ping.wav;System.IO.MemoryStream, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
          </data>
          <data name="$this.Text" xml:space="preserve">
            <value>Designer metadata, never a property</value>
          </data>
        </root>
        """;

    private static string ReadFixture(string name) =>
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));

    private static (TempWorkspace Workspace, string Resx) SdkProject(string metadata)
    {
        var workspace = new TempWorkspace();
        workspace.Write("src/Contoso.Shop.Api/Contoso.Shop.Api.csproj", $$"""
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
              </PropertyGroup>
              <ItemGroup>
                <EmbeddedResource Update="Resources\SharedResource.resx" {{metadata}} />
              </ItemGroup>
            </Project>
            """);
        var resx = workspace.Write("src/Contoso.Shop.Api/Resources/SharedResource.resx", SharedResx);
        workspace.Write("src/Contoso.Shop.Api/Resources/banner.bin", "binary");
        workspace.Write("src/Contoso.Shop.Api/Resources/ping.wav", "RIFF");
        return (workspace, resx);
    }

    [Fact]
    public void Writes_the_same_designer_file_as_Visual_Studio_for_an_SDK_project()
    {
        var (workspace, resx) = SdkProject("""Generator="PublicResXFileCodeGenerator" LastGenOutput="SharedResource.Designer.cs" """);
        using var _ = workspace;
        var result = ResxGenerator.Generate(new GenerateParams(resx, workspace.Root));
        Assert.Null(result.Reason);
        Assert.Equal(["src/Contoso.Shop.Api/Resources/SharedResource.Designer.cs"], result.Written);
        var written = File.ReadAllText(Path.Combine(workspace.Root, result.Written[0]));
        // Visual Studio writes CRLF, and a lone LF inside a multi-line doc comment (CodeDom).
        Assert.Contains("\r\n", written, StringComparison.Ordinal);
        Assert.Contains("shipped.\n        ///Track", written, StringComparison.Ordinal);
        Assert.Equal(ReadFixture("SharedResource.Designer.vs.txt"), written.Replace("\r\n", "\n", StringComparison.Ordinal));
        // Unchanged resources: the file is not written again.
        Assert.Empty(ResxGenerator.Generate(new GenerateParams(resx, workspace.Root)).Written);
    }

    [Fact]
    public void Honours_the_namespace_access_and_output_of_the_project_item()
    {
        var (workspace, resx) = SdkProject("""Generator="ResXFileCodeGenerator" CustomToolNamespace="Contoso.Texts" """);
        using var _ = workspace;
        File.WriteAllText(Path.Combine(workspace.Root, "src/Contoso.Shop.Api/Contoso.Shop.Api.csproj"),
            File.ReadAllText(Path.Combine(workspace.Root, "src/Contoso.Shop.Api/Contoso.Shop.Api.csproj"))
                .Replace("<TargetFramework>", "<RootNamespace>Contoso.Api</RootNamespace><TargetFramework>", StringComparison.Ordinal));
        var result = ResxGenerator.Generate(new GenerateParams(resx, workspace.Root));
        var text = File.ReadAllText(Path.Combine(workspace.Root, result.Written.Single()));
        Assert.Contains("namespace Contoso.Texts {", text, StringComparison.Ordinal);
        Assert.Contains("    internal class SharedResource {", text, StringComparison.Ordinal);
        Assert.Contains("internal static string CheckoutTitle {", text, StringComparison.Ordinal);
        // The manifest resource keeps the project's namespace and folder.
        Assert.Contains("ResourceManager(\"Contoso.Api.Resources.SharedResource\"", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Generates_nothing_without_a_generator()
    {
        var (workspace, resx) = SdkProject("");
        using var _ = workspace;
        var result = ResxGenerator.Generate(new GenerateParams(resx, workspace.Root));
        Assert.Equal("no-generator", result.Reason);
        Assert.Empty(result.Written);
    }

    private const string LegacyProject = """
        <?xml version="1.0" encoding="utf-8"?>
        <Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
          <PropertyGroup>
            <OutputType>WinExe</OutputType>
            <RootNamespace>Tailspin.Intranet.Admin</RootNamespace>
            <AssemblyName>Tailspin.Intranet.Admin</AssemblyName>
            <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
          </PropertyGroup>
          <ItemGroup>
            <Compile Include="Properties\Resources.Designer.cs">
              <AutoGen>True</AutoGen>
              <DesignTime>True</DesignTime>
              <DependentUpon>Resources.resx</DependentUpon>
            </Compile>
            <Compile Include="Properties\Settings.Designer.cs">
              <AutoGen>True</AutoGen>
              <DependentUpon>Settings.settings</DependentUpon>
              <DesignTimeSharedInput>True</DesignTimeSharedInput>
            </Compile>
            <EmbeddedResource Include="Properties\Resources.resx">
              <Generator>ResXFileCodeGenerator</Generator>
              <LastGenOutput>Resources.Designer.cs</LastGenOutput>
            </EmbeddedResource>
            <None Include="App.config" />
            <None Include="Properties\Settings.settings">
              <Generator>SettingsSingleFileGenerator</Generator>
              <LastGenOutput>Settings.Designer.cs</LastGenOutput>
            </None>
          </ItemGroup>
        </Project>
        """;

    private const string SettingsFile = """
        <?xml version='1.0' encoding='utf-8'?>
        <SettingsFile xmlns="http://schemas.microsoft.com/VisualStudio/2004/01/settings" CurrentProfile="(Default)" GeneratedClassNamespace="Tailspin.Intranet.Admin.Properties" GeneratedClassName="Settings">
          <Profiles />
          <Settings>
            <Setting Name="ReportsFolder" Type="System.String" Scope="User">
              <Value Profile="(Default)">C:\Reports</Value>
            </Setting>
            <Setting Name="PageSize" Type="System.Int32" Scope="Application">
              <Value Profile="(Default)">50</Value>
            </Setting>
            <Setting Name="ShowArchived" Type="System.Boolean" Scope="User">
              <Value Profile="(Default)">False</Value>
            </Setting>
            <Setting Name="RecentServers" Type="System.Collections.Specialized.StringCollection" Scope="User">
              <Value Profile="(Default)">&lt;?xml version="1.0" encoding="utf-16"?&gt;
        &lt;ArrayOfString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"&gt;
          &lt;string&gt;intranet-sql01&lt;/string&gt;
        &lt;/ArrayOfString&gt;</Value>
            </Setting>
            <Setting Name="IntranetDb" Type="(Connection string)" Scope="Application">
              <DesignTimeValue Profile="(Default)">&lt;?xml version="1.0" encoding="utf-16"?&gt;
        &lt;SerializableConnectionString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"&gt;
          &lt;ConnectionString&gt;Data Source=sql01;Initial Catalog=Intranet;Integrated Security=True&lt;/ConnectionString&gt;
          &lt;ProviderName&gt;System.Data.SqlClient&lt;/ProviderName&gt;
        &lt;/SerializableConnectionString&gt;</DesignTimeValue>
              <Value Profile="(Default)">Data Source=sql01;Initial Catalog=Intranet;Integrated Security=True</Value>
            </Setting>
          </Settings>
        </SettingsFile>
        """;

    private static TempWorkspace LegacyWorkspace()
    {
        var workspace = new TempWorkspace();
        workspace.Write("tools/Admin/Tailspin.Intranet.Admin.csproj", LegacyProject);
        workspace.Write("tools/Admin/Properties/Resources.resx", Header + """

              <data name="ReportsTitle" xml:space="preserve">
                <value>Reports</value>
              </data>
            </root>
            """);
        workspace.Write("tools/Admin/Properties/Settings.settings", SettingsFile);
        workspace.Write("tools/Admin/App.config", """
            <?xml version="1.0" encoding="utf-8"?>
            <configuration>
                <!-- Kept as it is. -->
                <startup>
                    <supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.8" />
                </startup>
                <userSettings>
                    <Tailspin.Intranet.Admin.Properties.Settings>
                        <setting name="Removed" serializeAs="String">
                            <value>old</value>
                        </setting>
                        <setting name="ReportsFolder" serializeAs="String">
                            <value>D:\Old</value>
                        </setting>
                    </Tailspin.Intranet.Admin.Properties.Settings>
                </userSettings>
            </configuration>
            """);
        return workspace;
    }

    [Fact]
    public void Keeps_the_metadata_of_a_legacy_project_and_its_namespace()
    {
        using var workspace = LegacyWorkspace();
        var project = Path.Combine(workspace.Root, "tools/Admin/Tailspin.Intranet.Admin.csproj");
        var before = File.ReadAllBytes(project);
        var result = ResxGenerator.Generate(new GenerateParams(Path.Combine(workspace.Root, "tools/Admin/Properties/Resources.resx"), workspace.Root));
        Assert.Equal(["tools/Admin/Properties/Resources.Designer.cs"], result.Written);
        var text = File.ReadAllText(Path.Combine(workspace.Root, result.Written[0]));
        Assert.Contains("namespace Tailspin.Intranet.Admin.Properties {", text, StringComparison.Ordinal);
        Assert.Contains("    internal class Resources {", text, StringComparison.Ordinal);
        Assert.Contains("ResourceManager(\"Tailspin.Intranet.Admin.Properties.Resources\", typeof(Resources).Assembly)", text, StringComparison.Ordinal);
        // Generator and LastGenOutput stay untouched: the project file is never written.
        Assert.Equal(before, File.ReadAllBytes(project));
    }

    [Fact]
    public void Writes_the_settings_designer_and_keeps_App_config_in_sync()
    {
        using var workspace = LegacyWorkspace();
        var result = SettingsGenerator.Generate(new GenerateParams(Path.Combine(workspace.Root, "tools/Admin/Properties/Settings.settings"), workspace.Root));
        Assert.Null(result.Reason);
        Assert.Equal(["tools/Admin/App.config", "tools/Admin/Properties/Settings.Designer.cs"], result.Written);

        var designer = File.ReadAllText(Path.Combine(workspace.Root, "tools/Admin/Properties/Settings.Designer.cs")).Replace("\r\n", "\n", StringComparison.Ordinal);
        Assert.Contains(
            "namespace Tailspin.Intranet.Admin.Properties {\n    \n    \n"
            + "    [global::System.Runtime.CompilerServices.CompilerGeneratedAttribute()]\n"
            + "    [global::System.CodeDom.Compiler.GeneratedCodeAttribute(\"Microsoft.VisualStudio.Editors.SettingsDesigner.SettingsSingleFileGenerator\", \"17.0.0.0\")]\n"
            + "    internal sealed partial class Settings : global::System.Configuration.ApplicationSettingsBase {\n        \n"
            + "        private static Settings defaultInstance = ((Settings)(global::System.Configuration.ApplicationSettingsBase.Synchronized(new Settings())));\n",
            designer, StringComparison.Ordinal);
        Assert.Contains("""
                    [global::System.Configuration.UserScopedSettingAttribute()]
                    [global::System.Diagnostics.DebuggerNonUserCodeAttribute()]
                    [global::System.Configuration.DefaultSettingValueAttribute("C:\\Reports")]
                    public string ReportsFolder {
                        get {
                            return ((string)(this["ReportsFolder"]));
                        }
                        set {
                            this["ReportsFolder"] = value;
                        }
                    }
            """.Replace("\r\n", "\n", StringComparison.Ordinal), designer, StringComparison.Ordinal);
        Assert.Contains("""
                    [global::System.Configuration.ApplicationScopedSettingAttribute()]
                    [global::System.Diagnostics.DebuggerNonUserCodeAttribute()]
                    [global::System.Configuration.DefaultSettingValueAttribute("50")]
                    public int PageSize {
                        get {
                            return ((int)(this["PageSize"]));
                        }
                    }
            """.Replace("\r\n", "\n", StringComparison.Ordinal), designer, StringComparison.Ordinal);
        // A long value is split every 80 characters, as CodeDom does.
        Assert.Contains("[global::System.Configuration.DefaultSettingValueAttribute(\"<?xml version=\\\"1.0\\\" encoding=\\\"utf-16\\\"?>\\n<ArrayOfString xmlns:xsi=\\\"http://www.w3.o\" +\n            \"rg/2001/XMLSchema-instance", designer, StringComparison.Ordinal);
        Assert.Contains("[global::System.Configuration.SpecialSettingAttribute(global::System.Configuration.SpecialSetting.ConnectionString)]", designer, StringComparison.Ordinal);
        Assert.Contains("public global::System.Collections.Specialized.StringCollection RecentServers {", designer, StringComparison.Ordinal);

        var config = File.ReadAllText(Path.Combine(workspace.Root, "tools/Admin/App.config"));
        Assert.StartsWith("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<configuration>\n    <configSections>\n        <sectionGroup name=\"userSettings\"", config.Replace("\r\n", "\n", StringComparison.Ordinal), StringComparison.Ordinal);
        Assert.Contains("<!-- Kept as it is. -->", config, StringComparison.Ordinal);
        Assert.Contains("<section name=\"Tailspin.Intranet.Admin.Properties.Settings\" type=\"System.Configuration.ClientSettingsSection, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089\" allowExeDefinition=\"MachineToLocalUser\" requirePermission=\"false\" />", config, StringComparison.Ordinal);
        Assert.Contains("<add name=\"Tailspin.Intranet.Admin.Properties.Settings.IntranetDb\" connectionString=\"Data Source=sql01;Initial Catalog=Intranet;Integrated Security=True\" providerName=\"System.Data.SqlClient\" />", config, StringComparison.Ordinal);
        Assert.DoesNotContain("Removed", config, StringComparison.Ordinal);
        Assert.Contains("<value>C:\\Reports</value>", config, StringComparison.Ordinal);
        Assert.Contains("<setting name=\"PageSize\" serializeAs=\"String\">", config, StringComparison.Ordinal);
        Assert.Contains("<string>intranet-sql01</string>", config, StringComparison.Ordinal);
        // Indented like its neighbours.
        Assert.Contains("\n            <setting name=\"ShowArchived\" serializeAs=\"String\">\n                <value>False</value>\n            </setting>", config.Replace("\r\n", "\n", StringComparison.Ordinal), StringComparison.Ordinal);
        // In sync: nothing to write a second time.
        Assert.Empty(SettingsGenerator.Generate(new GenerateParams(Path.Combine(workspace.Root, "tools/Admin/Properties/Settings.settings"), workspace.Root)).Written);
    }

    [Fact]
    public async Task Evaluation_reports_the_DependentUpon_of_the_items()
    {
        using var workspace = LegacyWorkspace();
        var request = new EvaluateManyParams([new EvaluateParams("tools/Admin/Tailspin.Intranet.Admin.csproj")]);
        var project = (await ProjectEvaluator.EvaluateManyAsync(request, workspace.Root, default)).Projects[0];
        Assert.Null(project.Error);
        Assert.Equal(
            [
                new DependentFile("tools/Admin/Properties/Resources.Designer.cs", "tools/Admin/Properties/Resources.resx"),
                new DependentFile("tools/Admin/Properties/Settings.Designer.cs", "tools/Admin/Properties/Settings.settings"),
            ],
            project.DependentUpon);
    }

    /// <summary>The generated files build: a temporary SDK project with the resources, the legacy
    /// designer files and the settings designer (System.Configuration and System.Drawing from NuGet).</summary>
    [Fact]
    public async Task Generated_files_compile()
    {
        var (workspace, resx) = SdkProject("""Generator="PublicResXFileCodeGenerator" """);
        using var _ = workspace;
        var projectDir = Path.Combine(workspace.Root, "src/Contoso.Shop.Api");
        File.WriteAllText(Path.Combine(projectDir, "Contoso.Shop.Api.csproj"), """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
                <Nullable>enable</Nullable>
                <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
                <NoWarn>$(NoWarn);CA1416;NU1603;NU1903;NU1902</NoWarn>
              </PropertyGroup>
              <ItemGroup>
                <EmbeddedResource Update="Resources\SharedResource.resx" Generator="PublicResXFileCodeGenerator" />
                <PackageReference Include="System.Configuration.ConfigurationManager" Version="7.0.0" />
                <PackageReference Include="System.Drawing.Common" Version="7.0.0" />
                <!-- Non-string resources of an SDK project, as Visual Studio adds it. -->
                <PackageReference Include="System.Resources.Extensions" Version="8.0.0" />
              </ItemGroup>
            </Project>
            """);
        Assert.Single(ResxGenerator.Generate(new GenerateParams(resx, workspace.Root)).Written);
        // The legacy project's designers, generated elsewhere, then built in this project.
        using var legacy = LegacyWorkspace();
        var admin = Path.Combine(legacy.Root, "tools/Admin");
        ResxGenerator.Generate(new GenerateParams(Path.Combine(admin, "Properties/Resources.resx"), legacy.Root));
        SettingsGenerator.Generate(new GenerateParams(Path.Combine(admin, "Properties/Settings.settings"), legacy.Root));
        File.Copy(Path.Combine(admin, "Properties/Resources.Designer.cs"), Path.Combine(projectDir, "Legacy.Resources.Designer.cs"));
        File.Copy(Path.Combine(admin, "Properties/Settings.Designer.cs"), Path.Combine(projectDir, "Legacy.Settings.Designer.cs"));
        File.WriteAllText(Path.Combine(projectDir, "Use.cs"), """
            namespace Contoso.Shop.Api;
            public static class Use
            {
                public static string Texts() =>
                    Resources.SharedResource.CheckoutTitle + Resources.SharedResource.Error_NotFound
                    + Tailspin.Intranet.Admin.Properties.Resources.ReportsTitle
                    + Tailspin.Intranet.Admin.Properties.Settings.Default.ReportsFolder
                    + Tailspin.Intranet.Admin.Properties.Settings.Default.PageSize
                    + Tailspin.Intranet.Admin.Properties.Settings.Default.RecentServers.Count;
                public static object? Image() => Resources.SharedResource.Logo;
            }
            """);

        var start = new ProcessStartInfo("dotnet")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            WorkingDirectory = projectDir,
        };
        foreach (var argument in new[] { "build", "-nologo", "-v:q", "-clp:ErrorsOnly", projectDir })
            start.ArgumentList.Add(argument);
        start.Environment["DOTNET_CLI_TELEMETRY_OPTOUT"] = "1";
        start.Environment["MSBUILDDISABLENODEREUSE"] = "1";
        using var process = Process.Start(start)!;
        var output = process.StandardOutput.ReadToEndAsync();
        var errors = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync();
        Assert.True(process.ExitCode == 0, $"dotnet build failed:\n{await output}\n{await errors}");
    }
}
