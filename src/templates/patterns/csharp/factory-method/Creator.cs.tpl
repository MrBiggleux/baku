/// <summary>
/// Works with an <see cref="I{{product}}"/> without knowing which one: each subclass decides
/// what <see cref="Create"/> returns.
/// </summary>
public abstract class {{product}}Creator
{
    /// <summary>The factory method.</summary>
    protected abstract I{{product}} Create();

    /// <summary>Work written once for every product.</summary>
    public string Render()
    {
        var product = Create();
        return product.Describe();
    }
}
