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
internal sealed record SolutionProject(string Path, string Name, string? TypeId, string? Parent);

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
    string? AssemblyName = null,
    string? TargetPath = null,
    string? RootNamespace = null,
    string? LangVersion = null,
    string? Nullable = null,
    IReadOnlyList<EvaluatedPackage>? PackageReferences = null,
    IReadOnlyList<string>? ProjectReferences = null,
    ItemCounts? Items = null,
    IReadOnlyList<string>? Imports = null,
    long DurationMs = 0);
