// Assembly explorer in the demo engine (ADR 0015): the build outputs of Contoso.Shop (its API and
// its domain), their types and members, and decompiled C# or IL written as `decompiled:`
// documents of the demo (registered with demoDecompiled.ts, read like Roslyn's). Only depends on
// types and on the other engine modules (ENGINE_DEPENDENCIES, vite.config.ts).
import type {
  AssemblyInfo,
  AssemblyMember,
  AssemblySymbols,
  AssemblyType,
  DecompileLanguage,
  DecompiledFile,
  FrameDocument,
  AssemblySearchHit,
} from '../types';
import { registerDemoDocument } from './demoDecompiled';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const SHOP = '/demo/contoso-shop';
const API = `${SHOP}/src/Contoso.Shop.Api/bin/Debug/net8.0/Contoso.Shop.Api.dll`;
const DOMAIN = `${SHOP}/src/Contoso.Shop.Domain/bin/Debug/net8.0/Contoso.Shop.Domain.dll`;
const CACHE = '/home/dev/.cache/baku/decompiled';

type Member = [kind: AssemblyMember['kind'], name: string, signature: string, isStatic?: boolean];
interface DemoType extends Omit<AssemblyType, 'visibility'> {
  visibility?: AssemblyType['visibility'];
  members: Member[];
  /** C# body of the type, without its namespace. */
  code: string;
}

