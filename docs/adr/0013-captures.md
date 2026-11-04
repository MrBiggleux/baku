# 0013. Captures: documents, storage and secrets

- Status: **accepted** (2026-11-03, author)
- Specification: §6c, §8
- Part 2 plan: [section 3.3](../part2-plan.md#33-documents-storage-and-privacy),
  [section 4.3](../part2-plan.md#43-memory-analysis-and-snapshots); covers **decisions 6 and 7**
  of [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestone: P2-M3 (profiles), P2-M5 (snapshots and dumps)

## Context

Profiling and memory analysis produce files: `.nettrace`, speedscope and `.cpuprofile` profiles,
GC heap snapshots, Node heap snapshots and heap profiles, process dumps. Dumps and heap snapshots
contain the memory of a process, so **its secrets** (connection strings, tokens, passwords), and
they can be as large as the process. Full dump analysis needs ClrMD, whose current line pulls
Azure.Identity for authenticated symbol servers.

## Decision

### Captures as documents

- Viewers are **documents in the editor area**, opened by file type, like the log viewer:
  `.nettrace`, `.speedscope.json`, `.cpuprofile`, `.gcdump`, `.heapsnapshot`, `.heapprofile`,
  dumps (`.dmp`, `core.*`) and coverage reports (ADR 0014).
- A **Diagnostics** dock panel lists the running sessions and the saved captures of the
  workspace.

### Storage (decision 6)

- Captures go to the **app data folder, per workspace** (`diagnostics/<workspace id>/`), never to
  the workspace by default; **export is explicit**.
- A size cap and "keep / delete" actions bound the folder.
- Dumps and heap snapshots are **treated as secrets**: never sent to an AI provider (the same rule
  as `.env` files, specification §8), never written to the workspace unless exported.
- Taking a gcdump **pauses the target** for a full blocking GC: the UI warns before taking it.

### ClrMD and symbols (decision 7)

- Dumps are analysed with **ClrMD 4.x** in a plugin `AssemblyLoadContext` of the diagnostics host
  (ADR 0012), loaded on the first dump only.
- The DAC comes from the local runtime of the dump's version. Downloading it from Microsoft's
  symbol server is a network feature, **off by default** (a setting, like the other network
  features).
- Full dumps come **after** gcdump snapshots, in the same milestone P2-M5 (section 4.3, open
  decision 3).

## Alternatives rejected

- **Captures in the workspace** (`.baku/`): one `git add .` away from committing a dump full of
  secrets, and heavy files in the working tree.
- **ClrMD 3.1.512801** (2024-02-29, MIT, without Azure.Identity): an older line; it stays the
  fallback if the size or surface of 4.x's dependencies becomes a problem.
- **Symbol server on by default**: a silent network call with data about the dump.

## Consequences

- Retained sizes (dominator tree, PerfView's approach) are computed in the host; the UI receives
  pages of types and paths. Node heap snapshots (hundreds of MB) are parsed in Rust, streaming.
- Platform limits: gcdump on .NET Core 3.1+ everywhere; dumps on Windows (any .NET), Linux
  (.NET Core 3.0+) and macOS (.NET 5+); analysis on the OS that wrote the dump (cross-OS analysis
  is a spike, not a promise); native `core` files of Linux and macOS are not supported;
  .NET Framework dumps on Windows only (`MiniDumpWriteDump`, `mscordacwks`).
- Each viewer gets a demo engine, F1 help, a screenshot and a table alternative.

## Licences

- Microsoft.Diagnostics.Runtime (ClrMD) **4.2.751201** (MIT): bundled as a plugin. It pulls
  **Azure.Identity 1.21.0** (MIT, with MSAL) and **Microsoft.Security.AntiSSRF 1.0.0** (MIT), only
  used for authenticated symbol servers, which stay off by default.
- `dotnet-gcdump` sources (dotnet/diagnostics **10.0.750501**, MIT): copied into the kit's
  `Bestiaire.Diagnostics` with a provenance header (ADR 0011). `dotnet-dump` sources: reference.
- Microsoft.Diagnostics.DbgShim: not needed (netcoredbg already ships dbgshim).
- **Excluded**: JetBrains dotMemory and the Visual Studio memory tools (proprietary).
