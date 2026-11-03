using System;

{{#if records}}
public sealed record {{change}}(string Value, DateTimeOffset At);
{{else}}
public sealed class {{change}}
{
    public {{change}}(string value, DateTimeOffset at)
    {
        Value = value;
        At = at;
    }

    public string Value { get; }

    public DateTimeOffset At { get; }
}
{{/if}}
