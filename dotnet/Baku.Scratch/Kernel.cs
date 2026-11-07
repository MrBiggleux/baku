// What the scratch host does for each request: what the scratch sees (references, namespaces,
// DbContexts, connection strings), compiling and running a scratch, the SQL console, and the
// editor's completion, diagnostics and quick info. One kernel per host process.
using System.Buffers;
using System.Data.Common;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using System.Text.Json.Nodes;
using Baku.EfProbe;

namespace Baku.Scratch;

internal sealed class Kernel
{
    private static Kernel? current;
    private static int currentRun;

    private readonly Options options;
    private readonly Protocol protocol;
    private readonly Lazy<Workspace> workspace;
    private readonly Lazy<CompilerBridge> compiler = new(() => CompilerBridge.Default);

    public Kernel(Options options, Protocol protocol)
    {
        this.options = options;
        this.protocol = protocol;
        workspace = new Lazy<Workspace>(() => Workspace.Read(options));
        current = this;
    }

    /// <summary>The run whose output is being written (its request id), 0 between runs.</summary>
    public static int CurrentRun => Volatile.Read(ref currentRun);

    public async Task HandleAsync(JsonObject request)
    {
        var id = request["id"]?.GetValue<int>() ?? 0;
        var parameters = request["params"] as JsonObject ?? [];
        try
        {
            JsonNode? result = (string?)request["method"] switch
            {
                "initialize" => Initialize(),
                "run" => await RunAsync(id, parameters).ConfigureAwait(false),
                "sql" => await SqlAsync(id, parameters).ConfigureAwait(false),
                "diagnose" => JsonNode.Parse(compiler.Value.Diagnose(CompileRequest(parameters, withPosition: false), typeof(ScratchGlobals))),
                "complete" => JsonNode.Parse(compiler.Value.Complete(CompileRequest(parameters, withPosition: true), typeof(ScratchGlobals))),
                "hover" => JsonNode.Parse(compiler.Value.QuickInfo(CompileRequest(parameters, withPosition: true), typeof(ScratchGlobals))),
                var other => throw new InvalidOperationException($"unknown method {other}"),
            };
            protocol.Send(new JsonObject { ["id"] = id, ["result"] = result });
        }
        catch (Exception e)
        {
            var error = e is TargetInvocationException { InnerException: { } inner } ? inner : e;
            protocol.Send(new JsonObject
            {
                ["id"] = id,
                ["error"] = new JsonObject { ["message"] = error.Message, ["type"] = error.GetType().FullName },
            });
        }
    }

    private JsonObject Initialize()
    {
        var info = workspace.Value;
        return new JsonObject
        {
            ["runtime"] = $".NET {Environment.Version}",
            ["app"] = options.App is null ? null : Path.GetFileNameWithoutExtension(options.App),
            ["efVersion"] = info.EfVersion,
            ["contexts"] = new JsonArray(info.DbContexts.Select(c => (JsonNode)new JsonObject
            {
                ["name"] = c.Type.Name,
                ["fullName"] = c.Type.FullName,
            }).ToArray()),
            ["connections"] = new JsonArray(info.ConnectionStrings.Keys.Select(k => (JsonNode)k!).ToArray()),
            ["usings"] = new JsonArray(info.Usings.Select(u => (JsonNode)u!).ToArray()),
            ["contextError"] = info.ContextError,
        };
    }

    /// <summary>The compiler's request: the code, the `db` prologue, references and namespaces.</summary>
    private string CompileRequest(JsonObject parameters, bool withPosition)
    {
        var info = workspace.Value;
        var context = info.FindContext((string?)parameters["context"]);
        var request = new JsonObject
        {
            ["code"] = (string?)parameters["code"] ?? "",
            ["prologue"] = context is null ? "" : $"var db = (global::{context.Type.FullName!.Replace('+', '.')})__BakuContext;",
            ["references"] = new JsonArray(info.References.Select(r => (JsonNode)r!).ToArray()),
            ["usings"] = new JsonArray(info.Usings.Select(u => (JsonNode)u!).ToArray()),
        };
        if (withPosition)
            request["position"] = (int?)parameters["position"] ?? 0;
        return request.ToJsonString();
    }

