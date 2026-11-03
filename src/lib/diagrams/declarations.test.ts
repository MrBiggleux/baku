import { describe, expect, it } from 'vitest';
import {
  associationTargets,
  declarationAt,
  parseMember,
  parseTypeDeclaration,
  typeFromHover,
} from './declarations';

/** Declaration of `name` (its first occurrence after `after`) in `text`. */
const at = (text: string, name: string, after = '') =>
  declarationAt(text, text.indexOf(name, after ? text.indexOf(after) : 0));

describe('C# declarations', () => {
  const text = `public class Order
{
    private readonly List<OrderLine> _lines = [];
    [JsonIgnore] public OrderStatus Status { get; private set; } = OrderStatus.Draft;
    public IReadOnlyList<OrderLine> Lines => _lines;
    public static Order Create(Guid customerId) => new(Guid.NewGuid(), customerId);
    public async Task<Order> PlaceOrder(
        Guid customerId,
        IReadOnlyList<OrderLineRequest> lines,
        CancellationToken cancellationToken)
    {
    }
    protected internal abstract void Check<T>(T value);
    internal void Increase(int by) => Quantity += by;
    private const int MaxPageSize = 100;
    Order(Guid id) { }
}`;

  it('reads visibility, static, abstract, types and parameters', () => {
    expect(parseMember('csharp', at(text, '_lines'), 'field')).toEqual({
      visibility: 'private',
      type: 'List<OrderLine>',
    });
    expect(parseMember('csharp', at(text, 'Status {'), 'property')).toEqual({
      visibility: 'public',
      type: 'OrderStatus',
    });
    expect(parseMember('csharp', at(text, 'Lines =>'), 'property').type).toBe(
      'IReadOnlyList<OrderLine>',
    );
    expect(parseMember('csharp', at(text, 'Create('), 'method')).toEqual({
      visibility: 'public',
      isStatic: true,
      params: 'Guid customerId',
      type: 'Order',
    });
    expect(parseMember('csharp', at(text, 'PlaceOrder'), 'method')).toEqual({
      visibility: 'public',
      params:
        'Guid customerId, IReadOnlyList<OrderLineRequest> lines, CancellationToken cancellationToken',
      type: 'Task<Order>',
    });
    expect(parseMember('csharp', at(text, 'Check<T>'), 'method')).toMatchObject({
      visibility: 'protected',
      isAbstract: true,
      params: 'T value',
      type: 'void',
    });
    expect(parseMember('csharp', at(text, 'Increase'), 'method').visibility).toBe('internal');
    expect(parseMember('csharp', at(text, 'MaxPageSize'), 'constant')).toMatchObject({
      isStatic: true,
      type: 'int',
    });
    expect(parseMember('csharp', at(text, 'Order(Guid id)'), 'constructor')).toEqual({
      visibility: 'private',
      params: 'Guid id',
    });
    // Interface members are public and abstract by default.
    expect(
      parseMember(
        'csharp',
        declarationAt('    Task SaveAsync(CancellationToken c);', 9),
        'method',
        true,
      ),
    ).toEqual({
      visibility: 'public',
      isAbstract: true,
      params: 'CancellationToken c',
      type: 'Task',
    });
  });

  it('reads the base list and the primary constructor of a type', () => {
    const source =
      'public sealed class ShopDbContext(DbContextOptions<ShopDbContext> options) : DbContext(options), IUnitOfWork where T : class\n{';
    const declaration = parseTypeDeclaration('csharp', source, source.indexOf('ShopDbContext'));
    expect(declaration.isSealed).toBe(true);
    expect(declaration.primary).toBe('DbContextOptions<ShopDbContext> options');
    expect(
      declaration.bases.map((b) => [
        b.name,
        source.slice(b.offset, b.offset + b.name.length),
        b.clause,
      ]),
    ).toEqual([
      ['DbContext', 'DbContext', 'base'],
      ['IUnitOfWork', 'IUnitOfWork', 'base'],
    ]);
    const qualified = 'public abstract class Repo<T> : Contoso.Data.Repository<T> {';
    const repo = parseTypeDeclaration('csharp', qualified, qualified.indexOf('Repo'));
    expect(repo.isAbstract).toBe(true);
    expect(repo.bases[0]).toMatchObject({
      name: 'Repository',
      offset: qualified.indexOf('Repository'),
    });
  });
});

describe('TypeScript declarations', () => {
  const text = `export abstract class Base<T> extends Model<T> implements Shape, Named {
  private readonly service = inject(OrdersService);
  static count = 0;
  #secret: string;
  readonly items: Order[] = [];
  side = 2;
  abstract area(): number;
  protected describe(prefix = ''): string { return prefix; }
}`;

  it('reads modifiers, written types and the types of initialisers', () => {
    expect(parseMember('typescript', at(text, 'service'), 'property')).toEqual({
      visibility: 'private',
      type: 'OrdersService',
    });
    expect(parseMember('typescript', at(text, 'count'), 'property')).toEqual({
      visibility: 'public',
      isStatic: true,
      type: 'number',
    });
    expect(parseMember('typescript', at(text, '#secret'), 'property')).toEqual({
      visibility: 'private',
      type: 'string',
    });
    expect(parseMember('typescript', at(text, 'items'), 'property').type).toBe('Order[]');
    expect(parseMember('typescript', at(text, 'area'), 'method')).toEqual({
      visibility: 'public',
      isAbstract: true,
      params: '',
      type: 'number',
    });
    expect(parseMember('typescript', at(text, 'describe'), 'method')).toEqual({
      visibility: 'protected',
      params: "prefix = ''",
      type: 'string',
    });
  });

  it('reads extends and implements, with the offsets of the names', () => {
    const declaration = parseTypeDeclaration('typescript', text, text.indexOf('Base'));
    expect(declaration.isAbstract).toBe(true);
    expect(
      declaration.bases.map((b) => [
        b.name,
        b.clause,
        text.slice(b.offset, b.offset + b.name.length),
      ]),
    ).toEqual([
      ['Model', 'extends', 'Model'],
      ['Shape', 'implements', 'Shape'],
      ['Named', 'implements', 'Named'],
    ]);
  });
});

describe('member types', () => {
  const known = (n: string) => ['Order', 'OrderLine', 'Product'].includes(n);

  it('finds the associations of a member type, collections marked', () => {
    expect(associationTargets('IReadOnlyList<OrderLine>', known)).toEqual([
      { name: 'OrderLine', many: true },
    ]);
    expect(associationTargets('Order?', known)).toEqual([{ name: 'Order', many: false }]);
    expect(associationTargets('Product[]', known)).toEqual([{ name: 'Product', many: true }]);
    expect(associationTargets('Dictionary<Guid, Order>', known)).toEqual([
      { name: 'Order', many: true },
    ]);
    expect(associationTargets('string', known)).toEqual([]);
  });

  it('reads the type of a hover', () => {
    expect(
      typeFromHover(
        { kind: 'markdown', value: '```typescript\n(property) Square.side: number\n```' },
        'side',
      ),
    ).toBe('number');
    expect(
      typeFromHover(
        { kind: 'markdown', value: '```csharp\nOrderStatus Order.Status { get; }\n```' },
        'Status',
      ),
    ).toBe('OrderStatus');
    expect(
      typeFromHover(
        [{ language: 'typescript', value: 'const total: (s: Shape[]) => number' }],
        'total',
      ),
    ).toBe('(s: Shape[]) => number');
  });
});
