/*
 * Contents of the files of the demo workspaces (demoData.ts), loaded by the demo engine the
 * first time a file is opened. Fictitious code, written to show the editor and its
 * highlighting: a .NET API with its domain, an Angular front end, project files, CI.
 */
import { DEMO_ASPIRE_CONTENTS } from './demoAspireFiles';
import { NETFX_CONTENTS, NETFX_ROOT } from './demoNetfxData';
import { UI_CONTENTS } from './demoUiFiles';
import {
  ORDERS_SERVICE_SPEC_TS,
  PRODUCT_TESTS_CS,
  TEST_SETUP_TS,
  VITEST_CONFIG_TS,
} from './demoTestFiles';
import { CHECKOUT_CONTROLLER_CS, ORDER_SERVICE_CS } from './demoDiagramFiles';

/** A Blazor component (live preview of `.razor` files). */
const ORDER_BADGE_RAZOR = `<span class="badge @(Paid ? "paid" : "pending")" title="Order @Number">
    @Number · @Total.ToString("0.00") €
    @if (!Paid)
    {
        <button @onclick="() => OnPay.InvokeAsync(Number)">Pay</button>
    }
</span>

@code {
    [Parameter, EditorRequired] public string Number { get; set; } = "";

    [Parameter] public decimal Total { get; set; }

    [Parameter] public bool Paid { get; set; }

    [Parameter] public EventCallback<string> OnPay { get; set; }
}
`;

const PROGRAM_CS = `using Contoso.Shop.Domain.Orders;
using Contoso.Shop.Infrastructure;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Services
builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddDbContext<ShopDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("Shop")));
builder.Services.AddScoped<IOrderRepository, OrderRepository>();
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.WithOrigins("http://localhost:4200").AllowAnyHeader().AllowAnyMethod()));

// Settings of appsettings.json: hover a key for its values, Go to definition opens it.
var currency = builder.Configuration["Shop:Currency"] ?? "EUR";
var maxLines = builder.Configuration.GetValue<int>("Shop:MaxOrderLines");
var freeShipping = builder.Configuration.GetSection("Shop").GetValue<decimal>("FreeShippingFrom");
var paymentKey = builder.Configuration["Payments:ApiKey"];

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHttpsRedirection();
app.UseCors();
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "healthy", at = DateTimeOffset.UtcNow }));

await app.RunAsync();

public partial class Program;
`;

const ORDERS_CONTROLLER_CS = `using System.ComponentModel.DataAnnotations;
using Contoso.Shop.Domain.Orders;
using Microsoft.AspNetCore.Mvc;

namespace Contoso.Shop.Api.Controllers;

/// <summary>
/// Orders of the shop: list, details, creation and cancellation.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public sealed class OrdersController(IOrderRepository orders, ILogger<OrdersController> logger)
    : ControllerBase
{
    private const int MaxPageSize = 100;

    [HttpGet]
    [ProducesResponseType<IReadOnlyList<OrderSummary>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<OrderSummary>>> List(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        if (page < 1 || pageSize is < 1 or > MaxPageSize)
            return BadRequest($"pageSize must be between 1 and {MaxPageSize}.");

        var result = await orders.ListAsync(page, pageSize, cancellationToken);
        return Ok(result.Select(OrderSummary.From).ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<Order>> Get(Guid id, CancellationToken cancellationToken)
    {
        var order = await orders.FindAsync(id, cancellationToken);
        return order is null ? NotFound() : Ok(order);
    }

    [HttpPost]
    public async Task<ActionResult<Order>> Create(
        CreateOrderRequest request,
        CancellationToken cancellationToken)
    {
        var order = Order.Create(request.CustomerId);
        foreach (var line in request.Lines)
            order.AddLine(line.ProductId, line.Quantity, line.UnitPrice);

        await orders.AddAsync(order, cancellationToken);
        logger.LogInformation("Order {OrderId} created with {Count} lines", order.Id, order.Lines.Count);
        return CreatedAtAction(nameof(Get), new { id = order.Id }, order);
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, CancellationToken cancellationToken)
    {
        var order = await orders.FindAsync(id, cancellationToken);
        if (order is null)
            return NotFound();
        if (order.Status == OrderStatus.Shipped)
            return Conflict("A shipped order cannot be cancelled.");

        order.Cancel(reason: "Requested by the customer");
        await orders.SaveAsync(cancellationToken);
        return NoContent();
    }
}

public sealed record CreateOrderRequest(
    [Required] Guid CustomerId,
    [MinLength(1)] IReadOnlyList<CreateOrderLine> Lines);

public sealed record CreateOrderLine(Guid ProductId, int Quantity, decimal UnitPrice);

public sealed record OrderSummary(Guid Id, OrderStatus Status, decimal Total, DateTimeOffset CreatedAt)
{
    public static OrderSummary From(Order order) =>
        new(order.Id, order.Status, order.Total, order.CreatedAt);
}
`;

const PRODUCTS_CONTROLLER_CS = `using Contoso.Shop.Domain.Products;
using Contoso.Shop.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Contoso.Shop.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class ProductsController(ShopDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IEnumerable<Product>> Search(string? query, CancellationToken cancellationToken) =>
        await db.Products
            .Where(p => query == null || EF.Functions.Like(p.Name, $"%{query}%"))
            .OrderBy(p => p.Name)
            .Take(50)
            .ToListAsync(cancellationToken);
}
`;

const ORDER_CS = `namespace Contoso.Shop.Domain.Orders;

public enum OrderStatus
{
    Draft,
    Placed,
    Shipped,
    Cancelled,
}

/// <summary>An order of a customer, with its lines. Aggregate root.</summary>
public class Order
{
    private readonly List<OrderLine> _lines = [];

    private Order(Guid id, Guid customerId)
    {
        Id = id;
        CustomerId = customerId;
        CreatedAt = DateTimeOffset.UtcNow;
    }

    public Guid Id { get; }
    public Guid CustomerId { get; }
    public OrderStatus Status { get; private set; } = OrderStatus.Draft;
    public DateTimeOffset CreatedAt { get; }
    public string? CancellationReason { get; private set; }
    public IReadOnlyList<OrderLine> Lines => _lines;
    public decimal Total => _lines.Sum(l => l.Quantity * l.UnitPrice);

    public static Order Create(Guid customerId) => new(Guid.NewGuid(), customerId);

    public void AddLine(Guid productId, int quantity, decimal unitPrice)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(quantity);
        if (Status != OrderStatus.Draft)
            throw new InvalidOperationException($"Order {Id} is {Status}: lines are locked.");

        var existing = _lines.Find(l => l.ProductId == productId);
        if (existing is not null)
            existing.Increase(quantity);
        else
            _lines.Add(new OrderLine(productId, quantity, unitPrice));
    }

    public void Place() => Status = _lines.Count > 0
        ? OrderStatus.Placed
        : throw new InvalidOperationException("An empty order cannot be placed.");

    public void Cancel(string reason)
    {
        Status = OrderStatus.Cancelled;
        CancellationReason = reason;
    }
}
`;

