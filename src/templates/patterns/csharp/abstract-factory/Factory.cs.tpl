/// <summary>The {{item|lower}} variant: its factory and its products.</summary>
public sealed class {{item}}{{family}}Factory : I{{family}}Factory
{
{{#each products}}
    public I{{this}} Create{{this}}() => new {{item}}{{this}}();

{{/each}}
}
{{#each products}}

public sealed class {{item}}{{this}} : I{{this}}
{
    public string Render() => "{{item}} {{this|lower}}";
}
{{/each}}
