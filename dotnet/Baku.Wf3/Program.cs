// WF3 reader and converter of Baku (ADR 0020, WF-M1 to WF-M3). Baku runs:
//
//   dotnet Baku.Wf3.dll read --project <project file> --output <result.json>
//   dotnet Baku.Wf3.dll convert --request <request.json> --output <result.json>
//   dotnet Baku.Wf3.dll hosts --request <request.json> --output <result.json>
//   dotnet Baku.Wf3.dll --format-version          (prints the output format version)
//
// `read` reads the project statically (decision W3: the user's assemblies are never loaded nor
// run) and writes its `Wf3ReadResult` (Model.cs, `src/lib/wf3/types.ts`) into the output file,
// never to stdout. Exit code 0 once the file is written, even when files could not be read (they
// are in `problems`); 2 for bad arguments; 1 when the output file cannot be written.
//
// `convert` reads a `Wf3ConvertRequest` and writes the `Wf3Conversion` (Conversion.cs,
// `src/lib/wf3/conversion.ts`): the files of the new project, nothing written but the result.
// Exit code 0 once the result is written (problems reading the project go to stderr), for both
// targets (`csharp`, `corewf`); 2 for bad arguments, an invalid request or a workflow not in the
// project; 1 when the output file cannot be written.
//
// `hosts` (WF-M4) reads a `Wf3HostsRequest` (every C# project of the solution) and writes the
// `Wf3HostsResult` (Hosts.cs, `src/lib/wf3/host.ts`): where the solution runs its workflows
// (HostScanner). Exit code 0 once the result is written (unreadable files are in `problems`); 2
// for bad arguments or an invalid request; 1 when the output file cannot be written.
namespace Baku.Wf3;

internal static class Program
{
    /// <summary>Version of the output format, checked by Baku.</summary>
    public const int FormatVersion = 1;

    public static int Main(string[] args)
    {
        if (args is ["--format-version"])
        {
            Console.Out.WriteLine(FormatVersion);
            return 0;
        }
        if (args.Length > 0 && args[0] == "convert")
            return Convert(args);
        if (args.Length > 0 && args[0] == "hosts")
            return Hosts(args);
        string? project = null, output = null;
        if (args.Length == 0 || args[0] != "read")
            return Usage("expected `read`, `convert`, `hosts` or `--format-version`.");
        for (var i = 1; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--project" when i + 1 < args.Length:
                    project = args[++i];
                    break;
                case "--output" when i + 1 < args.Length:
                    output = args[++i];
                    break;
                default:
                    return Usage($"unexpected argument `{args[i]}`.");
            }
        }
        if (project is null || output is null)
            return Usage("`read` needs --project and --output.");

        return Write(output, Json.Serialize(Reader.Read(project)), 0);
    }

    private static int Convert(string[] args)
    {
        string? requestFile = null, output = null;
        for (var i = 1; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--request" when i + 1 < args.Length:
                    requestFile = args[++i];
                    break;
                case "--output" when i + 1 < args.Length:
                    output = args[++i];
                    break;
                default:
                    return Usage($"unexpected argument `{args[i]}`.");
            }
        }
        if (requestFile is null || output is null)
            return Usage("`convert` needs --request and --output.");
        string text;
        try
        {
            text = File.ReadAllText(requestFile);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return Usage($"cannot read the request: {e.Message}");
        }
        var request = ConversionJson.ReadRequest(text, out var error);
        if (request is null)
            return Usage($"invalid request: {error}");

        var conversion = Converter.Convert(request, out var problems);
        foreach (var problem in problems)
            Console.Error.WriteLine($"Baku.Wf3: {problem}");
        var code = request.Workflows.Any(name => !conversion.Workflows.Any(w => w.FullName == name)) ? 2 : 0;
        return Write(output, ConversionJson.Serialize(conversion), code);
    }

    private static int Hosts(string[] args)
    {
        string? requestFile = null, output = null;
        for (var i = 1; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--request" when i + 1 < args.Length:
                    requestFile = args[++i];
                    break;
                case "--output" when i + 1 < args.Length:
                    output = args[++i];
                    break;
                default:
                    return Usage($"unexpected argument `{args[i]}`.");
            }
        }
        if (requestFile is null || output is null)
            return Usage("`hosts` needs --request and --output.");
        string text;
        try
        {
            text = File.ReadAllText(requestFile);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return Usage($"cannot read the request: {e.Message}");
        }
        var request = HostsJson.ReadRequest(text, out var error);
        if (request is null)
            return Usage($"invalid request: {error}");
        return Write(output, HostsJson.Serialize(HostScanner.Scan(request)), 0);
    }

    private static int Write(string output, string json, int code)
    {
        try
        {
            File.WriteAllText(output, json);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"Baku.Wf3: {e.Message}");
            return 1;
        }
        return code;
    }

    private static int Usage(string message)
    {
        Console.Error.WriteLine($"Baku.Wf3: {message}");
        Console.Error.WriteLine("Usage: dotnet Baku.Wf3.dll read --project <project file> --output <result.json>");
        Console.Error.WriteLine("       dotnet Baku.Wf3.dll convert --request <request.json> --output <result.json>");
        Console.Error.WriteLine("       dotnet Baku.Wf3.dll hosts --request <request.json> --output <result.json>");
        return 2;
    }
}
