# 0011. .NET code in the Bestiaire kit

- Status: **accepted** (2026-11-03, author)
- Specification: §6c, §10; continues [ADR 0004](0004-shared-packages-in-bestiaire.md)
- Part 2 plan: [section 3.2](../part2-plan.md#32-net-code-in-the-kit), section 8; covers
  **decision 3** of [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestone: P2-M3 (first consumer: the profiler); P2-M2 already uses the SQL capture companions

## Context

Loginu's `dotnet/` folder (MIT, same author) holds the base of part 2's .NET work:

- `loginu-dotnet` (`Loginu.Profiler`, a net8.0 tool: `ps`, `profile --pid` with EventPipe
  sampling in 2 s windows, `run` with a startup hook, `env`, `ef6 install`, `sql`);
- the SQL capture: `Loginu.StartupHook` (EF Core through `DiagnosticListener`, EF6 under .NET),
  the `Loginu.EntityFrameworkCore` and `Loginu.EntityFramework6` interceptors, `Loginu.Sql`
  (shared event, masking, sender; net462 and netstandard2.0).

Baku v1 drives an installed `loginu-dotnet` (`crates/baku-core/src/logs_dotnet.rs`): a Baku user
without Loginu has neither the profiler nor the SQL capture. ADR 0004 covers Rust crates and
TypeScript packages, not .NET projects.

## Decision

- The kit gains a **`dotnet/` folder** (`vendor/bestiaire/dotnet/` in the apps), next to
  `crates/` and `packages/`, under the same rules as ADR 0004: fixed in `bestiaire`, tagged
  `kit-vX.Y.Z`, then the submodule is bumped in each app (`build(kit): …`).
- It holds a library **`Bestiaire.Diagnostics`**: EventPipe sessions, `StackAggregator`, the list
  of .NET processes, counters, and the gcdump reader (new shared code, copied from the MIT
  sources of `dotnet-gcdump` with a provenance header, ADR 0013). Its consumers are Loginu's
  `loginu-dotnet` (which becomes a command-line shell over it) and Baku's diagnostics host
  (ADR 0012).
- The **SQL capture projects keep their public names** (`Loginu.Sql`,
  `Loginu.EntityFrameworkCore`, `Loginu.EntityFramework6`, `Loginu.StartupHook`): users reference
  them from their own projects, so renaming them would break those projects.
- Like the kit's Rust crates, the library carries **codes, never translated text**; each app
  translates.
- Each app **builds and bundles** what it needs from the submodule: Baku's
  `scripts/dotnet-build.mjs` builds the diagnostics host, the startup hook and the interceptors,
  and Baku no longer needs an installed Loginu.
- The kit's CI gains a **`dotnet test` job**, Linux only and filtered by paths, like the
  existing `kit` job.
- Prerequisites in Loginu, one issue each: split `Loginu.Profiler` into the library and the CLI
  shell; English or neutral messages in the library; the kit's CI job.

## Alternatives rejected

- **Copy Loginu's code into Baku** with provenance headers: against ADR 0004's "reuse, don't
  rewrite"; two profilers to fix.
- **Keep driving an installed `loginu-dotnet`**: fine for v1, but a Baku user without Loginu has
  no profiler and no SQL capture.

## Consequences

- ADR 0004 now covers .NET projects too; `docs/shared-packages.md`, the kit's `docs/KIT.md` and
  the "Bestiaire kit" section of `docs/ARCHITECTURE.md` describe the folder when it lands.
- `logs_dotnet.rs` switches from the companion found in an installed Loginu to the one Baku
  bundles; the Companion dialog changes accordingly.
- New Actions minutes: the `dotnet test` job of the kit (Linux only, filtered by paths) and the
  .NET build of the bundled companions in Baku's existing jobs.

## Licences

- The moved code is MIT (same author).
- Microsoft.Diagnostics.NETCore.Client **0.2.750501** (MIT, `requireLicenseAcceptance`): bundled.
- Microsoft.Diagnostics.Tracing.TraceEvent **4.0.0** (MIT): bundled **without its native Windows
  binaries** (`KernelTraceControl.dll`, `msdia140.dll`, the DIA SDK under `build/native/`), which
  serve ETW and Windows PDBs, not EventPipe. They are excluded with
  `ExcludeAssets="build;buildTransitive"`, a test checks that `TraceLog` still opens a
  `.nettrace`, and `scripts/dotnet-build.mjs` fails if `msdia140.dll` reaches the output. What
  Loginu's bundle ships today is checked during the move.
- `dotnet-gcdump` sources (dotnet/diagnostics **10.0.750501**, MIT, PerfView's `GCHeapDump` /
  `MemoryGraph` code): copied with a provenance header.
- Listed as planned in [licenses.md](../licenses.md) until they are used.
