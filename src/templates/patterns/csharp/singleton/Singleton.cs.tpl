using System;

/// <summary>
/// The single instance of <see cref="{{name}}"/>, created on first use (thread-safe through
/// <see cref="Lazy{T}"/>). With dependency injection, prefer registering it with AddSingleton.
/// </summary>
public sealed class {{name}}
{
    private static readonly Lazy<{{name}}> LazyInstance = new Lazy<{{name}}>(() => new {{name}}());

    private {{name}}()
    {
    }

    /// <summary>The only instance.</summary>
    public static {{name}} Instance => LazyInstance.Value;
}
