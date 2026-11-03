using System;

/// <summary>Delegates to its current state, which moves it on.</summary>
public sealed class {{context}}
{
    public {{context}}()
    {
        State = new {{states|first}}State();
    }

    public I{{context}}State State { get; private set; }

    public void Next() => State.Next(this);

    public void TransitionTo(I{{context}}State state)
    {
        State = state ?? throw new ArgumentNullException(nameof(state));
    }
}
