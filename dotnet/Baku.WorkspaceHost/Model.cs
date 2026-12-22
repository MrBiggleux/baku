// Messages of the protocol between Baku (src-tauri/src/dotnet_host.rs, baku-core `dotnet`) and
// the host, serialised in camelCase; absent values are omitted. Keep the Rust side aligned.

using System.Text.Json.Serialization;

namespace Baku.WorkspaceHost;

/// <summary>Result of <c>initialize</c>.</summary>
internal sealed record InitializeResult(
    string HostVersion,
    string RuntimeVersion,
    [property: JsonPropertyName("msbuild")] MsBuildInfo? MsBuild,
    [property: JsonPropertyName("msbuildError")] string? MsBuildError);

/// <summary>MSBuild found in the installed .NET SDK.</summary>
/// <param name="Version">MSBuild version (<c>17.8.43</c>).</param>
/// <param name="SdkVersion">.NET SDK version (<c>8.0.133</c>).</param>
/// <param name="Path">Directory of MSBuild (the SDK directory).</param>
internal sealed record MsBuildInfo(string Version, string SdkVersion, string Path);

/// <summary>Parameters of <c>solution/load</c>.</summary>
internal sealed record SolutionLoadParams(string Path);

/// <summary>Result of <c>solution/load</c>: the solution model of a <c>.sln</c> or <c>.slnx</c>.</summary>
/// <param name="Format"><c>sln</c> or <c>slnx</c>.</param>
/// <param name="Configurations">Solution configurations, <c>Debug|Any CPU</c>…</param>
internal sealed record SolutionResult(
    string Path,
    string Format,
    IReadOnlyList<SolutionFolder> Folders,
    IReadOnlyList<SolutionProject> Projects,
    IReadOnlyList<string> BuildTypes,
    IReadOnlyList<string> Platforms,
    IReadOnlyList<string> Configurations);

/// <summary>Solution folder.</summary>
/// <param name="Path">Folder path in the solution, <c>/src/Shared/</c>.</param>
/// <param name="Parent">Path of the parent folder, absent at the root.</param>
/// <param name="Files">Solution items, relative to the solution directory, <c>/</c> separators.</param>
internal sealed record SolutionFolder(string Path, string Name, string? Parent, IReadOnlyList<string> Files);

/// <summary>Project of a solution.</summary>
/// <param name="Path">Relative to the solution directory, <c>/</c> separators.</param>
/// <param name="Parent">Path of the solution folder, absent at the root.</param>
/// <param name="Dependencies">Projects it is built after, set in the solution (Visual Studio's
/// "Project Dependencies": <c>ProjectDependencies</c> of a <c>.sln</c>, <c>BuildDependency</c> of a
/// <c>.slnx</c>), relative to the solution directory; project references are not listed.</param>
internal sealed record SolutionProject(string Path, string Name, string? TypeId, string? Parent, IReadOnlyList<string>? Dependencies = null);

/// <summary>One project to evaluate.</summary>
/// <param name="Path">Absolute path, or relative to the solution directory (or the working directory).</param>
/// <param name="Configuration"><c>Debug</c>, <c>Release</c>…; the project's default when absent.</param>
/// <param name="Platform">MSBuild platform (<c>AnyCPU</c>); the project's default when absent.</param>
/// <param name="TargetFramework">Inner evaluation for this framework; outer evaluation when absent.</param>
internal sealed record EvaluateParams(string Path, string? Configuration = null, string? Platform = null, string? TargetFramework = null, string? SolutionPath = null);

/// <summary>Parameters of <c>project/evaluateMany</c>: values of the batch, overridden per project.</summary>
internal sealed record EvaluateManyParams(IReadOnlyList<EvaluateParams> Projects, string? Configuration = null, string? Platform = null, string? SolutionPath = null);

/// <summary>Result of <c>project/evaluateMany</c>, in the order of the request.</summary>
internal sealed record EvaluateManyResult(IReadOnlyList<EvaluatedProject> Projects, long DurationMs);

/// <summary>A package reference after evaluation.</summary>
/// <param name="Version">Version (or range) used: <c>VersionOverride</c>, <c>Version</c>, or the
/// central <c>PackageVersion</c>; absent when nothing defines it.</param>
/// <param name="Central">Version from central package management (<c>Directory.Packages.props</c>).</param>
/// <param name="Implicit">Added by the SDK (<c>IsImplicitlyDefined</c>), not written by the user.</param>
internal sealed record EvaluatedPackage(string Name, string? Version, bool Central, bool Implicit);

