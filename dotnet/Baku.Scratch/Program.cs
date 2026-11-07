// C# scratch host of Baku. Started by Baku (crates/baku-core/src/scratch.rs) alone or in the
// context of a built application:
//
//   dotnet Baku.Scratch.dll
//   dotnet exec --depsfile <app>.deps.json --runtimeconfig <app>.runtimeconfig.json
//     [--additionalprobingpath <NuGet packages>] Baku.Scratch.dll --app <app>.dll
//     [--working-dir <project folder>]
//
// Protocol: one JSON object per line. Requests on stdin `{ "id", "method", "params" }`,
// answers on stdout `{ "id", "result" }` or `{ "id", "error": { "message" } }`, and events
// `{ "event": "dump" | "console", "run", … }` while a scratch runs. The scratch's own console
// output is captured (stdout belongs to the protocol). Methods: `initialize`, `run`, `sql`,
// `diagnose`, `complete`, `hover`. A run is stopped by ending the process.
using System.Runtime.Loader;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Baku.Scratch;

internal static class Program
{
    public static int Main(string[] args)
    {
        Options options;
        try
        {
            options = Options.Parse(args);
        }
        catch (ArgumentException e)
        {
            Console.Error.WriteLine($"Baku.Scratch: {e.Message}");
            return 2;
        }
        if (options.WorkingDirectory is not null)
            Directory.SetCurrentDirectory(options.WorkingDirectory);
        if (options.App is not null)
            ResolveNextTo(options.App);

        var protocol = new Protocol(Console.OpenStandardOutput());
        Console.SetOut(new CaptureWriter(protocol, stderr: false));
        Console.SetError(new CaptureWriter(protocol, stderr: true));
        var kernel = new Kernel(options, protocol);

        using var input = new StreamReader(Console.OpenStandardInput());
        var runs = new System.Threading.Channels.UnboundedChannelOptions { SingleReader = true };
        var queue = System.Threading.Channels.Channel.CreateUnbounded<JsonObject>(runs);
        // Runs one after the other; the editor's requests (completion, diagnostics) meanwhile.
        var worker = Task.Run(async () =>
        {
            await foreach (var request in queue.Reader.ReadAllAsync().ConfigureAwait(false))
                await kernel.HandleAsync(request).ConfigureAwait(false);
        });
        while (input.ReadLine() is { } line)
        {
            if (line.Length == 0)
                continue;
            JsonObject? request;
            try
            {
                request = JsonNode.Parse(line) as JsonObject;
            }
            catch (JsonException)
            {
                continue;
            }
            if (request is null)
                continue;
            var method = (string?)request["method"];
            if (method is "run" or "sql")
                queue.Writer.TryWrite(request);
            else
                _ = Task.Run(() => kernel.HandleAsync(request));
        }
        // Baku is gone (stdin closed): the host ends, whatever the scratch started.
        Environment.Exit(0);
        return 0;
    }

    /// <summary>The application's assemblies not in its deps file are looked for next to it.</summary>
    private static void ResolveNextTo(string assembly)
    {
        var folder = Path.GetDirectoryName(Path.GetFullPath(assembly));
        if (folder is null)
            return;
        AssemblyLoadContext.Default.Resolving += (context, name) =>
        {
            var candidate = Path.Combine(folder, name.Name + ".dll");
            return File.Exists(candidate) ? context.LoadFromAssemblyPath(candidate) : null;
        };
    }
}

internal sealed class Options
{
    /// <summary>The application the scratch runs in (its built assembly), if any.</summary>
    public string? App { get; private set; }

    public string? WorkingDirectory { get; private set; }

    public static Options Parse(string[] args)
    {
        var options = new Options();
        for (var i = 0; i < args.Length; i++)
        {
            string Value() => i + 1 < args.Length ? args[++i] : throw new ArgumentException($"{args[i]} needs a value");
            switch (args[i])
            {
                case "--app":
                    options.App = Path.GetFullPath(Value());
                    break;
                case "--working-dir":
                    options.WorkingDirectory = Value();
                    break;
                default:
                    throw new ArgumentException($"unknown option {args[i]}");
            }
        }
        return options;
    }
}

/// <summary>Writes protocol lines on the real stdout, one at a time.</summary>
internal sealed class Protocol(Stream output)
{
    private readonly object gate = new();

    public void Send(JsonObject message)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(message);
        lock (gate)
        {
            output.Write(bytes);
            output.WriteByte((byte)'\n');
            output.Flush();
        }
    }

    /// <summary>A line already serialised (a dump written with a <see cref="Utf8JsonWriter"/>).</summary>
    public void SendRaw(ReadOnlySpan<byte> json)
    {
        lock (gate)
        {
            output.Write(json);
            output.WriteByte((byte)'\n');
            output.Flush();
        }
    }
}

/// <summary>The scratch's `Console.Write…`: sent as `console` events, line by line.</summary>
internal sealed class CaptureWriter(Protocol protocol, bool stderr) : TextWriter
{
    private readonly System.Text.StringBuilder pending = new();

    public override System.Text.Encoding Encoding => System.Text.Encoding.UTF8;

    public override void Write(char value)
    {
        lock (pending)
        {
            pending.Append(value);
            if (value == '\n')
                FlushPending();
        }
    }

    public override void Write(string? value)
    {
        if (value is null)
            return;
        lock (pending)
        {
            pending.Append(value);
            if (value.Contains('\n', StringComparison.Ordinal))
                FlushPending();
        }
    }

    public override void Flush()
    {
        lock (pending)
            FlushPending();
    }

    private void FlushPending()
    {
        if (pending.Length == 0)
            return;
        var text = pending.ToString();
        pending.Clear();
        protocol.Send(new JsonObject
        {
            ["event"] = "console",
            ["run"] = Kernel.CurrentRun,
            ["text"] = text,
            ["stderr"] = stderr,
        });
    }
}
