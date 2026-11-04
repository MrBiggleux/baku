using System;
using System.Threading;
using System.Threading.Tasks;

public sealed class UnitOfWork : IUnitOfWork
{
    private readonly {{dbContext}} _context;

    public UnitOfWork({{dbContext}} context)
    {
        _context = context ?? throw new ArgumentNullException(nameof(context));
    }

    public Task<int> SaveChangesAsync(CancellationToken cancellationToken = default) =>
        _context.SaveChangesAsync(cancellationToken);
}