/// <summary>Counts of the main item types (absent for the outer evaluation of a multi-targeted
/// project: the SDK defines its default items in the inner, per-framework evaluations only).</summary>
internal sealed record ItemCounts(int Compile, int None, int Content);

/// <summary>An assembly or COM reference (<c>Reference</c>, <c>COMReference</c>, <c>COMFileReference</c>
/// items) written in a file of the workspace, not one the SDK adds (issue #65).</summary>
/// <param name="Include">As written (<c>System.Web</c>, <c>Newtonsoft.Json, Version=13.0.0.0, …</c>): what removes it.</param>
/// <param name="HintPath">Relative to the project directory, <c>/</c> separators.</param>
/// <param name="Com">A COM reference (legacy projects).</param>
/// <param name="InProject">Written in the project file (removable there), not in an import.</param>
internal sealed record EvaluatedAssembly(string Include, string? HintPath = null, bool Com = false, bool InProject = true);

/// <summary>Evaluated project (<c>project/evaluate</c>, an element of <c>project/evaluateMany</c>).</summary>
/// <param name="Path">Path as requested.</param>
/// <param name="Error">Why the evaluation failed; the other fields are then empty.</param>
/// <param name="TargetFrameworks">Every target framework (<c>TargetFrameworks</c>, or the single <c>TargetFramework</c>).</param>
/// <param name="TargetPath">Absolute path of the output assembly (<c>bin/Debug/net8.0/App.dll</c>); absent for
/// the outer evaluation of a multi-targeted project.</param>
/// <param name="ProjectReferences">Relative to the project directory, <c>/</c> separators.</param>
/// <param name="Imports">Imported files outside the SDK and the NuGet cache (<c>Directory.Build.props</c>,
/// <c>Directory.Packages.props</c>, files generated by restore…), absolute paths.</param>
internal sealed record EvaluatedProject(
    string Path,
    string? Error = null,
    string? Sdk = null,
    string? TargetFramework = null,
    IReadOnlyList<string>? TargetFrameworks = null,
    string? OutputType = null,
    string? ProjectTypeGuids = null,
    string? AssemblyName = null,
    string? TargetPath = null,
    string? RootNamespace = null,
    string? LangVersion = null,
    string? Nullable = null,
    IReadOnlyList<EvaluatedPackage>? PackageReferences = null,
    IReadOnlyList<string>? ProjectReferences = null,
    IReadOnlyList<EvaluatedAssembly>? AssemblyReferences = null,
    ItemCounts? Items = null,
    IReadOnlyList<string>? Imports = null,
    IReadOnlyList<DependentFile>? DependentUpon = null,
    long DurationMs = 0);

/// <summary>A file and its <c>DependentUpon</c> parent, relative to the solution directory (issue #61).</summary>
internal sealed record DependentFile(string File, string Parent);

// ── Project properties (issue #33): `project/properties`, `project/setProperties` ──────────

/// <summary>Parameters of <c>project/properties</c>.</summary>
/// <param name="Path">Project file: absolute, or relative to the solution directory (or the working directory).</param>
/// <param name="Names">Properties to read; the properties of the window when absent.</param>
internal sealed record PropertiesParams(string Path, string? SolutionPath = null, IReadOnlyList<string>? Names = null);

/// <summary>Where the value of a property comes from.</summary>
/// <param name="Kind"><c>project</c> (the project file), <c>import</c> (a file of the workspace:
/// <c>Directory.Build.props</c>…), <c>sdk</c> (the SDK, MSBuild or a NuGet package: a default),
/// <c>global</c> (a global property), <c>environment</c>, <c>none</c> (not defined).</param>
/// <param name="File">Absolute path of the file that defines it (<c>project</c>, <c>import</c>, <c>sdk</c>).</param>
/// <param name="Line">Line of the definition in <paramref name="File"/>, 1-based.</param>
/// <param name="Condition">Conditions of the definition (element and property group), joined with <c>and</c>.</param>
internal sealed record PropertyOrigin(string Kind, string? File = null, int? Line = null, string? Condition = null);

