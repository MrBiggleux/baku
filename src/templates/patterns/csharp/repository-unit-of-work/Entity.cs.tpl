{{#if key == "Guid"}}
using System;

{{/if}}
public class {{entity}}
{
    public {{key}} Id { get; set; }

    public string Name { get; set; } = string.Empty;
}
