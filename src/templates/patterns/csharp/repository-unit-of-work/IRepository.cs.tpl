{{#if key == "Guid"}}
using System;
{{/if}}
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

/// <summary>The {{entity|plural|lower}} as a collection; changes are saved by <see cref="IUnitOfWork"/>.</summary>
public interface I{{entity}}Repository
{
    Task<{{entity}}{{?}}> FindAsync({{key}} id, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<{{entity}}>> ListAsync(CancellationToken cancellationToken = default);

    void Add({{entity}} entity);

    void Remove({{entity}} entity);
}