const t = (
  namespace: string,
  name: string,
  kind: AssemblyType['kind'],
  members: Member[],
  code: string,
  extra: Partial<DemoType> = {},
): DemoType => ({
  fullName: `${namespace}.${name.replace(/<.*>/, (g) => `\`${g.split(',').length}`)}`,
  namespace,
  name,
  kind,
  members,
  code,
  ...extra,
});

const ORDERS = 'Contoso.Shop.Domain.Orders';
const PRICING = 'Contoso.Shop.Domain.Pricing';
const DOMAIN_TYPES: DemoType[] = [
  t(
    ORDERS,
    'Order',
    'class',
    [
      ['constructor', '.ctor', 'Order(Guid, IEnumerable<OrderLine>)'],
      ['property', 'Id', 'Guid Id { get; }'],
      ['property', 'Lines', 'IReadOnlyList<OrderLine> Lines { get; }'],
      ['property', 'Total', 'decimal Total { get; }'],
      ['method', 'AddLine', 'void AddLine(OrderLine)'],
    ],
    `public class Order
{
    private readonly List<OrderLine> _lines;

    public Guid Id { get; }

    public IReadOnlyList<OrderLine> Lines => _lines;

    public decimal Total => _lines.Sum((OrderLine l) => l.Quantity * l.UnitPrice);

    public Order(Guid id, IEnumerable<OrderLine> lines)
    {
        Id = id;
        _lines = lines.ToList();
    }

    public void AddLine(OrderLine line)
    {
        ArgumentNullException.ThrowIfNull(line, "line");
        _lines.Add(line);
    }
}`,
  ),
  t(
    ORDERS,
    'OrderLine',
    'record',
    [
      ['constructor', '.ctor', 'OrderLine(string, int, decimal)'],
      ['property', 'Sku', 'string Sku { get; init; }'],
      ['property', 'Quantity', 'int Quantity { get; init; }'],
      ['property', 'UnitPrice', 'decimal UnitPrice { get; init; }'],
    ],
    'public record OrderLine(string Sku, int Quantity, decimal UnitPrice);',
  ),
  t(
    ORDERS,
    'OrderService',
    'class',
    [
      ['constructor', '.ctor', 'OrderService(IOrderRepository, PriceCalculator)'],
      ['method', 'PlaceOrder', 'Task<Order> PlaceOrder(Cart, CancellationToken)'],
    ],
    `public class OrderService
{
    private readonly IOrderRepository _repository;

    private readonly PriceCalculator _pricing;

    public event EventHandler<OrderPlacedEventArgs>? OrderPlaced;

    public OrderService(IOrderRepository repository, PriceCalculator pricing)
    {
        _repository = repository;
        _pricing = pricing;
    }

    public async Task<Order> PlaceOrder(Cart cart, CancellationToken cancellationToken)
    {
        Order order = new Order(Guid.NewGuid(), cart.Lines.Select((CartLine l) => new OrderLine(l.Sku, l.Quantity, _pricing.Compute(l))));
        await _repository.AddAsync(order, cancellationToken);
        OrderPlaced?.Invoke(this, new OrderPlacedEventArgs(order));
        return order;
    }
}`,
  ),
  t(
    ORDERS,
    'OrderSnapshotCache',
    'class',
    [
      ['constructor', '.ctor', 'OrderSnapshotCache(OrderService)'],
      ['method', 'OnOrderPlaced', 'void OnOrderPlaced(object?, OrderPlacedEventArgs)'],
      ['field', '_snapshots', 'List<OrderSnapshot> _snapshots'],
    ],
    `public class OrderSnapshotCache
{
    private readonly List<OrderSnapshot> _snapshots = new List<OrderSnapshot>();

    public OrderSnapshotCache(OrderService orders)
    {
        orders.OrderPlaced += OnOrderPlaced;
    }

    private void OnOrderPlaced(object? sender, OrderPlacedEventArgs e)
    {
        _snapshots.Add(OrderSnapshot.Of(e.Order));
    }
}`,
  ),
  t(
    ORDERS,
    'IOrderRepository',
    'interface',
    [
      ['method', 'AddAsync', 'Task AddAsync(Order, CancellationToken)'],
      ['method', 'ListAsync', 'Task<IReadOnlyList<Order>> ListAsync(int, int, CancellationToken)'],
    ],
    `public interface IOrderRepository
{
    Task AddAsync(Order order, CancellationToken cancellationToken);

    Task<IReadOnlyList<Order>> ListAsync(int page, int size, CancellationToken cancellationToken);
}`,
  ),
  t(
    ORDERS,
    'OrderStatus',
    'enum',
    [
      ['constant', 'Pending', 'const OrderStatus Pending = 0', true],
      ['constant', 'Paid', 'const OrderStatus Paid = 1', true],
      ['constant', 'Shipped', 'const OrderStatus Shipped = 2', true],
    ],
    `public enum OrderStatus
{
    Pending,
    Paid,
    Shipped
}`,
  ),
  t(
    PRICING,
    'PriceCalculator',
    'class',
    [
      ['method', 'Compute', 'decimal Compute(CartLine)'],
      ['method', 'ApplyDiscounts', 'decimal ApplyDiscounts(decimal, IEnumerable<Discount>)'],
    ],
    `public class PriceCalculator
{
    private readonly IReadOnlyList<Discount> _discounts;

    public decimal Compute(CartLine line)
    {
        decimal price = line.UnitPrice * (decimal)line.Quantity;
        return ApplyDiscounts(price, _discounts.Where((Discount d) => d.AppliesTo(line.Sku)).ToList());
    }

    public decimal ApplyDiscounts(decimal price, IEnumerable<Discount> discounts)
    {
        foreach (Discount discount in discounts)
        {
            price -= discount.Of(price);
        }
        return Math.Max(price, 0m);
    }
}`,
  ),
  t(
    PRICING,
    'Discount',
    'record',
    [
      ['method', 'AppliesTo', 'bool AppliesTo(string)'],
      ['method', 'Of', 'decimal Of(decimal)'],
    ],
    `public abstract record Discount
{
    public abstract bool AppliesTo(string sku);

    public abstract decimal Of(decimal price);
}`,
  ),
  t(
    PRICING,
    'Money',
    'record-struct',
    [
      ['property', 'Amount', 'decimal Amount { get; init; }'],
      ['property', 'Currency', 'string Currency { get; init; }'],
      ['operator', 'op_Addition', 'Money operator +(Money, Money)', true],
    ],
    `public readonly record struct Money(decimal Amount, string Currency)
{
    public static Money operator +(Money left, Money right)
    {
        if (left.Currency != right.Currency)
        {
            throw new InvalidOperationException("Currencies differ.");
        }
        return new Money(left.Amount + right.Amount, left.Currency);
    }
}`,
  ),
  t(
    PRICING,
    'PriceRules',
    'static-class',
    [['method', 'Round', 'decimal Round(decimal)', true]],
    `public static class PriceRules
{
    public static decimal Round(decimal price)
    {
        return Math.Round(price, 2, MidpointRounding.ToEven);
    }
}`,
  ),
];

const API_TYPES: DemoType[] = [
  t(
    'Contoso.Shop.Api.Controllers',
    'OrdersController',
    'class',
    [
      ['constructor', '.ctor', 'OrdersController(OrderService)'],
      ['method', 'Post', 'Task<IActionResult> Post(CartDto, CancellationToken)'],
      ['method', 'Get', 'Task<IActionResult> Get(int, int, CancellationToken)'],
    ],
    `[ApiController]
