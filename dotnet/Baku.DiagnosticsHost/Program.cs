// Diagnostics host of Baku (ADR 0012): JSON-RPC 2.0 over stdin / stdout with LSP-style framing,
// one per Baku, started on first use. Stdout carries protocol messages only; logs go to stderr.
using Baku.DiagnosticsHost;
using Baku.WorkspaceHost.Protocol;

if (args is ["--version"])
{
    Console.WriteLine(DiagnosticsMethods.HostVersion);
    return 0;
}

var output = Console.OpenStandardOutput();
var input = Console.OpenStandardInput();
Console.SetOut(Console.Error);
var log = Console.Error;
await log.WriteLineAsync($"Baku.DiagnosticsHost {DiagnosticsMethods.HostVersion} on .NET {Environment.Version}, pid {Environment.ProcessId}").ConfigureAwait(false);

using var sessions = new Sessions();
using var requests = new RequestSessions();
using var server = new JsonRpcServer(input, output, DiagnosticsMethods.Create(sessions, new Decompiler(), requests), log);
return await server.RunAsync().ConfigureAwait(false);
