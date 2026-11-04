using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

{{#if mode == "timer"}}
/// <summary>Runs <see cref="RunOnceAsync"/> every {{minutes}} minutes while the application runs.</summary>
{{else}}
/// <summary>Works through <see cref="I{{name}}Queue"/> while the application runs.</summary>
{{/if}}
public sealed class {{name}}Worker : BackgroundService
{
{{#if mode == "timer"}}
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes({{minutes}});
{{else}}
    private readonly I{{name}}Queue _queue;
{{/if}}
    private readonly ILogger<{{name}}Worker> _logger;

{{#if mode == "timer"}}
    public {{name}}Worker(ILogger<{{name}}Worker> logger)
    {
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                await RunOnceAsync(stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                _logger.LogError(exception, "{{name}} failed");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private Task RunOnceAsync(CancellationToken cancellationToken)
    {
        // TODO: the work of one run.
        _logger.LogDebug("{{name}} ran");
        return Task.CompletedTask;
    }
{{else}}
    public {{name}}Worker(I{{name}}Queue queue, ILogger<{{name}}Worker> logger)
    {
        _queue = queue ?? throw new ArgumentNullException(nameof(queue));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            Func<CancellationToken, ValueTask> work;
            try
            {
                work = await _queue.DequeueAsync(stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }

            try
            {
                await work(stoppingToken);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                _logger.LogError(exception, "A {{name|lower}} work item failed");
            }
        }
    }
{{/if}}
}
