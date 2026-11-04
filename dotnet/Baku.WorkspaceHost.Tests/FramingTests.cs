using System.Text;
using Baku.WorkspaceHost.Protocol;

namespace Baku.WorkspaceHost.Tests;

public class FramingTests
{
    private static MemoryStream Frames(params string[] bodies)
    {
        var stream = new MemoryStream();
        using (var writer = new FrameWriter(stream))
            foreach (var body in bodies)
                writer.WriteAsync(Encoding.UTF8.GetBytes(body)).GetAwaiter().GetResult();
        stream.Position = 0;
        return stream;
    }

    [Fact]
    public async Task Reads_back_what_was_written_then_null_at_the_end()
    {
        var reader = new FrameReader(Frames("{\"a\":1}", "{\"b\":\"é\"}"));
        Assert.Equal("{\"a\":1}", Encoding.UTF8.GetString((await reader.ReadAsync())!));
        Assert.Equal("{\"b\":\"é\"}", Encoding.UTF8.GetString((await reader.ReadAsync())!));
        Assert.Null(await reader.ReadAsync());
    }

    [Fact]
    public async Task Counts_bytes_not_characters_and_ignores_other_headers()
    {
        var body = "{\"name\":\"Ćevapi ☕\"}";
        var bytes = Encoding.UTF8.GetBytes(body);
        var text = $"Content-Type: application/vscode-jsonrpc; charset=utf-8\r\ncontent-length: {bytes.Length}\r\n\r\n";
        var stream = new MemoryStream([.. Encoding.ASCII.GetBytes(text), .. bytes]);
        var read = await new FrameReader(new TrickleStream(stream)).ReadAsync();
        Assert.Equal(body, Encoding.UTF8.GetString(read!));
    }

    [Fact]
    public async Task Rejects_malformed_or_truncated_messages()
    {
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            new FrameReader(new MemoryStream(Encoding.ASCII.GetBytes("Content-Length: 10\r\n\r\n{}"))).ReadAsync());
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            new FrameReader(new MemoryStream(Encoding.ASCII.GetBytes("Content-Length: x\r\n\r\n"))).ReadAsync());
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            new FrameReader(new MemoryStream(Encoding.ASCII.GetBytes("no colon\r\n\r\n"))).ReadAsync());
    }

    /// <summary>Returns one byte per read, as a slow pipe may.</summary>
    private sealed class TrickleStream(Stream inner) : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => inner.Read(buffer, offset, Math.Min(1, count));
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
