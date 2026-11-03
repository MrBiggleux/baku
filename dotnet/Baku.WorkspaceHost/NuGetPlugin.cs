using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost;

/// <summary>
/// The NuGet package manager (issue #35, <c>Baku.WorkspaceHost.NuGet</c>), loaded on first use
/// into its own <see cref="AssemblyLoadContext"/> from the <c>nuget/</c> folder next to the host.
/// MSBuild loads the SDK's NuGet.Frameworks into the default context (property functions), and
/// a newer SDK may ship a newer one than the NuGet client libraries of Baku: kept apart, neither
/// replaces the other. MSBuild itself is shared (resolved by Microsoft.Build.Locator in the default
/// context). Only strings, tasks and a cancellation token cross the boundary.
/// </summary>
internal static class NuGetPlugin
{
    private const string AssemblyFile = "Baku.WorkspaceHost.NuGet.dll";

    /// <summary>Methods of the plugin (its <c>Entry.Methods</c>, listed here so that the host
    /// knows them without loading it).</summary>
    public static readonly IReadOnlyList<string> Methods =
        ["nuget/sources", "nuget/search", "nuget/metadata", "nuget/details", "nuget/projects", "nuget/edit", "nuget/clearCache", "nuget/frameworkCheck"];

    /// <summary>Methods that read or write projects: MSBuild is registered before them
    /// (<c>nuget/retargetConfig</c> is called by the host itself, Retarget.cs).</summary>
    private static readonly HashSet<string> NeedMsBuild = ["nuget/projects", "nuget/edit", "nuget/frameworkCheck", "nuget/retargetConfig"];

    private static readonly Lazy<Assembly> Plugin = new(Load, LazyThreadSafetyMode.ExecutionAndPublication);

    /// <summary><c>BAKU_NUGET_PLUGIN</c> (tests, development), else <c>nuget/</c> next to the host.</summary>
    internal static string PluginPath =>
        Environment.GetEnvironmentVariable("BAKU_NUGET_PLUGIN") is { Length: > 0 } path
            ? path
            : Path.Combine(AppContext.BaseDirectory, "nuget", AssemblyFile);

    private static Assembly Load()
    {
        var path = PluginPath;
        if (!File.Exists(path))
            throw new RpcException(RpcErrorCodes.InternalError, $"NuGet plugin not found: {path}");
        return new PluginContext(path).LoadFromAssemblyPath(path);
    }

    private static MethodInfo Entry(string name) =>
        Plugin.Value.GetType("Baku.WorkspaceHost.NuGet.Entry", throwOnError: true)!.GetMethod(name, BindingFlags.Public | BindingFlags.Static)
            ?? throw new RpcException(RpcErrorCodes.InternalError, $"NuGet plugin: {name} missing");

    public static async Task<object?> InvokeAsync(string method, JsonElement? parameters, CancellationToken cancellationToken)
    {
        if (NeedMsBuild.Contains(method) && MsBuildLocation.EnsureRegistered() is null)
            throw new RpcException(RpcErrorCodes.MsBuildUnavailable, MsBuildLocation.Error ?? "MSBuild not found");
        var json = parameters is { ValueKind: JsonValueKind.Object } p ? p.GetRawText() : "{}";
        var task = (Task<string>)Entry("InvokeAsync").Invoke(null, [method, json, cancellationToken])!;
        var answer = await task.ConfigureAwait(false);
        using var document = JsonDocument.Parse(answer);
        if (document.RootElement.TryGetProperty("error", out var error))
        {
            throw new RpcException(
                error.TryGetProperty("code", out var code) ? code.GetInt32() : RpcErrorCodes.InternalError,
                error.TryGetProperty("message", out var message) ? message.GetString() ?? "" : "");
        }
        return document.RootElement.TryGetProperty("result", out var result) ? result.Clone() : null;
    }

    /// <summary><c>restore-packages-config</c> command line: progress on stdout (Baku's Output panel).</summary>
    public static async Task<int> RestorePackagesConfigAsync(string[] args, TextWriter? output = null)
    {
        output ??= Console.Out;
        var task = (Task<int>)Entry("RestorePackagesConfigAsync").Invoke(null, [args, output, CancellationToken.None])!;
        var code = await task.ConfigureAwait(false);
        await output.FlushAsync().ConfigureAwait(false);
        return code;
    }

    /// <summary>Resolves the plugin's own dependencies (its deps.json) in its context; MSBuild
    /// and the framework from the default one.</summary>
    private sealed class PluginContext(string path) : AssemblyLoadContext("Baku.NuGet")
    {
        private readonly AssemblyDependencyResolver resolver = new(path);

        protected override Assembly? Load(AssemblyName assemblyName)
        {
            if (assemblyName.Name?.StartsWith("Microsoft.Build", StringComparison.OrdinalIgnoreCase) == true)
                return null;
            var file = resolver.ResolveAssemblyToPath(assemblyName);
            return file is null ? null : LoadFromAssemblyPath(file);
        }

        protected override IntPtr LoadUnmanagedDll(string unmanagedDllName)
        {
            var file = resolver.ResolveUnmanagedDllToPath(unmanagedDllName);
            return file is null ? IntPtr.Zero : LoadUnmanagedDllFromPath(file);
        }
    }
}
