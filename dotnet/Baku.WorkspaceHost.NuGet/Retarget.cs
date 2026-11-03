using NuGet.Configuration;
using NuGet.Frameworks;
using NuGet.Packaging;
using NuGet.Packaging.Core;
using NuGet.Protocol.Core.Types;
using NuGet.Versioning;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>
/// Packages against the new frameworks of a retargeting (issue #36):
/// <list type="bullet">
/// <item><c>nuget/frameworkCheck</c>: for each installed package, whether it has assets for the
/// new frameworks (read from the extracted package when it is restored, else from the dependency
/// groups of the feed), only through <c>AssetTargetFallback</c> (.NET Framework assets in a .NET
/// project, warning NU1701), or not at all; the newest version that does; for a platform package
/// versioned with .NET (<c>Microsoft.Extensions.*</c>, EF Core…) the version that matches the
/// new .NET; for <c>packages.config</c>, whether Visual Studio would ask to reinstall it;</item>
/// <item><c>nuget/retargetConfig</c> (called by the host after writing the frameworks): the
/// <c>targetFramework</c> of every <c>packages.config</c> entry, and
/// <c>requireReinstallation="true"</c> on the packages whose assets for the new framework differ
/// from those for the old one, as Visual Studio does.</item>
/// </list>
/// </summary>
internal static class Retarget
{
    private const int Parallelism = 8;

    /// <summary>Frameworks NuGet falls back to for .NET (Core) and .NET Standard 2.0+ projects
    /// (<c>AssetTargetFallback</c> of the .NET SDK).</summary>
    private static readonly NuGetFramework[] FallbackFrameworks =
        new[] { "net461", "net462", "net47", "net471", "net472", "net48", "net481" }.Select(NuGetFramework.Parse).ToArray();

    /// <summary>Packages released with each .NET version (their major version is .NET's).</summary>
    private static readonly string[] PlatformPrefixes =
    [
        "Microsoft.Extensions.", "Microsoft.AspNetCore.", "Microsoft.EntityFrameworkCore", "Microsoft.Data.Sqlite",
        "System.Text.Json", "System.Text.Encodings.Web", "System.Net.Http.Json", "System.Diagnostics.DiagnosticSource",
    ];

    // ── Check ───────────────────────────────────────────────────────────────────────────

