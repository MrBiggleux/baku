using System.Threading;
using System.Threading.Tasks;

/// <summary>One way of doing it; <see cref="Key"/> chooses it.</summary>
public interface I{{name}}Strategy
{
    string Key { get; }

    Task ExecuteAsync(CancellationToken cancellationToken = default);
}
