using System;
{{#if mediatr}}
using MediatR;
{{/if}}

{{#if records}}
public sealed record {{name}}{{kind|pascal}}({{#each fields}}string {{this}}{{#if !@last}}, {{/if}}{{/each}}){{#if mediatr}} : IRequest<{{result}}>{{/if}};
{{else}}
public sealed class {{name}}{{kind|pascal}}{{#if mediatr}} : IRequest<{{result}}>{{/if}}
{
    public {{name}}{{kind|pascal}}({{#each fields}}string {{this|arg}}{{#if !@last}}, {{/if}}{{/each}})
    {
{{#each fields}}
        {{this}} = {{this|arg}};
{{/each}}
    }

{{#each fields}}
    public string {{this}} { get; }

{{/each}}
}
{{/if}}
