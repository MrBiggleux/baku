/// <summary>The links in their order.</summary>
public static class {{name}}Chain
{
    public static {{name}}Handler Create()
    {
{{#each handlers}}
        var {{this|arg}} = new {{this}}{{name}}Handler();
{{/each}}
{{#each handlers}}
{{#if @next}}
        {{this|arg}}.SetNext({{@next|arg}});
{{/if}}
{{/each}}
        return {{handlers|first|arg}};
    }
}
