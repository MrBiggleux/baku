// What a scratch sees, read once per host: the assemblies it compiles against (the trusted
// platform assemblies: the runtime's and, in an application's context, everything of its deps
// file), the namespaces imported for it, the application's DbContexts (created as the EF tools
// do, Contexts.cs of the EF probe) and the connection strings of its appsettings.
using System.Reflection;
using System.Text.Json;
using Baku.EfProbe;

namespace Baku.Scratch;

internal sealed class Workspace
{
    private static readonly string[] DefaultUsings =
    [
        "System", "System.Collections.Generic", "System.IO", "System.Linq", "System.Text",
        "System.Text.RegularExpressions", "System.Threading.Tasks", "Baku.Scratch",
    ];

    /// <summary>Namespaces of the application imported at most (the largest first).</summary>
    private const int MaxAppNamespaces = 60;

    private EfProbe.Contexts[] finders = [];

    public List<string> References { get; } = [];

    public List<string> Usings { get; } = [];

    public List<ContextType> DbContexts { get; } = [];

    public string? EfVersion { get; private set; }

    /// <summary>Why the DbContexts could not be listed (the application could not be loaded).</summary>
    public string? ContextError { get; private set; }

    public Dictionary<string, string> ConnectionStrings { get; } = new(StringComparer.OrdinalIgnoreCase);

    public static Workspace Read(Options options)
    {
        var workspace = new Workspace();
        var trusted = ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") ?? "")
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries);
        var self = typeof(Workspace).Assembly.Location;
        foreach (var path in trusted)
        {
            var name = Path.GetFileNameWithoutExtension(path);
            // The compiler belongs to the host, not to the scratch.
            if (name.StartsWith("Baku.Scratch", StringComparison.Ordinal) || name.StartsWith("Microsoft.CodeAnalysis", StringComparison.Ordinal))
                continue;
            workspace.References.Add(path);
        }
        workspace.References.Add(self);
        if (options.App is not null && !workspace.References.Contains(options.App, StringComparer.OrdinalIgnoreCase))
            workspace.References.Add(options.App);

        workspace.Usings.AddRange(DefaultUsings);
        if (trusted.Any(t => Path.GetFileNameWithoutExtension(t) == "Microsoft.EntityFrameworkCore"))
            workspace.Usings.Add("Microsoft.EntityFrameworkCore");

        if (options.App is not null)
        {
            var assemblies = workspace.ProjectAssemblies(options.App);
            var referenced = new HashSet<string>(workspace.References, StringComparer.OrdinalIgnoreCase);
            workspace.Usings.AddRange(assemblies
                // Only namespaces the scratch can see (not the host's own compiler).
                .Where(a => referenced.Contains(a.Location))
                .SelectMany(Meta.Types)
                .Where(t => t is { IsPublic: true, Namespace: { Length: > 0 } })
                .GroupBy(t => t.Namespace!)
                .OrderByDescending(g => g.Count())
                .Take(MaxAppNamespaces)
                .Select(g => g.Key)
                .Where(n => !workspace.Usings.Contains(n))
                .OrderBy(n => n, StringComparer.Ordinal));
            workspace.FindContexts(assemblies);
            workspace.ReadConnectionStrings();
        }
        return workspace;
    }

    /// <summary>The application and the projects it references (`project` libraries of its deps file).</summary>
    private List<Assembly> ProjectAssemblies(string app)
    {
        var assemblies = new List<Assembly>();
        try
        {
            assemblies.Add(System.Runtime.Loader.AssemblyLoadContext.Default.LoadFromAssemblyPath(app));
        }
        catch (Exception e) when (e is IOException or BadImageFormatException)
        {
            ContextError = EfProbe.Contexts.Describe(e);
            return assemblies;
        }
        var deps = Path.ChangeExtension(app, ".deps.json");
        if (!File.Exists(deps))
            return assemblies;
        try
        {
            using var document = JsonDocument.Parse(File.ReadAllText(deps));
            if (!document.RootElement.TryGetProperty("libraries", out var libraries))
                return assemblies;
            foreach (var library in libraries.EnumerateObject())
            {
                if (library.Value.TryGetProperty("type", out var type) && type.GetString() == "project"
                    && library.Name.Split('/')[0] is var name
                    && !string.Equals(name, assemblies[0].GetName().Name, StringComparison.OrdinalIgnoreCase)
                    && EfProbe.Contexts.Load(name) is { } assembly)
                    assemblies.Add(assembly);
            }
        }
        catch (JsonException)
        {
            // A deps file Baku cannot read: the application alone.
        }
        return assemblies;
    }

    private void FindContexts(List<Assembly> assemblies)
    {
        var (kind, ef) = EfProbe.Contexts.Load("Microsoft.EntityFrameworkCore") is { } core
            ? (EfKind.Core, core)
            : EfProbe.Contexts.Load("EntityFramework") is { } ef6 ? (EfKind.Ef6, ef6) : (EfKind.Core, null);
        if (ef is null || assemblies.Count == 0)
            return;
        EfVersion = ef.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0]
            ?? ef.GetName().Version?.ToString();
        var reporter = new Reporter();
        try
        {
            finders = assemblies.Select(a => new EfProbe.Contexts(kind, ef, a, assemblies[0], reporter)).ToArray();
            foreach (var found in finders.SelectMany(f => f.Find()))
            {
                if (!DbContexts.Any(c => c.Type.FullName == found.Type.FullName))
                    DbContexts.Add(found);
            }
        }
        catch (Exception e) when (e is ProbeException or TypeLoadException or FileLoadException or FileNotFoundException or ReflectionTypeLoadException)
        {
            ContextError = EfProbe.Contexts.Describe(e);
        }
    }

    /// <summary>A context by name or full name.</summary>
    public ContextType? FindContext(string? name) =>
        string.IsNullOrEmpty(name) ? null : DbContexts.FirstOrDefault(c => c.Type.FullName == name || c.Type.Name == name)
            ?? throw new InvalidOperationException($"No DbContext named '{name}' in this application.");

    /// <summary>A new instance of the context, created as `dotnet ef` would (the caller disposes it).</summary>
    public object CreateContext(ContextType context)
    {
        var finder = finders.FirstOrDefault() ?? throw new InvalidOperationException("Entity Framework is not loaded.");
        return finder.Create(context, []);
    }

    /// <summary>`ConnectionStrings` of appsettings.json then appsettings.{environment}.json.</summary>
    private void ReadConnectionStrings()
    {
        var environment = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT")
            ?? Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT")
            ?? "Development";
        foreach (var file in new[] { "appsettings.json", $"appsettings.{environment}.json" })
        {
            var path = Path.Combine(Directory.GetCurrentDirectory(), file);
            if (!File.Exists(path))
                continue;
            try
            {
                var options = new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };
                using var document = JsonDocument.Parse(File.ReadAllText(path), options);
                if (!document.RootElement.TryGetProperty(nameof(ConnectionStrings), out var strings) || strings.ValueKind != JsonValueKind.Object)
                    continue;
                foreach (var entry in strings.EnumerateObject())
                {
                    if (entry.Value.ValueKind == JsonValueKind.String)
                        ConnectionStrings[entry.Name] = entry.Value.GetString()!;
                }
            }
            catch (Exception e) when (e is JsonException or IOException)
            {
                // An appsettings Baku cannot read: no names from it.
            }
        }
    }
}
