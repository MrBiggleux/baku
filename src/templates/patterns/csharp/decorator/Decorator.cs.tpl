using System;
using System.Diagnostics;
using Microsoft.Extensions.Logging;

/// <summary>
/// Wraps an <see cref="I{{service}}"/>: logs each call and its duration, then lets the inner
/// service do the work. Registered as the <see cref="I{{service}}"/>, in front of it.
/// </summary>
public sealed class {{decorator}}{{service}} : I{{service}}
{
    private readonly I{{service}} _inner;
    private readonly ILogger<{{decorator}}{{service}}> _logger;

    public {{decorator}}{{service}}(I{{service}} inner, ILogger<{{decorator}}{{service}}> logger)
    {
        _inner = inner ?? throw new ArgumentNullException(nameof(inner));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    public string Handle(string request)
    {
        var watch = Stopwatch.StartNew();
        try
        {
            return _inner.Handle(request);
        }
        finally
        {
            _logger.LogInformation("Handle took {Elapsed} ms", watch.ElapsedMilliseconds);
        }
    }
}
