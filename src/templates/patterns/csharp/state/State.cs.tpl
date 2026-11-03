public sealed class {{item}}State : I{{context}}State
{
    public string Name => "{{item}}";

    public void Next({{context}} context)
    {
{{#if @next}}
        context.TransitionTo(new {{@next}}State());
{{else}}
        // The last state: nothing follows.
{{/if}}
    }
}
