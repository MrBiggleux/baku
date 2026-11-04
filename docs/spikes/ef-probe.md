# Spike: the Entity Framework probe on EF Core 6, 8 and 10, and EF6

Part 2 plan, section 4.7; ADR 0018, decision 18. Done on 2026-11-03 on Linux (x64), .NET SDK
8.0.133 and, for EF Core 10, .NET SDK 10.0.403 with the 10.0.14 runtime.

## Question

Can one probe, built once without any EF reference, read the model of EF Core 6, 8 and 10
applications (and of EF6 6.4+), started the way `dotnet ef` starts `ef.dll`?

## Set-up

`dotnet/Baku.EfProbe` (net6.0), run as
`dotnet exec --depsfile <app>.deps.json --runtimeconfig <app>.runtimeconfig.json
--additionalprobingpath ~/.nuget/packages Baku.EfProbe.dll --assembly <app>.dll --output <file>`
in the application's folder. The same model in each EF Core application (SQLite provider): a
schema, an owned type (`OwnsOne`), a complex property (EF Core 8+), a TPH hierarchy with an
abstract base and a discriminator, a many-to-many relation (skip navigations and a shared-type
join entity), a one-to-many relation with `DeleteBehavior.Restrict`, a keyless entity mapped to a
view, a unique index; a second context with a parameterless constructor and `OnConfiguring`.

| Application                         | How `ShopContext` is created                                      |
| ----------------------------------- | ----------------------------------------------------------------- |
| EF Core 6.0.36 (+ Design), net8.0   | `IDesignTimeDbContextFactory<ShopContext>`                        |
| EF Core 8.0.32 (+ Design), net8.0   | Minimal hosting: `Host.CreateApplicationBuilder` + `AddDbContext` |
| EF Core 10.0.14 (+ Design), net10.0 | Minimal hosting, on the .NET 10 runtime                           |
| EF6 6.5.2, net8.0, SQL Server       | Parameterless constructor; code-based `DbConfiguration`           |

## Results

| Application | Result                                                                                                         | Time (warm, process start included) |
| ----------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| EF Core 6   | Both contexts; every element of the model; validation warnings captured from the tools' report handler         | 0.96 s                              |
| EF Core 8   | Both contexts, `ShopContext` from the application's host; complex property, `TPH` mapping strategy             | 1.25 s (0.85 s for one context)     |
| EF Core 10  | Both contexts, from the host, on .NET 10.0.14; same model as EF Core 8                                         | 1.10 s (6.3 s cold, first run)      |
| EF6 6.5.2   | EDMX written by `EdmxWriter.WriteEdmx` (code first), read by Baku's EDMX reader (`ef/fixtures/codefirst.edmx`) | 0.74 s                              |

- `DbContextActivator.CreateInstance` of the application's Design package does what `dotnet ef`
  does (factory, host builder, minimal hosting through `HostFactoryResolver`, constructor) on
  all three EF Core versions, with the same reflection code.
- The public metadata interfaces were stable across 6, 8 and 10 for everything read; a few
  members only exist in later versions (`GetMappingStrategy` 7+, complex properties 8+) and read
  as absent before.
- `GetColumnName()` without a store object gives the base name; owned and complex properties
  need the entity's table (`StoreObjectIdentifier.Create`), which the probe now passes.
- The application's own logging writes to stdout (EF's model validation warnings): the probe's
  result goes to a file.
- EF6: `EdmxWriter` asks the provider for its manifest token, which SQL Server answers by opening
  a connection. The spike used a code-based configuration with a fixed manifest token
  resolver; a real application needs its database reachable, as for the EF6 tools.
- `dotnet ef` 8.0.11 was also driven for the formats Baku parses: `migrations list --json`,
  `dbcontext info --json` (`dataSource`, `databaseName`, no connection string), `migrations add`,
  `remove` (and `--force` on an applied migration), `script` (`--idempotent` is refused by
  SQLite), `database update`, and `dbcontext scaffold "Name=ConnectionStrings:Shop"` resolved from
  the application's configuration with minimal hosting. `--prefix-output` pads the tools'
  prefixes to nine characters (`data:    `), which tells them from the application's logging.
- `ef6.dll` (6.5.2, `tools/net6.0/any`) runs with the application's deps and runtime
  configuration; it has `migrations list|add|enable` and `database update [--script]`, no
  JSON output.

## Not covered

- EF6 on the .NET Framework (`ef6.exe`, AppDomain with the application's configuration file):
  Windows only, not tested here; the probe refuses it (`ef-unsupported`, `netfx`) and Baku
  shows the class diagram.
- EF Core 7 and 9 were not run; they sit between tested versions on the same interfaces.
- A context registered only in the application's DI container, of a type outside the startup
  and target assemblies, is not listed (the probe scans those two assemblies).
