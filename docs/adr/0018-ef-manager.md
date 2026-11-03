# 0018. Entity Framework manager

- Status: **accepted** (2026-11-03, author)
- Specification: §10 (Datanuki)
- Part 2 plan: [section 4.7](../part2-plan.md#47-entity-framework-manager), section 8; covers
  **decisions 18, 19, 20, 21, 22 and 23** of
  [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestones: P2-M2 (read: discovery, model, diagram, migrations, scaffold), P2-M7 (model
  creation and editing)

## Context

The author wants an Entity Framework manager for EF Core and EF6: diagrams, model reading and
model creation. The model of an EF Core context results from conventions, attributes and Fluent
API, and only EF can compute it. Datanuki (same author, MIT) already has a tested ER diagram
(`src/lib/diagram/`, `src/components/diagram/`), an EF6 EDMX library (`src/lib/edmx/`: generate,
update keeping renames, designer diagrams, refactor, T4 templates) and an EF Core scaffolder
(`src/lib/efcore/`), validated by `tools/edmx-check` and `tools/efcore-check`. They depend on
Datanuki's types and stores, and Datanuki does not consume the kit.

## Decision

### Model source: a runtime probe (decision 18)

Baku builds the startup project, then runs a small probe the way `dotnet ef` runs `ef.dll`
(`dotnet exec --depsfile … --runtimeconfig … Baku.EfProbe.dll`). It creates the context with the
design-time factory and serialises `IModel` through the public metadata interfaces, by
reflection, so one probe serves every supported EF Core version. EF6: the probe calls
`EdmxWriter.WriteEdmx` (code first) and the result goes through the same EDMX reader as an
`.edmx` file. The probe executes the user's code, like a build or a test run. Without a build,
or when the app cannot run on this OS, the **class diagram of #54 is the fallback**, and Baku says
why.

### Diagrams and EF libraries in the kit (decision 19)

Extracted from Datanuki, which then consumes them:

- `@bestiaire/ef`: `lib/edmx/` and `lib/efcore/` on a neutral schema model of the kit (`DbTable`,
  `DbColumn`, `DbRelation`, `DbRoutine`, provider ids), with their tests and the `edmx-check` and
  `efcore-check` tools;
- `@bestiaire/diagram`: the pure diagram code (layout, alignment, SVG, validation, EDMX sync, undo
  stack) and a store-free **ER canvas** split out of Datanuki's view, joined by Baku's view
  infrastructure (pan / zoom, drawing what is in view, keyboard between nodes, the accessible list
  view, dagre in a worker), so #54 and Datanuki share one view.

Pure modules move first, the canvas second; Datanuki's tests stay green.

### Database-first (decision 20)

Baku drives **`dotnet ef dbcontext scaffold`** with a **named connection string**
(`Name=ConnectionStrings:…`), so the secret stays in `appsettings` or user secrets.

### EF6 classes from an EDMX (decision 21)

A **kit generator** reproduces the output of the "EF 6.x DbContext Generator" T4 template,
validated like `efcore-check`. A `dotnet-t4` spike comes first: if it runs the official `.tt`
files without Visual Studio's host services, it is used instead.

### Supported versions (decision 22)

**EF Core 6 and later, EF6 6.4 and later.**

### EF Core diagram positions (decision 23)

In the workspace, **`.baku/ef/<Context>.diagram.json`**, shareable through git like
`.baku/tasks.json`. EDMX designer diagrams stay in the EDMX or its `.edmx.diagram` file, for
Visual Studio compatibility.

### Migrations and model creation

- Migrations drive the user's `dotnet ef` (local manifest or global; Baku offers
  `dotnet tool install dotnet-ef` at the project's EF version) with `--json` where available;
  `database update` asks for confirmation and names the server and database (never the password).
  EF6 uses `ef6.exe` / `ef6.dll` from the EntityFramework package.
- Model creation (P2-M7): a pure generator in `@bestiaire/ef` turns model operations into text
  edits, renames go through Roslyn LS's `textDocument/rename`, and **every change is previewed in
  Monaco's diff editor** and applied as one undoable change; then "Add migration" is offered.
  EDMX edits go through Datanuki's `refactor.ts` and `updateEdmx`.

## Alternatives rejected

- **Static analysis of the C#**: no build needed, but it misses conventions and Fluent API, so
  the model would be wrong.
- **Copying Datanuki's code** with provenance headers: against ADR 0004; two diagram views to fix.
- **The kit's TypeScript scaffolder with Datanuki's schema reader**, or **handing off to
  Datanuki**, for database-first: `dotnet ef` is what the project's EF version produces.
- **Leaving EF6 class generation to Visual Studio**: Windows only, outside Baku.
- **EF Core 8+ only**: drops applications still on EF Core 6 or 7 for little gain, since the
  probe reads interfaces that are stable across these versions.
- **Diagram positions in app data**: not shared with the team.

## Consequences

- Size XL: the kit extraction (with Datanuki's refactor) is L, the read side and migrations L,
  model creation L to XL. A spike on EF Core 6, 8 and 10 precedes P2-M2.
- UI: an **EF** dock panel (explorer, migrations), the model and diagram as a document, commands
  in the explorer menus and the palette; demo engine (`demoEf.ts`), F1 help, screenshots.
- Platform limits: the probe needs the startup project to run on this OS; **EF6 on .NET Framework
  (probe, `ef6.exe`) is Windows only**, while EDMX files are read, edited and drawn everywhere;
  EF6 on .NET 6+ runs everywhere.
- Datanuki adopts the kit (submodule, `BESTIAIRE_TOKEN`) and gains Baku's keyboard navigation and
  list view.

## Licences

- Microsoft.EntityFrameworkCore.Design and dotnet-ef **10.0.14** (MIT): used if installed; the
  probe loads the project's own Design package.
- EntityFramework **6.5.2** with `ef6.exe` (MIT): used if installed. EF6 tools (dotnet/ef6tools,
  MIT): T4 templates written next to an EDMX.
- **EF Core Power Tools 10.1.1616** (MIT): **code reuse only**, with provenance headers; never
  bundled nor downloaded, because its CLI embeds **Microsoft.SqlServer.DacFx 170.5.96** (Microsoft
  licence terms), which Baku does not use.
- @xmldom/xmldom **0.9.12** (MIT): moves to the kit with the EDMX library. @dagrejs/dagre 3.1.1
  (MIT): already bundled.
- dotnet-t4 / Mono.TextTemplating **3.0.0** (MIT): to verify by the spike; downloaded on first use
  only if it is chosen.
- The Visual Studio EF designer (Visual Studio licence): not used.
