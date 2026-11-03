{{#if validation == "dataAnnotations"}}
using System.ComponentModel.DataAnnotations;

{{/if}}
/// <summary>Settings of the "{{section}}" section (appsettings.json, environment…).</summary>
public sealed class {{name}}Options
{
    public const string SectionName = "{{section}}";

{{#each properties}}
{{#if validation == "dataAnnotations"}}
    [Required]
{{/if}}
    public string {{this}} { get; set; } = string.Empty;

{{/each}}
}
