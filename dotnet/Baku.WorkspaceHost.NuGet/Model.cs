// Messages of the `nuget/*` methods (issue #35), serialised in camelCase, absent values omitted.
// Mirrored by src/lib/nuget/types.ts (the Rust side passes them through): keep both aligned.

namespace Baku.WorkspaceHost.NuGet;

/// <summary>An error answered to the client (JSON-RPC code and message).</summary>
internal sealed class NuGetException(int code, string message) : Exception(message)
{
    public const int InvalidParams = -32602;
    public const int InvalidData = -32002;
    /// <summary>No source answered (network, authentication…): the message says why.</summary>
    public const int SourceFailed = -32010;

    public int Code { get; } = code;
}

/// <summary>Parameters shared by the feed methods.</summary>
/// <param name="Root">Directory whose <c>nuget.config</c> hierarchy applies (the solution directory).</param>
/// <param name="Sources">Names of the sources to use; every enabled source when absent.</param>
internal record FeedParams(string Root, IReadOnlyList<string>? Sources = null);

// ── Sources ─────────────────────────────────────────────────────────────────────────────

/// <summary>A package source of <c>nuget.config</c>. Credentials never leave the host: only
/// whether some are configured.</summary>
internal sealed record SourceInfo(string Name, string Url, bool Enabled, bool Local, bool HasCredentials);

/// <summary>Result of <c>nuget/sources</c>.</summary>
/// <param name="ConfigFiles">Every <c>nuget.config</c> read, nearest first (solution, user, machine).</param>
/// <param name="GlobalPackagesFolder">Where <c>PackageReference</c> restores go.</param>
/// <param name="RepositoryPath">The <c>packages/</c> folder of <c>packages.config</c> projects.</param>
internal sealed record SourcesResult(
    IReadOnlyList<SourceInfo> Sources,
    IReadOnlyList<string> ConfigFiles,
    string GlobalPackagesFolder,
    string RepositoryPath);

// ── Search ──────────────────────────────────────────────────────────────────────────────

internal sealed record SearchParams(
    string Root,
    string Query,
    bool Prerelease = false,
    int Skip = 0,
    int Take = 25,
    IReadOnlyList<string>? Sources = null) : FeedParams(Root, Sources);

/// <summary>One package of a search (latest version matching the prerelease choice).</summary>
internal sealed record SearchPackage(
    string Id,
    string Version,
    string? Description,
    string? Authors,
    long? Downloads,
    string? IconUrl,
    bool Verified,
    string Source);

/// <summary>A source that failed (the others still answer).</summary>
internal sealed record SourceError(string Source, string Message);

/// <summary>Result of <c>nuget/search</c>: packages of every source, merged by id.</summary>
internal sealed record SearchResult(IReadOnlyList<SearchPackage> Packages, bool HasMore, IReadOnlyList<SourceError> Errors);

// ── Metadata (versions, latest, deprecation and vulnerabilities of installed versions) ────

internal sealed record MetadataRequest(string Id, IReadOnlyList<string>? Versions = null);

/// <param name="TargetFrameworks">Frameworks of the projects (<c>net8.0</c>, <c>net472</c>…): the
/// latest version each one can use is answered (<see cref="FrameworkLatest"/>).</param>
internal sealed record MetadataParams(
    string Root,
    IReadOnlyList<MetadataRequest> Packages,
    IReadOnlyList<string>? Sources = null,
    IReadOnlyList<string>? TargetFrameworks = null) : FeedParams(Root, Sources);

internal sealed record Vulnerability(int Severity, string? AdvisoryUrl);

internal sealed record Deprecation(IReadOnlyList<string> Reasons, string? Message, string? AlternateId, string? AlternateRange);

/// <summary>Deprecation and vulnerabilities of one version.</summary>
internal sealed record VersionState(string Version, Deprecation? Deprecation, IReadOnlyList<Vulnerability> Vulnerabilities);

/// <summary>Latest versions a project framework can use: those whose dependency groups fit it
/// (a package without group fits every framework). Absent when none fits.</summary>
internal sealed record FrameworkLatest(string TargetFramework, string? LatestStable, string? Latest);

/// <summary>Versions of a package (newest first, listed only), the state of the asked ones and,
/// per asked framework, the latest versions it can use.</summary>
internal sealed record PackageMetadata(
    string Id,
    IReadOnlyList<string> Versions,
    string? LatestStable,
    string? Latest,
    string? Source,
    IReadOnlyList<VersionState> States,
    string? Error = null,
    IReadOnlyList<FrameworkLatest>? Frameworks = null);

internal sealed record MetadataResult(IReadOnlyList<PackageMetadata> Packages);

// ── Details ─────────────────────────────────────────────────────────────────────────────

