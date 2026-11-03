using System;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;

/// <summary>A bounded queue: writers wait when it holds 100 items.</summary>
public sealed class {{name}}Queue : I{{name}}Queue
{
    private readonly Channel<Func<CancellationToken, ValueTask>> _channel =
        Channel.CreateBounded<Func<CancellationToken, ValueTask>>(new BoundedChannelOptions(100)
        {
            FullMode = BoundedChannelFullMode.Wait,
        });

    public ValueTask EnqueueAsync(Func<CancellationToken, ValueTask> work, CancellationToken cancellationToken = default) =>
        _channel.Writer.WriteAsync(work ?? throw new ArgumentNullException(nameof(work)), cancellationToken);

    public ValueTask<Func<CancellationToken, ValueTask>> DequeueAsync(CancellationToken cancellationToken) =>
        _channel.Reader.ReadAsync(cancellationToken);
}
