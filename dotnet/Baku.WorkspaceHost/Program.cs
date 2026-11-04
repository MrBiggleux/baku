// .NET workspace host of Baku: JSON-RPC 2.0 over stdin / stdout with LSP-style framing.
// Started by Baku once per main tab (ADR 0009), in the workspace root, and stopped with it.
// Stdout carries protocol messages only: anything else (logs, a stray Console.WriteLine) goes
// to stderr, which Baku keeps for error reports.
using Baku.WorkspaceHost;
using Baku.WorkspaceHost.Protocol;

if (args is ["--version"])
{
    Console.WriteLine(HostMethods.HostVersion);
    return 0;
}

// `restore-packages-config …`: a command line run by Baku as a task (issue #35), not the server.
if (args is ["restore-packages-config", .. var rest])
    return await NuGetPlugin.RestorePackagesConfigAsync(rest).ConfigureAwait(false);

var output = Console.OpenStandardOutput();
var input = Console.OpenStandardInput();
Console.SetOut(Console.Error);
var log = Console.Error;
await log.WriteLineAsync($"Baku.WorkspaceHost {HostMethods.HostVersion} on .NET {Environment.Version}, pid {Environment.ProcessId}").ConfigureAwait(false);

using var server = new JsonRpcServer(input, output, HostMethods.Create(), log);
return await server.RunAsync().ConfigureAwait(false);
