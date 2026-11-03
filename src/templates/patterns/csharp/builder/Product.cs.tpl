/// <summary>Built by <see cref="{{product}}Builder"/>.</summary>
{{#if records}}
public sealed record {{product}}({{#each properties}}string {{this}}{{#if !@last}}, {{/if}}{{/each}});
{{else}}
public sealed class {{product}}
{
    public {{product}}({{#each properties}}string {{this|arg}}{{#if !@last}}, {{/if}}{{/each}})
    {
{{#each properties}}
        {{this}} = {{this|arg}};
{{/each}}
    }

{{#each properties}}
    public string {{this}} { get; }

{{/each}}
}
{{/if}}
