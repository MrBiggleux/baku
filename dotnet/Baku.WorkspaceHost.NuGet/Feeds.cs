using System.Collections.Concurrent;
using NuGet.Common;
using NuGet.Configuration;
using NuGet.Frameworks;
using NuGet.Packaging.Core;
using NuGet.Protocol;
using NuGet.Protocol.Core.Types;
using NuGet.Versioning;

namespace Baku.WorkspaceHost.NuGet;

/// <summary>
/// Package sources and feeds: <c>nuget.config</c> read by NuGet.Configuration (the hierarchy from
/// the solution directory up, then the user and machine files), feeds spoken to by NuGet.Protocol
/// (v3 service index, search, registration, flat container; v2 and local folders too).
/// Credentials come from <c>nuget.config</c> and the NuGet credential providers (plugins such as
/// the Azure Artifacts one, non-interactive): Baku stores none and never answers them.
/// Answers are cached in memory (search two minutes, metadata five), on top of NuGet's own HTTP
/// cache; every call is cancellable.
/// </summary>
internal static class Feeds
{
    private static readonly TimeSpan SearchLifetime = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan MetadataLifetime = TimeSpan.FromMinutes(5);
    /// <summary>Parallel requests of a batch (versions of the installed packages).</summary>
    private const int Parallelism = 8;

    private static readonly ConcurrentDictionary<string, SourceRepository> KnownRepositories = new();
    private static readonly ConcurrentDictionary<string, (DateTime At, object Value)> Cache = new();
    private static int credentialsReady;

    /// <summary>NuGet's log on stderr; <c>BAKU_NUGET_VERBOSE=1</c> for every detail (sources, signatures).</summary>
    internal static ILogger Logger { get; set; } = new TextLogger(Console.Error, Environment.GetEnvironmentVariable("BAKU_NUGET_VERBOSE") == "1" ? LogLevel.Debug : LogLevel.Warning);

    /// <summary>Settings of a directory (nearest <c>nuget.config</c> first).</summary>
    public static ISettings Settings(string root) =>
        global::NuGet.Configuration.Settings.LoadDefaultSettings(string.IsNullOrWhiteSpace(root) ? Directory.GetCurrentDirectory() : root);

    public static SourcesResult Sources(FeedParams request)
    {
        var settings = Settings(request.Root);
        var sources = new PackageSourceProvider(settings).LoadPackageSources()
            .Select(s => new SourceInfo(s.Name, s.Source, s.IsEnabled, s.IsLocal, s.Credentials is { } c && c.IsValid()))
            .ToList();
        return new SourcesResult(
            sources,
            settings.GetConfigFilePaths().ToList(),
            SettingsUtility.GetGlobalPackagesFolder(settings),
            RepositoryPath(settings, request.Root));
    }

    /// <summary><c>repositoryPath</c> of <c>nuget.config</c>, else <c>packages</c> next to the solution.</summary>
    public static string RepositoryPath(ISettings settings, string solutionDirectory)
    {
        var configured = SettingsUtility.GetRepositoryPath(settings);
        return string.IsNullOrWhiteSpace(configured) ? Path.Combine(solutionDirectory, "packages") : Path.GetFullPath(configured);
    }

    /// <summary>Enabled sources (or the named ones, enabled or not) as repositories.</summary>
    public static List<SourceRepository> Repositories(ISettings settings, IReadOnlyList<string>? names)
    {
        EnsureCredentials();
        var all = new PackageSourceProvider(settings).LoadPackageSources();
        var chosen = names is { Count: > 0 }
            ? all.Where(s => names.Contains(s.Name, StringComparer.OrdinalIgnoreCase))
            : all.Where(s => s.IsEnabled);
        return chosen.Select(Repository).ToList();
    }

    private static SourceRepository Repository(PackageSource source)
    {
        // Same source with other credentials (nuget.config changed): a new repository. The key
        // keeps a hash only; the secret stays in NuGet's PackageSource.
        var credentials = source.Credentials is { } c ? $"{c.Username}:{c.PasswordText?.GetHashCode(StringComparison.Ordinal)}" : "";
        var key = $"{source.Name}\n{source.Source}\n{credentials}";
        return KnownRepositories.GetOrAdd(key, _ => global::NuGet.Protocol.Core.Types.Repository.Factory.GetCoreV3(source));
    }