    private async Task<JsonNode> RunAsync(int id, JsonObject parameters)
    {
        var watch = Stopwatch.StartNew();
        Volatile.Write(ref currentRun, id);
        var info = workspace.Value;
        var (compiled, image) = compiler.Value.Compile(CompileRequest(parameters, withPosition: false), typeof(ScratchGlobals));
        var result = JsonNode.Parse(compiled)!.AsObject();
        var compileMs = watch.ElapsedMilliseconds;
        if (image is null || (bool?)result["success"] != true)
        {
            Volatile.Write(ref currentRun, 0);
            return new JsonObject { ["success"] = false, ["diagnostics"] = result["diagnostics"]?.DeepClone() };
        }

        object? context = null;
        var load = new AssemblyLoadContext($"Scratch{id}", isCollectible: true);
        var failed = false;
        try
        {
            if (info.FindContext((string?)parameters["context"]) is { } contextType)
                context = info.CreateContext(contextType);
            var assembly = load.LoadFromStream(new MemoryStream(image));
            var entry = assembly.GetType((string)result["entryType"]!, throwOnError: true)!;
            var factory = entry.GetMethod((string)result["entryMethod"]!, BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)!;
            // The script's submission array: the globals, then this submission.
            var states = new object?[] { new ScratchGlobals { __BakuContext = context }, null };
            var task = (Task<object>)factory.Invoke(null, [states])!;
            var value = await task.ConfigureAwait(false);
            if (value is not null)
                Dump(value, null);
        }
        catch (Exception e)
        {
            failed = true;
            DumpException(e is TargetInvocationException { InnerException: { } inner } ? inner : e);
        }
        finally
        {
            Console.Out.Flush();
            Console.Error.Flush();
            await DisposeAsync(context).ConfigureAwait(false);
            Volatile.Write(ref currentRun, 0);
            load.Unload();
        }
        return new JsonObject
        {
            ["success"] = true,
            ["failed"] = failed,
            ["diagnostics"] = result["diagnostics"]?.DeepClone(),
            ["compileMs"] = compileMs,
            ["durationMs"] = watch.ElapsedMilliseconds,
        };
    }

    /// <summary>The SQL console: a query on the connection of a context, of a named connection string, or given.</summary>
    private async Task<JsonNode> SqlAsync(int id, JsonObject parameters)
    {
        var watch = Stopwatch.StartNew();
        Volatile.Write(ref currentRun, id);
        var info = workspace.Value;
        object? context = null;
        DbConnection? owned = null;
        try
        {
            DbConnection connection;
            if (info.FindContext((string?)parameters["context"]) is { } contextType)
            {
                context = info.CreateContext(contextType);
                connection = Sql.ConnectionOf(context);
            }
            else
            {
                var text = (string?)parameters["connectionString"];
                if (string.IsNullOrWhiteSpace(text) && (string?)parameters["connectionName"] is { } name)
                    text = info.ConnectionStrings.GetValueOrDefault(name)
                        ?? throw new InvalidOperationException($"No connection string named '{name}' in appsettings.");
                owned = connection = Sql.Open((string?)parameters["provider"] ?? "", text ?? "");
            }
            var (sets, affected) = await Sql.ExecuteAsync(connection, (string?)parameters["query"] ?? "", Dump).ConfigureAwait(false);
            return new JsonObject
            {
                ["resultSets"] = sets,
                ["recordsAffected"] = affected,
                ["provider"] = connection.GetType().Name,
                ["database"] = connection.Database,
                ["durationMs"] = watch.ElapsedMilliseconds,
            };
        }
        finally
        {
            if (owned is not null)
                await owned.DisposeAsync().ConfigureAwait(false);
            await DisposeAsync(context).ConfigureAwait(false);
            Volatile.Write(ref currentRun, 0);
        }
    }

    private static async Task DisposeAsync(object? value)
    {
        try
        {
            if (value is IAsyncDisposable asyncDisposable)
                await asyncDisposable.DisposeAsync().ConfigureAwait(false);
            else if (value is IDisposable disposable)
                disposable.Dispose();
        }
        catch (Exception e) when (e is InvalidOperationException or ObjectDisposedException)
        {
            // Disposed by the scratch itself.
        }
    }

    /// <summary>`.Dump()`: a `dump` event with the value's tree (Dumper).</summary>
    public static void Dump(object? value, string? title)
    {
        if (current is null)
            return;
        Console.Out.Flush();
        var buffer = new ArrayBufferWriter<byte>();
        using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartObject();
            json.WriteString("event", "dump");
            json.WriteNumber("run", CurrentRun);
            if (title is not null)
                json.WriteString("title", title);
            json.WritePropertyName("node");
            new Dumper(json).Write(value);
            json.WriteEndObject();
        }
        current.protocol.SendRaw(buffer.WrittenSpan);
    }

    private void DumpException(Exception exception)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var json = new Utf8JsonWriter(buffer))
        {
            json.WriteStartObject();
            json.WriteString("event", "dump");
            json.WriteNumber("run", CurrentRun);
            json.WritePropertyName("node");
            new Dumper(json).WriteException(exception);
            json.WriteEndObject();
        }
        protocol.SendRaw(buffer.WrittenSpan);
    }
}