[Route("api/orders")]
public class OrdersController : ControllerBase
{
    private readonly OrderService _orders;

    public OrdersController(OrderService orders)
    {
        _orders = orders;
    }

    [HttpPost]
    public async Task<IActionResult> Post(CartDto cart, CancellationToken cancellationToken)
    {
        return Ok(await _orders.PlaceOrder(cart.ToCart(), cancellationToken));
    }
}`,
  ),
  t(
    'Contoso.Shop.Api',
    'Program',
    'class',
    [['method', '<Main>$', 'void <Main>$(string[])', true]],
    `internal class Program
{
    private static void <Main>$(string[] args)
    {
        WebApplicationBuilder builder = WebApplication.CreateBuilder(args);
        builder.Services.AddControllers();
        builder.Services.AddSingleton<OrderSnapshotCache>();
        WebApplication app = builder.Build();
        app.MapControllers();
        app.Run();
    }
}`,
    { visibility: 'internal' },
  ),
];

const ASSEMBLIES: Record<string, { info: Omit<AssemblyInfo, 'types'>; types: DemoType[] }> = {
  [DOMAIN]: {
    info: {
      path: DOMAIN,
      name: 'Contoso.Shop.Domain',
      version: '1.4.0.0',
      fullName: 'Contoso.Shop.Domain, Version=1.4.0.0, Culture=neutral, PublicKeyToken=null',
      metadataVersion: 'v4.0.30319',
      targetFramework: '.NETCoreApp,Version=v8.0',
      references: [
        'System.Collections, Version=8.0.0.0',
        'System.Linq, Version=8.0.0.0',
        'System.Runtime, Version=8.0.0.0',
      ],
    },
    types: DOMAIN_TYPES,
  },
  [API]: {
    info: {
      path: API,
      name: 'Contoso.Shop.Api',
      version: '1.4.0.0',
      fullName: 'Contoso.Shop.Api, Version=1.4.0.0, Culture=neutral, PublicKeyToken=null',
      metadataVersion: 'v4.0.30319',
      targetFramework: '.NETCoreApp,Version=v8.0',
      references: [
        'Contoso.Shop.Domain, Version=1.4.0.0',
        'Microsoft.AspNetCore.Mvc.Core, Version=8.0.0.0',
        'System.Runtime, Version=8.0.0.0',
      ],
    },
    types: API_TYPES,
  },
};

export async function outputs(root: string): Promise<string[]> {
  return root === SHOP ? [API, DOMAIN] : [];
}

const notFound = (code: string, subject: string) => ({
  code: 'diagnostics-failed',
  subject: code,
  detail: subject,
});

function assembly(path: string) {
  const found = ASSEMBLIES[path];
  if (!found) throw notFound('notAnAssembly', path);
  return found;
}

/** Debugging symbols generated during the demo (ADR 0015), by assembly path. */
const generated = new Map<string, AssemblySymbols>();

export async function load(path: string): Promise<AssemblyInfo> {
  await sleep(250);
  const { info, types } = assembly(path);
  const symbols = generated.get(path);
  return {
    ...info,
    ...(symbols ? { symbols } : {}),
    types: types.map(({ fullName, namespace, name, kind, visibility }) => ({
      fullName,
      namespace,
      name,
      kind,
      visibility: visibility ?? 'public',
    })),
  };
}

const typeOf = (path: string, typeName: string) => {
  const found = assembly(path).types.find((type) => type.fullName === typeName);
  if (!found) throw notFound('typeNotFound', typeName);
  return found;
};

export async function members(path: string, typeName: string): Promise<AssemblyMember[]> {
  await sleep(80);
  return typeOf(path, typeName).members.map(([kind, name, signature, isStatic], i) => ({
    token: 0x06000001 + i + typeName.length * 16,
    name,
    signature,
    kind,
    visibility: name.startsWith('_') || name === 'OnOrderPlaced' ? 'private' : 'public',
    isStatic: !!isStatic,
  }));
}

/** IL of a demo member: a plausible method body, enough to see what IL looks like. */
const il = (type: DemoType, member?: string) =>
  member
    ? `.method public hidebysig instance void ${member} () cil managed
{
	// Method begins at RVA 0x2050
	// Code size 14 (0xe)
	.maxstack 8

	IL_0000: ldarg.0
	IL_0001: ldfld class [System.Collections]System.Collections.Generic.List\`1<object> ${type.fullName}::_items
	IL_0006: callvirt instance void [System.Collections]System.Collections.Generic.List\`1<object>::Clear()
	IL_000b: nop
	IL_000c: ret
} // end of method ${type.name}::${member}`
    : `.class public auto ansi beforefieldinit ${type.fullName}
	extends [System.Runtime]System.Object
{
${type.members.map(([, name]) => `	// ${name}`).join('\n')}
} // end of class ${type.fullName}`;

