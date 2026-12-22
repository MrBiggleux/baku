using System.Reflection;
using System.Text.Json;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost;

/// <summary>
/// Methods of the workspace host (docs/ARCHITECTURE.md, ".NET workspace host"):
/// <c>initialize</c>, <c>solution/load</c>, <c>project/evaluate</c>, <c>project/evaluateMany</c>,
/// <c>project/properties</c> and <c>project/setProperties</c> (issue #33), <c>project/fileProperties</c>,
/// <c>project/setFileProperties</c> and <c>project/includeFiles</c>, <c>solution/edit</c> and
/// <c>solution/migrate</c> (issue #34), <c>project/frameworks</c> and <c>project/retarget</c> (issue #36), <c>resx/generate</c> and <c>settings/generate</c> (issue #62), <c>pdb/sources</c> (issue #78), the <c>nuget/*</c> methods (issue #35, <see cref="NuGetPlugin"/>);
/// <c>shutdown</c>, <c>exit</c> and <c>$/cancelRequest</c> are handled by <see cref="JsonRpcServer"/>.
/// </summary>
internal static class HostMethods
{
    public static string HostVersion { get; } =
        (typeof(HostMethods).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0")
        .Split('+')[0];

    public static IReadOnlyDictionary<string, RpcMethod> Create()
    {
        var methods = Core();
        // NuGet package manager (issue #35), in its own load context (NuGetPlugin.cs).
        foreach (var method in NuGetPlugin.Methods)
            methods[method] = (parameters, cancellationToken) => NuGetPlugin.InvokeAsync(method, parameters, cancellationToken);
        return methods;
    }

    private static Dictionary<string, RpcMethod> Core() => new()
    {
        ["initialize"] = (_, _) => Task.FromResult<object?>(Initialize()),
        ["solution/load"] = async (parameters, cancellationToken) =>
        {
            var request = Parse<SolutionLoadParams>(parameters);
            if (string.IsNullOrWhiteSpace(request.Path))
                throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
            return await SolutionLoader.LoadAsync(request.Path, cancellationToken).ConfigureAwait(false);
        },
        ["project/evaluate"] = async (parameters, cancellationToken) =>
        {
            var request = Parse<EvaluateParams>(parameters);
            if (string.IsNullOrWhiteSpace(request.Path))
                throw new RpcException(RpcErrorCodes.InvalidParams, "missing path");
            var batch = new EvaluateManyParams([request]);
            var result = await ProjectEvaluator.EvaluateManyAsync(batch, Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false);
            return result.Projects[0];
        },
        ["project/evaluateMany"] = async (parameters, cancellationToken) =>
            await ProjectEvaluator.EvaluateManyAsync(Parse<EvaluateManyParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["project/properties"] = async (parameters, cancellationToken) =>
            await ProjectProperties.ReadAsync(Parse<PropertiesParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["project/setProperties"] = async (parameters, cancellationToken) =>
            await ProjectProperties.WriteAsync(Parse<SetPropertiesParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        // Build action, copy and custom tool of a file; files added to a classic project (FileProperties.cs).
        ["project/fileProperties"] = async (parameters, cancellationToken) =>
            await FileProperties.ReadAsync(Parse<FilePropertiesParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["project/setFileProperties"] = async (parameters, cancellationToken) =>
            await FileProperties.WriteAsync(Parse<SetFilePropertiesParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["project/includeFiles"] = async (parameters, cancellationToken) =>
            await FileProperties.IncludeAsync(Parse<IncludeFilesParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["solution/edit"] = async (parameters, cancellationToken) =>
            await SolutionEditor.EditAsync(Parse<SolutionEditParams>(parameters), cancellationToken).ConfigureAwait(false),
        ["regex/check"] = (parameters, _) =>
            Task.FromResult<object?>(RegexCheck.Check(Parse<RegexCheckParams>(parameters))),
        ["project/createKey"] = (parameters, _) =>
            Task.FromResult<object?>(StrongNameKey.Write(Parse<CreateKeyParams>(parameters))),
        // Configuration manager (ConfigurationManager.cs).
        ["solution/configurations"] = async (parameters, cancellationToken) =>
            await ConfigurationManager.ReadAsync(Parse<ConfigurationsParams>(parameters), cancellationToken).ConfigureAwait(false),
        ["solution/editConfigurations"] = async (parameters, cancellationToken) =>
            await ConfigurationManager.EditAsync(Parse<ConfigurationsEditParams>(parameters), cancellationToken).ConfigureAwait(false),
        ["solution/migrate"] = async (parameters, cancellationToken) =>
            await SolutionEditor.MigrateAsync(Parse<SolutionMigrateParams>(parameters), cancellationToken).ConfigureAwait(false),
        // Retargeting of the solution (issue #36, Retarget.cs).
        ["project/frameworks"] = async (parameters, cancellationToken) =>
            await Retarget.ReadAsync(Parse<FrameworksParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        ["project/retarget"] = async (parameters, cancellationToken) =>
            await Retarget.ApplyAsync(Parse<RetargetParams>(parameters), Directory.GetCurrentDirectory(), cancellationToken).ConfigureAwait(false),
        // Designer.cs of .resx and .settings files, App.config of the settings (issue #62).
        ["resx/generate"] = async (parameters, cancellationToken) =>
            await ResxGenerator.GenerateAsync(Parse<GenerateParams>(parameters), cancellationToken).ConfigureAwait(false),
        ["settings/generate"] = async (parameters, cancellationToken) =>
            await SettingsGenerator.GenerateAsync(Parse<GenerateParams>(parameters), cancellationToken).ConfigureAwait(false),
        // Source files of a type and SourceLink of a PDB (issue #78, PdbSources.cs).
        ["pdb/sources"] = (parameters, _) => Task.FromResult<object?>(PdbSources.Read(Parse<PdbSourcesParams>(parameters))),
    };

    internal static InitializeResult Initialize()
    {
        var msbuild = MsBuildLocation.EnsureRegistered();
        return new InitializeResult(HostVersion, Environment.Version.ToString(), msbuild, msbuild is null ? MsBuildLocation.Error : null);
    }

    private static T Parse<T>(JsonElement? parameters)
    {
        if (parameters is not { ValueKind: JsonValueKind.Object } value)
            throw new RpcException(RpcErrorCodes.InvalidParams, "parameters must be an object");
        return value.Deserialize<T>(JsonRpcServer.Json)
            ?? throw new RpcException(RpcErrorCodes.InvalidParams, "missing parameters");
    }
}
