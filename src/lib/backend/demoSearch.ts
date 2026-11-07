/*
 * Find in files of the demo engine (issue #19). The demo files (`DEMO_FILES`) have no content
 * yet: `demoContent` gives a few built-in lines for some of them and a one-line header with the
 * file name for the others, so that the Search panel can be shown. When the demo engine gets
 * real file contents, only `demoContent` changes.
 *
 * Same behaviour as `baku_core::search` for what the panel shows: literal or regex, case, whole
 * word, include / exclude globs (simplified `.gitignore` syntax), ignored files on demand,
 * match limit, results in batches, cancellation. Only depends on types and on the demo data
 * (engine split, vite.config.ts).
 */
import { NETFX_CONTENTS, NETFX_ROOT } from './demoNetfxData';
import type { FileMatches, LineMatch, SearchOptions, SearchUpdate } from '../types';
import { DEMO_FILES } from './demoData';
import { demoExcluded } from './demoLanguages';
import { UI_CONTENTS } from './demoUiFiles';

/** Built-in contents, by path relative to the root of a demo workspace. */
const SAMPLES: Record<string, string> = {
  'README.md': `# Contoso.Shop

Sample shop: orders, products and a web front-end.

- \`src/Contoso.Shop.Api\`: REST API (orders, products)
- \`src/shop-web\`: Angular front-end
`,
  'src/Contoso.Shop.Domain/Orders/Order.cs': `namespace Contoso.Shop.Domain.Orders;

/// <summary>An order placed by a customer.</summary>
public sealed class Order
{
    private readonly List<OrderLine> _lines = [];

    public Guid Id { get; init; } = Guid.NewGuid();
    public OrderStatus Status { get; private set; } = OrderStatus.Draft;
    public IReadOnlyList<OrderLine> Lines => _lines;

    public void Add(Product product, int quantity) =>
        _lines.Add(new OrderLine(product.Id, product.Price, quantity));

    public decimal Total => _lines.Sum(line => line.Amount);
}
`,
  'src/Contoso.Shop.Domain/Orders/OrderLine.cs': `namespace Contoso.Shop.Domain.Orders;

public sealed record OrderLine(Guid ProductId, decimal UnitPrice, int Quantity)
{
    public decimal Amount => UnitPrice * Quantity;
}
`,
  'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs': `namespace Contoso.Shop.Domain.Orders;

public interface IOrderRepository
{
    Task<Order?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task SaveAsync(Order order, CancellationToken cancellationToken);
}
`,
  'src/Contoso.Shop.Api/Controllers/OrdersController.cs': `using Contoso.Shop.Domain.Orders;
using Microsoft.AspNetCore.Mvc;

namespace Contoso.Shop.Api.Controllers;

[ApiController]
[Route("api/orders")]
public sealed class OrdersController(IOrderRepository orders) : ControllerBase
{
    [HttpGet("{id:guid}")]
    public async Task<ActionResult<Order>> Get(Guid id, CancellationToken cancellationToken) =>
        await orders.FindAsync(id, cancellationToken) is { } order ? order : NotFound();
}
`,
  'src/Contoso.Shop.Api/Program.cs': `using Contoso.Shop.Domain.Orders;
using Contoso.Shop.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddDbContext<ShopDbContext>();
builder.Services.AddScoped<IOrderRepository, OrderRepository>();

var app = builder.Build();
app.MapControllers();
app.Run();
`,
  'src/Contoso.Shop.Infrastructure/ShopDbContext.cs': `using Contoso.Shop.Domain.Orders;
using Microsoft.EntityFrameworkCore;

namespace Contoso.Shop.Infrastructure;

public sealed class ShopDbContext(DbContextOptions<ShopDbContext> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
}
`,
  'src/shop-web/src/app/orders/orders.service.ts': `import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Order } from './order';

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);

  getOrder(id: string) {
    return this.http.get<Order>(\`/api/orders/\${id}\`);
  }
}
`,
  'src/shop-web/src/app/orders/orders.component.ts': `import { Component, inject } from '@angular/core';
import { OrdersService } from './orders.service';

@Component({ selector: 'shop-orders', templateUrl: './orders.component.html' })
export class OrdersComponent {
  protected readonly orders = inject(OrdersService);
}
`,
  'tests/Contoso.Shop.Tests/OrderTests.cs': `using Contoso.Shop.Domain.Orders;

namespace Contoso.Shop.Tests;

public sealed class OrderTests
{
    [Fact]
    public void Total_adds_the_amount_of_every_line()
    {
        var order = new Order();
        order.Add(new Product("Mug", 12.5m), 2);
        Assert.Equal(25m, order.Total);
    }
}
`,
  'src/Contoso.Shop.Api/obj/project.assets.json': `{
  "version": 3,
  "project": { "restore": { "projectName": "Contoso.Shop.Api" } }
}
`,
};

