// Demo engine: the scratch host (dotnet/Baku.Scratch) simulated. A kernel in the context of
// Contoso.Shop.Api sees its ShopDbContext and the `Shop` connection string; a run reads the code
// for a few known shapes (`.Dump()`, `Console.WriteLine`, queries on `db.Products` /
// `db.Orders`, arithmetic, `throw`) and answers with the events the real host would send.
import type {
  DumpNode,
  ScratchCompletion,
  ScratchEvent,
  ScratchInfo,
  ScratchRunResult,
  ScratchSpec,
  SqlRunResult,
} from '../types';

const listeners = new Set<(event: ScratchEvent) => void>();
const kernels = new Map<string, ScratchSpec>();
let runs = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const emit = (event: ScratchEvent) => listeners.forEach((listener) => listener(event));
const s = (v: string | number, t = typeof v === 'number' ? 'Int32' : 'String'): DumpNode => ({
  k: 's',
  t,
  v: String(v),
});

const PRODUCTS: [number, string, string, number][] = [
  [1, 'Espresso beans 1 kg', 'Coffee', 24.9],
  [2, 'Moka pot', 'Brewing', 39.5],
  [3, 'Ceramic mug', 'Tableware', 12],
  [4, 'Grinder', 'Brewing', 89],
  [5, 'Green tea 100 g', 'Tea', 8.4],
];

function products(filter?: (p: (typeof PRODUCTS)[number]) => boolean): DumpNode {
  const rows = PRODUCTS.filter(filter ?? (() => true));
  return {
    k: 'l',
    t: 'IQueryable<Product>',
    count: rows.length,
    sql: `SELECT [p].[Id], [p].[Name], [p].[Category], [p].[Price]\nFROM [Products] AS [p]${filter ? '\nWHERE [p].[Price] > 20.0' : ''}`,
    cols: ['Id', 'Name', 'Category', 'Price'],
    rows: rows.map(([id, name, category, price]) => [
      s(id),
      s(name),
      s(category),
      s(price.toFixed(2), 'Decimal'),
    ]),
  };
}

const ORDERS: DumpNode = {
  k: 'l',
  t: 'IQueryable<Order>',
  count: 2,
  sql: 'SELECT [o].[Id], [o].[Customer], [o].[PlacedAt], [l].[ProductId], [l].[Quantity]\nFROM [Orders] AS [o]\nLEFT JOIN [OrderLines] AS [l] ON [o].[Id] = [l].[OrderId]\nORDER BY [o].[Id]',
  cols: ['Id', 'Customer', 'PlacedAt', 'Lines'],
  rows: [
    [
      s(1042),
      s('Ada Lovelace'),
      s('2026-11-02 09:14:00', 'DateTime'),
      {
        k: 'l',
        t: 'List<OrderLine>',
        count: 2,
        cols: ['ProductId', 'Quantity'],
        rows: [
          [s(1), s(2)],
          [s(3), s(4)],
        ],
      },
    ],
    [
      s(1043),
      s('Linus Torvalds'),
      s('2026-11-03 16:40:00', 'DateTime'),
      {
        k: 'l',
        t: 'List<OrderLine>',
        count: 1,
        cols: ['ProductId', 'Quantity'],
        rows: [[s(4), s(1)]],
      },
    ],
  ],
};

/** A value for an expression of the demo code. */
function valueOf(expression: string): DumpNode {
  const e = expression.trim().replace(/\.Dump\([^)]*\)\s*$/, '');
  if (/db\.Orders/.test(e)) return ORDERS;
  if (/db\.Products/.test(e))
    return /Where|Price\s*>/.test(e) ? products((p) => p[3] > 20) : products();
  if (/^[\d\s+\-*/().]+$/.test(e)) {
    // Arithmetic only (checked above): evaluated without `eval`.
    const tokens = e.match(/\d+(?:\.\d+)?|[+\-*/()]/g) ?? [];
    let i = 0;
    const primary = (): number => {
      const token = tokens[i++];
      if (token === '(') {
        const value = sum();
        i++;
        return value;
      }
      if (token === '-') return -primary();
      return Number(token);
    };
    const product = (): number => {
      let value = primary();
      while (tokens[i] === '*' || tokens[i] === '/')
        value = tokens[i++] === '*' ? value * primary() : value / primary();
      return value;
    };
    const sum = (): number => {
      let value = product();
      while (tokens[i] === '+' || tokens[i] === '-')
        value = tokens[i++] === '+' ? value + product() : value - product();
      return value;
    };
    return s(sum());
  }
  const literal = /^\$?"(.*)"$/.exec(e);
  if (literal) return s(literal[1]);
  if (/^DateTime\.(Now|Today)/.test(e)) return s('2026-11-06 10:30:00', 'DateTime');
  return {
    k: 'o',
    t: 'DemoValue',
    props: [
      { n: 'Expression', v: s(e) },
      { n: 'Note', v: s('The demo engine does not run C#: it answers a few known shapes.') },
    ],
  };
}