    /// <summary>Credential providers of NuGet (configured plugins, default network credentials), never interactive.</summary>
    private static void EnsureCredentials()
    {
        if (Interlocked.Exchange(ref credentialsReady, 1) == 0)
        {
            global::NuGet.Credentials.DefaultCredentialServiceUtility.SetupDefaultCredentialService(Logger, nonInteractive: true);
            // Signed packages: the SDK's root certificates on Linux and macOS (NuGetPlugin.targets).
            global::NuGet.Packaging.Signing.X509TrustStore.InitializeForDotNetSdk(Logger);
        }
    }

    private static bool TryCached<T>(string key, TimeSpan lifetime, out T value)
    {
        if (Cache.TryGetValue(key, out var entry) && DateTime.UtcNow - entry.At < lifetime && entry.Value is T found)
        {
            value = found;
            return true;
        }
        value = default!;
        return false;
    }

    private static void Remember(string key, object value)
    {
        if (Cache.Count > 2000)
            Cache.Clear();
        Cache[key] = (DateTime.UtcNow, value);
    }

    /// <summary>Forgets the cached answers (after an install: "installed" versions changed nothing
    /// on the feeds, but a refresh asked by the user means fresh answers).</summary>
    public static void ClearCache() => Cache.Clear();

    // ── Search ──────────────────────────────────────────────────────────────────────────

    public static async Task<SearchResult> SearchAsync(SearchParams request, CancellationToken cancellationToken)
    {
        var take = Math.Clamp(request.Take, 1, 100);
        var skip = Math.Max(0, request.Skip);
        var settings = Settings(request.Root);
        var repositories = Repositories(settings, request.Sources);
        var key = $"search\n{string.Join('|', repositories.Select(r => r.PackageSource.Source))}\n{request.Query.Trim()}\n{request.Prerelease}\n{skip}\n{take}";
        if (TryCached(key, SearchLifetime, out SearchResult cached))
            return cached;

        var filter = new SearchFilter(request.Prerelease);
        var errors = new ConcurrentBag<SourceError>();
        var answers = await Task.WhenAll(repositories.Select(async repository =>
        {
            try
            {
                var resource = await repository.GetResourceAsync<PackageSearchResource>(cancellationToken).ConfigureAwait(false);
                if (resource is null)
                    return (repository, Results: Array.Empty<IPackageSearchMetadata>());
                // One more than asked: tells whether a next page exists.
                var found = await resource.SearchAsync(request.Query.Trim(), filter, skip, take + 1, Logger, cancellationToken).ConfigureAwait(false);
                return (repository, Results: found.ToArray());
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                errors.Add(new SourceError(repository.PackageSource.Name, Message(e)));
                return (repository, Results: Array.Empty<IPackageSearchMetadata>());
            }
        })).ConfigureAwait(false);

        var hasMore = answers.Any(a => a.Results.Length > take);
        var merged = new Dictionary<string, SearchPackage>(StringComparer.OrdinalIgnoreCase);
        var order = new List<string>();
        // Sources in their nuget.config order, results in their relevance order, interleaved.
        for (var i = 0; i < take; i++)
        {
            foreach (var (repository, results) in answers)
            {
                if (i >= results.Length)
                    continue;
                var package = results[i];
                var id = package.Identity.Id;
                if (merged.TryGetValue(id, out var known))
                {
                    // The highest version of the sources that have it.
                    if (NuGetVersion.Parse(known.Version) < package.Identity.Version)
                        merged[id] = known with { Version = package.Identity.Version.ToNormalizedString() };
                    continue;
                }
                order.Add(id);
                merged[id] = new SearchPackage(
                    id,
                    package.Identity.Version.ToNormalizedString(),
                    NonEmpty(package.Description) ?? NonEmpty(package.Summary),
                    NonEmpty(package.Authors),
                    package.DownloadCount,
                    package.IconUrl?.IsAbsoluteUri == true && package.IconUrl.Scheme == Uri.UriSchemeHttps ? package.IconUrl.AbsoluteUri : null,
                    package.PrefixReserved,
                    repository.PackageSource.Name);
            }
        }
        if (errors.Count == repositories.Count && repositories.Count > 0)
            throw new NuGetException(NuGetException.SourceFailed, string.Join("\n", errors.Select(e => $"{e.Source}: {e.Message}")));
        var result = new SearchResult(order.Select(id => merged[id]).ToList(), hasMore, errors.ToList());
        if (errors.IsEmpty)
            Remember(key, result);
        return result;
    }

