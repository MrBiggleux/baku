using System;

/// <summary>Runs the services below in the right order, behind one call.</summary>
public sealed class {{facade}}Facade
{
{{#each subsystems}}
    private readonly I{{this}}Service _{{this|camel}};
{{/each}}

    public {{facade}}Facade({{#each subsystems}}I{{this}}Service {{this|arg}}{{#if !@last}}, {{/if}}{{/each}})
    {
{{#each subsystems}}
        _{{this|camel}} = {{this|arg}} ?? throw new ArgumentNullException(nameof({{this|arg}}));
{{/each}}
    }

    public void Run()
    {
{{#each subsystems}}
        _{{this|camel}}.Execute();
{{/each}}
    }
}
