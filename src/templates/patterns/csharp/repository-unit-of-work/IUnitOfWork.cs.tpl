using System.Threading;
using System.Threading.Tasks;

/// <summary>Saves every change of the repositories at once (one transaction).</summary>
public interface IUnitOfWork
{
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