    // ── Metadata ────────────────────────────────────────────────────────────────────────

    /// <summary>Every listed version of the packages, with the state of the installed ones: one
    /// registration request per package and source (cached), at most eight at a time.</summary>
    public static async Task<MetadataResult> MetadataAsync(MetadataParams request, CancellationToken cancellationToken)
    {
        var settings = Settings(request.Root);
        var repositories = Repositories(settings, request.Sources);
        using var gate = new SemaphoreSlim(Parallelism);
        using var cache = new SourceCacheContext();
        var packages = await Task.WhenAll(request.Packages
            .Where(p => !string.IsNullOrWhiteSpace(p.Id))
            .DistinctBy(p => p.Id, StringComparer.OrdinalIgnoreCase)
            .Select(async p =>
            {
                await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
                try
                {
                    return await OneAsync(repositories, cache, p, request.TargetFrameworks ?? [], cancellationToken).ConfigureAwait(false);
                }
                finally
                {
                    gate.Release();
                }
            })).ConfigureAwait(false);
        return new MetadataResult(packages);
    }

    internal sealed record Versions(string Source, List<IPackageSearchMetadata> All);

    /// <summary>Versions of a package from the first source that has it (cached).</summary>
    internal static async Task<Versions?> VersionsAsync(IReadOnlyList<SourceRepository> repositories, SourceCacheContext cache, string id, CancellationToken cancellationToken)
    {
        var key = $"versions\n{string.Join('|', repositories.Select(r => r.PackageSource.Source))}\n{id.ToLowerInvariant()}";
        if (TryCached(key, MetadataLifetime, out Versions found))
            return found;
        Exception? failure = null;
        foreach (var repository in repositories)
        {
            try
            {
                var resource = await repository.GetResourceAsync<PackageMetadataResource>(cancellationToken).ConfigureAwait(false);
                if (resource is null)
                    continue;
                var all = (await resource.GetMetadataAsync(id, includePrerelease: true, includeUnlisted: false, cache, Logger, cancellationToken).ConfigureAwait(false)).ToList();
                if (all.Count == 0)
                    continue;
                var versions = new Versions(repository.PackageSource.Name, all);
                Remember(key, versions);
                return versions;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                failure ??= e;
            }
        }
        if (failure is not null)
            throw new NuGetException(NuGetException.SourceFailed, Message(failure));
        return null;
    }

    private static async Task<PackageMetadata> OneAsync(IReadOnlyList<SourceRepository> repositories, SourceCacheContext cache, MetadataRequest request, IReadOnlyList<string> targetFrameworks, CancellationToken cancellationToken)
    {
        Versions? versions;
        try
        {
            versions = await VersionsAsync(repositories, cache, request.Id, cancellationToken).ConfigureAwait(false);
        }
        catch (NuGetException e)
        {
            return new PackageMetadata(request.Id, [], null, null, null, [], e.Message);
        }
        if (versions is null)
            return new PackageMetadata(request.Id, [], null, null, null, [], "not-found");
        var ordered = versions.All.OrderByDescending(m => m.Identity.Version).ToList();
        var states = new List<VersionState>();
        foreach (var asked in request.Versions ?? [])
        {
            if (!NuGetVersion.TryParse(asked, out var version))
            {
                // A range (`[1.0,2.0)`): its lowest version is the one restored.
                if (VersionRange.TryParse(asked, out var range) && range.MinVersion is { } min)
                    version = min;
                else
                    continue;
            }
            var match = ordered.FirstOrDefault(m => m.Identity.Version == version);
            if (match is null)
                continue;
            states.Add(new VersionState(asked, await DeprecationAsync(match).ConfigureAwait(false), Vulnerabilities(match)));
        }
        return new PackageMetadata(
            ordered[0].Identity.Id,
            ordered.Select(m => m.Identity.Version.ToNormalizedString()).ToList(),
            ordered.FirstOrDefault(m => !m.Identity.Version.IsPrerelease)?.Identity.Version.ToNormalizedString(),
            ordered[0].Identity.Version.ToNormalizedString(),
            versions.Source,
            states,
            null,
            targetFrameworks.Count > 0 ? targetFrameworks.Distinct(StringComparer.OrdinalIgnoreCase).Select(f => FrameworkLatestOf(f, ordered)).ToList() : null);
    }