/// <summary>A property in one configuration.</summary>
/// <param name="Value">Evaluated value; absent when empty.</param>
/// <param name="Raw">Text written in the defining file (<c>$(DefineConstants);FOO</c>), for a
/// definition in a file of the workspace (project or import); what the window edits.</param>
internal sealed record PropertyValue(string? Value, string? Raw, PropertyOrigin Origin);

/// <summary>A property of the window: its value in the default configuration, and per
/// configuration for those that usually depend on it (<c>DefineConstants</c>, <c>Optimize</c>…).</summary>
internal sealed record PropertyInfo(
    string Name,
    string? Value,
    string? Raw,
    PropertyOrigin Origin,
    IReadOnlyDictionary<string, PropertyValue>? Configurations = null);

/// <summary>A project reference.</summary>
/// <param name="Path">Relative to the project directory, <c>/</c> separators, as written.</param>
/// <param name="InProject">Written in the project file (removable there), not in an import.</param>
internal sealed record ReferenceInfo(string Path, bool InProject);

/// <summary>A package of a legacy project's <c>packages.config</c>, or a <c>PackageReference</c>.</summary>
internal sealed record PackageInfo(string Name, string? Version, bool Central = false, bool Implicit = false);

/// <summary>Result of <c>project/properties</c>.</summary>
/// <param name="SdkStyle">An SDK-style project (<c>&lt;Project Sdk="…"&gt;</c>); legacy projects too can be edited.</param>
/// <param name="Configurations">Build types of the project (<c>Configurations</c>, or those its conditions name).</param>
/// <param name="Imports">Files of the workspace imported by the project (where a value may come from), absolute.</param>
/// <param name="PackagesConfig">Packages come from <c>packages.config</c> (legacy project).</param>
internal sealed record ProjectPropertiesResult(
    string Path,
    bool SdkStyle,
    string? Sdk,
    IReadOnlyList<string> Configurations,
    IReadOnlyList<PropertyInfo> Properties,
    IReadOnlyList<ReferenceInfo> ProjectReferences,
    IReadOnlyList<PackageInfo> Packages,
    bool PackagesConfig,
    IReadOnlyList<string> Imports,
    long DurationMs);

/// <summary>One property to write.</summary>
/// <param name="Value">New text (MSBuild syntax, as written in the file); <c>null</c> removes the definition.</param>
/// <param name="Configuration">Only for this build type (a conditioned property group); every
/// configuration when absent (the unconditioned definition, and those conditioned on a configuration).</param>
/// <param name="File">File to write to (the project or one of its imports); where the property is
/// defined (in the workspace) when absent, else the project file.</param>
internal sealed record PropertyChange(string Name, string? Value, string? Configuration = null, string? File = null);

/// <summary>Parameters of <c>project/setProperties</c>.</summary>
/// <param name="AddReferences">Project references to add: paths relative to the project directory, or absolute.</param>
/// <param name="RemoveReferences">Project references to remove (as in <see cref="ReferenceInfo.Path"/>).</param>
/// <param name="AddAssemblies">Assembly files to reference (issue #65): absolute, or relative to the project
/// directory; written as <c>&lt;Reference Include="Name"&gt;&lt;HintPath&gt;relative&lt;/HintPath&gt;</c>.</param>
/// <param name="RemoveAssemblies">Assembly or COM references to remove (as in <see cref="EvaluatedAssembly.Include"/>).</param>
internal sealed record SetPropertiesParams(
    string Path,
    IReadOnlyList<PropertyChange>? Changes = null,
    IReadOnlyList<string>? AddReferences = null,
    IReadOnlyList<string>? RemoveReferences = null,
    string? SolutionPath = null,
    IReadOnlyList<string>? AddAssemblies = null,
    IReadOnlyList<string>? RemoveAssemblies = null);

/// <summary>Result of <c>project/setProperties</c>: the files written, and the properties evaluated again.</summary>
internal sealed record SetPropertiesResult(IReadOnlyList<string> Written, ProjectPropertiesResult Properties);

// ── Properties of a file: `project/fileProperties`, `setFileProperties`, `includeFiles` ────

/// <summary>Parameters of <c>project/fileProperties</c>.</summary>
/// <param name="File">Relative to the project directory, or absolute.</param>
internal sealed record FilePropertiesParams(string Path, string File, string? SolutionPath = null);

