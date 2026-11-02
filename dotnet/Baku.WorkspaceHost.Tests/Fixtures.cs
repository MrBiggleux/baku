namespace Baku.WorkspaceHost.Tests;

/// <summary>Temporary directory with files, deleted at the end of the test.</summary>
internal sealed class TempWorkspace : IDisposable
{
    public string Root { get; } = Directory.CreateTempSubdirectory("baku-host-").FullName;

    public string Write(string relative, string content)
    {
        var path = Path.Combine(Root, relative.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, content);
        return path;
    }

    public void Dispose()
    {
        try
        {
            Directory.Delete(Root, recursive: true);
        }
        catch (IOException)
        {
            // Best effort: the system cleans its temp folder.
        }
    }
}

/// <summary>
/// The fixture solution of the tests: SDK-style projects with multi-targeting, central package
/// management (<c>Directory.Packages.props</c>), shared properties (<c>Directory.Build.props</c>),
/// a project reference, and the same solution as <c>.sln</c> and <c>.slnx</c>.
/// </summary>
internal static class Fixture
{
    public static TempWorkspace Create()
    {
        var workspace = new TempWorkspace();
        workspace.Write("Directory.Build.props", """
            <Project>
              <PropertyGroup>
                <LangVersion>12.0</LangVersion>
                <Nullable>enable</Nullable>
              </PropertyGroup>
            </Project>
            """);
        workspace.Write("Directory.Packages.props", """
            <Project>
              <PropertyGroup>
                <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
              </PropertyGroup>
              <ItemGroup>
                <PackageVersion Include="Serilog" Version="4.1.0" />
                <PackageVersion Include="Dapper" Version="2.1.35" />
                <PackageVersion Include="System.Text.Json" Version="8.0.5" />
              </ItemGroup>
            </Project>
            """);
        workspace.Write("src/Contoso.Core/Contoso.Core.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFrameworks>net8.0;netstandard2.0</TargetFrameworks>
                <RootNamespace>Contoso</RootNamespace>
              </PropertyGroup>
              <ItemGroup>
                <PackageReference Include="Serilog" />
                <PackageReference Include="Dapper" VersionOverride="2.0.151" />
              </ItemGroup>
              <ItemGroup Condition="'$(TargetFramework)' == 'netstandard2.0'">
                <PackageReference Include="System.Text.Json" />
              </ItemGroup>
            </Project>
            """);
        workspace.Write("src/Contoso.Core/Order.cs", "namespace Contoso; public sealed record Order(int Id);");
        workspace.Write("src/Contoso.Core/readme.txt", "notes");
        workspace.Write("src/Contoso.App/Contoso.App.csproj", """
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <TargetFramework>net8.0</TargetFramework>
                <OutputType>Exe</OutputType>
                <AssemblyName>contoso</AssemblyName>
              </PropertyGroup>
              <ItemGroup>
                <ProjectReference Include="..\Contoso.Core\Contoso.Core.csproj" />
              </ItemGroup>
            </Project>
            """);
        workspace.Write("src/Contoso.App/Program.cs", "System.Console.WriteLine(1);");
        workspace.Write("Contoso.slnx", """
            <Solution>
              <Configurations>
                <Platform Name="Any CPU" />
                <Platform Name="x64" />
              </Configurations>
              <Folder Name="/Solution Items/">
                <File Path="Directory.Build.props" />
                <File Path="Directory.Packages.props" />
              </Folder>
              <Folder Name="/src/">
                <Project Path="src/Contoso.App/Contoso.App.csproj" />
                <Project Path="src/Contoso.Core/Contoso.Core.csproj" />
              </Folder>
            </Solution>
            """);
        workspace.Write("Contoso.sln", """

            Microsoft Visual Studio Solution File, Format Version 12.00
            # Visual Studio Version 17
            VisualStudioVersion = 17.0.31903.59
            MinimumVisualStudioVersion = 10.0.40219.1
            Project("{2150E333-8FDC-42A3-9474-1A3956D46DE8}") = "src", "src", "{8C4BA2C0-5F1A-4B8B-9C0C-5B0E5E7C1D10}"
            EndProject
            Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Contoso.Core", "src\Contoso.Core\Contoso.Core.csproj", "{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A01}"
            EndProject
            Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Contoso.App", "src\Contoso.App\Contoso.App.csproj", "{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A02}"
            EndProject
            Global
            	GlobalSection(SolutionConfigurationPlatforms) = preSolution
            		Debug|Any CPU = Debug|Any CPU
            		Release|Any CPU = Release|Any CPU
            	EndGlobalSection
            	GlobalSection(NestedProjects) = preSolution
            		{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A01} = {8C4BA2C0-5F1A-4B8B-9C0C-5B0E5E7C1D10}
            		{1E7B0E4E-6A0C-4E43-9E5E-2B7B1D5E0A02} = {8C4BA2C0-5F1A-4B8B-9C0C-5B0E5E7C1D10}
            	EndGlobalSection
            EndGlobal
            """);
        return workspace;
    }
}