    /// <summary>Latest versions (stable, any) whose dependency groups fit a project framework:
    /// the "available version" of the manager's filters and export, which never offers a version
    /// the project could not restore.</summary>
    internal static FrameworkLatest FrameworkLatestOf(string framework, IReadOnlyList<IPackageSearchMetadata> newestFirst)
    {
        string? latest = null;
        string? latestStable = null;
        foreach (var package in newestFirst)
        {
            var groups = package.DependencySets.Select(g => g.TargetFramework).ToList();
            // A package without any group may still fit: counted as compatible, as the details do.
            if (Compatible(framework, groups).Compatible == false)
                continue;
            var version = package.Identity.Version;
            latest ??= version.ToNormalizedString();
            if (!version.IsPrerelease)
            {
                latestStable = version.ToNormalizedString();
                break;
            }
        }
        return new FrameworkLatest(framework, latestStable, latest);
    }

    // ── Details ─────────────────────────────────────────────────────────────────────────

    public static async Task<DetailsResult> DetailsAsync(DetailsParams request, CancellationToken cancellationToken)
    {
        if (!NuGetVersion.TryParse(request.Version, out var version))
            throw new NuGetException(NuGetException.InvalidParams, $"invalid version: {request.Version}");
        var settings = Settings(request.Root);
        var repositories = Repositories(settings, request.Sources);
        using var cache = new SourceCacheContext();
        var versions = await VersionsAsync(repositories, cache, request.Id, cancellationToken).ConfigureAwait(false)
            ?? throw new NuGetException(NuGetException.InvalidParams, $"package not found: {request.Id}");
        var package = versions.All.FirstOrDefault(m => m.Identity.Version == version)
            ?? throw new NuGetException(NuGetException.InvalidParams, $"version not found: {request.Id} {request.Version}");

        var groups = package.DependencySets
            .Select(g => new DependencyGroupInfo(
                g.TargetFramework.GetShortFolderName(),
                g.Packages.Select(d => new DependencyInfo(d.Id, d.VersionRange?.ToNormalizedString())).ToList()))
            .ToList();
        var compatibility = (request.TargetFrameworks ?? [])
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(framework => Compatible(framework, package.DependencySets.Select(g => g.TargetFramework).ToList()))
            .ToList();
        var license = package.LicenseMetadata?.Type == global::NuGet.Packaging.LicenseType.Expression ? package.LicenseMetadata.License : null;
        return new DetailsResult(
            package.Identity.Id,
            package.Identity.Version.ToNormalizedString(),
            NonEmpty(package.Title),
            NonEmpty(package.Description),
            NonEmpty(package.Authors),
            NonEmpty(package.Owners),
            license,
            Https(package.LicenseUrl),
            Https(package.ProjectUrl),
            Https(package.PackageDetailsUrl),
            package.RequireLicenseAcceptance,
            package.Published?.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            package.DownloadCount,
            NonEmpty(package.Tags),
            groups,
            await DeprecationAsync(package).ConfigureAwait(false),
            Vulnerabilities(package),
            compatibility,
            versions.Source);
    }

    /// <summary>Whether a framework can use a package whose groups (dependency groups, or lib
    /// folders) target <paramref name="groups"/>; unknown when there is none.</summary>
    internal static Compatibility Compatible(string framework, IReadOnlyList<NuGetFramework> groups)
    {
        var target = NuGetFramework.Parse(framework);
        var declared = groups.Where(g => !g.IsAny && !g.IsUnsupported).ToList();
        if (declared.Count == 0)
            return new Compatibility(framework, groups.Count > 0 ? true : null, groups.Count > 0 ? "any" : null);
        var nearest = NuGetFrameworkUtility.GetNearest(declared, target, g => g);
        return new Compatibility(framework, nearest is not null, nearest?.GetShortFolderName());
    }

    private static async Task<Deprecation?> DeprecationAsync(IPackageSearchMetadata package)
    {
        var deprecation = await package.GetDeprecationMetadataAsync().ConfigureAwait(false);
        if (deprecation is null)
            return null;
        return new Deprecation(
            deprecation.Reasons?.ToList() ?? [],
            NonEmpty(deprecation.Message),
            deprecation.AlternatePackage?.PackageId,
            deprecation.AlternatePackage?.Range?.ToNormalizedString());
    }

