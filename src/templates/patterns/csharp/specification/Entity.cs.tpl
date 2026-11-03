public class {{entity}}
{
{{#each rules}}
    public bool {{this}} { get; set; }

{{/each}}
}
