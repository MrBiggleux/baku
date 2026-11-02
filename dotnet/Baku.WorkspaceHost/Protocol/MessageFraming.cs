using System.Globalization;
using System.Text;

namespace Baku.WorkspaceHost.Protocol;

/// <summary>
/// Reads messages framed as in the Language Server Protocol: ASCII headers ending with an empty
/// line, then <c>Content-Length</c> bytes of UTF-8 JSON. Other headers (<c>Content-Type</c>) are
/// ignored.
/// </summary>
internal sealed class FrameReader(Stream input)
{
    /// <summary>Largest accepted message (a batch of a few hundred project paths is far below).</summary>
    public const int MaxLength = 64 * 1024 * 1024;

    private readonly byte[] buffer = new byte[16 * 1024];
    private int start;
    private int end;

    /// <summary>Next message body, or <c>null</c> at the end of the stream.</summary>
    /// <exception cref="InvalidDataException">Malformed headers or a truncated body.</exception>
    public async Task<byte[]?> ReadAsync(CancellationToken cancellationToken = default)
    {
        int? length = null;
        while (true)
        {
            var line = await ReadLineAsync(cancellationToken).ConfigureAwait(false);
            if (line is null)
            {
                if (length is null)
                    return null;
                throw new InvalidDataException("end of stream inside the headers");
            }
            if (line.Length == 0)
            {
                // Tolerate stray blank lines between messages.
                if (length is null)
                    continue;
                break;
            }
            var colon = line.IndexOf(':', StringComparison.Ordinal);
            if (colon <= 0)
                throw new InvalidDataException($"malformed header: {line}");
            var name = line[..colon].Trim();
            if (name.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
            {
                if (!int.TryParse(line[(colon + 1)..].Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var value)
                    || value > MaxLength)
                    throw new InvalidDataException($"invalid Content-Length: {line}");
                length = value;
            }
        }

        var body = new byte[length.Value];
        var copied = Math.Min(end - start, body.Length);
        Array.Copy(buffer, start, body, 0, copied);
        start += copied;
        while (copied < body.Length)
        {
            var read = await input.ReadAsync(body.AsMemory(copied), cancellationToken).ConfigureAwait(false);
            if (read == 0)
                throw new InvalidDataException("end of stream inside a message");
            copied += read;
        }
        return body;
    }

    /// <summary>Header line without its CRLF (a lone LF is accepted); <c>null</c> at the end.</summary>
    private async Task<string?> ReadLineAsync(CancellationToken cancellationToken)
    {
        var line = new StringBuilder();
        while (true)
        {
            if (start == end)
            {
                start = 0;
                end = await input.ReadAsync(buffer, cancellationToken).ConfigureAwait(false);
                if (end == 0)
                    return line.Length == 0 ? null : line.ToString();
            }
            var b = buffer[start++];
            if (b == (byte)'\n')
            {
                if (line.Length > 0 && line[^1] == '\r')
                    line.Length--;
                return line.ToString();
            }
            if (line.Length > 8 * 1024)
                throw new InvalidDataException("header line too long");
            line.Append((char)b);
        }
    }
}

/// <summary>Writes framed messages; safe to call from several threads at once.</summary>
internal sealed class FrameWriter(Stream output) : IDisposable
{
    private readonly SemaphoreSlim gate = new(1, 1);

    public async Task WriteAsync(ReadOnlyMemory<byte> body, CancellationToken cancellationToken = default)
    {
        var header = Encoding.ASCII.GetBytes(
            string.Create(CultureInfo.InvariantCulture, $"Content-Length: {body.Length}\r\n\r\n"));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await output.WriteAsync(header, cancellationToken).ConfigureAwait(false);
            await output.WriteAsync(body, cancellationToken).ConfigureAwait(false);
            await output.FlushAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            gate.Release();
        }
    }

    public void Dispose() => gate.Dispose();
}
