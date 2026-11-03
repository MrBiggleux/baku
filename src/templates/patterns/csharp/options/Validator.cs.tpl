using System.Collections.Generic;
using Microsoft.Extensions.Options;

/// <summary>Checks the {{name}} settings when they are read (and at start-up).</summary>
public sealed class {{name}}OptionsValidator : IValidateOptions<{{name}}Options>
{
    public ValidateOptionsResult Validate(string{{?}} name, {{name}}Options options)
    {
        var failures = new List<string>();
{{#each properties}}
        if (string.IsNullOrWhiteSpace(options.{{this}}))
        {
            failures.Add("{{section}}:{{this}} is required.");
        }

{{/each}}
        return failures.Count > 0 ? ValidateOptionsResult.Fail(failures) : ValidateOptionsResult.Success;
    }
}