/// <param name="TargetFrameworks">Frameworks of the projects to install into (<c>net8.0</c>,
/// <c>net472</c>): their compatibility is answered.</param>
internal sealed record DetailsParams(
    string Root,
    string Id,
    string Version,
    IReadOnlyList<string>? TargetFrameworks = null,
    IReadOnlyList<string>? Sources = null) : FeedParams(Root, Sources);

internal sealed record DependencyInfo(string Id, string? Range);

internal sealed record DependencyGroupInfo(string TargetFramework, IReadOnlyList<DependencyInfo> Dependencies);

/// <param name="Compatible"><c>null</c>: the package declares no framework (it may still fit).</param>
/// <param name="Nearest">Group of the package used for this framework.</param>
internal sealed record Compatibility(string TargetFramework, bool? Compatible, string? Nearest);

internal sealed record DetailsResult(
    string Id,
    string Version,
    string? Title,
    string? Description,
    string? Authors,
    string? Owners,
    string? License,
    string? LicenseUrl,
    string? ProjectUrl,
    string? PackageUrl,
    bool RequireLicenseAcceptance,
    string? Published,
    long? Downloads,
    string? Tags,
    IReadOnlyList<DependencyGroupInfo> DependencyGroups,
    Deprecation? Deprecation,
    IReadOnlyList<Vulnerability> Vulnerabilities,
    IReadOnlyList<Compatibility> Compatibility,
    string Source);

// ── Installed packages of projects ──────────────────────────────────────────────────────

/// <param name="Projects">Absolute, or relative to the solution directory (else the working directory).</param>
internal sealed record ProjectsParams(IReadOnlyList<string> Projects, string? SolutionPath = null);

/// <summary>A package of a project.</summary>
/// <param name="Version">Requested version (or range): <c>VersionOverride</c>, <c>Version</c>, the
/// central <c>PackageVersion</c>, or the <c>packages.config</c> entry.</param>
/// <param name="Override">The version is a <c>VersionOverride</c> of central package management.</param>
/// <param name="Central">The version comes from <c>Directory.Packages.props</c>.</param>
/// <param name="Implicit">Added by the SDK, not editable.</param>
/// <param name="File">File where the version (or the reference) is written, absolute.</param>
/// <param name="Frameworks">Only for these frameworks (a conditioned reference of a multi-targeted project).</param>
internal sealed record InstalledPackage(
    string Id,
    string? Version,
    bool Override = false,
    bool Central = false,
    bool Implicit = false,
    string? File = null,
    IReadOnlyList<string>? Frameworks = null);

/// <param name="Path">As requested.</param>
/// <param name="Style"><c>packageReference</c>, <c>central</c> (central package management) or <c>packagesConfig</c>.</param>
/// <param name="TargetFrameworks">Short names, <c>net8.0</c>, <c>net472</c>.</param>
/// <param name="CentralFile">The <c>Directory.Packages.props</c> of a <c>central</c> project.</param>
internal sealed record ProjectPackages(
    string Path,
    string Style,
    IReadOnlyList<string> TargetFrameworks,
    IReadOnlyList<InstalledPackage> Packages,
    string? CentralFile = null,
    string? Error = null);

internal sealed record ProjectsResult(IReadOnlyList<ProjectPackages> Projects);

// ── Edits ───────────────────────────────────────────────────────────────────────────────

/// <summary>One change of one project.</summary>
/// <param name="Action"><c>install</c>, <c>update</c> or <c>uninstall</c>.</param>
/// <param name="Version">Version to install or update to (absent for <c>uninstall</c>).</param>
internal sealed record PackageOperation(string Project, string Action, string Id, string? Version = null);

internal sealed record EditParams(IReadOnlyList<PackageOperation> Operations, string? SolutionPath = null, IReadOnlyList<string>? Sources = null);

/// <summary>Something the user should know about an operation (not applied, partly applied…).</summary>
/// <param name="Code"><c>defined-in-import</c>, <c>not-installed</c>, <c>central-shared</c>,
/// <c>content-skipped</c>, <c>dependency-added</c>, <c>already-installed</c>.</param>
internal sealed record EditNote(string Project, string Id, string Code, string? Detail = null);

/// <summary>Result of <c>nuget/edit</c>.</summary>
/// <param name="Written">Files written, absolute.</param>
/// <param name="Restore"><c>PackageReference</c> projects to restore (<c>dotnet restore</c>); a
/// <c>packages.config</c> edit downloads its packages into the <c>packages/</c> folder itself.</param>
internal sealed record EditResult(
    IReadOnlyList<string> Written,
    IReadOnlyList<string> Restore,
    IReadOnlyList<EditNote> Notes);
