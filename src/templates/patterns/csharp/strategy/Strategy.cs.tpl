using System.Threading;
using System.Threading.Tasks;

public sealed class {{item}}{{name}}Strategy : I{{name}}Strategy
{
    public string Key => "{{item|kebab}}";

    public Task ExecuteAsync(CancellationToken cancellationToken = default)
    {
        // TODO: the {{item|lower}} way.
        return Task.CompletedTask;
    }
}