const ORDER_LINE_CS = `namespace Contoso.Shop.Domain.Orders;

public sealed class OrderLine(Guid productId, int quantity, decimal unitPrice)
{
    public Guid ProductId { get; } = productId;
    public int Quantity { get; private set; } = quantity;
    public decimal UnitPrice { get; } = unitPrice;

    internal void Increase(int by) => Quantity += by;
}
`;

const IORDER_REPOSITORY_CS = `namespace Contoso.Shop.Domain.Orders;

public interface IOrderRepository
{
    Task<IReadOnlyList<Order>> ListAsync(int page, int pageSize, CancellationToken cancellationToken);
    Task<Order?> FindAsync(Guid id, CancellationToken cancellationToken);
    Task AddAsync(Order order, CancellationToken cancellationToken);
    Task SaveAsync(CancellationToken cancellationToken);
}
`;

// Regular expressions in the code (the editor explains, checks and completes them).
const NIGHTLY_REPORT_CS = `using Hangfire;
using Npgsql;

namespace Contoso.Shop.Infrastructure.Jobs;

/// <summary>Sends the sales report of the day before (Hangfire recurring job).</summary>
public sealed class NightlyReport(ILogger<NightlyReport> logger)
{
    // Reporting database (PostgreSQL); hover a key for its meaning, a typo is underlined.
    private const string ReportingDb =
        "Host=reports.contoso.local;Port=5432;Database=reporting;Username=report;Password=Sup3rS3cret!;SSL Mode=Require;Timout=30";

    public static void Register() =>
        RecurringJob.AddOrUpdate<NightlyReport>("nightly-report", job => job.RunAsync(), "30 2 * * 1-6");

    public async Task RunAsync()
    {
        await using var connection = new NpgsqlConnection(ReportingDb);
        await connection.OpenAsync();
        var day = DateTime.Today.AddDays(-1);
        var (total, lines) = await SalesOf(connection, day);
        logger.LogInformation("Report of {Day:dddd d MMMM} sent: {Total:C} in {Lines:N0} lines", day, total, lines);
        var file = $"sales-{day:yyyy-MM-dd}.csv";
        var title = $"Sales of {day:dd/mm/yyyy}";
        var share = (total / 1250m).ToString("P1");
        // Reports before this date (Unix seconds) are archived.
        var archivedBefore = DateTimeOffset.FromUnixTimeSeconds(1767225600);
    }

    private static Task<(decimal Total, int Lines)> SalesOf(NpgsqlConnection connection, DateTime day) =>
        Task.FromResult((1234.56m, 42));
}
`;
const SKU_RULES_CS = `using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;

namespace Contoso.Shop.Domain.Products;

/// <summary>Rules of the catalogue codes.</summary>
public static partial class SkuRules
{
    // Two letters, a dash, three digits: BK-042.
    private static readonly Regex Sku = new(@"^(?<family>[A-Z]{2})-(?<number>\\d{3})$", RegexOptions.IgnoreCase);

    [GeneratedRegex("^(?<year>\\\\d{4})-(?<month>0[1-9]|1[0-2])$")]
    private static partial Regex Month();

    public static bool IsSku(string value) => Regex.IsMatch(value, @"^[A-Z]{2}-\\d{3}$");

    // The family first: "BK-042" becomes "042 (BK)".
    public static string Display(string sku) =>
        Regex.Replace(sku, @"^(?<family>[A-Z]{2})-(?<number>\\d{3})$", "\${number} (\${family})");

    // lang=regex
    public const string Ean13 = @"^\\d{13}$";

    // An unclosed group: underlined as you type.
    public static bool Broken(string s) => Regex.IsMatch(s, @"^(\\d+-[a-z]$");
}

public sealed class NewProduct
{
    [RegularExpression(@"[A-Z]{2}-\\d{3}")]
    public string Sku { get; set; } = "";
}
`;

const PRODUCT_CS = `namespace Contoso.Shop.Domain.Products;

public sealed record Product(Guid Id, string Sku, string Name, decimal Price)
{
    public bool IsAvailable { get; init; } = true;

    public Product WithPrice(decimal price) => price < 0
        ? throw new ArgumentOutOfRangeException(nameof(price))
        : this with { Price = price };
}
`;

const DB_CONTEXT_CS = `using Contoso.Shop.Domain.Orders;
using Contoso.Shop.Domain.Products;
using Microsoft.EntityFrameworkCore;

namespace Contoso.Shop.Infrastructure;

public sealed class ShopDbContext(DbContextOptions<ShopDbContext> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Product> Products => Set<Product>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(order =>
        {
            order.HasKey(o => o.Id);
            order.Property(o => o.Status).HasConversion<string>().HasMaxLength(16);
            order.OwnsMany(o => o.Lines, line =>
            {
                line.WithOwner().HasForeignKey("OrderId");
                line.Property(l => l.UnitPrice).HasPrecision(18, 2);
                line.HasOne<Product>().WithMany().HasForeignKey(l => l.ProductId).OnDelete(DeleteBehavior.Restrict);
            });
        });
        modelBuilder.Entity<Product>().HasIndex(p => p.Sku).IsUnique();
    }
}

public sealed class OrderRepository(ShopDbContext db) : IOrderRepository
{
    public async Task<IReadOnlyList<Order>> ListAsync(int page, int pageSize, CancellationToken cancellationToken) =>
        await db.Orders.OrderByDescending(o => o.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

    public Task<Order?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        db.Orders.Include(o => o.Lines).FirstOrDefaultAsync(o => o.Id == id, cancellationToken);

    public async Task AddAsync(Order order, CancellationToken cancellationToken)
    {
        db.Orders.Add(order);
        await db.SaveChangesAsync(cancellationToken);
    }

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);
}
`;

