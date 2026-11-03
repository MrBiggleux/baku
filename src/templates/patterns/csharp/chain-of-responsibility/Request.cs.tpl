{{#if records}}
public sealed record {{name}}Request(decimal Amount, string Reason);
{{else}}
public sealed class {{name}}Request
{
    public {{name}}Request(decimal amount, string reason)
    {
        Amount = amount;
        Reason = reason;
    }

    public decimal Amount { get; }

    public string Reason { get; }
}
{{/if}}
