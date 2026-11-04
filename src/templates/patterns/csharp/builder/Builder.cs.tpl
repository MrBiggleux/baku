using System;

/// <summary>Builds a <see cref="{{product}}"/>: <c>new {{product}}Builder().With…().Build()</c>.</summary>
public sealed class {{product}}Builder
{
{{#each properties}}
    private string{{?}} _{{this|camel}};
{{/each}}

{{#each properties}}
    public {{product}}Builder With{{this}}(string value)
    {
        _{{this|camel}} = value ?? throw new ArgumentNullException(nameof(value));
        return this;
    }

{{/each}}
    /// <summary>The object, once every value is given.</summary>
    public {{product}} Build()
    {
{{#each properties}}
        if (_{{this|camel}} is null)
        {
            throw new InvalidOperationException("{{this}} is required.");
        }

{{/each}}
        return new {{product}}({{#each properties}}_{{this|camel}}{{#if !@last}}, {{/if}}{{/each}});
    }
}