/** The demo's symbols: a PDB "written" next to the assembly, its sources in the cache. */
export async function symbols(path: string): Promise<AssemblySymbols> {
  await sleep(900);
  const { info, types } = assembly(path);
  const set: AssemblySymbols = {
    assembly: path,
    name: info.name,
    version: info.version,
    pdb: path.replace(/\.(dll|exe)$/i, '.pdb'),
    pdbSize: 48_128,
    pdbWritten: Date.now(),
    decompiler: 'ICSharpCode.Decompiler 11.2.0.10050',
    documents: types.length,
    folder: `${CACHE}/symbols/${info.name}`,
  };
  generated.set(path, set);
  return set;
}

export async function removeSymbols(path: string): Promise<void> {
  await sleep(120);
  generated.delete(path);
}

/** A type's source of the demo's symbols, at the member's line (the debugger's lines). */
function symbolSource(set: AssemblySymbols, type: DemoType, member?: string): DecompiledFile {
  const text = `// PDB and source generated by ${set.decompiler}\nnamespace ${type.namespace};\n\n${type.code}\n`;
  const file = `${set.folder}/${type.namespace}/${type.name}.cs`;
  registerDemoDocument(file, {
    text,
    origin: {
      kind: 'decompiled',
      assembly: set.name,
      version: set.version,
      file: set.assembly,
      decompiler: set.decompiler,
      typeName: type.fullName,
      debuggable: true,
    },
  });
  const at = member ? text.split('\n').findIndex((l) => new RegExp(`\\b${member}\\b`).test(l)) : -1;
  return { path: file, line: at >= 0 ? at + 1 : null };
}

