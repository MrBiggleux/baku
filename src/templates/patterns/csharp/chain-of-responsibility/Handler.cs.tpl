/// <summary>A link of the chain: handles the request, or passes it to the next link.</summary>
public abstract class {{name}}Handler
{
    private {{name}}Handler{{?}} _next;

    /// <summary>Sets the next link; returns it, so that links can be chained.</summary>
    public {{name}}Handler SetNext({{name}}Handler next)
    {
        _next = next;
        return next;
    }

    public virtual bool Handle({{name}}Request request) => _next != null && _next.Handle(request);
}