export const demoScratch = {
  async start(id: string, spec: ScratchSpec): Promise<ScratchInfo> {
    await sleep(spec.app ? 900 : 400);
    kernels.set(id, spec);
    const shop = !!spec.app?.includes('Contoso.Shop');
    return {
      runtime: '.NET 9.0.10',
      app: shop ? 'Contoso.Shop.Api' : null,
      efVersion: shop ? '9.0.10' : null,
      contexts: shop
        ? [{ name: 'ShopDbContext', fullName: 'Contoso.Shop.Infrastructure.ShopDbContext' }]
        : [],
      connections: shop ? ['Shop'] : [],
      usings: [
        'System',
        'System.Collections.Generic',
        'System.Linq',
        'System.Threading.Tasks',
        ...(shop ? ['Microsoft.EntityFrameworkCore', 'Contoso.Shop.Domain.Orders'] : []),
      ],
    };
  },

  async request<T>(id: string, method: string, params: Record<string, unknown>): Promise<T> {
    if (!kernels.has(id)) throw { code: 'not-found', subject: id };
    const code = String(params.code ?? params.query ?? '');
    const run = ++runs;
    if (method === 'complete') {
      const before = code.slice(0, Number(params.position ?? code.length));
      const items: ScratchCompletion[] = /\bdb\.\w*$/.test(before)
        ? ['Products', 'Orders', 'Database', 'SaveChanges', 'SaveChangesAsync', 'Set'].map(
            (label) => ({
              label,
              kind: /^Save|^Set/.test(label) ? 'method' : 'property',
              overloads: 1,
              detail: label === 'Products' ? 'DbSet<Product> ShopDbContext.Products' : undefined,
            }),
          )
        : /\.\w*$/.test(before)
          ? ['Where', 'Select', 'OrderBy', 'First', 'ToList', 'Count', 'Dump'].map((label) => ({
              label,
              kind: 'extension',
              overloads: 2,
            }))
          : ['db', 'Console', 'DateTime', 'Enumerable', 'var', 'await'].map((label) => ({
              label,
              kind: label === 'db' ? 'variable' : /^[a-z]/.test(label) ? 'keyword' : 'class',
              overloads: 1,
            }));
      return items as T;
    }
    if (method === 'diagnose') return [] as T;
    if (method === 'hover')
      return (
        /db/.test(code)
          ? { text: 'ShopDbContext db', documentation: 'The context of the shop (demo).' }
          : null
      ) as T;
    await sleep(500);
    if (method === 'sql') {
      const grid = (cols: string[], rows: DumpNode[][]): DumpNode => ({
        k: 'l',
        t: 'ResultSet',
        count: rows.length,
        cols,
        rows,
      });
      const shop = products() as { rows: DumpNode[][] };
      const orders = ORDERS as { rows: DumpNode[][] };
      const node = /orders/i.test(code)
        ? grid(
            ['Id', 'Customer', 'PlacedAt'],
            orders.rows.map((r) => r.slice(0, 3)),
          )
        : /products/i.test(code)
          ? grid(['Id', 'Name', 'Category', 'Price'], shop.rows)
          : grid(['Value'], [[s(1)]]);
      emit({ kernel: id, event: 'dump', run, node });
      const result: SqlRunResult = {
        resultSets: 1,
        recordsAffected: -1,
        provider: 'SqlConnection',
        database: 'ContosoShop',
        durationMs: 38,
      };
      return result as T;
    }
    // `run`: a compile error the demo knows, then the run.
    const wrong = code.split('\n').findIndex((line) => /int\s+\w+\s*=\s*"/.test(line));
    if (wrong >= 0) {
      const column = code.split('\n')[wrong].indexOf('"') + 1;
      const result: ScratchRunResult = {
        success: false,
        diagnostics: [
          {
            severity: 'error',
            id: 'CS0029',
            message: "Cannot implicitly convert type 'string' to 'int'",
            line: wrong + 1,
            column,
            endLine: wrong + 1,
            endColumn: column + 3,
          },
        ],
      };
      return result as T;
    }
    let failed = false;
    const statements = code
      .split(/;\s*\n|\n(?=\S)/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const statement of statements) {
      const print = /Console\.WriteLine\(\$?"([^"]*)"\)/.exec(statement);
      if (print) emit({ kernel: id, event: 'console', run, text: `${print[1]}\n`, stderr: false });
      const thrown = /throw new (\w+)\("([^"]*)"\)/.exec(statement);
      if (thrown) {
        emit({
          kernel: id,
          event: 'dump',
          run,
          node: {
            k: 'x',
            t: thrown[1],
            message: thrown[2],
            stack: `System.${thrown[1]}: ${thrown[2]}\n   at Submission#0.<<Initialize>>d__0.MoveNext() in scratch.csx:line ${code.split('\n').findIndex((l) => l.includes('throw')) + 1}`,
          },
        });
        failed = true;
        break;
      }
      const dump = /^(.*)\.Dump\((?:"([^"]*)")?\)\s*;?$/s.exec(statement);
      if (dump) emit({ kernel: id, event: 'dump', run, title: dump[2], node: valueOf(dump[1]) });
    }
    const last = statements.at(-1);
    if (
      !failed &&
      last &&
      !last.endsWith(';') &&
      !/\.Dump\(/.test(last) &&
      !/^(var|using|foreach|if|Console)/.test(last)
    )
      emit({ kernel: id, event: 'dump', run, node: valueOf(last) });
    const result: ScratchRunResult = {
      success: true,
      failed,
      diagnostics: [],
      compileMs: 180,
      durationMs: 420,
    };
    return result as T;
  },

  async stop(id: string) {
    kernels.delete(id);
  },

  onEvent(listener: (event: ScratchEvent) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
