using System.Diagnostics;
using Microsoft.Build.Locator;

namespace Baku.WorkspaceHost;

/// <summary>
/// Finds the MSBuild of the installed .NET SDK (Microsoft.Build.Locator) and registers it, once,
/// before any MSBuild type is used: the host never ships MSBuild (ADR 0007). The SDK chosen is
/// the one `dotnet` picks in the working directory (Baku starts the host in the workspace root,
/// so its <c>global.json</c> applies).
/// </summary>
internal static class MsBuildLocation
{
    private static readonly object Gate = new();
    private static MsBuildInfo? info;
    private static string? error;

    /// <summary>MSBuild registered by <see cref="EnsureRegistered"/>, or <c>null</c>.</summary>
    public static MsBuildInfo? Info
    {
        get
        {
            lock (Gate)
                return info;
        }
    }

    /// <summary>Why MSBuild could not be registered, or <c>null</c>.</summary>
    public static string? Error
    {
        get
        {
            lock (Gate)
                return error;
        }
    }

    /// <summary>Registers MSBuild if not done yet; returns it, or <c>null</c> with <see cref="Error"/> set.</summary>
    public static MsBuildInfo? EnsureRegistered()
    {
        lock (Gate)
        {
            if (info is not null || error is not null)
                return info;
            try
            {
                if (MSBuildLocator.IsRegistered)
                {
                    // Registered by someone else (tests): describe the first instance found.
                    var known = MSBuildLocator.QueryVisualStudioInstances().FirstOrDefault();
                    info = known is null ? new MsBuildInfo("?", "?", "") : Describe(known);
                    return info;
                }
                var instance = MSBuildLocator.QueryVisualStudioInstances()
                    .OrderByDescending(i => i.Version)
                    .FirstOrDefault();
                if (instance is null)
                {
                    error = $"no .NET SDK usable by the .NET {Environment.Version} runtime was found";
                    return null;
                }
                // RegisterDefaults honours global.json; fall back to the newest instance found.
                try
                {
                    instance = MSBuildLocator.RegisterDefaults();
                }
                catch (InvalidOperationException)
                {
                    MSBuildLocator.RegisterInstance(instance);
                }
                info = Describe(instance);
                return info;
            }
#pragma warning disable CA1031 // Any failure means "no MSBuild": reported, never thrown.
            catch (Exception e)
#pragma warning restore CA1031
            {
                error = e.Message;
                return null;
            }
        }
    }

    private static MsBuildInfo Describe(VisualStudioInstance instance)
    {
        var dll = Path.Combine(instance.MSBuildPath, "Microsoft.Build.dll");
        var version = "?";
        if (File.Exists(dll))
        {
            var product = FileVersionInfo.GetVersionInfo(dll).ProductVersion ?? "?";
            // `17.8.43+d4c1b9a…`: the commit is noise for the user.
            version = product.Split('+')[0];
        }
        return new MsBuildInfo(version, instance.Version.ToString(), instance.MSBuildPath);
    }
}
