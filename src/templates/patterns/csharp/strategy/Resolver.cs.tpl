using System;
using System.Collections.Generic;
using System.Linq;

/// <summary>
/// Finds a strategy by its key among those registered (every <see cref="I{{name}}Strategy"/> of
/// the container is given to the constructor).
/// </summary>
public sealed class {{name}}StrategyResolver
{
    private readonly IReadOnlyDictionary<string, I{{name}}Strategy> _strategies;

    public {{name}}StrategyResolver(IEnumerable<I{{name}}Strategy> strategies)
    {
        _strategies = strategies.ToDictionary(s => s.Key, StringComparer.OrdinalIgnoreCase);
    }

    public IEnumerable<string> Keys => _strategies.Keys;

    public I{{name}}Strategy Resolve(string key) =>
        _strategies.TryGetValue(key, out var strategy)
            ? strategy
            : throw new KeyNotFoundException($"No {{name|lower}} strategy '{key}'.");
}
