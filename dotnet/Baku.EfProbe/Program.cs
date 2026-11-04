// Entity Framework probe of Baku (ADR 0018, decision 18). Baku builds the startup project, then
// runs, in the startup project's folder:
//
//   dotnet exec --depsfile <startup>.deps.json --runtimeconfig <startup>.runtimeconfig.json
//     [--additionalprobingpath <NuGet packages>] Baku.EfProbe.dll
//     --assembly <target>.dll --startup-assembly <startup>.dll --output <result.json>
//     [--context <name>] [--config <startup>.dll.config] [-- <application arguments>]
//
// like `dotnet ef` runs `ef.dll`. The probe creates each DbContext as the EF tools do (Contexts)
// and writes their models (ModelWriter; EF6: EDMX by `EdmxWriter`) into the output file, never to
// stdout, which belongs to the application (its host may log there). Exit code 0 once the file
// is written, even when a context failed (its error is in the file); 2 for bad arguments, 3 when
// the application uses no Entity Framework.
using System.Diagnostics;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;

namespace Baku.EfProbe;

internal static class Program
{
    /// <summary>Version of the output format, checked by Baku.</summary>
    public const int FormatVersion = 1;

    public static int Main(string[] args)
    {
        Options options;
        try
        {
            options = Options.Parse(args);
        }
        catch (ArgumentException e)
        {
            Console.Error.WriteLine($"Baku.EfProbe: {e.Message}");
            return 2;
        }
        var code = Run(options);
        // The application may have started foreground threads (a host): the probe ends anyway.
        Console.Error.Flush();
        Environment.Exit(code);
        return code;
    }

    internal static int Run(Options options)
    {
        var reporter = new Reporter();
        if (options.Config is not null)
        {
            // EF6 reads its connection strings and providers from the application's
            // configuration file, not from the probe's.
            AppDomain.CurrentDomain.SetData("APP_CONFIG_FILE", options.Config);
        }
        if (options.WorkingDirectory is not null)
            Directory.SetCurrentDirectory(options.WorkingDirectory);
        ResolveNextTo(options.StartupAssembly);
        ResolveNextTo(options.Assembly);

        var started = Stopwatch.StartNew();
        using var stream = File.Create(options.Output);
        using var json = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = false });
        json.WriteStartObject();
        json.WriteNumber("formatVersion", FormatVersion);
        json.WriteString("runtime", $".NET {Environment.Version}");
        var code = 0;
        try
        {
            var startup = LoadFrom(options.StartupAssembly);
            var target = options.Assembly == options.StartupAssembly ? startup : LoadFrom(options.Assembly);
            var (kind, ef) = Detect();
            json.WriteString("framework", kind == EfKind.Core ? "ef-core" : "ef6");
            json.WriteString("efVersion", Version(ef));
            var contexts = new Contexts(kind, ef, target, startup, reporter);
            var found = contexts.Find();
            if (options.Context is not null)
            {
                found = found.Where(c => c.Type.Name == options.Context || c.Type.FullName == options.Context).ToList();
                if (found.Count == 0)
                    throw new ProbeException($"No DbContext named '{options.Context}' was found.");
            }
            json.WriteStartArray("contexts");
            foreach (var context in found)
                WriteContext(json, contexts, context, options, reporter);
            json.WriteEndArray();
        }
        catch (ProbeException e)
        {
            json.WriteString("error", e.Message);
            code = e.Message.StartsWith("No Entity Framework", StringComparison.Ordinal) ? 3 : 0;
        }
        catch (Exception e) when (e is IOException or BadImageFormatException or FileLoadException or TypeLoadException)
        {
            json.WriteString("error", Contexts.Describe(e));
        }
        json.WriteNumber("durationMs", started.ElapsedMilliseconds);
        reporter.Write(json);
        json.WriteEndObject();
        json.Flush();
        return code;
    }

    private static void WriteContext(Utf8JsonWriter json, Contexts contexts, ContextType context, Options options, Reporter reporter)
    {
        var started = Stopwatch.StartNew();
        json.WriteStartObject();
        json.WriteString("name", context.Type.Name);
        json.WriteString("fullName", context.Type.FullName);
        json.WriteString("assembly", context.Type.Assembly.GetName().Name);
        if (context.Factory is not null)
            json.WriteString("factory", context.Factory.FullName);
        object? instance = null;
        try
        {
            instance = contexts.Create(context, options.ApplicationArguments);
            if (contexts.Kind == EfKind.Core)
            {
                var model = Contexts.Model(instance);
                if (Contexts.Provider(instance) is { } provider)
                    json.WriteString("provider", provider);
                // Written to a buffer first: a failure halfway leaves no half-written model.
                using var buffer = new MemoryStream();
                using (var inner = new Utf8JsonWriter(buffer))
                    ModelWriter.Write(inner, model);
                json.WritePropertyName("model");
                json.WriteRawValue(buffer.ToArray(), skipInputValidation: true);
            }
            else
            {
                json.WriteString("edmx", Ef6.WriteEdmx(contexts.Ef, instance));
            }
        }
        catch (ProbeException e)
        {
            json.WriteString("error", e.Message);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            // Anything the application's code throws while its context is built: reported for
            // this context, the others are still read.
            reporter.Verbose(e.ToString());
            json.WriteString("error", Contexts.Describe(e));
        }
        finally
        {
            (instance as IDisposable)?.Dispose();
        }
        json.WriteNumber("durationMs", started.ElapsedMilliseconds);
        json.WriteEndObject();
    }

    /// <summary>EF Core when the application has it, else EF6.</summary>
    private static (EfKind, Assembly) Detect()
    {
        if (Contexts.Load("Microsoft.EntityFrameworkCore") is { } core)
            return (EfKind.Core, core);
        if (Contexts.Load("EntityFramework") is { } ef6)
            return (EfKind.Ef6, ef6);
        throw new ProbeException("No Entity Framework assembly (Microsoft.EntityFrameworkCore or EntityFramework) in the application.");
    }

    private static string Version(Assembly assembly)
    {
        var informational = assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
        // `8.0.11+3b4fb2e…`: the commit is not needed.
        return informational?.Split('+')[0] ?? assembly.GetName().Version?.ToString() ?? "";
    }

    private static Assembly LoadFrom(string path)
    {
        var name = AssemblyName.GetAssemblyName(path);
        try
        {
            // The deps file of the application lists it: loaded from where it says.
            return AssemblyLoadContext.Default.LoadFromAssemblyName(name);
        }
        catch (FileNotFoundException)
        {
            return AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(path));
        }
    }

    /// <summary>Assemblies missing from the deps file are looked for next to an assembly.</summary>
    private static void ResolveNextTo(string assembly)
    {
        var folder = Path.GetDirectoryName(Path.GetFullPath(assembly))!;
        AssemblyLoadContext.Default.Resolving += (context, name) =>
        {
            var candidate = Path.Combine(folder, $"{name.Name}.dll");
            return File.Exists(candidate) ? context.LoadFromAssemblyPath(candidate) : null;
        };
    }
}