    public static async Task<FrameworkCheckResult> CheckAsync(FrameworkCheckParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        if (request.Projects is null)
            throw new NuGetException(NuGetException.InvalidParams, "missing projects");
        var read = await Task.Run(
            () => Projects.Read(new ProjectsParams(request.Projects.Select(p => p.Path).ToList(), request.SolutionPath), baseDirectory, cancellationToken),
            cancellationToken).ConfigureAwait(false);
        var root = string.IsNullOrWhiteSpace(request.Root) ? baseDirectory : request.Root;
        var settings = Feeds.Settings(root);
        var globalFolder = SettingsUtility.GetGlobalPackagesFolder(settings);
        // The packages/ folder of packages.config projects, as the edits find it (PackagesConfig.Session).
        var solutionDirectory = request.SolutionPath is not null ? Path.GetDirectoryName(Path.GetFullPath(request.SolutionPath)) : null;
        PackagePathResolver Resolver(string project) =>
            new(Feeds.RepositoryPath(settings, solutionDirectory ?? Path.GetDirectoryName(Projects.Resolve(project, request.SolutionPath, baseDirectory))!));
        var repositories = Feeds.Repositories(settings, request.Sources);

        // First what the disk tells (restored packages), then the feeds for what remains.
        var work = new List<(int Project, InstalledPackage Package, NuGetVersion? Version, List<NuGetFramework> Targets, List<NuGetFramework>? Local)>();
        for (var i = 0; i < read.Projects.Count; i++)
        {
            var project = read.Projects[i];
            if (project.Error is not null)
                continue;
            var asked = request.Projects[i];
            foreach (var package in project.Packages.Where(p => !p.Implicit))
            {
                var version = Version(package.Version);
                var targets = Targets(asked.Frameworks, package.Frameworks);
                var local = version is null ? null : project.Style == "packagesConfig"
                    ? Groups(Resolver(asked.Path).GetInstalledPath(new PackageIdentity(package.Id, version)))
                    : Groups(Path.Combine(globalFolder, package.Id.ToLowerInvariant(), version.ToNormalizedString().ToLowerInvariant()));
                work.Add((i, package, version, targets, local));
            }
        }

        using var cache = new SourceCacheContext();
        using var gate = new SemaphoreSlim(Parallelism);
        var remote = new Dictionary<string, Task<(Feeds.Versions? Versions, string? Error)>>(StringComparer.OrdinalIgnoreCase);
        Task<(Feeds.Versions?, string?)> Remote(string id)
        {
            lock (remote)
            {
                if (remote.TryGetValue(id, out var task))
                    return task;
                remote[id] = task = Task.Run(async () =>
                {
                    await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
                    try
                    {
                        return ((Feeds.Versions?)await Feeds.VersionsAsync(repositories, cache, id, cancellationToken).ConfigureAwait(false), (string?)null);
                    }
                    catch (NuGetException e)
                    {
                        return (null, e.Message);
                    }
                    finally
                    {
                        gate.Release();
                    }
                }, cancellationToken);
                return task;
            }
        }

        var checkedPackages = new List<CheckedPackage>[read.Projects.Count];
        for (var i = 0; i < checkedPackages.Length; i++)
            checkedPackages[i] = [];
        var results = await Task.WhenAll(work.Select(async item =>
        {
            var (index, package, version, targets, local) = item;
            var previous = request.Projects[index].Previous ?? [];
            var style = read.Projects[index].Style;
            CheckedPackage Result(string status, string? error = null, IReadOnlyList<string>? frameworks = null, string? nearest = null, string? update = null, string? aligned = null, bool reinstall = false) =>
                new(package.Id, package.Version, status, frameworks, nearest, update, aligned, reinstall, package.Central, package.File, error);
            if (version is null)
                return (index, Result("unknown", "version"));
            if (targets.Count == 0)
                return (index, Result("condition", frameworks: package.Frameworks));

            var alignedCandidate = AlignedMajor(package.Id, version, previous, request.Projects[index].Frameworks);
            Feeds.Versions? versions = null;
            string? error = null;
            List<NuGetFramework>? groups = local;
            if (local is null)
            {
                (versions, error) = await Remote(package.Id).ConfigureAwait(false);
                var installed = versions?.All.FirstOrDefault(m => m.Identity.Version == version);
                groups = installed is null ? null : DeclaredGroups(installed);
                if (groups is null)
                    return (index, Result("unknown", error ?? (versions is null ? "not-found" : "no-groups")));
            }
            var assessed = targets.Select(t => (Target: t, Result: Assess(t, groups!))).ToList();
            var status = assessed.Any(a => a.Result.Status == "incompatible") ? "incompatible"
                : assessed.Any(a => a.Result.Status == "fallback") ? "fallback"
                : "compatible";
            var problems = assessed.Where(a => a.Result.Status != "compatible").Select(a => a.Target.GetShortFolderName()).ToList();
            var nearest = assessed.Count == 1 ? assessed[0].Result.Nearest : null;

            string? update = null;
            string? aligned = null;
            if (status != "compatible" || alignedCandidate is not null)
            {
                if (versions is null && error is null)
                    (versions, error) = await Remote(package.Id).ConfigureAwait(false);
                var newer = (versions?.All ?? [])
                    .Where(m => m.Identity.Version > version && (version.IsPrerelease || !m.Identity.Version.IsPrerelease))
                    .OrderByDescending(m => m.Identity.Version)
                    .ToList();
                if (status != "compatible")
                    update = newer.FirstOrDefault(m => DeclaredGroups(m) is { } g && targets.All(t => Assess(t, g).Status == "compatible"))
                        ?.Identity.Version.ToNormalizedString();
                else
                    aligned = newer.FirstOrDefault(m => m.Identity.Version.Major == alignedCandidate && !m.Identity.Version.IsPrerelease)
                        ?.Identity.Version.ToNormalizedString();
            }

            var reinstall = style == "packagesConfig" && local is not null && previous.Count > 0
                && NeedsReinstall(local, NuGetFramework.Parse(previous[0]), targets[0]);
            return (index, Result(status, status != "compatible" && update is null ? error : null, problems.Count > 0 ? problems : null, nearest, update, aligned, reinstall));
        })).ConfigureAwait(false);
        foreach (var (index, result) in results)
            checkedPackages[index].Add(result);

        return new FrameworkCheckResult(read.Projects.Select((p, i) => new CheckedProject(
            request.Projects[i].Path,
            p.Style,
            checkedPackages[i].OrderBy(c => c.Id, StringComparer.OrdinalIgnoreCase).ToList(),
            p.Error)).ToList());
    }