/// <summary>Result of <c>project/fileProperties</c>.</summary>
/// <param name="File">Relative to the project directory, <c>/</c> separators.</param>
/// <param name="BuildAction">Type of its item (<c>Compile</c>, <c>EmbeddedResource</c>…); absent when the project does not include it.</param>
/// <param name="Actions">Build actions the project offers.</param>
/// <param name="CopyToOutputDirectory"><c>Never</c>, <c>Always</c>, <c>PreserveNewest</c>…; absent when not set.</param>
/// <param name="Generator">Custom tool (<c>PublicResXFileCodeGenerator</c>).</param>
/// <param name="LogicalName">Name set for the embedded resource, instead of the one of its path.</param>
/// <param name="DefaultManifestName">Name of the path, as an embedded resource; absent when it cannot be told.</param>
/// <param name="ManifestName">Name of the resource in the assembly, for an embedded resource.</param>
/// <param name="Origin">What includes the file: the project, an import, or the SDK's globs.</param>
internal sealed record FilePropertiesResult(
    string Project,
    string File,
    bool SdkStyle,
    string? BuildAction,
    IReadOnlyList<string> Actions,
    string? CopyToOutputDirectory,
    string? Generator,
    string? CustomToolNamespace,
    string? LogicalName,
    string? DefaultManifestName,
    string? ManifestName,
    string? DependentUpon,
    PropertyOrigin Origin);

/// <summary>Parameters of <c>project/setFileProperties</c>.</summary>
/// <param name="BuildAction">New build action; empty: out of the project; absent: unchanged.</param>
/// <param name="Metadata">Values to change among <see cref="FileProperties.Editable"/>; null or empty removes one.</param>
internal sealed record SetFilePropertiesParams(
    string Path,
    string File,
    string? BuildAction = null,
    IReadOnlyDictionary<string, string?>? Metadata = null,
    string? SolutionPath = null);

/// <summary>Result of <c>project/setFileProperties</c>: the files written, and the properties read again.</summary>
internal sealed record SetFilePropertiesResult(IReadOnlyList<string> Written, FilePropertiesResult Properties);

/// <summary>Parameters of <c>project/includeFiles</c>: files relative to the project directory, or absolute.</summary>
internal sealed record IncludeFilesParams(string Path, IReadOnlyList<string> Files, string? SolutionPath = null);

/// <summary>Result of <c>project/includeFiles</c>: the project when it was written (a classic one), and the files added to it.</summary>
internal sealed record IncludeFilesResult(IReadOnlyList<string> Written, IReadOnlyList<string> Included);

// ── Solution editing (issue #34): `solution/edit`, `solution/migrate` ─────────────────────

/// <summary>One change of a solution, applied in order by <c>solution/edit</c>.</summary>
/// <param name="Op"><c>addProject</c>, <c>removeProject</c>, <c>addFolder</c>, <c>renameFolder</c>,
/// <c>removeFolder</c>, <c>move</c>, <c>addFile</c>, <c>removeFile</c>, <c>setDependencies</c>.</param>
/// <param name="Project">Project file: relative to the solution directory (<c>/</c> or <c>\</c>), or absolute.</param>
/// <param name="Folder">Solution folder path, <c>/src/Shared/</c>.</param>
/// <param name="Name">New name of a folder (<c>renameFolder</c>).</param>
/// <param name="To">Destination folder of <c>move</c> and of an added project; the root when absent.</param>
/// <param name="File">Solution item (<c>addFile</c>, <c>removeFile</c>): relative to the solution directory, or absolute.</param>
/// <param name="Dependencies">Every project <c>Project</c> is built after (<c>setDependencies</c>).</param>
internal sealed record SolutionOperation(string Op, string? Project = null, string? Folder = null, string? Name = null, string? To = null, string? File = null, IReadOnlyList<string>? Dependencies = null);

/// <summary>Parameters of <c>solution/edit</c>.</summary>
internal sealed record SolutionEditParams(string Path, IReadOnlyList<SolutionOperation> Operations);

/// <summary>Parameters of <c>solution/migrate</c>: the <c>.sln</c> to write again as <c>.slnx</c> next to it.</summary>
internal sealed record SolutionMigrateParams(string Path);
