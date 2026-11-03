public sealed class {{item}}{{name}} : {{name}}
{
{{#each steps}}
    protected override void {{this}}()
    {
        // TODO: {{this|lower}} ({{item}}).
    }

{{/each}}
}
