{{#if records}}
/// <summary>Why an operation failed: a stable code for programs, a message for people.</summary>
public sealed record {{error}}(string Code, string Message);
{{else}}
/// <summary>Why an operation failed: a stable code for programs, a message for people.</summary>
public sealed class {{error}}
{
    public {{error}}(string code, string message)
    {
        Code = code;
        Message = message;
    }

    public string Code { get; }

    public string Message { get; }
}
{{/if}}
