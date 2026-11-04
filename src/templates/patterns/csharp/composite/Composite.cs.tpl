using System;
using System.Collections.Generic;
using System.Linq;

/// <summary>A node with children: its size is theirs.</summary>
public sealed class {{composite}} : {{component}}
{
    private readonly List<{{component}}> _children = new List<{{component}}>();

    public {{composite}}(string name)
        : base(name)
    {
    }

    public IReadOnlyList<{{component}}> Children => _children;

    public {{composite}} Add({{component}} child)
    {
        _children.Add(child ?? throw new ArgumentNullException(nameof(child)));
        return this;
    }

    public bool Remove({{component}} child) => _children.Remove(child);

    public override long Size() => _children.Sum(child => child.Size());
}
