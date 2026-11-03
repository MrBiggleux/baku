/// <summary>Knows every component and decides who reacts to what.</summary>
public sealed class {{name}}Mediator : I{{name}}Mediator
{
    public {{name}}Mediator({{#each components}}{{this}} {{this|arg}}{{#if !@last}}, {{/if}}{{/each}})
    {
{{#each components}}
        {{this}} = {{this|arg}};
        {{this}}.Mediator = this;
{{/each}}
    }

{{#each components}}
    public {{this}} {{this}} { get; }

{{/each}}
    public void Notify(object sender, string eventName)
    {
{{#each components}}
        if (sender == {{this}})
        {
            // TODO: who reacts to "{{this}}" (eventName: what happened).
            return;
        }

{{/each}}
    }
}
