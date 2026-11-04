using System;

public sealed class {{change}}EventArgs : EventArgs
{
    public {{change}}EventArgs(string value)
    {
        Value = value;
    }

    public string Value { get; }
}