const MIGRATION_CS = `using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Contoso.Shop.Infrastructure.Migrations;

/// <inheritdoc />
public partial class Initial : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "Products",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                Sku = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                Price = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_Products", x => x.Id));

        migrationBuilder.Sql("""
            INSERT INTO Products (Id, Sku, Name, Price)
            VALUES (NEWID(), 'TEA-001', 'Green tea', 4.90);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropTable(name: "Products");
}
`;

const ORDER_TESTS_CS = `using Contoso.Shop.Domain.Orders;
using Xunit;

namespace Contoso.Shop.Tests;

public class OrderTests
{
    [Fact]
    public void Total_sums_the_lines()
    {
        var order = Order.Create(Guid.NewGuid());
        order.AddLine(Guid.NewGuid(), 2, 4.90m);
        order.AddLine(Guid.NewGuid(), 1, 12.00m);

        Assert.Equal(21.80m, order.Total);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-3)]
    public void AddLine_refuses_a_quantity_below_one(int quantity)
    {
        var order = Order.Create(Guid.NewGuid());
        Assert.Throws<ArgumentOutOfRangeException>(() => order.AddLine(Guid.NewGuid(), quantity, 1m));
    }

    [Fact]
    public void An_empty_order_cannot_be_placed() =>
        Assert.Throws<InvalidOperationException>(() => Order.Create(Guid.NewGuid()).Place());
}
`;

const csproj = (sdk: string, body: string) => `<Project Sdk="${sdk}">

  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
${body}
</Project>
`;

const API_CSPROJ = csproj(
  'Microsoft.NET.Sdk.Web',
  `
  <ItemGroup>
    <PackageReference Include="Microsoft.EntityFrameworkCore.SqlServer" Version="9.0.10" />
    <PackageReference Include="Swashbuckle.AspNetCore" Version="9.0.6" />
    <PackageReference Include="Newtonsoft.Json" Version="12.0.3" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\\Contoso.Shop.Domain\\Contoso.Shop.Domain.csproj" />
    <ProjectReference Include="..\\Contoso.Shop.Infrastructure\\Contoso.Shop.Infrastructure.csproj" />
  </ItemGroup>
`,
);

const DOMAIN_CSPROJ = csproj('Microsoft.NET.Sdk', '');

const INFRASTRUCTURE_CSPROJ = csproj(
  'Microsoft.NET.Sdk',
  `
  <ItemGroup>
    <PackageReference Include="Microsoft.EntityFrameworkCore.SqlServer" Version="9.0.10" />
    <!-- Migrations are created from the API project. -->
    <PackageReference Include="Microsoft.EntityFrameworkCore.Design" Version="9.0.10" PrivateAssets="all" />
    <PackageReference Include="WindowsAzure.Storage" Version="9.3.3" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\\Contoso.Shop.Domain\\Contoso.Shop.Domain.csproj" />
  </ItemGroup>
`,
);

const TESTS_CSPROJ = csproj(
  'Microsoft.NET.Sdk',
  `
  <PropertyGroup>
    <IsPackable>false</IsPackable>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="18.0.0" />
    <PackageReference Include="xunit" Version="2.9.3" />
    <PackageReference Include="xunit.runner.visualstudio" Version="3.1.5" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\\..\\src\\Contoso.Shop.Domain\\Contoso.Shop.Domain.csproj" />
  </ItemGroup>
`,
);

const DIRECTORY_BUILD_PROPS = `<Project>
  <!-- Shared by every project of the solution. -->
  <PropertyGroup>
    <LangVersion>latest</LangVersion>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <AnalysisLevel>latest-recommended</AnalysisLevel>
    <Company>Contoso</Company>
    <Version>1.4.0</Version>
  </PropertyGroup>
</Project>
`;

const SHOP_SLN = `
Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio Version 17
VisualStudioVersion = 17.12.35527.113
MinimumVisualStudioVersion = 10.0.40219.1
Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Contoso.Shop.Api", "src\\Contoso.Shop.Api\\Contoso.Shop.Api.csproj", "{6F1C7C2A-1B44-4C51-9C0E-0D6A1E51B001}"
EndProject
Project("{9A19103F-16F7-4668-BE54-9A1E7A4F7556}") = "Contoso.Shop.Domain", "src\\Contoso.Shop.Domain\\Contoso.Shop.Domain.csproj", "{6F1C7C2A-1B44-4C51-9C0E-0D6A1E51B002}"
EndProject
Global
	GlobalSection(SolutionConfigurationPlatforms) = preSolution
		Debug|Any CPU = Debug|Any CPU
		Release|Any CPU = Release|Any CPU
	EndGlobalSection
EndGlobal
`;

const APPSETTINGS_JSON = `{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning"
    }
  },
  // Local SQL Server; overridden by the environment in production.
  "ConnectionStrings": {
    "Shop": "Server=(localdb)\\\\MSSQLLocalDB;Database=ContosoShop;Trusted_Connection=True"
  },
  "Shop": {
    "Currency": "EUR",
    "MaxOrderLines": 50,
    "FreeShippingFrom": 49.9,
    "Features": ["gift-wrap", "express-delivery"],
    "Maintenance": false
  },
  "AllowedHosts": "*"
}
`;

const APPSETTINGS_DEV_JSON = `{
  "Logging": {
    "LogLevel": {
      "Default": "Debug"
    }
  }
}
`;

const LAUNCH_SETTINGS_JSON = `{
  "$schema": "https://json.schemastore.org/launchsettings.json",
  "profiles": {
    "https": {
      "commandName": "Project",
      "launchBrowser": true,
      "launchUrl": "swagger",
      "applicationUrl": "https://localhost:7043;http://localhost:5043",
      "environmentVariables": {
        "ASPNETCORE_ENVIRONMENT": "Development"
      }
    },
    "http": {
      "commandName": "Project",
      "launchBrowser": false,
      "applicationUrl": "http://localhost:5043",
      "environmentVariables": {
        "ASPNETCORE_ENVIRONMENT": "Development"
      }
    },
    "IIS Express": {
      "commandName": "IISExpress",
      "launchBrowser": true,
      "launchUrl": "swagger",
      "environmentVariables": {
        "ASPNETCORE_ENVIRONMENT": "Development"
      }
    }
  },
  "iisSettings": {
    "windowsAuthentication": false,
    "anonymousAuthentication": true,
    "iisExpress": {
      "applicationUrl": "http://localhost:51843",
      "sslPort": 44372
    }
  }
}
`;

