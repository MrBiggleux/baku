using System;
using System.Collections.Generic;

/// <summary>
/// Sends each <see cref="{{change}}"/> to its observers; disposing a subscription stops it.
/// </summary>
public sealed class {{subject}} : IObservable<{{change}}>
{
    private readonly List<IObserver<{{change}}>> _observers = new List<IObserver<{{change}}>>();
    private readonly object _gate = new object();

    public IDisposable Subscribe(IObserver<{{change}}> observer)
    {
        if (observer is null)
        {
            throw new ArgumentNullException(nameof(observer));
        }

        lock (_gate)
        {
            _observers.Add(observer);
        }

        return new Subscription(this, observer);
    }

    public void Publish(string value)
    {
        var change = new {{change}}(value, DateTimeOffset.UtcNow);
        foreach (var observer in Snapshot())
        {
            observer.OnNext(change);
        }
    }

    public void Complete()
    {
        foreach (var observer in Snapshot())
        {
            observer.OnCompleted();
        }

        lock (_gate)
        {
            _observers.Clear();
        }
    }

    private IObserver<{{change}}>[] Snapshot()
    {
        lock (_gate)
        {
            return _observers.ToArray();
        }
    }

    private sealed class Subscription : IDisposable
    {
        private readonly {{subject}} _subject;
        private readonly IObserver<{{change}}> _observer;

        public Subscription({{subject}} subject, IObserver<{{change}}> observer)
        {
            _subject = subject;
            _observer = observer;
        }

        public void Dispose()
        {
            lock (_subject._gate)
            {
                _subject._observers.Remove(_observer);
            }
        }
    }
}
