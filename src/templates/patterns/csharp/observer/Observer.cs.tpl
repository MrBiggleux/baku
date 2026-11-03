using System;

public sealed class {{change}}Observer : IObserver<{{change}}>
{
    public void OnNext({{change}} value)
    {
        // TODO: react to the change.
    }

    public void OnError(Exception error)
    {
    }

    public void OnCompleted()
    {
    }
}
