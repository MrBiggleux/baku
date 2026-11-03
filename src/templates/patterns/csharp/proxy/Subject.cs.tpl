/// <summary>The real service (slow, or costly to create).</summary>
public sealed class {{subject}} : I{{subject}}
{
    public string Get(int id) => $"Item {id}";
}
