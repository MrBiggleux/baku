using System;

/// <summary>A node of the tree: a <see cref="{{leaf}}"/> or a <see cref="{{composite}}"/>.</summary>
public abstract class {{component}}
{
    protected {{component}}(string name)
    {
        Name = name ?? throw new ArgumentNullException(nameof(name));
    }

    public string Name { get; }

    public abstract long Size();
}
