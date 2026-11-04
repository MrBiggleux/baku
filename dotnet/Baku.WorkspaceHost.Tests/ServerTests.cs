using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost.Tests;

/// <summary>A server running on in-process pipes, and the client side of the protocol.</summary>
internal sealed class Connection : IAsyncDisposable
{
    private readonly AnonymousPipeServerStream toServer = new(PipeDirection.Out);
    private readonly AnonymousPipeClientStream serverInput;
    private readonly AnonymousPipeServerStream toClient = new(PipeDirection.Out);
    private readonly AnonymousPipeClientStream clientInput;
    private readonly FrameWriter writer;
    private readonly FrameReader reader;
    private readonly JsonRpcServer server;
    public Task<int> Run { get; }

    public Connection(IReadOnlyDictionary<string, RpcMethod>? methods = null)
    {
        serverInput = new AnonymousPipeClientStream(PipeDirection.In, toServer.ClientSafePipeHandle);
        clientInput = new AnonymousPipeClientStream(PipeDirection.In, toClient.ClientSafePipeHandle);
        writer = new FrameWriter(toServer);
        reader = new FrameReader(clientInput);
        server = new JsonRpcServer(serverInput, toClient, methods ?? HostMethods.Create(), TextWriter.Null);
        Run = Task.Run(() => server.RunAsync());
    }

    public Task SendAsync(object message) => writer.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(message));

    public Task SendRawAsync(string body) => writer.WriteAsync(Encoding.UTF8.GetBytes(body));

    public Task RequestAsync(int id, string method, object? parameters = null) =>
        SendAsync(new { jsonrpc = "2.0", id, method, @params = parameters });

    public async Task<JsonElement> ReceiveAsync()
    {
        var body = await reader.ReadAsync().WaitAsync(TimeSpan.FromSeconds(60));
        Assert.NotNull(body);
        return JsonDocument.Parse(body!).RootElement.Clone();
    }

    /// <summary>The client closes its side: the server sees the end of its input.</summary>
    public void CloseInput() => toServer.Dispose();

    public async ValueTask DisposeAsync()
    {
        toServer.Dispose();
        await Run.WaitAsync(TimeSpan.FromSeconds(30));
        server.Dispose();
        writer.Dispose();
        serverInput.Dispose();
        toClient.Dispose();
        clientInput.Dispose();
    }
}

public class ServerTests
{
    [Fact]
    public async Task Initialize_reports_the_host_and_msbuild()
    {
        await using var connection = new Connection();
        await connection.RequestAsync(1, "initialize", new { });
        var response = await connection.ReceiveAsync();
        Assert.Equal(1, response.GetProperty("id").GetInt32());
        var result = response.GetProperty("result");
        Assert.False(string.IsNullOrEmpty(result.GetProperty("hostVersion").GetString()));
        Assert.Equal(Environment.Version.ToString(), result.GetProperty("runtimeVersion").GetString());
        // The tests run with an SDK: MSBuild must be found.
        var msbuild = result.GetProperty("msbuild");
        Assert.Matches(@"^\d+\.\d+", msbuild.GetProperty("version").GetString());
        Assert.True(Directory.Exists(msbuild.GetProperty("path").GetString()));
    }

    [Fact]
    public async Task Answers_unknown_methods_and_bad_parameters_with_errors()
    {
        await using var connection = new Connection();
        await connection.RequestAsync(1, "nope");
        var unknown = await connection.ReceiveAsync();
        Assert.Equal(RpcErrorCodes.MethodNotFound, unknown.GetProperty("error").GetProperty("code").GetInt32());

        await connection.RequestAsync(2, "solution/load", 42);
        var bad = await connection.ReceiveAsync();
        Assert.Equal(RpcErrorCodes.InvalidParams, bad.GetProperty("error").GetProperty("code").GetInt32());

        await connection.SendAsync(new { jsonrpc = "2.0", id = "s", method = "solution/load", @params = new { path = "/no/such.sln" } });
        var missing = await connection.ReceiveAsync();
        Assert.Equal("s", missing.GetProperty("id").GetString());
        Assert.Equal(RpcErrorCodes.InvalidParams, missing.GetProperty("error").GetProperty("code").GetInt32());
    }

