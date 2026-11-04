# Spike: compiling .NET Framework 4.8 solutions without Windows

Date: 2026-11-02 · Status: implemented by issue #37 (`crates/baku-core/src/dotnet/netfx.rs`; fix B
reads `project.assets.json`, `packages.config` packages are downloaded by Baku; since issue #69,
fix F points `VSToolsPath` at empty stand-ins of Visual Studio's targets instead of an empty value,
so that unconditional imports resolve) · Platform used:
Linux x64 (proxy for macOS), 4 vCPU, no Mono, no Visual Studio.

Question: can Baku offer a ".NET Framework compile check" on macOS with only the .NET SDK, on a real
solution (11 legacy non-SDK projects targeting v4.8, including an ASP.NET MVC 5 web application, an
EF6 EDMX model and a legacy WPF tool, plus SDK-style `net7.0-windows` WPF projects)?

**Answer: yes, for compilation.** Every C# project of the solution compiles to real
.NET Framework 4.8 assemblies with `dotnet msbuild`, provided Baku injects a few MSBuild files from
outside the repository (no change to the user's files). The only project that does not build is
the SQL Server database project (`.sqlproj`, SSDT). Running, testing and debugging still need
Windows.

## Results per project

| Project kind                                           | Specifics                                                                                                                      | Compiles? | With what                                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Class library, no packages                             | GAC framework refs only (`System.Configuration`…)                                                                              | ✅        | reference assemblies (A)                                                                                                                                              |
| Resource library                                       | 17 `.resx`, 5 cultures → satellite assemblies                                                                                  | ✅        | A + satellites with csc (C)                                                                                                                                           |
| Common libraries (×2)                                  | PackageReference (EF6, Web API client, MVC 5…), `.resx` with cultures                                                          | ✅        | A + package assets (B) + C                                                                                                                                            |
| EF6 model                                              | `.edmx` (`EntityDeploy`), T4-generated code checked in                                                                         | ✅        | A + B; EF 6.5 package ships its own `EntityDeploy` task: csdl/ssdl/msl embedded                                                                                       |
| EF6 Identity model, view models, services, repository  | PackageReference (Identity, OWIN, Magick.NET, Z.EF Plus…)                                                                      | ✅        | A + B (+ D for one file, see below)                                                                                                                                   |
| ASP.NET MVC 5 web app (`349c5851…` type GUID)          | `Microsoft.WebApplication.targets`, TypeScript targets (conditional), 9 770 `Content` items, `Microsoft.Net.Compilers.Toolset` | ✅        | A + B + `-p:VSToolsPath=` (web targets skipped, see below)                                                                                                            |
| Legacy WPF tool (`60dc8134…` type GUID, `WinExe`)      | XAML `Page` / `ApplicationDefinition`, MvvmLight                                                                               | ✅        | A + B + WinFX targets from the official SDK (E)                                                                                                                       |
| SDK-style `net7.0-windows` WPF resource library        | `UseWPF`, `Resource` images                                                                                                    | ✅        | `-p:EnableWindowsTargeting=true` + official SDK                                                                                                                       |
| SDK-style `net7.0-windows` WPF control library and app | `UseWPF`                                                                                                                       | ❌        | `MC3072` in one XAML file: a genuine source error (a property set on an element that does not have it), would fail on Windows too                                     |
| SQL Server database project (`.sqlproj`)               | SSDT                                                                                                                           | ❌        | `MSB4278`: `…/SSDT/Microsoft.Data.Tools.Schema.SqlTasks.targets` missing; out of scope (could use the MIT `Microsoft.Build.Sql` SDK only after migrating the project) |

Letters refer to the injected pieces below. Cross-platform SDK-style projects of the other
solutions (`net5.0`/`net7.0` web) are ordinary .NET builds and were not part of the question.

## What blocked, and the workaround

| #   | Symptom with plain `dotnet msbuild`                                                                                                  | Cause                                                                                                                                                                                            | Workaround Baku would inject                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | `MSB3644: The reference assemblies for .NETFramework,Version=v4.8 were not found`                                                    | No targeting pack outside Windows                                                                                                                                                                | `PackageReference Microsoft.NETFramework.ReferenceAssemblies 1.0.3` (`PrivateAssets=all`) in an injected props file. Also covers GAC framework assemblies (`System.Web`, `PresentationFramework`, `Microsoft.JScript`…).                                                                                                                                                                                                                      |
| B   | `CS0234`/`CS0246` for every NuGet type although `dotnet restore` succeeded                                                           | Legacy projects with PackageReference: VS resolves compile assets with `Microsoft.NuGet.targets` (`ResolveNuGetPackageAssets`), which the .NET SDK does not ship                                 | Import the SDK's `Microsoft.PackageDependencyResolution.targets` (task `ResolvePackageAssets`) for non-SDK projects, with 4 empty stub targets, `TargetFramework=net48` alias and 2 properties. Works, including copy-local. **Uses SDK internals**: must be tested per SDK band (the tasks folder is `tools/net8.0/` for SDK 8). Sturdier alternative: Baku reads `project.assets.json` itself and generates `<Reference HintPath=…>` items. |
| C   | `MSB4062: The "Microsoft.Build.Tasks.AL" task could not be loaded`, then `MSB3030` copying `xx/*.resources.dll`                      | Satellite assemblies use AL.exe; .NET MSBuild has no AL. `GenerateSatelliteAssembliesForCore=true` only skips it: the csc-based replacement lives in `Microsoft.NET.Sdk.targets`, SDK-style only | `GenerateSatelliteAssembliesForCore=true` + a copy of the SDK's `CoreGenerateSatelliteAssemblies` target (csc + `AssemblyCultureAttribute`).                                                                                                                                                                                                                                                                                                  |
| D   | `CS2001: Source file '…/HomeFilter.cs' could not be found` (file on disk: `HomeFIlter.cs`)                                           | Case mismatch between the project and the file; harmless on Windows                                                                                                                              | Linux only (macOS APFS is case-insensitive by default). Inline task replacing a missing `Compile` item by its case-insensitive match, with a warning. On macOS: nothing to do, but Baku could warn.                                                                                                                                                                                                                                           |
| E   | `CS0103: The name 'InitializeComponent' does not exist`, `CS5001: Program does not contain a static 'Main'`                          | Legacy WPF: no `Microsoft.WinFX.targets` (XAML markup compiler)                                                                                                                                  | Import `$(MSBuildSDKsPath)/Microsoft.NET.Sdk.WindowsDesktop/targets/Microsoft.WinFX.targets` when the WPF project type GUID is present. Then `MC1000`/`MC2000: Could not find assembly 'System.Web…'`: the markup compiler loads indirect dependencies VS finds in the GAC; pass RAR's `ReferenceDependencyPaths` to `MarkupCompilePass1/2` only.                                                                                             |
| F   | `MSB4019` on `$(VSToolsPath)\WebApplications\Microsoft.WebApplication.targets` (web app)                                             | VS-only targets                                                                                                                                                                                  | `-p:VSToolsPath=` (empty global property: the project's own default is ignored and the conditional import is skipped). These targets add nothing to compilation (publish, `_PublishedWebsites`, `MvcBuildViews` / `aspnet_compiler`).                                                                                                                                                                                                         |
| G   | `MSB4019` `Microsoft.NET.Sdk.WindowsDesktop.targets` not found for `net7.0-windows` WPF/WinForms, even with `EnableWindowsTargeting` | The **source-built** SDK of Linux distributions (here Ubuntu's `/usr/lib/dotnet`) omits WindowsDesktop                                                                                           | Use Microsoft's official SDK (always the case on macOS: installer, `dotnet-install`, Homebrew cask). With it, `EnableWindowsTargeting=true` restores the WindowsDesktop targeting pack and **XAML compiles on non-Windows**.                                                                                                                                                                                                                  |

Tried and rejected for the web app: `VSToolsPath` pointing to the NuGet package
`MSBuild.Microsoft.VisualStudio.Web.targets` 14.0.0.3. `Build` succeeds (the build path only uses
plain MSBuild tasks) but `Clean`/`Rebuild` fail with
`MSB4062: The "CheckPathAttributes" task could not be loaded … Microsoft.Build.Utilities.v4.0`
(VS 2015 tasks compiled for .NET Framework MSBuild). It is also a licence problem (below). Skipping
the targets (F) is simpler and gives the same compile result.

Not blocking, but worth knowing:

- **Restore**: all projects already use PackageReference, so `dotnet restore` (the .NET SDK's NuGet)
  works on the legacy projects; the `.sqlproj` is skipped with `NU1503`. No `packages.config` here.
  For `packages.config` projects, `dotnet msbuild -t:restore -p:RestorePackagesConfig=true` is the
  route to test next (not exercised by this solution); their `HintPath` references then work
  without fix B.
- **Private feeds**: the solution's `nuget.config` lists nuget.org plus an authenticated vendor feed;
  restore succeeded. Baku must surface `NU1301` (feed unreachable) clearly, and let the user restore
  with nuget.org only when the private packages are not needed by the projects being checked.
- **GAC-only, non-framework references** (`Microsoft.Office.Interop.Excel`, `System.Data.SqlServerCe`
  without `HintPath`) are not in the reference assemblies. Here the code does not use them, so the
  build succeeds; code that does would get `CS0246` and needs the DLL (copied from a Windows
  machine, or a NuGet equivalent) via an injected `HintPath`.
- **Razor views** are not compiled (same as a default VS build: `MvcBuildViews=false`). Checking
  them would need `aspnet_compiler` (Windows) or a Razor-to-C# generator.
- **T4** (`TextTemplatingFileGenerator`) and EDMX code generation are design-time: generated files
  are checked in and compile. Regenerating them on macOS is out of scope.
- **TypeScript** targets are imported only `Condition="Exists(…)"`: silently skipped.
- `Microsoft.Net.Compilers.Toolset` (package-provided csc) works under .NET MSBuild.
- Writes stay outside the repository: `BaseIntermediateOutputPath` from the injected props,
  `OutputPath`/`OutDir` from `CustomBeforeMicrosoftCommonTargets` (`Directory.Build.targets` is
  imported too late: `TargetPath` would still point to the project's `bin\`).

## Timings (Linux, 4 vCPU, official SDK 8.0.427, whole solution, `-m`)

| Step                                               | Time   | Notes                                                                                                  |
| -------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| Cold restore (empty package folder and HTTP cache) | 12.8 s | 197 MB downloaded, 892 MB in the package folder (Magick.NET alone 315 MB, reference assemblies 133 MB) |
| Warm restore                                       | 1.8 s  |                                                                                                        |
| Cold build, 11 C# projects                         | 11.2 s |                                                                                                        |
| No-op build                                        | 4.9 s  |                                                                                                        |
| Recompile the web app only (≈ 220 C# files)        | 4.3 s  |                                                                                                        |

## What Baku would inject

Three files generated by Baku (in its cache, never in the repository) passed as global
properties; the user's projects are untouched:

```text
dotnet msbuild <project or each project of the .sln except .sqlproj> -restore -m
  -p:Configuration=Debug -p:VSToolsPath=
  -p:BakuOut=<cache>/<solution-hash>
  -p:DirectoryBuildPropsPath=<cache>/netfx.props                    # A, C (+ obj redirect)
  -p:CustomBeforeMicrosoftCommonTargets=<cache>/netfx.before.targets # bin redirect
  -p:CustomAfterMicrosoftCommonTargets=<cache>/netfx.after.targets   # B, C, D, E
```

Caveats: `DirectoryBuildPropsPath` replaces the solution's own `Directory.Build.props`; Baku must
import it from its file when one exists (same for `CustomBefore/After…` if the solution already
uses them). Build output is parsed with a binary log / logger as planned for the Error List.

<details>
<summary>The files used in this spike</summary>

`netfx.props`:

```xml
<Project>
  <PropertyGroup>
    <BaseIntermediateOutputPath>$(BakuOut)/obj/$(MSBuildProjectName)/</BaseIntermediateOutputPath>
    <GenerateSatelliteAssembliesForCore>true</GenerateSatelliteAssembliesForCore>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.NETFramework.ReferenceAssemblies" Version="1.0.3" PrivateAssets="all" />
  </ItemGroup>
</Project>
```

`netfx.before.targets`:

```xml
<Project>
  <PropertyGroup>
    <OutputPath>$(BakuOut)/bin/$(MSBuildProjectName)/</OutputPath>
    <OutDir>$(OutputPath)</OutDir>
  </PropertyGroup>
</Project>
```

`netfx.after.targets`:

```xml
<Project>
  <!-- B. PackageReference compile assets for legacy projects (SDK's ResolvePackageAssets). -->
  <PropertyGroup Condition="'$(UsingMicrosoftNETSdk)' != 'true'">
    <MicrosoftNETBuildTasksDirectory>$(MSBuildExtensionsPath)/Sdks/Microsoft.NET.Sdk/tools/net8.0/</MicrosoftNETBuildTasksDirectory>
    <MicrosoftNETBuildTasksAssembly>$(MicrosoftNETBuildTasksDirectory)Microsoft.NET.Build.Tasks.dll</MicrosoftNETBuildTasksAssembly>
    <DefaultImplicitPackages>Microsoft.NETCore.App;NETStandard.Library</DefaultImplicitPackages>
    <_DotNetAppHostExecutableNameWithoutExtension>apphost</_DotNetAppHostExecutableNameWithoutExtension>
  </PropertyGroup>
  <Import Project="$(MSBuildExtensionsPath)/Sdks/Microsoft.NET.Sdk/targets/Microsoft.PackageDependencyResolution.targets"
          Condition="'$(UsingMicrosoftNETSdk)' != 'true' and Exists('$(ProjectAssetsFile)')" />
  <Target Name="ProcessFrameworkReferences" />
  <Target Name="_DefaultMicrosoftNETPlatformLibrary" />
  <Target Name="_ComputePackageReferencePublish" />
  <Target Name="ResolveRuntimePackAssets" />
  <Target Name="BakuSetTargetFrameworkAlias" BeforeTargets="ResolvePackageAssets"
          Condition="'$(UsingMicrosoftNETSdk)' != 'true' and '$(TargetFramework)' == ''">
    <PropertyGroup>
      <TargetFramework>net$(TargetFrameworkVersion.TrimStart('v').Replace('.', ''))</TargetFramework>
    </PropertyGroup>
  </Target>

  <!-- E. Legacy WPF: XAML markup compiler from the official SDK. -->
  <Import Project="$(MSBuildSDKsPath)/Microsoft.NET.Sdk.WindowsDesktop/targets/Microsoft.WinFX.targets"
          Condition="'$(UsingMicrosoftNETSdk)' != 'true' and $(ProjectTypeGuids.ToLowerInvariant().Contains('60dc8134-eba5-43b8-bcc9-bb4bc16c2548')) and Exists('$(MSBuildSDKsPath)/Microsoft.NET.Sdk.WindowsDesktop/targets/Microsoft.WinFX.targets')" />
  <Target Name="BakuMarkupDeps" Condition="'@(ReferenceDependencyPaths)' != ''">
    <ItemGroup>
      <_BakuMarkupDeps Include="@(ReferenceDependencyPaths)" Exclude="@(ReferencePath)" />
      <ReferencePath Include="@(_BakuMarkupDeps)" />
    </ItemGroup>
  </Target>
  <Target Name="BakuMarkupDepsPass1" BeforeTargets="MarkupCompilePass1" DependsOnTargets="BakuMarkupDeps" />
  <Target Name="BakuMarkupDepsPass2" BeforeTargets="MarkupCompilePass2" DependsOnTargets="BakuMarkupDeps;BakuMarkupDepsReAdd" />
  <Target Name="BakuMarkupDepsReAdd"><ItemGroup><ReferencePath Include="@(_BakuMarkupDeps)" Exclude="@(ReferencePath)" /></ItemGroup></Target>
  <Target Name="BakuMarkupDepsRemove1" AfterTargets="MarkupCompilePass1"><ItemGroup><ReferencePath Remove="@(_BakuMarkupDeps)" /></ItemGroup></Target>
  <Target Name="BakuMarkupDepsRemove2" AfterTargets="MarkupCompilePass2"><ItemGroup><ReferencePath Remove="@(_BakuMarkupDeps)" /></ItemGroup></Target>

  <!-- D. Case-sensitive file systems only: an inline RoslynCodeTaskFactory task (BakuFixCase) run
       BeforeTargets="CoreCompile" replaces each missing Compile item by its case-insensitive match
       and logs a warning (omitted here: ~30 lines of C#). -->

  <!-- C. Satellite assemblies with csc instead of AL.exe (copy of the SDK's CoreGenerateSatelliteAssemblies). -->
  <Target Name="BakuGenerateSatelliteAssemblies" AfterTargets="GenerateSatelliteAssemblies"
          Inputs="$(MSBuildAllProjects);@(_SatelliteAssemblyResourceInputs);$(IntermediateOutputPath)$(TargetName)$(TargetExt)"
          Outputs="$(IntermediateOutputPath)%(Culture)\$(TargetName).resources.dll"
          Condition="'@(_SatelliteAssemblyResourceInputs)' != '' and '$(GenerateSatelliteAssembliesForCore)' == 'true'">
    <MakeDir Directories="@(_SatelliteAssemblyResourceInputs->'$(IntermediateOutputPath)%(Culture)')" />
    <PropertyGroup>
      <_BakuSatInfo>$(IntermediateOutputPath)%(_SatelliteAssemblyResourceInputs.Culture)\$(TargetName).resources.cs</_BakuSatInfo>
      <_BakuSatOut>$(IntermediateOutputPath)%(_SatelliteAssemblyResourceInputs.Culture)\$(TargetName).resources.dll</_BakuSatOut>
    </PropertyGroup>
    <ItemGroup>
      <_BakuSatAttr Remove="@(_BakuSatAttr)" />
      <_BakuSatAttr Include="System.Reflection.AssemblyCultureAttribute">
        <_Parameter1>%(_SatelliteAssemblyResourceInputs.Culture)</_Parameter1>
      </_BakuSatAttr>
    </ItemGroup>
    <WriteCodeFragment AssemblyAttributes="@(_BakuSatAttr)" Language="C#" OutputFile="$(_BakuSatInfo)" />
    <Csc Resources="@(_SatelliteAssemblyResourceInputs)" Sources="$(_BakuSatInfo)" OutputAssembly="$(_BakuSatOut)"
         References="@(ReferencePath)" NoConfig="true" NoLogo="true" TargetType="Library"
         ToolExe="$(CscToolExe)" ToolPath="$(CscToolPath)" UseSharedCompilation="true" />
  </Target>
</Project>
```

</details>

## Licences

| Component                                                                                                  | How Baku would use it                                        | Licence                                                                         | Status                      |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------- |
| `Microsoft.NETFramework.ReferenceAssemblies` (+ `.net48`) 1.0.3                                            | Restored from nuget.org into the user's package folder       | MIT (licence URL: github.com/Microsoft/dotnet LICENSE)                          | ✅                          |
| .NET SDK (MSBuild, `Microsoft.NET.Build.Tasks`, `Microsoft.NET.Sdk.WindowsDesktop`/PresentationBuildTasks) | Already installed by the user; Baku only imports its targets | MIT                                                                             | ✅                          |
| EntityFramework 6.5 (`EntityDeploy` task in the package)                                                   | The user's own dependency                                    | MIT                                                                             | ✅                          |
| `MSBuild.Microsoft.VisualStudio.Web.targets`                                                               | Not needed (web targets skipped)                             | None declared; third-party repackaging of Visual Studio 2015 files (VS licence) | ⛔ never bundle or download |
| SSDT targets (`.sqlproj`)                                                                                  | Not used                                                     | Visual Studio licence                                                           | ⛔                          |

Baku itself would ship only its own generated props/targets (MIT, ours). To add to
[licenses.md](../licenses.md) when the feature is built.

## Limits

- **Compile only.** The output is real .NET Framework IL, but running it, unit tests
  (vstest/NUnit on .NET Framework), debugging and IIS Express need Windows (Mono is deprecated and
  was not considered).
- Not checked: Razor views, `.sqlproj`, publish/web.config transforms, COM references
  (`COMReference` needs `tlbimp`/`ResolveComReference`: Windows), C++/CLI, WCF service references
  regeneration, code signing with certificate stores.
- Fix B relies on internal SDK targets: pin the supported SDK bands and cover them with a test
  fixture (a tiny legacy project with one PackageReference, a culture `.resx`, a WPF window).
- Linux distro SDKs (source-built) cannot build WPF/WinForms; macOS is unaffected (official SDK).

## Recommendation

1. **Ship ".NET Framework compile check" on macOS (and Linux)** as an opt-in build mode, used
   automatically when no Visual Studio Build Tools are found: run `dotnet msbuild -restore` with the
   injected files above, skip `.sqlproj` (and other unsupported project types) with a clear
   message, parse errors into the Error List. Label it "Compile check" — not "Build" — and say
   what is not covered (views, run, tests).
2. Implement fix B in Baku (read `project.assets.json`, generate references) rather than relying on
   SDK internals if the SDK-internal route breaks on SDK 9/10; keep fixes A, C, E, F as injected
   MSBuild.
3. Diagnostics worth adding on any OS: case mismatches between project items and files (D),
   unresolved GAC-only references, missing SDK WindowsDesktop component.
4. **Follow-up: "remote build on a Windows machine".** For a full build, tests and publish, let
   Baku run the same build on a Windows host the user owns (SSH to a Windows box with VS Build
   Tools or a Windows VM/Parallels, or a CI runner), syncing the working tree with `git`/`rsync`,
   running `msbuild /bl`, and bringing back the binary log for the Error List. Licensing stays
   with the user's own Windows / Build Tools installation; Baku redistributes nothing from
   Microsoft.