    private static List<Vulnerability> Vulnerabilities(IPackageSearchMetadata package) =>
        package.Vulnerabilities?.Select(v => new Vulnerability(v.Severity, Https(v.AdvisoryUrl))).ToList() ?? [];

    // ── Downloads (packages.config) ─────────────────────────────────────────────────────

    /// <summary>All versions of a package on the sources (flat container, cached), for the
    /// dependency resolution of <c>packages.config</c>.</summary>
    public static async Task<List<NuGetVersion>> AllVersionsAsync(IReadOnlyList<SourceRepository> repositories, SourceCacheContext cache, string id, CancellationToken cancellationToken)
    {
        var key = $"all\n{string.Join('|', repositories.Select(r => r.PackageSource.Source))}\n{id.ToLowerInvariant()}";
        if (TryCached(key, MetadataLifetime, out List<NuGetVersion> found))
            return found;
        var versions = new HashSet<NuGetVersion>();
        Exception? failure = null;
        foreach (var repository in repositories)
        {
            try
            {
                var resource = await repository.GetResourceAsync<FindPackageByIdResource>(cancellationToken).ConfigureAwait(false);
                if (resource is not null)
                    versions.UnionWith(await resource.GetAllVersionsAsync(id, cache, Logger, cancellationToken).ConfigureAwait(false));
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                failure ??= e;
            }
        }
        if (versions.Count == 0 && failure is not null)
            throw new NuGetException(NuGetException.SourceFailed, Message(failure));
        var list = versions.OrderBy(v => v).ToList();
        Remember(key, list);
        return list;
    }

    /// <summary>Downloads a package (<c>.nupkg</c>) into a stream from the first source that has
    /// it; answers that source's name.</summary>
    public static async Task<string> DownloadAsync(IReadOnlyList<SourceRepository> repositories, SourceCacheContext cache, PackageIdentity identity, Stream destination, CancellationToken cancellationToken)
    {
        Exception? failure = null;
        foreach (var repository in repositories)
        {
            try
            {
                var resource = await repository.GetResourceAsync<FindPackageByIdResource>(cancellationToken).ConfigureAwait(false);
                if (resource is null)
                    continue;
                destination.SetLength(0);
                if (await resource.CopyNupkgToStreamAsync(identity.Id, identity.Version, destination, cache, Logger, cancellationToken).ConfigureAwait(false))
                {
                    destination.Position = 0;
                    return repository.PackageSource.Source;
                }
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                failure ??= e;
            }
        }
        throw new NuGetException(
            NuGetException.SourceFailed,
            failure is null ? $"{identity.Id} {identity.Version.ToNormalizedString()} was not found on the sources" : Message(failure));
    }

    // ── Helpers ─────────────────────────────────────────────────────────────────────────

    /// <summary>Message of a failure, without the stack (inner exceptions joined).</summary>
    internal static string Message(Exception e)
    {
        var messages = new List<string>();
        for (var current = e; current is not null; current = current.InnerException)
        {
            if (!messages.Contains(current.Message))
                messages.Add(current.Message);
        }
        return string.Join(" ", messages);
    }

    internal static string? NonEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Links shown in the UI: <c>https</c> only.</summary>
    private static string? Https(Uri? uri) => uri is { IsAbsoluteUri: true } && uri.Scheme == Uri.UriSchemeHttps ? uri.AbsoluteUri : null;
}

/// <summary>NuGet's log on a text writer (stderr of the host; the output of a restore).</summary>
internal sealed class TextLogger(TextWriter writer, LogLevel minimum = LogLevel.Warning) : LoggerBase(minimum)
{
    public override void Log(ILogMessage message)
    {
        if (message.Level < VerbosityLevel)
            return;
        var prefix = message.Level switch
        {
            LogLevel.Error => "error: ",
            LogLevel.Warning => "warning: ",
            _ => "",
        };
        var code = message.Code == NuGetLogCode.Undefined ? "" : $"{message.Code}: ";
        lock (writer)
            writer.WriteLine($"{prefix}{code}{message.Message}");
    }

    public override Task LogAsync(ILogMessage message)
    {
        Log(message);
        return Task.CompletedTask;
    }
}