    [Fact]
    public async Task Cancels_a_running_request()
    {
        var methods = new Dictionary<string, RpcMethod>
        {
            ["test/wait"] = async (_, token) =>
            {
                await Task.Delay(Timeout.Infinite, token);
                return null;
            },
            ["test/echo"] = (p, _) => Task.FromResult<object?>(p?.GetProperty("text").GetString()),
        };
        await using var connection = new Connection(methods);
        await connection.RequestAsync(1, "test/wait");
        // Requests run concurrently: a later one is answered while the first one waits.
        await connection.RequestAsync(2, "test/echo", new { text = "hi" });
        var echo = await connection.ReceiveAsync();
        Assert.Equal(2, echo.GetProperty("id").GetInt32());
        Assert.Equal("hi", echo.GetProperty("result").GetString());

        await connection.SendAsync(new { jsonrpc = "2.0", method = "$/cancelRequest", @params = new { id = 1 } });
        var cancelled = await connection.ReceiveAsync();
        Assert.Equal(1, cancelled.GetProperty("id").GetInt32());
        Assert.Equal(RpcErrorCodes.RequestCancelled, cancelled.GetProperty("error").GetProperty("code").GetInt32());
    }

    [Fact]
    public async Task Shutdown_then_exit_stops_with_code_zero()
    {
        await using var connection = new Connection();
        await connection.RequestAsync(7, "shutdown");
        var response = await connection.ReceiveAsync();
        Assert.Equal(JsonValueKind.Null, response.GetProperty("result").ValueKind);
        await connection.RequestAsync(8, "initialize");
        Assert.Equal(RpcErrorCodes.InvalidRequest, (await connection.ReceiveAsync()).GetProperty("error").GetProperty("code").GetInt32());
        await connection.SendAsync(new { jsonrpc = "2.0", method = "exit" });
        Assert.Equal(0, await connection.Run.WaitAsync(TimeSpan.FromSeconds(10)));
    }

    [Fact]
    public async Task Reports_parse_errors_and_stops_at_the_end_of_the_input()
    {
        await using var connection = new Connection();
        // A valid message without method nor id is ignored.
        await connection.SendAsync(new { });
        await connection.SendRawAsync("{oops");
        var error = await connection.ReceiveAsync();
        Assert.Equal(JsonValueKind.Null, error.GetProperty("id").ValueKind);
        Assert.Equal(RpcErrorCodes.ParseError, error.GetProperty("error").GetProperty("code").GetInt32());
        connection.CloseInput();
        Assert.Equal(0, await connection.Run.WaitAsync(TimeSpan.FromSeconds(10)));
    }

    [Fact]
    public async Task Evaluates_projects_through_the_protocol()
    {
        using var workspace = Fixture.Create();
        await using var connection = new Connection();
        await connection.RequestAsync(1, "project/evaluateMany", new
        {
            solutionPath = Path.Combine(workspace.Root, "Contoso.slnx"),
            configuration = "Release",
            projects = new object[]
            {
                new { path = "src/Contoso.App/Contoso.App.csproj" },
                new { path = "src/Contoso.Core/Contoso.Core.csproj", targetFramework = "netstandard2.0" },
            },
        });
        var response = await connection.ReceiveAsync();
        var projects = response.GetProperty("result").GetProperty("projects");
        Assert.Equal(2, projects.GetArrayLength());
        Assert.Equal("contoso", projects[0].GetProperty("assemblyName").GetString());
        Assert.Equal("netstandard2.0", projects[1].GetProperty("targetFramework").GetString());
        // Absent values are omitted, not null.
        Assert.False(projects[0].TryGetProperty("error", out _));
    }
}