/** Content of a demo file (built-in sample, or a header line with its name). */
export function demoContent(root: string, path: string): string {
  const sample =
    root === '/demo/contoso-shop'
      ? SAMPLES[path]
      : root === '/demo/contoso-ui'
        ? UI_CONTENTS[path]
        : root === NETFX_ROOT
          ? NETFX_CONTENTS[path]
          : undefined;
  if (sample !== undefined) return sample;
  const name = path.split('/').pop() ?? path;
  const comment = /\.(md|txt)$/.test(name) ? `<!-- ${name} -->` : `// ${name}`;
  return `${comment}\n`;
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Simplified `.gitignore` glob: `*`, `**`, `?`, a leading `/` or an inner `/` anchors it. */
function globMatcher(glob: string): (path: string) => boolean {
  let pattern = glob.trim();
  const anchored = pattern.startsWith('/') || pattern.replace(/\/$/, '').includes('/');
  pattern = pattern.replace(/^\//, '').replace(/\/$/, '');
  const source = pattern
    .split(/(\*\*|\*|\?)/)
    .map((part) =>
      part === '**' ? '.*' : part === '*' ? '[^/]*' : part === '?' ? '[^/]' : escapeRegex(part),
    )
    .join('');
  const regex = new RegExp(`^${source}$`, 'i');
  // The path or one of its folders matches.
  return (path) => {
    const parts = path.split('/');
    return parts.some((_, i) => regex.test(anchored ? parts.slice(0, i + 1).join('/') : parts[i]));
  };
}

/** Preview sizes, in characters, as in the engine. */
const PREVIEW_BEFORE = 20;
const PREVIEW_CHARS = 250;

/** Preview of a line around a match, as the engine does (`text`, `start`). */
function preview(line: string, index: number, length: number): { text: string; start: number } {
  let before = line.slice(0, index).trimStart();
  if (before.length > PREVIEW_BEFORE) before = `…${before.slice(-PREVIEW_BEFORE)}`;
  const rest = PREVIEW_CHARS - before.length;
  const after = line.slice(index + length).trimEnd();
  const cut = after.length > rest - length;
  const text =
    before + line.slice(index, index + length) + after.slice(0, Math.max(0, rest - length));
  return { text: cut ? `${text}…` : text, start: before.length };
}

/**
 * Searches the demo files of `root`; returns the function that cancels the search. Batches
 * come asynchronously (a few files every 30 ms), as from the engine.
 */
export function demoSearch(
  root: string,
  options: SearchOptions,
  onUpdate: (update: SearchUpdate) => void,
): () => void {
  const started = performance.now();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (run: () => void, ms: number) => timers.push(setTimeout(run, ms));
  let regex: RegExp;
  try {
    const source = options.regex ? options.query : escapeRegex(options.query);
    const word = '[\\p{L}\\p{N}_]';
    regex = new RegExp(
      options.wholeWord ? `(?<!${word})(?:${source})(?!${word})` : source,
      `gu${options.caseSensitive ? '' : 'i'}`,
    );
  } catch (error) {
    later(() => {
      onUpdate({
        done: true,
        error: { code: 'invalid-pattern', subject: options.query, detail: String(error) },
      });
    }, 0);
    return () => {};
  }
  const include = options.include.filter((g) => g.trim()).map(globMatcher);
  const exclude = options.exclude.filter((g) => g.trim()).map(globMatcher);
  const max = options.maxResults ?? 20_000;

  const files = (DEMO_FILES[root] ?? []).filter(
    (file) =>
      (options.includeIgnored || !file.ignored) &&
      !demoExcluded(root, file.path) &&
      (!include.length || include.some((m) => m(file.path))) &&
      !exclude.some((m) => m(file.path)),
  );
  const found: FileMatches[] = [];
  let total = 0;
  let limitHit = false;
  for (const file of files) {
    const matches: LineMatch[] = [];
    demoContent(root, file.path)
      .split('\n')
      .forEach((line, i) => {
        for (const m of line.matchAll(regex)) {
          if (!m[0].length) continue;
          if (total >= max) {
            limitHit = true;
            return;
          }
          total++;
          const index = m.index ?? 0;
          matches.push({
            line: i + 1,
            column: index + 1,
            length: m[0].length,
            ...preview(line, index, m[0].length),
          });
        }
      });
    if (matches.length) found.push({ path: file.path, matches });
  }

  let cancelled = false;
  let finished = false;
  const finish = () => {
    finished = true;
    onUpdate({
      done: true,
      stats: {
        files: found.length,
        matches: found.reduce((n, f) => n + f.matches.length, 0),
        searched: files.length,
        limitHit,
        cancelled,
        elapsedMs: Math.round(performance.now() - started),
      },
    });
  };
  const BATCH = 4;
  for (let i = 0; i < found.length; i += BATCH) {
    const batch = found.slice(i, i + BATCH);
    later(() => onUpdate({ files: structuredClone(batch) }), 30 * (i / BATCH + 1));
  }
  later(finish, 30 * (Math.ceil(found.length / BATCH) + 1));
  return () => {
    if (cancelled || finished) return;
    cancelled = true;
    timers.forEach(clearTimeout);
    // The end is still reported, as by the engine.
    setTimeout(finish, 0);
  };
}