export async function decompile(
  path: string,
  typeName: string,
  language: DecompileLanguage,
  member?: { token: number; name: string },
): Promise<DecompiledFile> {
  await sleep(200);
  const { info } = assembly(path);
  const type = typeOf(path, typeName);
  const set = generated.get(path);
  if (set && language === 'csharp') return symbolSource(set, type, member?.name);
  const body =
    language === 'il' ? il(type, member?.name) : `namespace ${type.namespace};\n\n${type.code}\n`;
  const header = `#region Assembly ${info.fullName}\n// ${path}\n// Decompiled with ICSharpCode.Decompiler 11.2.0.10050\n#endregion\n\n`;
  const suffix = member ? `.${member.name.replace(/[<>]/g, '_')}` : '';
  const file = `${CACHE}/${info.name}/${type.namespace}/${type.name}${suffix}.${language === 'il' ? 'il' : 'cs'}`;
  registerDemoDocument(file, {
    text: header + body,
    origin: {
      kind: 'decompiled',
      assembly: info.name,
      version: info.version,
      file: path,
      decompiler: 'ICSharpCode.Decompiler 11.2.0.10050',
      typeName,
    },
  });
  return { path: file };
}

/**
 * A debugger frame without source, decompiled: a demo assembly's type when the frame names one,
 * else a plausible framework type built from the frame's name (namespace, type, method).
 */
export async function frame(path: string, frameName: string): Promise<FrameDocument> {
  await sleep(250);
  const name = frameName.slice(0, frameName.indexOf('(') < 0 ? undefined : frameName.indexOf('('));
  const parts = name.replace(/<[^<>]*>/g, '').split('.');
  const method = parts.pop() ?? 'Invoke';
  const typeName = parts.pop() ?? 'Type';
  const namespace = parts.join('.');
  const assemblyName =
    path
      .split('/')
      .pop()
      ?.replace(/\.dll$/, '') ?? 'Assembly';
  const known = ASSEMBLIES[path]?.types.find(
    (t) => t.name === typeName && t.namespace === namespace,
  );
  const header = `#region Assembly ${assemblyName}, Version=8.0.0.0, Culture=neutral, PublicKeyToken=adb9793829ddae60\n// ${path}\n// Decompiled with ICSharpCode.Decompiler 11.2.0.10050\n#endregion\n\n`;
  const code =
    known?.code ??
    `public sealed class ${typeName}
{
    private readonly ILogger _logger;

    public Task ${method}()
    {
        // Demo: the decompiled body of ${namespace}.${typeName}.${method}.
        _logger.LogDebug("Executing {Method}", "${method}");
        return Task.CompletedTask;
    }
}`;
  const text = `${header}namespace ${namespace};\n\n${code}\n`;
  const fullName = `${namespace}.${typeName}`;
  const file = `${CACHE}/${assemblyName}/${namespace}/${typeName}.cs`;
  registerDemoDocument(file, {
    text,
    origin: {
      kind: 'decompiled',
      assembly: assemblyName,
      version: '8.0.0.0',
      file: path,
      decompiler: 'ICSharpCode.Decompiler 11.2.0.10050',
      typeName: fullName,
    },
  });
  const lines = text.split('\n');
  const at = lines.findIndex((l) => new RegExp(`\\b${method}\\s*\\(`).test(l));
  return { path: file, type: fullName, member: method, line: at >= 0 ? at + 1 : null };
}

/** Members of the demo assemblies whose name contains the query. */
export async function search(paths: string[], query: string): Promise<AssemblySearchHit[]> {
  await sleep(150);
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: AssemblySearchHit[] = [];
  for (const path of paths) {
    const found = ASSEMBLIES[path];
    if (!found) continue;
    for (const type of found.types) {
      const list = await members(path, type.fullName);
      for (const member of list)
        if (member.name.toLowerCase().includes(q))
          hits.push({
            path,
            type: {
              fullName: type.fullName,
              namespace: type.namespace,
              name: type.name,
              kind: type.kind,
              visibility: type.visibility ?? 'public',
            },
            member,
          });
    }
  }
  return hits.slice(0, 200);
}

/** The demo has no file system to write a project to: the path it would have. */
export async function saveProject(path: string, directory: string): Promise<string> {
  await sleep(600);
  const name =
    path
      .split('/')
      .pop()
      ?.replace(/\.(dll|exe)$/, '') ?? 'Assembly';
  return `${directory}/${name}.csproj`;
}
