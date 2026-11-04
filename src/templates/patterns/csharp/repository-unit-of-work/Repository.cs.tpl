using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;

public sealed class {{entity}}Repository : I{{entity}}Repository
{
    private readonly {{dbContext}} _context;

    public {{entity}}Repository({{dbContext}} context)
    {
        _context = context ?? throw new ArgumentNullException(nameof(context));
    }

    public async Task<{{entity}}{{?}}> FindAsync({{key}} id, CancellationToken cancellationToken = default) =>
        await _context.Set<{{entity}}>().FindAsync(new object[] { id }, cancellationToken);

    public async Task<IReadOnlyList<{{entity}}>> ListAsync(CancellationToken cancellationToken = default) =>
        await _context.Set<{{entity}}>().AsNoTracking().ToListAsync(cancellationToken);

    public void Add({{entity}} entity) => _context.Set<{{entity}}>().Add(entity);

    public void Remove({{entity}} entity) => _context.Set<{{entity}}>().Remove(entity);
}
