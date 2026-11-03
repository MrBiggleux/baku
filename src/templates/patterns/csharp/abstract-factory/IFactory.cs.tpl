/// <summary>Creates the products of one variant, which go together.</summary>
public interface I{{family}}Factory
{
{{#each products}}
    I{{this}} Create{{this}}();
{{/each}}
}
