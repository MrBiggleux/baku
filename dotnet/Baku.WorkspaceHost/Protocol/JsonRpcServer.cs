using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Baku.WorkspaceHost.Protocol;

/// <summary>JSON-RPC 2.0 error codes (LSP values for the cancellation).</summary>
internal static class RpcErrorCodes
{
    public const int ParseError = -32700;
    public const int InvalidRequest = -32600;
    public const int MethodNotFound = -32601;
    public const int InvalidParams = -32602;
    public const int InternalError = -32603;
    /// <summary>MSBuild could not be located (no .NET SDK usable by this runtime).</summary>
    public const int MsBuildUnavailable = -32001;
    /// <summary>Unreadable solution or project file.</summary>
    public const int InvalidData = -32002;
    public const int RequestCancelled = -32800;
}

/// <summary>Error returned to the client as a JSON-RPC error object.</summary>
internal sealed class RpcException(int code, string message, object? data = null) : Exception(message)
{
    public int Code { get; } = code;
    public object? ErrorData { get; } = data;
}

/// <summary>Handler of a method: parameters (absent: <c>null</c>) → result (serialised).</summary>
internal delegate Task<object?> RpcMethod(JsonElement? parameters, CancellationToken cancellationToken);

/// <summary>
/// Minimal JSON-RPC 2.0 server over a framed stream (see <see cref="FrameReader"/>).
/// Requests run concurrently on the thread pool; <c>$/cancelRequest</c> cancels one by id;
/// <c>shutdown</c> then <c>exit</c> (or the end of the input) stops the loop. Only protocol
/// messages are written to the output; diagnostics go to <paramref name="log"/> (stderr).
/// </summary>
internal sealed class JsonRpcServer(Stream input, Stream output, IReadOnlyDictionary<string, RpcMethod> methods, TextWriter log) : IDisposable
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly FrameReader reader = new(input);
    private readonly FrameWriter writer = new(output);
    private readonly ConcurrentDictionary<string, CancellationTokenSource> running = new();
    private readonly ConcurrentDictionary<Task, bool> pending = new();
    private volatile bool shutdownRequested;

    /// <summary>Serves until <c>exit</c> or the end of the input; returns the process exit code.</summary>
    public async Task<int> RunAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            while (true)
            {
                byte[]? body;
                try
                {
                    body = await reader.ReadAsync(cancellationToken).ConfigureAwait(false);
                }
                catch (InvalidDataException e)
                {
                    // The framing is lost: nothing after this point can be trusted.
                    await log.WriteLineAsync($"protocol error, stopping: {e.Message}").ConfigureAwait(false);
                    return 1;
                }
                if (body is null)
                    return 0; // The client went away (Baku closed): stop quietly.

                JsonDocument document;
                try
                {
                    document = JsonDocument.Parse(body);
                }
                catch (JsonException e)
                {
                    await SendErrorAsync(null, RpcErrorCodes.ParseError, e.Message).ConfigureAwait(false);
                    continue;
                }

                using (document)
                {
                    var root = document.RootElement;
                    if (root.ValueKind != JsonValueKind.Object
                        || !root.TryGetProperty("method", out var methodElement)
                        || methodElement.ValueKind != JsonValueKind.String)
                    {
                        // Responses are never expected by the host: ignore them, reject the rest.
                        if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("id", out var badId))
                            await SendErrorAsync(badId.Clone(), RpcErrorCodes.InvalidRequest, "missing method").ConfigureAwait(false);
                        continue;
                    }
                    var method = methodElement.GetString()!;
                    JsonElement? parameters = root.TryGetProperty("params", out var p) ? p.Clone() : null;
                    JsonElement? id = root.TryGetProperty("id", out var i) ? i.Clone() : null;

                    if (id is null)
                    {
                        // Notifications.
                        if (method == "exit")
                            return shutdownRequested ? 0 : 1;
                        if (method == "$/cancelRequest")
                            Cancel(parameters);
                        continue;
                    }

                    if (method == "shutdown")
                    {
                        shutdownRequested = true;
                        await WaitPendingAsync().ConfigureAwait(false);
                        await SendResultAsync(id.Value, null).ConfigureAwait(false);
                        continue;
                    }
                    if (shutdownRequested)
                    {
                        await SendErrorAsync(id, RpcErrorCodes.InvalidRequest, "the host is shutting down").ConfigureAwait(false);
                        continue;
                    }
                    if (!methods.TryGetValue(method, out var handler))
                    {
                        await SendErrorAsync(id, RpcErrorCodes.MethodNotFound, $"unknown method: {method}").ConfigureAwait(false);
                        continue;
                    }
                    Start(id.Value, method, handler, parameters);
                }
            }
        }
        finally
        {
            foreach (var source in running.Values)
                source.Cancel();
        }
    }

    private void Start(JsonElement id, string method, RpcMethod handler, JsonElement? parameters)
    {
        var key = id.GetRawText();
        var source = new CancellationTokenSource();
        running[key] = source;
        var task = Task.Run(async () =>
        {
            try
            {
                var result = await handler(parameters, source.Token).ConfigureAwait(false);
                await SendResultAsync(id, result).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (source.IsCancellationRequested)
            {
                await SendErrorAsync(id, RpcErrorCodes.RequestCancelled, "request cancelled").ConfigureAwait(false);
            }
            catch (RpcException e)
            {
                await SendErrorAsync(id, e.Code, e.Message, e.ErrorData).ConfigureAwait(false);
            }
            catch (JsonException e)
            {
                await SendErrorAsync(id, RpcErrorCodes.InvalidParams, e.Message).ConfigureAwait(false);
            }
#pragma warning disable CA1031 // Any failure of a handler becomes an error response, never a crash.
            catch (Exception e)
#pragma warning restore CA1031
            {
                await log.WriteLineAsync($"{method} failed: {e}").ConfigureAwait(false);
                await SendErrorAsync(id, RpcErrorCodes.InternalError, e.Message).ConfigureAwait(false);
            }
            finally
            {
                running.TryRemove(key, out _);
                source.Dispose();
            }
        });
        pending[task] = true;
        _ = task.ContinueWith(t => pending.TryRemove(t, out _), TaskScheduler.Default);
    }

    private void Cancel(JsonElement? parameters)
    {
        if (parameters is { ValueKind: JsonValueKind.Object } p
            && p.TryGetProperty("id", out var id)
            && running.TryGetValue(id.GetRawText(), out var source))
        {
            try
            {
                source.Cancel();
            }
            catch (ObjectDisposedException)
            {
                // Finished meanwhile.
            }
        }
    }

    private async Task WaitPendingAsync()
    {
        try
        {
            await Task.WhenAll(pending.Keys).ConfigureAwait(false);
        }
#pragma warning disable CA1031 // Failures were already answered.
        catch
#pragma warning restore CA1031
        {
        }
    }

    private Task SendResultAsync(JsonElement id, object? result)
    {
        using var stream = new MemoryStream();
        using (var json = new Utf8JsonWriter(stream))
        {
            json.WriteStartObject();
            json.WriteString("jsonrpc", "2.0");
            json.WritePropertyName("id");
            id.WriteTo(json);
            json.WritePropertyName("result");
            JsonSerializer.Serialize(json, result, result?.GetType() ?? typeof(object), Json);
            json.WriteEndObject();
        }
        return writer.WriteAsync(stream.ToArray());
    }

    private Task SendErrorAsync(JsonElement? id, int code, string message, object? data = null)
    {
        using var stream = new MemoryStream();
        using (var json = new Utf8JsonWriter(stream))
        {
            json.WriteStartObject();
            json.WriteString("jsonrpc", "2.0");
            json.WritePropertyName("id");
            if (id is { } value)
                value.WriteTo(json);
            else
                json.WriteNullValue();
            json.WriteStartObject("error");
            json.WriteNumber("code", code);
            json.WriteString("message", message);
            if (data is not null)
            {
                json.WritePropertyName("data");
                JsonSerializer.Serialize(json, data, data.GetType(), Json);
            }
            json.WriteEndObject();
            json.WriteEndObject();
        }
        return writer.WriteAsync(stream.ToArray());
    }

    public void Dispose() => writer.Dispose();
}