const README_MD = `# Contoso.Shop :shopping_cart:

Online shop of Contoso: an ASP.NET Core API (\`src/Contoso.Shop.Api\`) and an Angular front end
(\`src/shop-web\`).

> [!NOTE]
> The API needs **SQL Server**; the front end works against the in-memory demo data.

## Getting started

1. Install the **.NET 9 SDK** and **Node.js 22**.
2. Create the database:

   \`\`\`bash
   dotnet ef database update --project src/Contoso.Shop.Infrastructure
   \`\`\`

3. Run the API and the front end:

   \`\`\`bash
   dotnet run --project src/Contoso.Shop.Api
   cd src/shop-web && npm start
   \`\`\`

> [!TIP]
> \`dotnet watch\` reloads the API on every save.

## Architecture

| Project | Role | Depends on |
| --- | --- | :-: |
| \`Contoso.Shop.Domain\` | Orders, products, rules — no dependencies | – |
| \`Contoso.Shop.Infrastructure\` | EF Core, SQL Server | Domain |
| \`Contoso.Shop.Api\` | HTTP endpoints | Domain, Infrastructure |
| \`shop-web\` | Angular front end | API (HTTP) |

See [the architecture](docs/architecture.md), the [first decision](docs/adr/0001-modular-monolith.md)
and the [roadmap](#roadmap) below.

## Placing an order

An order is placed through the domain, never by writing to the database directly[^rules]:

\`\`\`cs
var order = Order.Create(customerId);
order.AddLine(productId, quantity: 2, unitPrice: 19.90m);
order.Place(clock.UtcNow);          // Draft → Placed
await repository.AddAsync(order, cancellationToken);
\`\`\`

> [!WARNING]
> Orders are *never* deleted: they are cancelled.

## Roadmap

- [x] Orders and products :package:
- [x] Angular front end
- [ ] Payments with Stripe
- [ ] Shipping labels :truck:

![Architecture overview](docs/images/overview.png)

[^rules]: The rules of an order (lines, totals, states) live in \`Order.cs\`, see \`Contoso.Shop.Domain\`.
`;

const ARCHITECTURE_MD = `# Architecture

A modular monolith: one deployable API, modules separated by namespaces and by project
([ADR 0001](adr/0001-modular-monolith.md)).

\`\`\`mermaid
flowchart TD
  web[shop-web<br/>Angular] -->|HTTP / JSON| api[Contoso.Shop.Api]
  api --> domain[Contoso.Shop.Domain]
  api --> infra[Contoso.Shop.Infrastructure]
  infra --> domain
  infra --> db[(SQL Server)]
\`\`\`

- The **domain** knows nothing about the database.
- The **infrastructure** implements the repositories with EF Core.
- The **API** only maps HTTP to the domain.

## Placing an order

\`\`\`mermaid
sequenceDiagram
  actor Customer
  participant Web as shop-web
  participant Api as Orders API
  participant Domain as Order
  participant Db as SQL Server
  Customer->>Web: Checkout
  Web->>Api: POST /api/orders
  Api->>Domain: Order.Create + Place
  Domain-->>Api: OrderPlaced
  Api->>Db: SaveChangesAsync
  Api-->>Web: 201 Created
  Web-->>Customer: Order confirmed
\`\`\`

| Layer | Allowed references |
| --- | --- |
| Domain | none |
| Infrastructure | Domain |
| Api | Domain, Infrastructure |

> [!IMPORTANT]
> A reference from the domain to EF Core fails the build (\`Directory.Build.props\`).
`;

const ADR_MD = `# 0001. Modular monolith

- Status: accepted (2026-10-12)
- Deciders: the shop team :busts_in_silhouette:

## Context

The team is small (four developers) and the load is known: about 2 000 orders a day[^load].

## Decision

One API, split into modules, rather than micro-services.

| Option | Deployments | Operations | Chosen |
| --- | :-: | --- | :-: |
| Micro-services | many | Kubernetes, tracing | |
| Modular monolith | one | App Service | :white_check_mark: |

## Consequences

- [x] One pipeline, one deployment
- [x] Modules separated by projects ([architecture](../architecture.md))
- [ ] Revisit if a module needs to scale on its own

> [!CAUTION]
> A module never reads the tables of another one: go through its API.

[^load]: Measured over October 2026, peaks at 300 orders an hour.
`;

const CI_YML = `name: CI

on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: '0 3 * * 1' # dependency audit on Mondays

jobs:
  api:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-dotnet@v5
        with:
          dotnet-version: 9.0.x
      - run: dotnet build --configuration Release
      - run: dotnet test --no-build --configuration Release

  web:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: src/shop-web
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: src/shop-web/package-lock.json
      - run: npm ci
      - run: npm run lint && npm test -- --watch=false
      - run: npm run build # production build
`;

const EDITORCONFIG = `root = true

[*]
indent_style = space
indent_size = 4
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true

[*.{json,yml,ts,html,scss}]
indent_size = 2

[*.cs]
csharp_style_namespace_declarations = file_scoped:warning
dotnet_sort_system_directives_first = true
`;

const GITIGNORE = `bin/
obj/
.vs/
*.user
node_modules/
dist/
.angular/
`;

const ANGULAR_JSON = `{
  "$schema": "./node_modules/@angular/cli/lib/config/schema.json",
  "version": 1,
  "newProjectRoot": "projects",
  "projects": {
    "shop-web": {
      "projectType": "application",
      "root": "",
      "sourceRoot": "src",
      "prefix": "shop",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": {
            "browser": "src/main.ts",
            "styles": ["src/styles.scss"]
          }
        },
        "serve": {
          "builder": "@angular/build:dev-server",
          "options": { "proxyConfig": "proxy.conf.json" }
        }
      }
    }
  }
}
`;

