// WF3 reader of Baku (ADR 0020, WF-M1). Baku runs:
//
//   dotnet Baku.Wf3.dll read --project <project file> --output <result.json>
//   dotnet Baku.Wf3.dll --format-version          (prints the output format version)
//
// It reads the project statically (decision W3: the user's assemblies are never loaded nor run)
// and writes its `Wf3ReadResult` (Model.cs, `src/lib/wf3/types.ts`) into the output file, never
// to stdout. Exit code 0 once the file is written, even when files could not be read (they are
// in `problems`); 2 for bad arguments; 1 when the output file cannot be written.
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
        string? project = null, output = null;
        if (args.Length == 0 || args[0] != "read")
            return Usage("expected `read` or `--format-version`.");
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

        var result = Reader.Read(project);
        try
        {
            File.WriteAllText(output, Json.Serialize(result));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"Baku.Wf3: {e.Message}");
            return 1;
        }
        return 0;
    }

    private static int Usage(string message)
    {
        Console.Error.WriteLine($"Baku.Wf3: {message}");
        Console.Error.WriteLine("Usage: dotnet Baku.Wf3.dll read --project <project file> --output <result.json>");
        return 2;
    }
}
