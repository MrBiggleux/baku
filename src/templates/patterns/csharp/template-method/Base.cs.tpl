/// <summary>The steps are fixed here; each variant writes them.</summary>
public abstract class {{name}}
{
    /// <summary>The template method: the order of the steps.</summary>
    public void Run()
    {
{{#each steps}}
        {{this}}();
{{/each}}
    }

{{#each steps}}
    protected abstract void {{this}}();

{{/each}}
}