    /// <summary>The frameworks a reference applies to: all of them, or those of its condition
    /// that remain (a reference conditioned on a framework that goes is reported).</summary>
    private static List<NuGetFramework> Targets(IReadOnlyList<string> frameworks, IReadOnlyList<string>? conditioned) =>
        frameworks
            .Where(f => conditioned is null || conditioned.Contains(f, StringComparer.OrdinalIgnoreCase))
            .Select(NuGetFramework.Parse)
            .Where(f => !f.IsUnsupported)
            .ToList();

    private static NuGetVersion? Version(string? text)
    {
        if (NuGetVersion.TryParse(text ?? "", out var version))
            return version;
        return VersionRange.TryParse(text ?? "", out var range) ? range.MinVersion : null;
    }

    /// <summary>Frameworks of the asset folders of an extracted package (<c>lib</c>, <c>ref</c>,
    /// <c>build</c>, <c>buildTransitive</c>); null when the folder is not there.</summary>
    internal static List<NuGetFramework>? Groups(string? folder)
    {
        if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder))
            return null;
        try
        {
            using var reader = new PackageFolderReader(folder);
            return reader.GetLibItems()
                .Concat(reader.GetReferenceItems())
                .Concat(reader.GetBuildItems())
                .Concat(reader.GetItems("buildTransitive"))
                .Select(g => g.TargetFramework)
                .Distinct()
                .ToList();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or global::NuGet.Packaging.Core.PackagingException)
        {
            return null;
        }
    }

    /// <summary>Frameworks a feed declares for a version (its dependency groups); null when it declares none.</summary>
    private static List<NuGetFramework>? DeclaredGroups(IPackageSearchMetadata package)
    {
        var groups = package.DependencySets.Select(g => g.TargetFramework).Where(f => !f.IsUnsupported).ToList();
        return groups.Count == 0 ? null : groups;
    }

    internal sealed record Assessment(string Status, string? Nearest);

    /// <summary>Whether a framework gets assets from a package whose folders target <paramref name="groups"/>.</summary>
    internal static Assessment Assess(NuGetFramework target, IReadOnlyList<NuGetFramework> groups)
    {
        if (groups.Count == 0 || groups.Any(g => g.IsAny || g.IsAgnostic))
            return new Assessment("compatible", groups.Count == 0 ? null : "any");
        var nearest = NuGetFrameworkUtility.GetNearest(groups, target, g => g);
        if (nearest is not null)
            return new Assessment("compatible", nearest.GetShortFolderName());
        // AssetTargetFallback: the first of the fallback frameworks that has assets.
        if (UsesFallback(target))
        {
            foreach (var fallback in FallbackFrameworks)
            {
                if (NuGetFrameworkUtility.GetNearest(groups, fallback, g => g) is { } through)
                    return new Assessment("fallback", through.GetShortFolderName());
            }
        }
        return new Assessment("incompatible", null);
    }

    private static bool UsesFallback(NuGetFramework target) =>
        (target.Framework == FrameworkConstants.FrameworkIdentifiers.NetCoreApp || target.Framework == FrameworkConstants.FrameworkIdentifiers.NetStandard)
        && target.Version >= new Version(2, 0);

    /// <summary>Major version of a platform package matching the new .NET (<c>Microsoft.Extensions.Logging 8.0.1</c>
    /// on <c>net8.0</c> → 10 on <c>net10.0</c>); null when it does not apply.</summary>
    internal static int? AlignedMajor(string id, NuGetVersion version, IReadOnlyList<string> previous, IReadOnlyList<string> next)
    {
        if (!PlatformPrefixes.Any(p => id.StartsWith(p, StringComparison.OrdinalIgnoreCase)))
            return null;
        static int? Net(IEnumerable<string> frameworks) => frameworks
            .Select(NuGetFramework.Parse)
            .Where(f => f.Framework == FrameworkConstants.FrameworkIdentifiers.NetCoreApp && f.Version.Major >= 5)
            .Select(f => (int?)f.Version.Major)
            .Max();
        var from = Net(previous);
        var to = Net(next);
        return from is not null && to > from && version.Major == from ? to : null;
    }

    /// <summary>Visual Studio's rule: reinstall when the assets for the new framework (lib, build)
    /// are not those for the old one.</summary>
    private static bool NeedsReinstall(IReadOnlyList<NuGetFramework> groups, NuGetFramework previous, NuGetFramework next)
    {
        if (groups.Count == 0 || previous.IsUnsupported)
            return false;
        var before = NuGetFrameworkUtility.GetNearest(groups, previous, g => g);
        var after = NuGetFrameworkUtility.GetNearest(groups, next, g => g);
        return !Equals(before, after);
    }

    // ── packages.config ─────────────────────────────────────────────────────────────────

    public static RetargetConfigResult RetargetConfig(RetargetConfigParams request, string baseDirectory, CancellationToken cancellationToken)
    {
        var configs = new ConfigFiles();
        var reinstall = new List<ReinstallPackage>();
        foreach (var project in request.Projects ?? [])
        {
            cancellationToken.ThrowIfCancellationRequested();
            var full = Projects.Resolve(project.Path, request.SolutionPath, baseDirectory);
            var path = Projects.PackagesConfigFile(full);
            var framework = NuGetFramework.Parse(project.Framework);
            if (path is null || framework.IsUnsupported)
                continue;
            using var session = new PackagesConfig.Session(request.SolutionPath, full, null);
            var file = configs.Open(path);
            var skip = new HashSet<string>(project.Skip ?? [], StringComparer.OrdinalIgnoreCase);
            foreach (var entry in file.Entries())
            {
                var required = false;
                if (!skip.Contains(entry.Id) && NuGetVersion.TryParse(entry.Version, out var version))
                {
                    var previous = NuGetFramework.Parse(entry.TargetFramework ?? project.Previous ?? "");
                    var groups = Groups(session.Resolver.GetInstalledPath(new PackageIdentity(entry.Id, version)));
                    required = groups is not null && NeedsReinstall(groups, previous, framework);
                }
                file.Retarget(entry.Id, framework.GetShortFolderName(), required);
                if (required)
                    reinstall.Add(new ReinstallPackage(project.Path, entry.Id));
            }
        }
        return new RetargetConfigResult(configs.Save(), reinstall);
    }
}

