using System;
{{#if kind == "caching"}}
using System.Collections.Concurrent;
{{/if}}

{{#if kind == "caching"}}
/// <summary>Answers from its cache, asking the real service only once per id.</summary>
public sealed class {{kind|pascal}}{{subject}}Proxy : I{{subject}}
{
    private readonly I{{subject}} _inner;
    private readonly ConcurrentDictionary<int, string> _cache = new ConcurrentDictionary<int, string>();

    public {{kind|pascal}}{{subject}}Proxy(I{{subject}} inner)
    {
        _inner = inner ?? throw new ArgumentNullException(nameof(inner));
    }

    public string Get(int id) => _cache.GetOrAdd(id, key => _inner.Get(key));

    /// <summary>Forgets the cached answers.</summary>
    public void Clear() => _cache.Clear();
}
{{else}}
/// <summary>Creates the real service on the first call only (thread-safe).</summary>
public sealed class {{kind|pascal}}{{subject}}Proxy : I{{subject}}
{
    private readonly Lazy<I{{subject}}> _inner;

    public {{kind|pascal}}{{subject}}Proxy(Func<I{{subject}}> create)
    {
        if (create is null)
        {
            throw new ArgumentNullException(nameof(create));
        }

        _inner = new Lazy<I{{subject}}>(create);
    }

    public string Get(int id) => _inner.Value.Get(id);
}
{{/if}}