const PACKAGE_JSON = `{
  "name": "shop-web",
  "version": "1.4.0",
  "private": true,
  "scripts": {
    "start": "ng serve",
    "build": "ng build",
    "test": "vitest run",
    "lint": "ng lint"
  },
  "dependencies": {
    "@angular/common": "^20.3.0",
    "@angular/core": "^20.3.0",
    "@angular/forms": "^20.3.0",
    "@angular/platform-browser": "^20.3.0",
    "@angular/router": "^20.3.0",
    "axios": "^0.27.2",
    "lodash": "^4.17.20",
    "rxjs": "~7.8.0",
    "tslib": "^2.8.0"
  },
  "devDependencies": {
    "@analogjs/vite-plugin-angular": "^1.22.0",
    "@analogjs/vitest-angular": "^1.22.0",
    "@angular/build": "^20.3.0",
    "@angular/cli": "^20.3.0",
    "jsdom": "^27.0.0",
    "request": "^2.88.0",
    "typescript": "~5.9.0",
    "vitest": "^3.2.4"
  }
}
`;

const TSCONFIG_JSON = `/* To learn more about this file see: https://angular.dev/reference/configs/workspace-config. */
{
  "compileOnSave": false,
  "compilerOptions": {
    "strict": true,
    "noImplicitOverride": true,
    "noPropertyAccessFromIndexSignature": true,
    "skipLibCheck": true,
    "target": "ES2022",
    "module": "preserve",
  },
  "angularCompilerOptions": {
    "strictTemplates": true,
  },
}
`;

const MAIN_TS = `import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { AppComponent } from './app/app.component';

bootstrapApplication(AppComponent, {
  providers: [provideZonelessChangeDetection(), provideHttpClient(withFetch())],
}).catch((error: unknown) => console.error(error));
`;

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Contoso Shop</title>
    <base href="/" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" type="image/x-icon" href="favicon.ico" />
  </head>
  <body>
    <shop-root></shop-root>
  </body>
</html>
`;

const STYLES_SCSS = `@use 'sass:color';

$brand: #5b3fd1;
$radius: 6px;

:root {
  --shop-brand: #{$brand};
  --shop-brand-soft: #{color.adjust($brand, $lightness: 35%)};
}

body {
  margin: 0;
  font-family: system-ui, sans-serif;
}

.card {
  border-radius: $radius;
  padding: 1rem 1.25rem;
  box-shadow: 0 1px 3px rgb(0 0 0 / 12%);

  &:hover {
    outline: 2px solid var(--shop-brand-soft);
  }

  @media (max-width: 600px) {
    padding: 0.75rem;
  }
}
`;

const APP_COMPONENT_TS = `import { DatePipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { OrdersComponent } from './orders/orders.component';

@Component({
  selector: 'shop-root',
  imports: [RouterOutlet, RouterLink, OrdersComponent, DatePipe, TranslatePipe],
  templateUrl: './app.component.html',
})
export class AppComponent {
  protected readonly title = signal('Contoso Shop');
  protected readonly menuOpen = signal(false);
  protected readonly today = new Date();

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }
}
`;

const APP_COMPONENT_HTML = `<header class="toolbar">
  <button type="button" (click)="toggleMenu()" [attr.aria-expanded]="menuOpen()">
    Menu
  </button>
  <h1>{{ 'HOME.TITLE' | translate }}</h1>
  <nav>
    <a routerLink="/orders" routerLinkActive="active">{{ 'MENU.ORDERS' | translate }}</a>
    <a routerLink="/products">{{ 'MENU.PRODUCTS' | translate }}</a>
  </nav>
  <small>{{ 'HOME.TODAY' | translate }} {{ today | date: 'dd/MM/YYYY' }}</small>
</header>

@if (menuOpen()) {
  <aside class="menu">
    <shop-orders [pageSize]="10" />
  </aside>
}

<main>
  <router-outlet />
</main>
`;

const ORDERS_COMPONENT_TS = `import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { OrdersService, type OrderSummary } from './orders.service';