// ── Messages (mirrored by src/lib/retarget/types.ts) ────────────────────────────────────

/// <param name="Frameworks">The project's frameworks after the retargeting (short names).</param>
/// <param name="Previous">Its frameworks now.</param>
internal sealed record FrameworkCheckProject(string Path, IReadOnlyList<string> Frameworks, IReadOnlyList<string>? Previous = null);

internal sealed record FrameworkCheckParams(
    string Root,
    IReadOnlyList<FrameworkCheckProject> Projects,
    string? SolutionPath = null,
    IReadOnlyList<string>? Sources = null) : FeedParams(Root, Sources);

/// <summary>A package against the new frameworks.</summary>
/// <param name="Status"><c>compatible</c>, <c>fallback</c> (.NET Framework assets only, NU1701),
/// <c>incompatible</c>, <c>unknown</c> (not restored and the feed declares nothing, or failed:
/// <paramref name="Error"/>), <c>condition</c> (referenced only for frameworks that go).</param>
/// <param name="Frameworks">The new frameworks without assets (or the conditions of a <c>condition</c> package).</param>
/// <param name="Update">Newest version with assets for every new framework, when this one has not.</param>
/// <param name="Aligned">Version of a platform package that matches the new .NET.</param>
/// <param name="Reinstall"><c>packages.config</c>: its assets change with the framework (Visual Studio's <c>requireReinstallation</c>).</param>
internal sealed record CheckedPackage(
    string Id,
    string? Version,
    string Status,
    IReadOnlyList<string>? Frameworks = null,
    string? Nearest = null,
    string? Update = null,
    string? Aligned = null,
    bool Reinstall = false,
    bool Central = false,
    string? File = null,
    string? Error = null);

internal sealed record CheckedProject(string Path, string Style, IReadOnlyList<CheckedPackage> Packages, string? Error = null);

internal sealed record FrameworkCheckResult(IReadOnlyList<CheckedProject> Projects);

/// <param name="Framework">New framework (short name).</param>
/// <param name="Previous">The framework before, for entries without <c>targetFramework</c>.</param>
/// <param name="Skip">Packages just updated for the new framework (nothing to reinstall).</param>
internal sealed record RetargetConfigProject(string Path, string Framework, string? Previous = null, IReadOnlyList<string>? Skip = null);

internal sealed record RetargetConfigParams(IReadOnlyList<RetargetConfigProject> Projects, string? SolutionPath = null);

internal sealed record ReinstallPackage(string Project, string Id);

internal sealed record RetargetConfigResult(IReadOnlyList<string> Written, IReadOnlyList<ReinstallPackage> Reinstall);
