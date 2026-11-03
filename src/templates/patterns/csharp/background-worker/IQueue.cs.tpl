using System;
using System.Threading;
using System.Threading.Tasks;

/// <summary>Work for <see cref="{{name}}Worker"/>, run in the background in order.</summary>
public interface I{{name}}Queue
{
    ValueTask EnqueueAsync(Func<CancellationToken, ValueTask> work, CancellationToken cancellationToken = default);

    ValueTask<Func<CancellationToken, ValueTask>> DequeueAsync(CancellationToken cancellationToken);
}
