/// <summary>Tells its mediator what happens, never the other components.</summary>
public sealed class {{item}}
{
    public I{{name}}Mediator{{?}} Mediator { get; set; }

    public void Changed() => Mediator?.Notify(this, nameof(Changed));
}