/// <summary>Command line of the probe.</summary>
internal sealed record Options(
    string Assembly,
    string StartupAssembly,
    string Output,
    string? Context,
    string? Config,
    string? WorkingDirectory,
    string[] ApplicationArguments)
{
    public static Options Parse(string[] args)
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        var rest = Array.Empty<string>();
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--")
            {
                rest = args[(i + 1)..];
                break;
            }
            if (!args[i].StartsWith("--", StringComparison.Ordinal) || i + 1 >= args.Length)
                throw new ArgumentException($"unexpected argument '{args[i]}'");
            values[args[i][2..]] = args[++i];
        }
        string Required(string name) =>
            values.TryGetValue(name, out var value) ? value : throw new ArgumentException($"--{name} is required");
        var assembly = Required("assembly");
        return new Options(
            assembly,
            values.GetValueOrDefault("startup-assembly", assembly),
            Required("output"),
            values.GetValueOrDefault("context"),
            values.GetValueOrDefault("config"),
            values.GetValueOrDefault("working-dir"),
            rest);
    }
}

/// <summary>Messages of the EF tools and of the probe, written with the result.</summary>
internal sealed class Reporter
{
    private readonly List<(string Level, string Text)> messages = [];

    public void Error(string text) => Add("error", text);

    public void Warning(string text) => Add("warning", text);

    public void Info(string text) => Add("info", text);

    public void Verbose(string text) => Add("verbose", text);

    private void Add(string level, string text)
    {
        lock (messages)
        {
            // A chatty application stays bounded.
            if (messages.Count < 200)
                messages.Add((level, text));
        }
    }

    public void Write(Utf8JsonWriter json)
    {
        json.WriteStartArray("messages");
        lock (messages)
        {
            foreach (var (level, text) in messages.Where(m => m.Level != "verbose"))
            {
                json.WriteStartObject();
                json.WriteString("level", level);
                json.WriteString("text", text);
                json.WriteEndObject();
            }
        }
        json.WriteEndArray();
    }
}
