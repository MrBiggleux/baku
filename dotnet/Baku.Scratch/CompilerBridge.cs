// The C# compiler (Baku.Scratch.Compiler and its Roslyn) in an assembly load context of its
// own: an application often brings another Roslyn (EF Core Design does), which stays in the
// default context. Called by reflection with strings in and out (CompilerEntry).
using System.Reflection;
using System.Runtime.Loader;

namespace Baku.Scratch;

internal sealed class CompilerBridge
{
    private readonly MethodInfo compile;
    private readonly MethodInfo diagnose;
    private readonly MethodInfo complete;
    private readonly MethodInfo quickInfo;

    public CompilerBridge(string folder)
    {
        var context = new CompilerContext(folder);
        var assembly = context.LoadFromAssemblyPath(Path.Combine(folder, "Baku.Scratch.Compiler.dll"));
        var entry = assembly.GetType("Baku.Scratch.Compiler.CompilerEntry", throwOnError: true)!;
        compile = entry.GetMethod("Compile")!;
        diagnose = entry.GetMethod("Diagnose")!;
        complete = entry.GetMethod("Complete")!;
        quickInfo = entry.GetMethod("QuickInfoAt")!;
    }

    /// <summary>The compiler next to this host (published together).</summary>
    public static CompilerBridge Default { get; } =
        new(Path.GetDirectoryName(typeof(CompilerBridge).Assembly.Location) ?? AppContext.BaseDirectory);

    public (string Result, byte[]? Image) Compile(string request, Type globals)
    {
        var arguments = new object?[] { request, globals, null };
        var result = (string)Invoke(compile, arguments);
        return (result, arguments[2] as byte[]);
    }

    public string Diagnose(string request, Type globals) => (string)Invoke(diagnose, [request, globals]);

    public string Complete(string request, Type globals) => (string)Invoke(complete, [request, globals]);

    public string QuickInfo(string request, Type globals) => (string)Invoke(quickInfo, [request, globals]);

    private static object Invoke(MethodInfo method, object?[] arguments)
    {
        try
        {
            return method.Invoke(null, arguments)!;
        }
        catch (TargetInvocationException e) when (e.InnerException is not null)
        {
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(e.InnerException).Throw();
            throw;
        }
    }

    /// <summary>Loads from the host's folder first (its own Roslyn and its dependencies).</summary>
    private sealed class CompilerContext(string folder) : AssemblyLoadContext("Baku.Scratch.Compiler")
    {
        protected override Assembly? Load(AssemblyName assemblyName)
        {
            var candidate = Path.Combine(folder, assemblyName.Name + ".dll");
            return File.Exists(candidate) ? LoadFromAssemblyPath(candidate) : null;
        }
    }
}
