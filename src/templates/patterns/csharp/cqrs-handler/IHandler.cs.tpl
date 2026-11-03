using System.Threading;
using System.Threading.Tasks;

/// <summary>Handles one kind of {{kind}}: <typeparamref name="TMessage"/> gives a <typeparamref name="TResult"/>.</summary>
public interface I{{kind|pascal}}Handler<in TMessage, TResult>
{
    Task<TResult> Handle(TMessage {{kind}}, CancellationToken cancellationToken);
}