@Component({
  selector: 'shop-orders',
  imports: [CurrencyPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: \`
    <ul>
      @for (order of orders(); track order.id) {
        <li [class.cancelled]="order.status === 'Cancelled'">
          {{ order.createdAt | date: 'short' }} — {{ order.total | currency: 'EUR' }}
        </li>
      } @empty {
        <li>No orders yet.</li>
      }
    </ul>
    <p>Total: {{ total() | currency: 'EUR' }}</p>
  \`,
})
export class OrdersComponent {
  readonly pageSize = input(20);
  private readonly service = inject(OrdersService);

  protected readonly orders = toSignal(this.service.list(1, this.pageSize()), {
    initialValue: [] as OrderSummary[],
  });
  protected readonly total = computed(() =>
    this.orders().reduce((sum, order) => sum + order.total, 0),
  );
}
`;

const PROXY_CONF_JS = `// Proxy of the dev server (angular.json → serve.options.proxyConfig): the calls to /api go to
// the ASP.NET Core host of Contoso.Shop.Api.
const API = 'https://localhost:7043';

module.exports = {
  '/api': {
    target: API,
    secure: false,
    changeOrigin: true,
    logLevel: 'info',
    bypass(req) {
      const isOrders = req.url.startsWith('/api/orders');
      if (req.headers.accept?.includes('text/html')) return '/index.html';
      return isOrders ? undefined : null;
    },
  },
};
`;

/** Launch configurations of Contoso.Shop (issue #43): the API, its front-end, both together. */
const LAUNCH_JSON = `{
  "version": 1,
  "configurations": [
    {
      "name": "Contoso.Shop.Api",
      "type": "dotnet",
      "project": "src/Contoso.Shop.Api/Contoso.Shop.Api.csproj",
      "profile": "https"
    },
    {
      "name": "ng serve",
      "type": "node",
      "npmScript": "start",
      "cwd": "src/shop-web"
    },
    {
      "name": "Chrome",
      "type": "chrome",
      "url": "http://localhost:4200",
      "webRoot": "src/shop-web"
    }
  ],
  "compounds": [
    {
      "name": "API + web",
      "configurations": ["Contoso.Shop.Api", "ng serve", "Chrome"]
    }
  ]
}
`;

const ORDERS_SERVICE_TS = `import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, retry } from 'rxjs';

export type OrderStatus = 'Draft' | 'Placed' | 'Shipped' | 'Cancelled';

export interface OrderSummary {
  id: string;
  status: OrderStatus;
  total: number;
  createdAt: string;
}

const API = '/api/orders';

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);

  list(page = 1, pageSize = 20): Observable<OrderSummary[]> {
    const params = new HttpParams().set('page', page).set('pageSize', pageSize);
    return this.http.get<OrderSummary[]>(API, { params }).pipe(
      retry({ count: 2, delay: 500 }),
      map((orders) => orders.filter((o) => o.status !== 'Draft')),
    );
  }

  cancel(id: string): Observable<void> {
    return this.http.post<void>(\`\${API}/\${encodeURIComponent(id)}/cancel\`, null);
  }
}
`;

const LIBRARY_SLNX = `<Solution>
  <Configurations>
    <BuildType Name="Debug" />
    <BuildType Name="Release" />
  </Configurations>
  <Project Path="src/Fabrikam.Logging/Fabrikam.Logging.csproj" />
  <Project Path="tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj" />
</Solution>
`;

const LOG_SINK_CS = `using System.Threading.Channels;

namespace Fabrikam.Logging;

/// <summary>Buffers log entries and writes them in batches on a background task.</summary>
public sealed class LogSink : IAsyncDisposable
{
    private readonly Channel<LogEntry> _channel = Channel.CreateBounded<LogEntry>(
        new BoundedChannelOptions(10_000) { FullMode = BoundedChannelFullMode.DropOldest });
    private readonly Task _writer;

    public LogSink(Func<IReadOnlyList<LogEntry>, Task> write) =>
        _writer = Task.Run(async () =>
        {
            var batch = new List<LogEntry>(256);
            await foreach (var entry in _channel.Reader.ReadAllAsync())
            {
                batch.Add(entry);
                if (batch.Count < 256 && _channel.Reader.TryPeek(out _)) continue;
                await write(batch);
                batch.Clear();
            }
        });

    public bool TryWrite(LogEntry entry) => _channel.Writer.TryWrite(entry);

    public async ValueTask DisposeAsync()
    {
        _channel.Writer.Complete();
        await _writer.ConfigureAwait(false);
    }
}

public readonly record struct LogEntry(DateTimeOffset At, string Level, string Message);
`;

const SINK_TESTS_FS = `module Fabrikam.Logging.Tests.SinkTests

open System
open Xunit
open Fabrikam.Logging

[<Fact>]
let \`\`writes every entry in batches\`\`() =
    task {
        let written = ResizeArray<LogEntry>()
        let sink = new LogSink(fun batch -> task { written.AddRange batch })
        for i in 1..1000 do
            sink.TryWrite(LogEntry(DateTimeOffset.UtcNow, "Info", $"entry {i}")) |> ignore
        do! sink.DisposeAsync()
        Assert.Equal(1000, written.Count)
    }
`;

const LIBRARY_CSPROJ = csproj('Microsoft.NET.Sdk', '');

const FSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="SinkTests.fs" />
  </ItemGroup>
</Project>
`;

const MEETING_MD = `# Team meeting — 2026-10-28

## Decisions

- [x] Move the build to .NET 9
- [ ] Review the **logging** batches (owner: _Ana_)

## Notes

The API p95 is \`180 ms\`; target: under 150 ms.
`;

const FLOW_MD = `# Order flow

\`\`\`mermaid
flowchart LR
  Draft --> Placed --> Shipped
  Draft --> Cancelled
  Placed --> Cancelled
\`\`\`
`;

/** Files of the demo workspaces: content by workspace root, then by relative path. */
const PRICING_EDMX = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="3.0" xmlns:edmx="http://schemas.microsoft.com/ado/2009/11/edmx">
  <edmx:Runtime>
    <edmx:ConceptualModels>
      <Schema Namespace="PricingModel" Alias="Self" xmlns="http://schemas.microsoft.com/ado/2009/11/edm">
        <EntityContainer Name="PricingEntities">
          <EntitySet Name="PriceLists" EntityType="Self.PriceList" />
          <EntitySet Name="Prices" EntityType="Self.Price" />
          <AssociationSet Name="FK_Prices_PriceLists" Association="Self.FK_Prices_PriceLists">
            <End Role="PriceList" EntitySet="PriceLists" />
            <End Role="Price" EntitySet="Prices" />
          </AssociationSet>
        </EntityContainer>
        <EntityType Name="PriceList">
          <Key><PropertyRef Name="PriceListId" /></Key>
          <Property Name="PriceListId" Type="Int32" Nullable="false" annotation:StoreGeneratedPattern="Identity" xmlns:annotation="http://schemas.microsoft.com/ado/2009/02/edm/annotation" />
          <Property Name="Name" Type="String" MaxLength="80" Nullable="false" />
          <Property Name="ValidFrom" Type="DateTime" Nullable="false" />
          <NavigationProperty Name="Prices" Relationship="Self.FK_Prices_PriceLists" FromRole="PriceList" ToRole="Price" />
        </EntityType>
        <EntityType Name="Price">
          <Key><PropertyRef Name="PriceId" /></Key>
          <Property Name="PriceId" Type="Int32" Nullable="false" />
          <Property Name="PriceListId" Type="Int32" Nullable="false" />
          <Property Name="Sku" Type="String" MaxLength="32" Nullable="false" />
          <Property Name="Amount" Type="Decimal" Precision="18" Scale="2" Nullable="false" />
          <NavigationProperty Name="PriceList" Relationship="Self.FK_Prices_PriceLists" FromRole="Price" ToRole="PriceList" />
        </EntityType>
        <Association Name="FK_Prices_PriceLists">
          <End Role="PriceList" Type="Self.PriceList" Multiplicity="1"><OnDelete Action="Cascade" /></End>
          <End Role="Price" Type="Self.Price" Multiplicity="*" />
          <ReferentialConstraint>
            <Principal Role="PriceList"><PropertyRef Name="PriceListId" /></Principal>
            <Dependent Role="Price"><PropertyRef Name="PriceListId" /></Dependent>
          </ReferentialConstraint>
        </Association>
      </Schema>
    </edmx:ConceptualModels>
  </edmx:Runtime>
</edmx:Edmx>
`;

const WEATHER_INO = `// Weather station: a BME280 over I2C, readings printed every 10 s and shown on an LCD.
#include <Wire.h>
#include <LiquidCrystal.h>
#include "src/Sensors.h"

const int LCD_RS = 12, LCD_EN = 11, LCD_D4 = 5, LCD_D5 = 4, LCD_D6 = 3, LCD_D7 = 2;
const unsigned long INTERVAL_MS = 10000;

LiquidCrystal lcd(LCD_RS, LCD_EN, LCD_D4, LCD_D5, LCD_D6, LCD_D7);
Sensors sensors;
unsigned long lastReading = 0;

void setup() {
  Serial.begin(115200);
  lcd.begin(16, 2);
  if (!sensors.begin()) {
    lcd.print("Sensor missing");
    Serial.println("BME280 not found: check the wiring (SDA A4, SCL A5)");
    while (true) {
      delay(1000);
    }
  }
  lcd.print("Weather station");
}

void loop() {
  unsigned long now = millis();
  if (now - lastReading < INTERVAL_MS) {
    return;
  }
  lastReading = now;
  Reading reading = sensors.read();
  float pressure = reading.pressureHpa;
  Serial.print("temperature:");
  Serial.print(reading.temperatureC, 1);
  Serial.print(",humidity:");
  Serial.println(reading.humidityPercent, 0);
  lcd.setCursor(0, 1);
  lcd.print(reading.temperatureC, 1);
  lcd.print("C ");
  lcd.print(reading.humidityPercent, 0);
  lcd.print("%");
}
`;

const SENSORS_H = `#pragma once
#include <Arduino.h>

struct Reading {
  float temperatureC;
  float humidityPercent;
  float pressureHpa;
};

// The BME280 behind a small interface, so the sketch stays readable and testable.
class Sensors {
 public:
  bool begin();
  Reading read();

 private:
  bool ready_ = false;
  uint8_t address_ = 0x76;
};
`;

const SENSORS_CPP = `#include "Sensors.h"
#include <Wire.h>

bool Sensors::begin() {
  Wire.begin();
  Wire.beginTransmission(address_);
  ready_ = Wire.endTransmission() == 0;
  return ready_;
}

Reading Sensors::read() {
  if (!ready_) {
    return {NAN, NAN, NAN};
  }
  // Simplified: the real driver applies the calibration of the chip.
  return {21.5f, 48.0f, 1013.2f};
}
`;

const SKETCH_YAML = `default_fqbn: arduino:avr:uno
default_port: /dev/ttyACM0
default_protocol: serial
profiles:
  uno:
    fqbn: arduino:avr:uno
    platforms:
      - platform: arduino:avr (1.8.6)
    libraries:
      - LiquidCrystal (1.0.7)
  esp32:
    fqbn: esp32:esp32:esp32
    platforms:
      - platform: esp32:esp32 (3.3.2)
        platform_index_url: https://espressif.github.io/arduino-esp32/package_esp32_index.json
    libraries:
      - LiquidCrystal (1.0.7)
`;

export const DEMO_CONTENTS: Record<string, Record<string, string>> = {
  '/demo/WeatherStation': {
    'WeatherStation.ino': WEATHER_INO,
    'sketch.yaml': SKETCH_YAML,
    'README.md':
      '# Weather station\n\nAn Arduino UNO, a BME280 and a 16×2 LCD. Open the folder in Baku, pick the board and the port in the title bar, then Verify and Upload.\n',
    'src/Sensors.h': SENSORS_H,
    'src/Sensors.cpp': SENSORS_CPP,
    'data/config.json': '{\n  "interval": 10000,\n  "units": "metric"\n}\n',
    'build/arduino.avr.uno/WeatherStation.ino.hex':
      ':100000000C9434000C945E000C945E000C945E0082\n:00000001FF\n',
  },
  '/demo/contoso-shop': {
    'src/Contoso.Shop.Infrastructure/Legacy/Pricing.edmx': PRICING_EDMX,
    ...DEMO_ASPIRE_CONTENTS,
    '.editorconfig': EDITORCONFIG,
    '.gitignore': GITIGNORE,
    'Contoso.Shop.sln': SHOP_SLN,
    'Directory.Build.props': DIRECTORY_BUILD_PROPS,
    'README.md': README_MD,
    '.github/workflows/ci.yml': CI_YML,
    'docs/architecture.md': ARCHITECTURE_MD,
    'docs/adr/0001-modular-monolith.md': ADR_MD,
    'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj': API_CSPROJ,
    'src/Contoso.Shop.Api/Program.cs': PROGRAM_CS,
    'src/Contoso.Shop.Api/appsettings.json': APPSETTINGS_JSON,
    'src/Contoso.Shop.Api/appsettings.Development.json': APPSETTINGS_DEV_JSON,
    'src/Contoso.Shop.Api/Controllers/OrdersController.cs': ORDERS_CONTROLLER_CS,
    'src/Contoso.Shop.Api/Controllers/ProductsController.cs': PRODUCTS_CONTROLLER_CS,
    'src/Contoso.Shop.Api/Components/OrderBadge.razor': ORDER_BADGE_RAZOR,
    'src/Contoso.Shop.Api/Properties/launchSettings.json': LAUNCH_SETTINGS_JSON,
    'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj': DOMAIN_CSPROJ,
    'src/Contoso.Shop.Domain/Orders/Order.cs': ORDER_CS,
    'src/Contoso.Shop.Domain/Orders/OrderLine.cs': ORDER_LINE_CS,
    'src/Contoso.Shop.Domain/Orders/IOrderRepository.cs': IORDER_REPOSITORY_CS,
    // Diagrams (issue #54): the subject of the usage diagram and its caller.
    'src/Contoso.Shop.Domain/Orders/OrderService.cs': ORDER_SERVICE_CS,
    'src/Contoso.Shop.Api/Controllers/CheckoutController.cs': CHECKOUT_CONTROLLER_CS,
    'src/Contoso.Shop.Domain/Products/Product.cs': PRODUCT_CS,
    'src/Contoso.Shop.Domain/Products/SkuRules.cs': SKU_RULES_CS,
    'src/Contoso.Shop.Infrastructure/Jobs/NightlyReport.cs': NIGHTLY_REPORT_CS,
    'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj': INFRASTRUCTURE_CSPROJ,
    'src/Contoso.Shop.Infrastructure/Emails/order-confirmed.html': `<!doctype html>
<html lang="en">
  <body>
    <h1>Thank you for your order</h1>
    <p>Order <strong>{{number}}</strong> is confirmed.</p>
  </body>
</html>
`,
    'tools/README.md': `# Tools

Sample data and scripts used in development.
`,
    'tools/Contoso.Shop.Seeder/Contoso.Shop.Seeder.csproj': csproj(
      'Microsoft.NET.Sdk',
      `
  <PropertyGroup>
    <OutputType>Exe</OutputType>
  </PropertyGroup>
`,
    ),
    'tools/Contoso.Shop.Seeder/Program.cs': `Console.WriteLine("Sample orders created.");
`,
    'tools/scripts/reset-database.ps1': `dotnet ef database drop --force
dotnet ef database update
`,
    'src/Contoso.Shop.Infrastructure/ShopDbContext.cs': DB_CONTEXT_CS,
    'src/Contoso.Shop.Infrastructure/Migrations/20261012_Initial.cs': MIGRATION_CS,
    'src/shop-web/angular.json': ANGULAR_JSON,
    'src/shop-web/package.json': PACKAGE_JSON,
    'src/shop-web/tsconfig.json': TSCONFIG_JSON,
    'src/shop-web/src/main.ts': MAIN_TS,
    'src/shop-web/src/index.html': INDEX_HTML,
    'src/shop-web/src/styles.scss': STYLES_SCSS,
    'src/shop-web/src/app/app.component.ts': APP_COMPONENT_TS,
    'src/shop-web/src/app/app.component.html': APP_COMPONENT_HTML,
    'src/shop-web/src/assets/i18n/fr.json': `{
  "HOME": {
    "TITLE": "Boutique Contoso",
    "TODAY": "Aujourd’hui :"
  },
  "MENU": {
    "ORDERS": "Commandes",
    "PRODUCTS": "Produits"
  }
}
`,
    'src/shop-web/src/assets/i18n/en.json': `{
  "HOME": {
    "TITLE": "Contoso shop",
    "TODAY": "Today:"
  },
  "MENU": {
    "ORDERS": "Orders"
  }
}
`,
    'src/shop-web/src/app/orders/orders.component.ts': ORDERS_COMPONENT_TS,
    'src/shop-web/src/app/orders/orders.service.ts': ORDERS_SERVICE_TS,
    'src/shop-web/proxy.conf.js': PROXY_CONF_JS,
    '.baku/launch.json': LAUNCH_JSON,
    // The workspace bound to its Jira project and Confluence space (issue #74).
    '.baku/integrations.json':
      '{\n  "jira": { "projects": ["SHOP"] },\n  "confluence": { "spaces": ["ENG"] }\n}\n',
    'src/shop-web/src/app/orders/orders.service.spec.ts': ORDERS_SERVICE_SPEC_TS,
    'src/shop-web/src/test-setup.ts': TEST_SETUP_TS,
    'src/shop-web/vitest.config.ts': VITEST_CONFIG_TS,
    'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj': TESTS_CSPROJ,
    'tests/Contoso.Shop.Tests/OrderTests.cs': ORDER_TESTS_CS,
    'tests/Contoso.Shop.Tests/Products/ProductTests.cs': PRODUCT_TESTS_CS,
    'src/Contoso.Shop.Api/obj/project.assets.json': '{\n  "version": 3,\n  "targets": {}\n}\n',
    'src/shop-web/node_modules/.package-lock.json':
      '{\n  "name": "shop-web",\n  "lockfileVersion": 3\n}\n',
  },
  // Front-end attached to Contoso.Shop (issue #38).
  '/demo/contoso-ui': UI_CONTENTS,
  '/demo/fabrikam-logging': {
    'Fabrikam.Logging.slnx': LIBRARY_SLNX,
    'README.md': '# Fabrikam.Logging\n\nBatched, allocation-free logging sink for .NET.\n',
    'src/Fabrikam.Logging/Fabrikam.Logging.csproj': LIBRARY_CSPROJ,
    'src/Fabrikam.Logging/LogSink.cs': LOG_SINK_CS,
    'tests/Fabrikam.Logging.Tests/Fabrikam.Logging.Tests.fsproj': FSPROJ,
    'tests/Fabrikam.Logging.Tests/SinkTests.fs': SINK_TESTS_FS,
  },
  '/demo/team-notes': {
    'README.md': '# Team notes\n\nMeeting minutes and diagrams of the team.\n',
    'meetings/2026-10-28.md': MEETING_MD,
    'diagrams/flow.md': FLOW_MD,
  },
  [NETFX_ROOT]: NETFX_CONTENTS,
};

/** Generated Markdown document of the preview measurement (docs/performance.md, issue #18). */
export const LARGE_MARKDOWN = { root: '/demo/contoso-shop', path: 'docs/generated/Large.md' };

/**
 * A long README (5 000 lines by default): sections of headings, paragraphs, lists, tables,
 * code blocks and alerts, as long documentation pages look.
 */
export function largeMarkdown(lines = 5_000): string {
  const out = ['# Large document', ''];
  for (let i = 1; out.length < lines; i++)
    out.push(
      `## Section ${i}`,
      '',
      `Paragraph ${i} with **bold**, *italic*, \`code\` and a [link](#section-${i + 1}). :sparkles:`,
      'It continues on a second line, as wrapped prose does in a README.',
      '',
      `- [x] Item ${i}.1`,
      `- [ ] Item ${i}.2 with \`inline code\``,
      '',
      '| Column | Value |',
      '| --- | --- |',
      `| Order | ${i} |`,
      '',
      '```cs',
      `var total${i} = order.Lines.Sum(l => l.Quantity * l.UnitPrice);`,
      '```',
      '',
      `> [!NOTE]`,
      `> Note number ${i}.`,
      '',
    );
  return out.slice(0, lines).join('\n') + '\n';
}

/** Generated file of the editor benchmark (scripts/bench-editor.mjs, issue #13). */
export const HUGE_FILE = { root: '/demo/contoso-shop', path: 'src/Generated/Huge.cs' };

/**
 * A 50 000-line C# file (about 2 MB, under the large-file threshold so that it is
 * highlighted): classes of properties and methods, as generated code often looks.
 */
export function hugeCSharp(lines = 50_000): string {
  const out = ['// <auto-generated />', 'namespace Contoso.Shop.Generated;', ''];
  for (let i = 0; out.length < lines; i++)
    out.push(
      `/// <summary>Generated entity ${i}.</summary>`,
      `public sealed partial class Entity${i} : IEquatable<Entity${i}>`,
      '{',
      `    public int Id { get; init; } = ${i};`,
      `    public string Name { get; set; } = "Entity ${i}";`,
      '    public decimal Amount { get; set; } = 12.50m;',
      '',
      `    public bool Equals(Entity${i}? other) => other is not null && other.Id == Id;`,
      `    public override int GetHashCode() => HashCode.Combine(Id, Name);`,
      '    public override string ToString() => $"{Name} ({Id}): {Amount:C}";',
      '}',
      '',
    );
  return out.slice(0, lines).join('\n') + '\n';
}
