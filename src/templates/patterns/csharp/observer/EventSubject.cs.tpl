using System;

/// <summary>Raises <see cref="{{change}}"/>; handlers subscribe with <c>+=</c>.</summary>
public class {{subject}}
{
    public event EventHandler<{{change}}EventArgs>{{?}} {{change}};

    public void Publish(string value) => On{{change}}(new {{change}}EventArgs(value));

    protected virtual void On{{change}}({{change}}EventArgs e) => {{change}}?.Invoke(this, e);
}
