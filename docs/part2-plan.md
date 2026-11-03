# Baku part 2: plan

- Status: **accepted** (2026-11-03, author): the author accepted all 24 recommendations of
  section 10. They are recorded in ADRs [0011](adr/0011-dotnet-code-in-the-kit.md) to
  [0018](adr/0018-ef-manager.md) (section 9) and in the specification (§1, §12).
- Scope: what comes after v1 (specification §12). The author asked for seven areas: profiling
  (CPU, .NET live counters), OpenTelemetry, memory analysis and snapshots, decompilation,
  **test coverage**, an endpoint tester ("mini-Kodama") and an **Entity Framework manager**
  (diagrams, model creation, EF6 and EF Core).
- Method: inventory of Baku, the Bestiaire kit, Loginu, Datanuki and Kodama. Versions and
  licences were read from nuget.org, npm, crates.io and the packages themselves on 2026-11-03.
  Every component still goes through [licenses.md](licenses.md) before it is used.

Size scale used below: **S** = one issue; **M** = two to four issues; **L** = an epic of five to
eight issues; **XL** = several epics.

## 1. Summary

| Area                      | MVP (first milestone)                                                                              | Full                                                                                           | Size   | Reuse first (kit)                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| Test coverage             | "Run with coverage" in the Tests panel, gutter, Coverage panel (.NET and Vitest / Jest)            | Diff coverage, coverage of a run configuration, history, per-test coverage when available      | M → L  | New kit crate `bestiaire-coverage` (Cobertura, Istanbul JSON, LCOV); Makeneko is a second consumer |
| Decompilation             | Go to definition into NuGet and framework code, via Roslyn LS's built-in decompiler                | Assembly explorer (C#, IL, metadata), decompiled frames in the debugger                        | S → L  | None (Roslyn LS already bundles the decompiler); ICSharpCode.Decompiler later                      |
| Profiling (CPU, counters) | Attach to or launch a .NET process, sample, flame graph and call tree; Node / browser CPU profiles | Live counters dashboard, profile from start, compare two profiles, jump to source              | L      | Loginu's flame graph (`flame.rs`, `FlameGraph.tsx`) and its .NET companion                         |
| OpenTelemetry             | "Run with telemetry" (environment for Baku's OTLP receiver), trace list                            | Zero-code instrumentation, OTLP metrics, endpoint statistics, service map, span → code         | M      | `bestiaire-logingest` (metrics), the flame graph's spans mode                                      |
| Memory                    | GC heap snapshot (gcdump) of a live process, top types, compare two snapshots                      | Full dumps analysed with ClrMD (retention paths, duplicates, threads), Node heap snapshots     | L → XL | The .NET diagnostics library moved to the kit with the profiler                                    |
| Mini-Kodama               | Run `.http` files and Kodama requests in place, response viewer, environments                      | Endpoints explorer and "Send request" lenses, assertions as tests, link to the request's trace | L      | Kodama's engine (`kodama-core`, parts of `kodama-convert`) moved to the kit                        |
| EF manager                | Discover contexts and EDMX files, read the model, ER diagram, migrations panel                     | Visual model creation and editing (EF Core code, EF6 EDMX), scaffolding, update from database  | XL     | Datanuki's ER diagram and EF libraries (`lib/diagram`, `lib/edmx`, `lib/efcore`)                   |

Accepted order (section 7, decision 1): **P2-M1** coverage and decompiled sources, **P2-M2** EF manager
(read), **P2-M3** profiling, **P2-M4** OpenTelemetry, **P2-M5** memory, **P2-M6** mini-Kodama,
**P2-M7** EF manager (create and edit), **P2-M8** decompilation (full).

## 2. What exists today

### 2.1 Baku

| Piece                                                                                                                                                     | Where                                                                   | Used by part 2 for                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Unit tests (#45, #47): discovery by source scan, VSTest and Microsoft.Testing.Platform command lines, TRX / Jest / Playwright reports, debug of a test    | `crates/baku-core/src/testing/`, `src/store/tests.ts`, `src/lib/tests/` | Coverage runs reuse the command builder, the report folder and the panel                      |
| Debugging (#42, #43): netcoredbg and vscode-js-debug through DAP, attach-to-process picker, launch profiles                                               | `crates/baku-core/src/dap/`, `src/store/debug.ts`                       | Process picker, launch profiles, js-debug's `startProfile` (CPU, heap)                        |
| Logs and traces (#57, #60): OTLP/HTTP reception of logs and traces, multi-source views, Trace pane (waterfall, critical path)                             | `logs_view.rs`, `logs_ingest.rs`, `src/components/logs/LogTrace.tsx`    | OpenTelemetry area, SQL capture, profile events                                               |
| Loginu's .NET companion: found in an installed Loginu, runs the live profiler and the SQL capture (EF Core and EF6) as supervised process trees           | `crates/baku-core/src/logs_dotnet.rs`, `CompanionDialog.tsx`            | Profiling and EF manager; **limit**: not bundled, stacks shown as log events, no flame graph  |
| Diagrams (#54): project, class and usage diagrams, dagre layout in a worker, pan / zoom view, accessible list view, Mermaid / PlantUML / SVG / PNG export | `src/lib/diagrams/`, `src/components/diagrams/`                         | Service map (OpenTelemetry), call graphs, EF diagrams' view infrastructure                    |
| Workspace host (`dotnet/Baku.WorkspaceHost`): JSON-RPC with LSP framing, MSBuild evaluations, plugins in their own `AssemblyLoadContext` (NuGet, #35)     | `dotnet/`, `crates/baku-core/src/dotnet/`                               | Pattern for the diagnostics host and the decompiler plugin; EF discovery (package references) |
| Roslyn Language Server (#26): `workspace/configuration` answers **`navigation.dotnet_navigate_to_decompiled_sources: false`**                             | `crates/baku-core/src/lsp/roslyn.rs`                                    | Decompilation MVP is mostly this switch                                                       |
| Plugin API (ADR 0010): workers, findings, processes, services                                                                                             | `packages/plugin-api`, `crates/baku-core/src/plugins/`                  | Not the right vehicle for these areas (section 3.4)                                           |
| Tools downloaded on first use (ADR 0003): pinned, SHA-256, offline bundle                                                                                 | `src-tauri/tools.json`, `crates/baku-core/src/tools.rs`                 | coverlet.console, OpenTelemetry auto-instrumentation                                          |
| Process lifetime (#59): process trees, job objects, kill tree                                                                                             | `crates/baku-core/src/process/lifetime.rs`                              | Profiled and instrumented runs, probes                                                        |

### 2.2 Bestiaire kit (`vendor/bestiaire`, ADR 0004)

Rust crates `bestiaire-secrets`, `-net`, `-logparse`, `-logingest`, `-connectors`, `-analysis`,
`-ai`; TypeScript packages `@bestiaire/log-render`, `-connectors`, `-analysis`, `-ai`. Relevant
facts:

- `bestiaire-logparse` already **reads CPU profiles** (`cpu_profile.rs`: speedscope, Chrome
  trace, V8 `.cpuprofile`), so `dotnet-trace convert --format speedscope` output and
  `node --cpu-prof` files are parsed today.
- `bestiaire-logingest` receives OTLP/HTTP `/v1/logs` and `/v1/traces` (protobuf or JSON);
  **no `/v1/metrics`, no gRPC**.
- `bestiaire-net` refuses private and loopback addresses unless told otherwise (SSRF guard for
  connectors). An endpoint tester must reach `localhost`: it cannot use that client as is.
- The kit holds **no .NET code** and **no diagram code** yet.

### 2.3 Loginu

- `dotnet/` (MIT, same author): `loginu-dotnet` (`Loginu.Profiler`, net8.0 tool: `ps`,
  `profile --pid` with EventPipe sampling in 2 s windows, `run` with a startup hook, `env`,
  `ef6 install`, `sql`), `Loginu.StartupHook` (EF Core through `DiagnosticListener`, EF6 under
  .NET), `Loginu.EntityFrameworkCore` and `Loginu.EntityFramework6` interceptors,
  `Loginu.Sql` (shared event, masking, sender; net462 and netstandard2.0). Pulls
  Microsoft.Diagnostics.NETCore.Client 0.2.750501 and TraceEvent 4.0.0.
- Flame graph: `crates/loginu-core/src/flame.rs` (532 lines, pure: `from_spans` for spans of
  traces with endpoint statistics, `from_samples` for sampled stacks; rayon, rustc-hash),
  mirrored for the demo by `src/lib/flame.ts` (layout, hottest path, search), drawn by
  `src/components/FlameGraph.tsx` and `panels/ProfilePanel.tsx` (flame, call tree, endpoints).
  None of it is in the kit.

### 2.4 Datanuki

- **ER diagrams** (`src/components/diagram/`, `src/lib/diagram/`): tables with their columns,
  crow's-foot links between columns, layered layout along foreign keys (`layout.ts`), manual
  positions, alignment (`align.ts`), validation against the database (`validation.ts`), SVG / PNG
  export (`svg.ts`), undo / redo (`store/diagramHistory.ts`), drawing a relation by dragging a
  column. The view (`DiagramView.tsx`, 1 322 lines) is tied to Datanuki's stores (sessions,
  diagrams, schema events, object drag).
- **Entity Framework 6** (`src/lib/edmx/`, tested): `generateEdmx` (EDMX v3: SSDL, CSDL, MSL,
  designer diagrams), `updateEdmx` (applies only the differences to the conceptual model, keeps
  renames made in Visual Studio), designer diagrams in the EDMX or the `.edmx.diagram` file,
  functions and procedures, `refactor.ts` (renames followed through references, mappings and
  diagrams), the official T4 templates written next to the EDMX. Validated by
  `tools/edmx-check` (EF 6.5.1 on .NET 8).
- **EF Core** (`src/lib/efcore/`, tested): `scaffoldEfCore` writes what
  `dotnet ef dbcontext scaffold` would (Fluent API, keyless views, navigations, functions and
  procedures as context methods), CLR types per provider. Validated by `tools/efcore-check`
  (EF Core 8: compiles, builds the model, reads every entity on a real database).
- Both libraries depend on Datanuki's types (`ColumnInfo`, `Relation`, `Provider`) and read the
  schema from Datanuki's Rust drivers. Datanuki does not consume the kit. Dependency:
  `@xmldom/xmldom` 0.9.12 (MIT).

### 2.5 Kodama

- **Status**: the `main` branch of `MrBiggleux/kodama` holds only the initial commit (licence).
  The application lives on the unmerged branch `claude/modest-euler-zh1srz` (last commit
  `a92aeb7`): README of v1.0, MVP complete, about 22 000 lines of Rust in `kodama-core` and
  `kodama-convert`. **Merging it is a prerequisite** of any reuse.
- Engine (`crates/kodama-core`, no Tauri, shared with the `kodama` CLI): collections as folders
  of YAML files (`format.rs`, deterministic writing, JSON schema), scoped variables and secrets
  in the keychain (`vars.rs`), HTTP client on reqwest 0.13 with rustls / ring, HTTP/2, proxy,
  client certificates, cookie jar, timeline (DNS, connect, TLS, first byte) and streamed bodies
  (`http.rs`, `body.rs`, `net.rs`, `cookies.rs`), OAuth2 (`oauth.rs`), declarative assertions
  (`assert.rs`: status, headers, JSONPath, duration, JSON schema), extractions, one run loop for
  a request, folder, collection or campaign (`runner.rs`), Trails and their debugger
  (`trail.rs`, `debugger.rs`), JUnit and HTML reports (`report.rs`), texts of the CLI
  (`i18n.rs`, French).
- `crates/kodama-convert`: Postman, Insomnia, Bruno, OpenAPI 3.x / Swagger 2.0 (import, export,
  sync), HAR, cURL, API documentation. **No `.http` support**: the format was rejected as
  Kodama's own (`docs/FORMAT.md`) and is not an import either.
- UI: response viewer (virtualised JSON, JSONPath filter, HTML and image previews), request
  editor, environments, history (SQLite), campaigns, Trails editor; all tied to Kodama's stores.
- Does not consume the kit: its own docking copy, its own AI layer (copied from Loginu, which
  has since moved to `bestiaire-ai`), rustls with ring where the kit uses aws-lc-rs.

## 3. Cross-cutting architecture

### 3.1 A .NET diagnostics host

Profiling, counters, memory snapshots, dumps and (later) the assembly explorer need .NET
libraries. Three ways:

| Option                                                                                                                                                                                                               | For                                                                                                                                                                                             | Against                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. New process `Baku.DiagnosticsHost`** (net8.0, `RollForward=LatestMajor`, framework-dependent, same JSON-RPC framing as the workspace host), on Microsoft.Diagnostics.NETCore.Client, TraceEvent and later ClrMD | Live streams (samples, counters) instead of files; one process per Baku, not per workspace (attach to any process); crash isolation from MSBuild; same build and bundling as the workspace host | One more .NET project to maintain                                                                                                                                              |
| B. Drive `dotnet-trace`, `dotnet-counters`, `dotnet-gcdump`, `dotnet-dump` (MIT, downloaded on first use)                                                                                                            | No .NET code of Baku's own                                                                                                                                                                      | File-based or console output, brittle to parse, no live flame graph; four tools to pin and download                                                                            |
| C. Extend the workspace host                                                                                                                                                                                         | No new process                                                                                                                                                                                  | One host per main tab (ADR 0009) while a profile targets a process; TraceEvent and ClrMD load beside MSBuild; a native crash in a dump reader kills the explorer's evaluations |

**Recommendation: A.** Started on first use (never at start-up, ADR 0008), stopped with Baku,
supervised by `process::lifetime` (#59). Heavy readers (ClrMD, the decompiler) load as plugins in
their own `AssemblyLoadContext`, as the NuGet plugin does (#35). The CLI tools stay a reference
(their MIT sources are copied where needed, with provenance headers).

### 3.2 .NET code in the kit

Loginu's companion is the base of the profiler and of the SQL capture. ADR 0004 covers Rust
crates and TypeScript packages, not .NET projects. Options:

| Option                                                                                                                                                                                                                                                                                                                                                                                                                      | Recommendation                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Move Loginu's `dotnet/` to the kit** (`vendor/bestiaire/dotnet/`): a library `Bestiaire.Diagnostics` (EventPipe sessions, `StackAggregator`, process list, counters, gcdump reader) used by Loginu's `loginu-dotnet` and Baku's diagnostics host; the SQL capture projects keep their public names (`Loginu.Sql`, `Loginu.EntityFrameworkCore`, `Loginu.EntityFramework6`, the startup hook) because users reference them | **Yes** (new ADR, section 9). Baku then builds and bundles the startup hook and interceptors itself (`scripts/dotnet-build.mjs`), and no longer needs an installed Loginu |
| Copy into Baku with provenance headers                                                                                                                                                                                                                                                                                                                                                                                      | Against ADR 0004's "reuse, don't rewrite"; two profilers to fix                                                                                                           |
| Keep driving an installed `loginu-dotnet`                                                                                                                                                                                                                                                                                                                                                                                   | Fine for v1; a Baku user without Loginu has no profiler                                                                                                                   |

Prerequisites in Loginu (one issue each): split `Loginu.Profiler` into the library and the CLI
shell; English or neutral messages in the library (the kit carries codes, never translated text);
CI of the kit gains a `dotnet test` job filtered by paths (Linux only, counted minutes).

### 3.3 Documents, storage and privacy

- **Viewers are documents** in the editor area, opened by file type, like the log viewer:
  `.nettrace`, `.speedscope.json`, `.cpuprofile`, `.gcdump`, `.heapsnapshot`, `.heapprofile`,
  dumps (`.dmp`, `core.*`), coverage reports. A **Diagnostics** dock panel lists the running
  sessions and the saved captures of the workspace.
- **Storage**: captures go to the app data folder, per workspace (`diagnostics/<workspace id>/`),
  with a size cap and "keep / delete" actions, never to the workspace by default: **dumps and
  heap snapshots contain memory, so secrets** (connection strings, tokens). Export is explicit.
  Never sent to an AI provider (same rule as `.env` files, spec §8).
- **Accessibility**: every graphical view has a keyboard path and a table alternative (flame graph
  → call tree; charts → value table; diagrams → list view, as #54). Colours only as theme tokens
  (`--flame-*`, `--cov-*`, `--chart-*` in `themes.css`), never colour alone (coverage gutter: a
  pattern or a glyph for "partly covered"); animations respect "reduce motion".
- **Demo engine**: each area gets a simulated engine (`demoProfiler.ts`, `demoCoverage.ts`,
  `demoEf.ts`, `demoHttp.ts`…) for `npm run dev`, tests and screenshots; F1 help in three
  languages and a screenshot for each visible feature (CLAUDE.md).
- **Performance**: aggregation in Rust or in the host, off the UI thread and cancellable; the UI
  receives pages and summaries (flame trees cut at `MAX_CHILDREN`, as Loginu does), never a whole
  heap or trace.

### 3.4 Built-in features, not plugins

These areas need core services (processes with custom environments, the diagnostics host, the
editor gutter, debug sessions) and rich views. They are built-in like the test explorer, not
plugins of ADR 0010. A plugin may later contribute data (a coverage format, a profile importer)
through the existing API.

### 3.5 Specification changes

- §1 says "profilers … are out of scope" while §6c and §12 (v2) plan full profiling: **amend §1**
  ("JetBrains-class profilers are not cloned; Baku offers the dotnet/diagnostics-based tools").
- §12: move ".NET live counters" from v1.x into part 2; add coverage, OpenTelemetry, the EF
  manager and the endpoint tester to v2.
- §10: Kodama ("run `.http` / OpenAPI in place") and Datanuki ("open in Datanuki") integrations
  are refined by sections 4.6 and 4.7.

## 4. Areas

### 4.1 Profiling: CPU and .NET live counters

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **Profile** a .NET process: attach (the debugger's process picker) or launch a run configuration with "Profile"; sampling (EventPipe `Microsoft-DotNETCore-SampleProfiler`, about 1 ms per thread), live flame graph and call tree (top-down), hottest path, search; stop and save as `.nettrace` / speedscope; open speedscope, `.cpuprofile` and `.nettrace` files. Node and browser: CPU profile through js-debug (`startProfile` type `cpu`, `.cpuprofile`), same viewer |
| Next  | **Live counters** dashboard: CPU, GC (gen 0/1/2 counts, heap size, pause time, allocation rate), thread pool, exceptions, lock contention, ASP.NET Core requests, HttpClient, EF Core counters; pick a process or the running configuration; sparklines with a value table; record to a file                                                                                                                                                                                 |
| Full  | Profile from start (launch suspended, as `dotnet-trace collect -- <command>`), wait times (`--waits` of Loginu: request time rather than CPU), bottom-up and caller / callee ("butterfly") views, **compare two profiles** (differential flame graph), jump to source, profile a test from the Tests panel, CPU samples correlated with spans                                                                                                                                |

#### How to build it

1. **Kit first**: move Loginu's `flame.rs` into the kit (in `bestiaire-logparse` next to
   `cpu_profile.rs`, or a small `bestiaire-flame` crate) and `FlameGraph.tsx` + the layout of
   `lib/flame.ts` into `@bestiaire/log-render` (or `@bestiaire/flame`); Loginu switches to them.
   Move Loginu's .NET profiler library (section 3.2).
2. `Baku.DiagnosticsHost` (section 3.1): `processes/list` (.NET processes of the user, from the
   diagnostic ports), `profile/start { pid | launch }`, `profile/stop`, `counters/start`,
   `counters/stop`; samples aggregated per window by the shared `StackAggregator` and sent as
   notifications; the Rust core folds them with the kit's `from_samples` and keeps the tree.
3. "Profile" next to Run / Debug in the title bar (launch profiles of `dap/launch.rs`); the
   profiled run is a supervised process tree with an Output channel, like a task.
4. Node / browser: js-debug's custom DAP request `startProfile { type: "cpu", file }` /
   `stopProfile` (also `heap` and `memory`, see 4.3) on a running debug session; the file is read
   by the kit's `cpu_profile` reader.
5. Jump to source: frames carry module and method names; MVP resolves a method through Roslyn
   LS `workspace/symbol` (fully qualified name) and opens it; line-level attribution through
   portable PDBs (System.Reflection.Metadata) comes later.
6. Counters: EventPipe `System.Runtime` EventCounters (.NET Core 3.0+) and `System.Diagnostics.Metrics`
   meters (.NET 8+; the `System.Runtime` meter from .NET 9); payload parsing copied from
   dotnet-counters' MIT sources with a provenance header. Charts: own SVG sparklines (no
   dependency) or uPlot (MIT) if they are not enough; shared with OTLP metrics (4.2).

#### Third-party components

| Component                                                              | Version, date            | Licence    | Use                                                     | Status and notes                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | ------------------------ | ---------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft.Diagnostics.NETCore.Client                                   | 0.2.750501 (2026-10-07)  | MIT        | Diagnostic IPC: EventPipe sessions, process list, dumps | OK. `requireLicenseAcceptance` (Microsoft); already used by `loginu-dotnet`                                                                                                                                                                                                                                                                                                                                       |
| Microsoft.Diagnostics.Tracing.TraceEvent                               | 4.0.0 (2026-10-14)       | MIT        | EventPipe parsing, rundown, `TraceLog`                  | **Conditions**: the package carries Windows native binaries (`build/native/*/KernelTraceControl.dll`, `msdia140.dll`, the DIA SDK) that its props copy to the output of an AnyCPU build. They serve ETW and Windows PDBs, not EventPipe. Exclude them from the published host (`ExcludeAssets="build;buildTransitive"`, test that `TraceLog` still opens `.nettrace`), and check what Loginu's bundle ships today |
| dotnet-trace, dotnet-counters (dotnet/diagnostics)                     | 10.0.750501 (2026-10-07) | MIT        | Reference; sources copied with provenance               | OK. Not run as processes (option B of 3.1). `licenses.md` lists them as "downloaded on first use": move them to a "source reference" line                                                                                                                                                                                                                                                                         |
| speedscope                                                             | 1.25.0 (2025-12-03)      | MIT        | File format only (read by the kit)                      | OK. Not embedded: its WebGL UI ignores Baku's themes, keyboard model and translations                                                                                                                                                                                                                                                                                                                             |
| d3-flame-graph                                                         | 5.0.0                    | Apache-2.0 | Not needed                                              | Loginu's renderer is already themed and keyboard-friendly                                                                                                                                                                                                                                                                                                                                                         |
| uPlot (optional)                                                       | 1.6.32                   | MIT        | Counter charts                                          | Only if own SVG sparklines are not enough                                                                                                                                                                                                                                                                                                                                                                         |
| vscode-js-debug                                                        | 1.140.0 (pinned)         | MIT        | Node / browser CPU and heap profiles                    | OK, already pinned (#43)                                                                                                                                                                                                                                                                                                                                                                                          |
| JetBrains dotTrace, Visual Studio profiler, PerfView's ETW kernel mode | —                        | —          | —                                                       | **Excluded** (proprietary) for the first two; ETW kernel sessions need administrator rights (see platform limits)                                                                                                                                                                                                                                                                                                 |

#### Platform limits

- .NET Core 3.0 and later on Windows, Linux and macOS: EventPipe through the diagnostic port
  (named pipe on Windows, Unix socket in `$TMPDIR` elsewhere), same user, **no administrator
  rights**. A process in a container, or started with a different `TMPDIR`, is not visible; one
  started with `DOTNET_EnableDiagnostics=0` cannot be profiled (say so in the picker).
- **.NET Framework: no EventPipe.** Sampling needs ETW, which needs an elevated session (or the
  Performance Log Users group) and the native TraceEvent parts. Out of scope for the MVP; the
  picker lists .NET Framework processes as "not supported" with the reason. Counters: Windows
  performance counters (`.NET CLR Memory`…) only, later if asked.
- Node / Chrome / Edge: every OS (js-debug).
- Sampling overhead: a few percent, plus the rundown at every window (Loginu measured it).

#### Size and dependencies

**L** (kit moves M, diagnostics host M, UI and integration M). Prerequisite of 4.3 (same host),
feeds 4.2 (charts, spans flame graph). Independent of 4.5 and 4.6.

#### Open decisions

1. Diagnostics engine: own host on the libraries (**recommended**), the dotnet-* CLIs, or the
   workspace host (section 3.1).
2. .NET code in the kit (**recommended**), copy, or installed Loginu (section 3.2).
3. Flame graph: extract Loginu's into the kit (**recommended**), embed speedscope, or
   d3-flame-graph.
4. .NET Framework profiling: out of scope until asked (**recommended**), or ETW with elevation.

### 4.2 OpenTelemetry

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **"Run with telemetry"** on a run configuration: Baku turns its OTLP/HTTP receiver on (loopback) for the run and sets `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES` (apps that already use the OpenTelemetry SDK). **Traces** view: list of received traces (service, root operation, duration, status, start), filters (service, slow, errors), opens the existing Trace pane                  |
| Next  | **Zero-code instrumentation**: the OpenTelemetry .NET automatic instrumentation, downloaded on first use, injected into the run's environment (ASP.NET Core, HttpClient, SQL clients, EF Core without code). Node: `@opentelemetry/auto-instrumentations-node` through `NODE_OPTIONS=--require` when the package is in the project. **Endpoint statistics** (count, p50 / p95, errors, slowest traces) and the **spans flame graph** (Loginu's `from_spans`, through the kit) |
| Full  | **OTLP metrics** (`/v1/metrics`) in the counters dashboard of 4.1; **service map** (services and calls from parent / child spans, drawn with the #54 diagram view); span → code (`code.filepath`, `code.lineno`, `code.function` attributes, exception stack traces clickable); a request sent by the mini-Kodama shows its trace (4.6); EF Core spans linked to the EF manager (4.7)                                                                                         |

#### How to build it

- Reception, storage and the Trace pane exist (#60). New engine work is in the kit:
  `bestiaire-logingest` gains `/v1/metrics` (prost, already a dependency) and a trace index
  (root spans, durations) so the list does not scan every stream; Loginu benefits too.
- Run configurations (`dap/launch.rs`, tasks) get an "instrumentation" option: none, OTLP
  environment only, automatic instrumentation. Environment variables of several tools are
  merged: `DOTNET_STARTUP_HOOKS` (Loginu's SQL capture, the automatic instrumentation) joined
  with the path separator; `CORECLR_ENABLE_PROFILING` is a single slot, so automatic
  instrumentation cannot run together with another CLR profiler (Microsoft's dynamic coverage
  instrumentation on Windows): Baku refuses the combination with a message.
- Automatic instrumentation is downloaded like the language servers (ADR 0003): release zip per
  OS from `open-telemetry/opentelemetry-dotnet-instrumentation`, pinned with SHA-256.
- Endpoint statistics and spans flame graph come with the kit's flame module (4.1, step 1).

#### Third-party components

| Component                                                                                        | Version, date       | Licence    | Use                                      | Status and notes                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------- | ---------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenTelemetry .NET automatic instrumentation (`OpenTelemetry.AutoInstrumentation`, release zips) | 1.18.0 (2026-10-27) | Apache-2.0 | Zero-code traces, metrics, logs of a run | OK (Apache-2.0: keep its NOTICE). Downloaded on first use; contains a native CLR profiler per OS and architecture                                                 |
| OpenTelemetry .NET SDK, OTLP exporter                                                            | 1.20.1 (2026-10-20) | Apache-2.0 | The user's dependency                    | OK, never bundled                                                                                                                                                 |
| `@opentelemetry/auto-instrumentations-node`                                                      | 0.82.0              | Apache-2.0 | The user's dependency (Node)             | OK, used only when installed in the project                                                                                                                       |
| opentelemetry-proto (prost, already in the kit)                                                  | —                   | Apache-2.0 | Metrics messages                         | OK                                                                                                                                                                |
| tonic (OTLP over gRPC, optional)                                                                 | 0.14.9 (2026-10-29) | MIT        | Port 4317                                | Only if decision 2 below says so. Note: the .NET OTLP exporter defaults to gRPC; Baku's runs set `http/protobuf`, so gRPC matters only for apps started elsewhere |
| .NET Aspire dashboard                                                                            | —                   | MIT        | Not needed                               | Baku's own views keep themes, translations and the link to code                                                                                                   |

#### Platform limits

- Automatic instrumentation: .NET 8+ on Windows, Linux (glibc and musl) and macOS (the project
  tests macOS 14 ARM64); **.NET Framework 4.6.2+ on Windows only**, and its usual installation
  registers assemblies in the GAC (administrator). Baku offers the per-run environment only
  (no machine-wide install); for .NET Framework, it points to the NuGet-package deployment in
  the user's project.
- Loopback reception only by default (as #60): a container or another machine needs "accept other
  machines".

#### Size and dependencies

**M**. Depends on 4.1 for the shared charts and the kit's flame module (spans mode); feeds 4.6 and
4.7.

#### Open decisions

1. Instrumentation of runs: OTLP environment first, automatic instrumentation downloaded on first
   use next (**recommended**), or only document how to add the SDK.
2. OTLP over gRPC (port 4317): not until asked (**recommended**: Baku's runs use HTTP), or add
   tonic now for apps started outside Baku.

### 4.3 Memory analysis and snapshots

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **GC heap snapshot** of a live .NET process (the `dotnet-gcdump` technique: an induced gen 2 GC and the heap graph through EventPipe); view: types by count, size and retained size, instances of a type, paths to a GC root; **compare two snapshots** (new types, count and size deltas, "grown since"); snapshots taken from the Diagnostics panel or the debug toolbar |
| Next  | Node and browser: heap snapshots (`.heapsnapshot`, js-debug `startProfile` type `memory`) and sampling heap profiles (`.heapprofile`, type `heap`), summary by constructor, compare two                                                                                                                                                                                    |
| Full  | **Full dumps** (`DiagnosticsClient.WriteDump`, the runtime's createdump) analysed with ClrMD in a host plugin: heap by type, retention paths, duplicate strings, large object heap and fragmentation, finalizer queue, threads with managed stacks (hang analysis), exceptions on the heap; open a dump file; .NET Framework dumps on Windows                              |

#### How to build it

- Same `Baku.DiagnosticsHost` (4.1). The gcdump reader is not a NuGet library: `dotnet-gcdump`
  carries PerfView's `GCHeapDump` / `MemoryGraph` code (MIT) in its sources. Copy it into the
  kit's `Bestiaire.Diagnostics` with a provenance header (Loginu does not have it: new shared
  code, a second consumer is Loginu's own memory view if wanted).
- Retained sizes: dominator tree computed in the host (PerfView's spanning-tree approach), the
  UI receives pages of types and paths.
- ClrMD in a plugin `AssemblyLoadContext` (like NuGet, #35), loaded on the first dump only. The
  DAC comes from the local runtime of the dump's version; downloading it from Microsoft's symbol
  server is a network feature, **off by default** (setting, as the other network features).
- Node heap snapshots: parsed in Rust (streaming JSON: snapshots of hundreds of MB), summary and
  comparison like the .NET view.

#### Third-party components

| Component                                       | Version, date            | Licence | Use                               | Status and notes                                                                                                                                                                                                 |
| ----------------------------------------------- | ------------------------ | ------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| dotnet-gcdump sources (dotnet/diagnostics)      | 10.0.750501 (2026-10-07) | MIT     | Heap graph reader (copied source) | OK with a provenance header                                                                                                                                                                                      |
| Microsoft.Diagnostics.Runtime (ClrMD)           | 4.2.751201 (2026-10-12)  | MIT     | Dump analysis                     | OK. **Pulls Azure.Identity 1.21.0 (MIT, with MSAL) and Microsoft.Security.AntiSSRF 1.0.0 (MIT)** for authenticated symbol servers: size and surface to accept, or pin 3.1.512801 (2024-02-29, MIT, without them) |
| dotnet-dump sources                             | 10.0.750501              | MIT     | Reference                         | OK                                                                                                                                                                                                               |
| Microsoft.Diagnostics.DbgShim                   | 10.0.750501              | MIT     | Not needed                        | netcoredbg already ships dbgshim                                                                                                                                                                                 |
| JetBrains dotMemory, Visual Studio memory tools | —                        | —       | —                                 | **Excluded** (proprietary)                                                                                                                                                                                       |

#### Platform limits

- gcdump: .NET Core 3.1+ on every OS, same user. **It pauses the target** for a full blocking GC
  (seconds on a heap of several GB): the UI warns before taking it.
- Dumps: Windows (any .NET), Linux (.NET Core 3.0+), macOS (**.NET 5+** only). Analysis with
  ClrMD / `dotnet-dump analyze` works for dumps written by `dotnet-dump collect` on Windows,
  Linux and macOS; native system dumps of Linux and macOS (`core` files) are not supported
  (dotnet/diagnostics' own matrix). Analyse on the OS that wrote the dump; cross-OS analysis is a
  spike, not a promise. Dumps are as large as the process.
- Linux: same `TMPDIR` as the target; `ptrace_scope` is not an issue because the target's runtime
  spawns createdump itself.
- **.NET Framework**: no gcdump (no EventPipe); dumps through the Windows `MiniDumpWriteDump` API
  and ClrMD with `mscordacwks` from the Framework folder, Windows only.

#### Size and dependencies

**L** for gcdump + compare + Node; **XL** with full dumps. Depends on 4.1 (host, kit library).

#### Open decisions

1. ClrMD 4.x with its Azure.Identity dependency (**recommended**, symbol server off by default)
   or 3.1 without it.
2. Captures stored in app data per workspace (**recommended**) or in the workspace (`.baku/`).
3. Full dumps in part 2 (**recommended: after gcdump, in P2-M5**) or deferred.

### 4.4 Decompilation

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **Go to definition into NuGet and framework assemblies** shows decompiled C# (read-only tab, banner "Decompiled from `X.dll` x.y.z"), with find usages and navigation inside it as Roslyn allows; embedded sources shown when the PDB carries them                |
| Next  | SourceLink: fetch the original source from the repository named by the PDB (a network feature, opt-in); decompiled code for debugger frames without source (call stack → decompiled method, read-only)                                                            |
| Full  | **Assembly explorer**: open any `.dll`, `.exe` or `.nupkg`, tree of namespaces / types / members, C# (language version selectable), IL and metadata views, search, "used by" / "uses", save as a project; breakpoints in decompiled code (generated portable PDB) |

#### How to build it

- MVP: Roslyn LS already decompiles (metadata-as-source with ICSharpCode.Decompiler). Baku answers
  `false` to `navigation.dotnet_navigate_to_decompiled_sources` today
  (`crates/baku-core/src/lsp/roslyn.rs`). Turn it on behind a setting, and open the returned
  location (a file in Roslyn's temporary `MetadataAsSource` folder) as a read-only document
  outside the workspace. Check that the pinned server package contains `ICSharpCode.Decompiler.dll`
  and add it to `licenses.md` as part of Roslyn LS. **Size S.**
- `navigation.dotnet_navigate_to_source_link_and_embedded_sources`: embedded sources are local;
  SourceLink downloads from GitHub and others, so it stays off until the user turns it on.
- Debugger frames: netcoredbg reports frames without a source path; Baku asks the decompiler
  (host plugin, below) for the method and shows it read-only. No breakpoints there in "Next".
- Assembly explorer: a decompiler plugin of the workspace host (own `AssemblyLoadContext`) on
  ICSharpCode.Decompiler: `decompile/type`, `decompile/member`, `decompile/il`, `assembly/tree`,
  `assembly/search`, `project/save` (`WholeProjectDecompiler`). Reference resolution reuses the
  .NET Framework reference assemblies Baku already downloads (#37).
- Breakpoints in decompiled code need a portable PDB generated for the decompiled text
  (`PortablePdbWriter` of the decompiler) **and** netcoredbg loading a PDB from a path Baku
  chooses: unverified, a spike before any promise.
- Legal: the licence of a third-party assembly may forbid decompilation. One notice on first use
  ("you are responsible for the right to decompile"), then a setting.

#### Third-party components

| Component                       | Version, date             | Licence | Use                                | Status and notes                                                                                                     |
| ------------------------------- | ------------------------- | ------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Roslyn Language Server (pinned) | 5.13.0-1.26514.10         | MIT     | MVP (built-in decompiler)          | OK; verify and list its bundled ICSharpCode.Decompiler                                                               |
| ICSharpCode.Decompiler (ILSpy)  | 11.2.0.10050 (2026-10-27) | MIT     | Assembly explorer, debugger frames | OK. netstandard2.0; depends on System.Reflection.Metadata and System.Collections.Immutable 9.0.0 (MIT); nupkg 1.8 MB |
| ilspycmd                        | 11.2.0.10050              | MIT     | Alternative CLI                    | Not recommended (a process per request, no tree)                                                                     |
| dnSpy                           | —                         | GPL-3.0 | —                                  | **Excluded** (copyleft)                                                                                              |
| JetBrains dotPeek               | —                         | —       | —                                  | **Excluded** (proprietary)                                                                                           |

#### Platform limits

None specific: the decompiler is managed and decompiles .NET Framework assemblies on any OS.
The MVP needs Roslyn LS, so a .NET 10 runtime (as today).

#### Size and dependencies

MVP **S**; Next **M**; Full **L** (+ a spike for breakpoints). Independent; the debugger part
uses #42.

#### Open decisions

1. MVP through Roslyn LS (**recommended**) or straight to ICSharpCode.Decompiler.
2. SourceLink downloads: opt-in setting (**recommended**) or never.
3. Breakpoints in decompiled code: spike first (**recommended**) or drop.

### 4.5 Test coverage

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **"Run with coverage"** for a test, a class, a project or all tests in the Tests panel (and its lenses); .NET (VSTest and Microsoft.Testing.Platform) and Vitest / Jest; **gutter** in the editor (covered, not covered, partly covered branches); **Coverage panel**: solution → project → namespace → class → method with line and branch percentages, virtualised, sorted, filtered; explorer badges; clear coverage |
| Next  | **Diff coverage**: lines changed on the branch (against its base) that no test covers, a status-bar summary; coverage of a run configuration (instrumented app used by hand or by e2e tests); open an existing report (`coverage.cobertura.xml`, `lcov.info`, `coverage-final.json`)                                                                                                                                    |
| Full  | History of runs per branch (trend), thresholds that warn, HTML export; per-test coverage ("tests that cover this line") where the collector gives it; Karma (`ng test --code-coverage`), Playwright (V8 coverage of the page)                                                                                                                                                                                           |

#### How to build it

- **Collector**: use what the project already has, which is the common case:
  - VSTest: `coverlet.collector` (in the `dotnet new` xUnit and NUnit templates; MSTest.Sdk projects use Microsoft's extension instead) →
    `--collect "XPlat Code Coverage"` (Cobertura by default) into Baku's report folder; else
    Microsoft.CodeCoverage (pulled by Microsoft.NET.Test.Sdk) →
    `--collect "Code Coverage;Format=cobertura"`;
  - Microsoft.Testing.Platform: `coverlet.MTP` or `Microsoft.Testing.Extensions.CodeCoverage`
    (MSTest.Sdk's default) → their `--coverlet…` / `--coverage --coverage-output-format cobertura`
    options (check the pinned versions' help);
  - none of them: **coverlet.console** downloaded on first use (ADR 0003) wraps the run:
    `coverlet <test dll> --target dotnet --targetargs "test <project> --no-build …" -f cobertura`.
    Baku never adds a package to the user's project by itself (it may offer it, through the NuGet
    manager);
  - Vitest: `--coverage.enabled --coverage.reporter=json --coverage.reportsDirectory=<dir>` when
    `@vitest/coverage-v8` or `-istanbul` is installed (else say what to install); Jest:
    `--coverage --coverageReporters=json --coverageDirectory=<dir>`.
- `testing/command.rs` builds these command lines (as for TRX today); `tests_results` reads the
  coverage reports of the same folder. The detection (`detect.rs`) already knows the packages the
  host evaluated.
- **Parsers in the kit**: a new crate `bestiaire-coverage` (Cobertura with quick-xml streaming,
  Istanbul `coverage-final.json`, LCOV; one model: files → lines → hits, branches; merge of
  several reports; paths mapped to the workspace) and `@bestiaire/coverage` (types). Makeneko is a
  credible second consumer (coverage of its .NET test actions, a threshold, a macro); SonarQube
  already reads the same files.
- UI: `store/coverage.ts` per main tab; Monaco `linesDecorationsClassName` bands (the glyph
  margin stays for breakpoints), hover with hit counts; Coverage panel (lazy); badges in the
  explorer; diff coverage from git (Gitsune's diff where it lives, or `git diff` of the core).
- Debugging and coverage are exclusive (instrumentation and `VSTEST_HOST_DEBUG`).

#### Third-party components

| Component                                                                                                 | Version, date        | Licence                                                                                | Use                                                                               | Status and notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| coverlet.collector, coverlet.msbuild, coverlet.MTP                                                        | 10.1.0 (2026-09-27)  | MIT                                                                                    | The user's dependency                                                             | OK (used if installed)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| coverlet.console                                                                                          | 10.1.0 (2026-09-27)  | MIT                                                                                    | Fallback, downloaded on first use                                                 | OK. nupkg 4.4 MB; pin with SHA-256 in `tools.json`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Microsoft.CodeCoverage                                                                                    | 18.11.0 (2026-10-13) | MIT (nuspec expression; repository microsoft/vstest)                                   | The user's dependency (through Microsoft.NET.Test.Sdk)                            | **Conditions**: driven, never redistributed. The package carries native Microsoft binaries (covrun, `msdia140.dll`, the Instrumentation Engine); re-check the licence of each version, because the same code base ships elsewhere under a proprietary licence (next line)                                                                                                                                                                                                          |
| **Microsoft.Testing.Extensions.CodeCoverage**                                                             | 18.12.0 (2026-10-06) | **"Microsoft .NET Library" licence terms** (`License.txt`, not an open-source licence) | The user's dependency (MSTest.Sdk's default profile)                              | **Conditions, never bundled nor downloaded by Baku.** The terms allow installing and using it "to design, develop and test your applications" (not restricted to Microsoft products, so compatible with spec §9 as "used if installed"), distribution only inside the user's own programs and "not as a standalone distribution", no reverse engineering, and **data collection by Microsoft** with partial opt-out. Baku only passes `--coverage` to a project that references it |
| dotnet-coverage                                                                                           | 18.12.0 (2026-10-06) | Same Microsoft .NET Library terms                                                      | —                                                                                 | **Not used** (Baku would have to download and accept it for the user; coverlet.console covers the fallback)                                                                                                                                                                                                                                                                                                                                                                        |
| ReportGenerator                                                                                           | 5.5.12 (2026-10-27)  | Apache-2.0, with paid "PRO" features                                                   | Not needed                                                                        | Some report types and inputs are reserved to its PRO licence; Baku parses and renders reports itself                                                                                                                                                                                                                                                                                                                                                                               |
| quick-xml (Rust)                                                                                          | 0.42.0 (2026-08-22)  | MIT                                                                                    | Streaming Cobertura reader in the kit                                             | OK                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| @vitest/coverage-v8, -istanbul                                                                            | 5.1.0                | MIT                                                                                    | The user's dependency                                                             | OK (used if installed)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| istanbul-lib-coverage 3.2.2 (BSD-3-Clause), v8-to-istanbul 9.3.0 (ISC), c8 12.0.0 (ISC), nyc 18.0.0 (ISC) | —                    | BSD-3-Clause, ISC                                                                      | Formats; v8-to-istanbul only if raw V8 coverage (Playwright) is converted by Baku | OK; nothing bundled for the MVP                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| JetBrains dotCover, Visual Studio Enterprise coverage UI                                                  | —                    | —                                                                                      | —                                                                                 | **Excluded** (proprietary)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

#### Platform limits

- coverlet: .NET Core / .NET 5+ on every OS; .NET Framework test projects on Windows (the tests
  cannot run elsewhere anyway; #37 only compiles them).
- Microsoft.CodeCoverage: static instrumentation on every OS, dynamic (CLR profiler) on Windows;
  the latter conflicts with another CLR profiler (OpenTelemetry automatic instrumentation).
- JavaScript: V8 coverage everywhere; Karma's coverage depends on its configuration.

#### Size and dependencies

MVP **M**, full **L**. Depends only on the test explorer (#45, #47). Diff coverage uses git.

#### Open decisions

1. Collector policy: the project's own, coverlet.console as fallback (**recommended**), always
   coverlet.console, or add a package to the project.
2. Microsoft.Testing.Extensions.CodeCoverage: drive it when the project references it, with a
   note on its data collection (**recommended**), or never touch it.
3. Parsers in the kit from the start (**recommended**, Makeneko as second consumer) or in
   `baku-core` first.

### 4.6 Endpoint tester: a "mini-Kodama"

#### What it is

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP   | **`.http` / `.rest` files** (the format of Visual Studio, Rider and VS Code REST Client, generated by `dotnet new webapi` as `<Project>.http`): "Send" above each request, variables (`@name = value`, `{{name}}`, `http-client.env.json`), response viewer (status, headers, timeline, virtualised JSON with JSONPath filter, HTML and image previews), history of the session. **Kodama collections** in the workspace (`kodama.yml`): tree, send a request, environments, assertions results |
| Next  | **Endpoints explorer**: endpoints of the ASP.NET Core projects (OpenAPI document of the running app, `/openapi/v1.json` or Swashbuckle's, else a light scan of `[Http*]` attributes and `Map*` calls like the tests' `scan.rs`), "Send request" lenses above actions, base address from the launch profile, secrets of Baku's keychain; code snippets (cURL, C#, TypeScript…)                                                                                                                   |
| Full  | Requests with assertions listed as **tests** in the Tests panel (run, results, Output, JUnit); `traceparent` sent with each request and a "Trace" link when the app reports to Baku's OTLP receiver (4.2); a breakpoint hit while debugging highlights the pending request; import an OpenAPI document into a Kodama collection; "Open in Kodama" for Trails, campaigns, imports and documentation                                                                                              |

#### How to build it: reuse Kodama, through the kit

ADR 0004's rule is "reuse, don't rewrite", with a prior migration into the kit. Kodama's engine
has no Tauri and is already shared by an app and a CLI, so it fits the kit:

1. **In Kodama** (prerequisites, one issue each): merge the branch to `main`; consume the kit
   (`bestiaire-ai` instead of its Loginu copy, `bestiaire-secrets`); move the CLI texts and the
   report wording out of `kodama-core` (the kit carries codes, never translated text: `i18n.rs`
   and the report texts stay in Kodama or become parameters); align rustls' provider with the
   kit (ring vs aws-lc-rs: one of them for the whole suite).
2. **Into the kit**: `bestiaire-http` (from `kodama-core`: model, format, variables, HTTP client
   with timeline and streamed bodies, cookies, proxy and certificates, OAuth2, assertions,
   extractions, runner, body pages and JSONPath filter) and `@bestiaire/http` (types, snippets,
   JSON line paths, run comparison: the pure TS of Kodama). `kodama-convert`'s OpenAPI and cURL
   readers move too; Postman, Insomnia, Bruno, HAR and the documentation generator stay in
   Kodama. **New**: a `.http` reader / writer in `bestiaire-http` (Baku needs it; Kodama gains an
   import). Trails and campaigns can stay in Kodama until a second consumer needs them.
   `bestiaire-http` keeps its own client: `bestiaire-net`'s SSRF guard is right for connectors and
   wrong for an API tester, whose main target is `localhost`.
3. **In Baku**: a core service on `bestiaire-http` (requests run in the core, events batched every
   50 ms as Kodama does), Monaco lenses for `.http` files and endpoints, a lazy Response view (Baku's
   UI kit; Kodama's components are tied to Kodama's stores, so they are not taken as is; the
   virtualised JSON viewer is a candidate for `@bestiaire/http` once two apps share its split).
   History in memory per main tab (no SQLite in Baku for this).
4. **Split with Kodama** (like ADR 0005 with Gitsune): Baku runs and edits single requests and
   `.http` files, shows collections and their assertions; Kodama keeps Trails, campaigns,
   imports / exports, documentation and history, reached by "Open in Kodama".

#### Third-party components

All already in Kodama, MIT or Apache-2.0: reqwest 0.13, rustls 0.23, serde_yaml_ng,
serde_json_path 0.7 (JSONPath), jsonschema 0.60, cookie_store 0.22, cookie 0.18, p12-keystore 0.4,
url, sha2, pulldown-cmark (documentation, stays in Kodama). Each one is re-checked and listed in
`licenses.md` when the kit crate enters Baku. No new third-party component for `.http` (hand-written
parser, the TextMate grammar is already bundled).

#### Platform limits

None specific (pure Rust). Client certificates: PEM and PKCS#12 on every OS (Kodama converts
PKCS#12 to PEM for rustls). Windows authentication (NTLM / Negotiate) is not in Kodama: say so.

#### Size and dependencies

**L**, of which the kit migration is half. **Blocked by Kodama's merge.** Uses 4.2 for the trace
link and the test explorer for assertions.

#### Open decisions

1. Kodama's engine into the kit, Baku built-in feature (**recommended**); Baku driving the `kodama`
   CLI as a plugin; or "Open in Kodama" only.
2. `.http` support in the kit's engine (**recommended**) or a Baku-only parser.
3. Split of features between Baku and Kodama as above (**recommended**), recorded in an ADR.
4. TLS provider for the suite: aws-lc-rs (the kit's, **recommended**) or ring (Kodama's, smaller
   build).

### 4.7 Entity Framework manager

#### What it is

| Phase                 | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MVP (read)            | **EF explorer**: the projects that reference EF Core or EF6 (from the MSBuild evaluations), their `DbContext` classes, `.edmx` files and migrations. **Model view**: entities, properties (types, keys, nullability, max length), relationships, inheritance, owned types, table mappings. **ER diagram** of a context or an EDMX (Datanuki's notation: tables with columns, crow's-foot links), positions saved, SVG / PNG / Mermaid export. **Migrations panel** (EF Core): list with applied state, add, remove, script (idempotent), update the database with a confirmation that names the target, `has-pending-model-changes` |
| Next                  | SQL captured for an entity (Loginu's SQL capture, already started from Baku), its EF Core spans (4.2); EF6 migrations (`ef6.exe`); compare the model with a database (Datanuki's comparison, or "Open in Datanuki"); scaffold a context from a database (`dotnet ef dbcontext scaffold` with a named connection string, so the secret stays in the user's configuration)                                                                                                                                                                                                                                                            |
| Full (model creation) | **Create and edit the model visually**: add an entity, a property, a relationship, an index; rename (through Roslyn LS rename, so every usage follows); the change is written as C# (entity classes, `DbSet`, Fluent API or data annotations following the project's style) shown in Monaco's diff editor before it is applied, then "Add migration" is offered. **EF6 EDMX**: edit the conceptual model (Datanuki's `refactor.ts`), update from the database (Datanuki's `updateEdmx`, renames kept), keep Visual Studio's designer diagrams, and regenerate the entity classes                                                    |

#### How to build it

1. **Kit first** (prior migration from Datanuki, same author, MIT):
   - `@bestiaire/ef`: Datanuki's `lib/edmx/` (model, reader, writer, update, refactor, T4
     templates) and `lib/efcore/` (scaffold, C# identifiers, CLR types), on a neutral schema model
     of the kit (`DbTable`, `DbColumn`, `DbRelation`, `DbRoutine`, provider ids) instead of
     Datanuki's `ColumnInfo` / `Relation` / `Provider`; `@xmldom/xmldom` moves with it. Datanuki's
     tests and `tools/edmx-check`, `tools/efcore-check` move too (they validate with EF itself).
   - `@bestiaire/diagram`: Datanuki's pure diagram code (`layout.ts`, `align.ts`, `svg.ts`,
     `validation.ts`, `edmxSync.ts`, the undo stack of `diagramHistory.ts`) and a store-free
     **ER canvas** split out of Datanuki's `DiagramView.tsx` (table nodes, column rows, crow's-foot
     edges, selection, marquee, drag, relation drawing as callbacks), themed by CSS variables. Baku's
     view infrastructure (pan / zoom, drawing only what is in view, keyboard between nodes, the
     accessible list view, dagre in a worker) joins it, so that #54 and Datanuki share one view.
   - Prerequisites in Datanuki: decouple the libraries from its types and stores; then consume the
     packages. Datanuki gains Baku's keyboard navigation and list view.
2. **Model source of truth: a runtime probe.** The model of an EF Core context is the result of
   conventions, attributes and Fluent API: only EF can compute it. Baku builds the startup project,
   then runs a small probe the way `dotnet ef` runs `ef.dll`:
   `dotnet exec --depsfile <app>.deps.json --runtimeconfig <app>.runtimeconfig.json Baku.EfProbe.dll …`,
   which creates the context with the design-time factory (`DbContextActivator`,
   `IDesignTimeDbContextFactory`) and serialises `IModel` (through the public metadata
   interfaces, by reflection, so one probe serves EF Core 6 to 10) as JSON. EF6: the probe calls
   `EdmxWriter.WriteEdmx` on the context (code first) and the result goes through the same EDMX
   reader as an `.edmx` file. EF Core Power Tools (MIT) does the same kind of work; its code can be
   reused with provenance headers, not as a dependency (its CLI bundles DacFx, under Microsoft's
   licence). The probe executes the user's code (context constructors), like a build or a test run.
   Without a build, the class diagram of #54 is the fallback.
3. **Migrations**: drive `dotnet ef` (the user's tool, local manifest or global; Baku offers
   `dotnet tool install dotnet-ef` with the project's EF version) with `--json` where available;
   output in an Output channel; `database update` asks for confirmation and shows the connection's
   server and database names (never the password). EF6: `ef6.exe` / `ef6.dll` from the
   EntityFramework package's `tools/` folder.
4. **Diagram files**: EDMX designer diagrams stay in the EDMX or `.edmx.diagram` (Visual Studio
   compatibility, as Datanuki). EF Core has no designer file: positions go to
   `.baku/ef/<Context>.diagram.json` in the workspace (shareable through git, like
   `.baku/tasks.json`).
5. **Model creation**: a pure generator in `@bestiaire/ef` turns model operations into text edits
   (new class files, properties, `DbSet`, `OnModelCreating` or `IEntityTypeConfiguration`
   entries), renames go through `textDocument/rename`, everything previewed in the diff editor and
   applied as one undoable change. EDMX: conceptual model edits by `refactor.ts`; the entity
   classes of the "EF 6.x DbContext Generator" T4 template are produced by a generator of the kit
   that reproduces the template's output (validated like `efcore-check`), because the official
   `.tt` files expect Visual Studio's text-templating host (verify whether `dotnet-t4` can run
   them before writing the generator).
6. UI: an **EF** dock panel (explorer, migrations), the model / diagram as a document in the
   editor area, commands in the explorer menus (project, `.edmx`, context class) and the palette.

#### Third-party components

| Component                                                                        | Version, date                    | Licence               | Use                                             | Status and notes                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------- | -------------------------------- | --------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft.EntityFrameworkCore.Design, dotnet-ef                                  | 10.0.14 (2026-10-25); 11.0 in RC | MIT                   | The user's dependency and tool                  | OK (used if installed). The probe loads the project's own Design package                                                                                                                                                                                               |
| EntityFramework (EF6, with `ef6.exe`)                                            | 6.5.2 (2026-04-28)               | MIT                   | The user's dependency                           | OK (used if installed)                                                                                                                                                                                                                                                 |
| EF6 tools (dotnet/ef6tools: designer, T4 templates)                              | —                                | MIT                   | T4 templates written next to an EDMX (Datanuki) | OK                                                                                                                                                                                                                                                                     |
| EF Core Power Tools (ErikEJ/EFCorePowerTools, CLI `ErikEJ.EFCorePowerTools.Cli`) | 10.1.1616 (2026-11-01)           | MIT                   | Source of ideas and code (provenance)           | **Conditions**: not bundled nor downloaded: the CLI embeds Microsoft.SqlServer.DacFx (170.5.96, Microsoft licence terms: distributable only inside an application adding significant functionality, no reverse engineering). Its Visual Studio extension is irrelevant |
| @xmldom/xmldom                                                                   | 0.9.12                           | MIT                   | EDMX reading (moves to the kit)                 | OK                                                                                                                                                                                                                                                                     |
| @dagrejs/dagre                                                                   | 3.1.1 (bundled), 3.1.3 latest    | MIT                   | Layout                                          | OK, already listed                                                                                                                                                                                                                                                     |
| dotnet-t4 / Mono.TextTemplating                                                  | 3.0.0 (2024-09-03)               | MIT                   | Option to run the EF6 T4 templates              | Verify first (VS host services)                                                                                                                                                                                                                                        |
| Entity Framework designer of Visual Studio                                       | —                                | Visual Studio licence | —                                               | Not used                                                                                                                                                                                                                                                               |

#### Platform limits

- EF Core: the probe runs the user's built assembly, so the startup project must run on this OS
  (a `net8.0-windows` WinForms app cannot be probed on macOS; Baku says why and offers the class
  diagram). EF Core 6+ (older versions differ in the metadata API).
- **EF6 on .NET Framework: the probe and `ef6.exe` run on Windows only.** On macOS and Linux the
  EDMX files are read, edited and drawn (pure TypeScript), and #37 compiles them, but code-first
  EF6 models on .NET Framework and EF6 migrations are not available there. EF6 on .NET 6+ runs
  everywhere.
- Database access is the user's: Baku passes named connection strings (`Name=ConnectionStrings:…`)
  to `dotnet ef`, so secrets stay in `appsettings` / user secrets.

#### Size and dependencies

**XL**: kit extraction **L** (Datanuki refactor included), read + migrations **L**, model
creation **L to XL**. Uses #54 (view), the workspace host's evaluations (discovery), Roslyn LS
(rename), Loginu's SQL capture and 4.2 (queries and spans per entity).

#### Open decisions

1. Model source: runtime probe (**recommended**) or static analysis of the C# (no build, but
   misses conventions and Fluent API).
2. Diagrams and EF libraries: extracted from Datanuki into the kit (**recommended**) or copied
   with provenance headers.
3. Database-first: drive `dotnet ef dbcontext scaffold` (**recommended**), use the kit's TS
   scaffolder with Datanuki's schema reader, or hand off to Datanuki.
4. EF6 class generation from an EDMX: a kit generator reproducing the T4 output (**recommended**),
   `dotnet-t4` if the spike shows it works, or leave it to Visual Studio.
5. Supported versions: EF Core 6+ and EF6 6.4+ (**recommended**), or EF Core 8+ only.
6. EF Core diagram positions in `.baku/ef/` in the workspace (**recommended**) or in app data.

## 5. Third-party components (consolidated)

Statuses use the vocabulary of [licenses.md](licenses.md): **OK** (allowed), **Conditions**,
**Excluded**, **Verify**. "Mode" says how Baku would get it: bundled in the installer, downloaded on
first use (ADR 0003), used if installed (the user's), or source copied with provenance.

| Component                                                                                                        | Version                    | Licence                                            | Mode                                        | Status                                         |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| Microsoft.Diagnostics.NETCore.Client                                                                             | 0.2.750501                 | MIT                                                | Bundled (diagnostics host)                  | OK                                             |
| Microsoft.Diagnostics.Tracing.TraceEvent                                                                         | 4.0.0                      | MIT; native DIA / ETW binaries inside              | Bundled, native files excluded              | Conditions                                     |
| dotnet-trace / -counters / -gcdump / -dump sources                                                               | 10.0.750501                | MIT                                                | Source copied                               | OK                                             |
| Microsoft.Diagnostics.Runtime (ClrMD)                                                                            | 4.2.751201 (or 3.1.512801) | MIT (+ Azure.Identity 1.21.0, AntiSSRF 1.0.0: MIT) | Bundled, plugin context                     | OK                                             |
| ICSharpCode.Decompiler                                                                                           | 11.2.0.10050               | MIT                                                | Bundled, plugin context                     | OK                                             |
| dnSpy                                                                                                            | —                          | GPL-3.0                                            | —                                           | Excluded                                       |
| coverlet.console                                                                                                 | 10.1.0                     | MIT                                                | Downloaded on first use                     | OK                                             |
| coverlet.collector / .msbuild / .MTP                                                                             | 10.1.0                     | MIT                                                | Used if installed                           | OK                                             |
| Microsoft.CodeCoverage                                                                                           | 18.11.0                    | MIT (nuspec), native Microsoft binaries            | Used if installed                           | Conditions                                     |
| Microsoft.Testing.Extensions.CodeCoverage                                                                        | 18.12.0                    | Microsoft .NET Library terms                       | Used if installed only                      | Conditions                                     |
| dotnet-coverage                                                                                                  | 18.12.0                    | Microsoft .NET Library terms                       | Not used                                    | Excluded (by choice)                           |
| ReportGenerator                                                                                                  | 5.5.12                     | Apache-2.0 + paid PRO features                     | Not used                                    | —                                              |
| quick-xml                                                                                                        | 0.42.0                     | MIT                                                | Bundled (kit)                               | OK                                             |
| Istanbul / V8 tooling (istanbul-lib-_, v8-to-istanbul, c8, nyc, @vitest/coverage-_)                              | see 4.5                    | BSD-3-Clause, ISC, MIT                             | Used if installed                           | OK                                             |
| OpenTelemetry .NET automatic instrumentation                                                                     | 1.18.0                     | Apache-2.0                                         | Downloaded on first use                     | OK                                             |
| OpenTelemetry SDKs (.NET 1.20.1, Node auto-instrumentations 0.82.0)                                              | —                          | Apache-2.0                                         | Used if installed                           | OK                                             |
| tonic                                                                                                            | 0.14.9                     | MIT                                                | Bundled, only if gRPC                       | OK                                             |
| speedscope                                                                                                       | 1.25.0                     | MIT                                                | Format only                                 | OK                                             |
| uPlot                                                                                                            | 1.6.32                     | MIT                                                | Bundled, only if needed                     | OK                                             |
| EF Core Design / dotnet-ef                                                                                       | 10.0.14                    | MIT                                                | Used if installed                           | OK                                             |
| EntityFramework 6 (`ef6.exe`)                                                                                    | 6.5.2                      | MIT                                                | Used if installed                           | OK                                             |
| EF Core Power Tools                                                                                              | 10.1.1616                  | MIT (CLI embeds DacFx: Microsoft terms)            | Source copied only                          | Conditions                                     |
| Microsoft.SqlServer.DacFx                                                                                        | 170.5.96                   | Microsoft licence terms                            | Not used                                    | Excluded (by choice)                           |
| dotnet-t4 / Mono.TextTemplating                                                                                  | 3.0.0                      | MIT                                                | Downloaded on first use, if the spike works | Verify                                         |
| Kodama's dependencies (reqwest, rustls, serde_yaml_ng, serde_json_path, jsonschema, cookie_store, p12-keystore…) | Kodama's lock file         | MIT / Apache-2.0                                   | Bundled (kit)                               | Verify each version when the crate enters Baku |
| JetBrains dotTrace, dotMemory, dotCover, dotPeek; Visual Studio profiler and coverage UI; vsdbg                  | —                          | Proprietary                                        | —                                           | Excluded                                       |

## 6. Platform matrix

| Feature                                 | Windows | Linux                          | macOS (Apple Silicon)          | .NET Framework                                    |
| --------------------------------------- | ------- | ------------------------------ | ------------------------------ | ------------------------------------------------- |
| CPU sampling, counters (.NET)           | Yes     | Yes (same `TMPDIR`)            | Yes                            | No (ETW needs elevation: out of scope)            |
| Node / browser CPU and heap profiles    | Yes     | Yes                            | Yes                            | —                                                 |
| gcdump snapshots                        | Yes     | Yes                            | Yes                            | No                                                |
| Full dumps + ClrMD                      | Yes     | Yes                            | .NET 5+                        | Windows only (`MiniDumpWriteDump`, `mscordacwks`) |
| OTLP reception, traces, metrics         | Yes     | Yes                            | Yes                            | Yes (if the app exports)                          |
| OpenTelemetry automatic instrumentation | Yes     | Yes (glibc, musl)              | Yes                            | Windows, per run (no GAC install by Baku)         |
| Decompilation                           | Yes     | Yes                            | Yes                            | Yes (decompiles Framework assemblies anywhere)    |
| Coverage (.NET)                         | Yes     | Yes                            | Yes                            | Windows (tests run only there)                    |
| Coverage (JavaScript)                   | Yes     | Yes                            | Yes                            | —                                                 |
| Endpoint tester                         | Yes     | Yes                            | Yes                            | — (any server)                                    |
| EF Core model probe, `dotnet ef`        | Yes     | Yes (if the app runs on Linux) | Yes (if the app runs on macOS) | —                                                 |
| EF6: EDMX read / edit / diagram         | Yes     | Yes                            | Yes                            | Yes                                               |
| EF6: code-first probe, `ef6.exe`        | Yes     | EF6 on .NET 6+ only            | EF6 on .NET 6+ only            | Windows only                                      |

## 7. Dependencies and milestones

```mermaid
flowchart LR
  kitFlame[Kit: flame graph from Loginu]
  kitDotnet[Kit: .NET diagnostics library and companions from Loginu]
  kitCov[Kit: bestiaire-coverage]
  kitDiag[Kit: @bestiaire/diagram and @bestiaire/ef from Datanuki]
  kodamaMerge[Kodama merged to main, on the kit]
  kitHttp[Kit: bestiaire-http from Kodama]
  host[Baku.DiagnosticsHost]
  cov[Coverage]
  decMvp[Decompiled sources MVP]
  cpu[CPU profiling and counters]
  otel[OpenTelemetry]
  mem[Memory snapshots and dumps]
  efRead[EF manager: read, diagram, migrations]
  efEdit[EF manager: model creation]
  http[Mini-Kodama]
  decFull[Assembly explorer, debugger frames]
  kitCov --> cov
  kitFlame --> cpu
  kitDotnet --> host --> cpu --> mem
  cpu --> otel
  kitFlame --> otel
  kitDiag --> efRead --> efEdit
  otel --> efRead
  kodamaMerge --> kitHttp --> http
  otel --> http
  decMvp --> decFull
```

(`otel → efRead` is a soft link: EF spans per entity come when both exist.)

| Milestone | Content                                                                                                                               | Prior migrations                                      | Why here                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **P2-M1** | Test coverage MVP and diff coverage; decompiled sources through Roslyn LS                                                             | `bestiaire-coverage` (new code in the kit)            | Asked first by the author, daily value, low risk, no other app to change; decompilation MVP is one switch plus a read-only document |
| **P2-M2** | EF manager, read: discovery, probe, model view, ER diagram, migrations panel, scaffold                                                | Datanuki → `@bestiaire/diagram`, `@bestiaire/ef`      | Asked by the author; the Datanuki refactor can start in parallel with M1                                                            |
| **P2-M3** | CPU profiling (.NET, Node, browser), live counters, open profile files                                                                | Loginu → kit flame graph and .NET diagnostics library | Builds the diagnostics host that M5 needs; Baku bundles the SQL capture companion from now on                                       |
| **P2-M4** | OpenTelemetry: run with telemetry, trace list, automatic instrumentation, endpoint statistics, OTLP metrics, service map, span → code | `bestiaire-logingest` metrics                         | Reuses M3's charts and flame graph; ties logs, traces, SQL and EF together                                                          |
| **P2-M5** | Memory: gcdump snapshots and comparison, Node heap snapshots, then full dumps with ClrMD                                              | gcdump reader into the kit library                    | Needs M3's host                                                                                                                     |
| **P2-M6** | Mini-Kodama: `.http` files, Kodama collections, endpoints explorer and lenses, assertions as tests, trace link                        | Kodama merged and moved to `bestiaire-http`           | Waits for Kodama's merge, an external dependency                                                                                    |
| **P2-M7** | EF manager, model creation and editing (EF Core code, EF6 EDMX, update from database, class generation)                               | Generators in `@bestiaire/ef`                         | The largest and riskiest part, after the read side is proven                                                                        |
| **P2-M8** | Decompilation, full: assembly explorer, decompiled debugger frames; spike on breakpoints in decompiled code                           | —                                                     | Lowest priority of the list                                                                                                         |

## 8. Prior migrations into the kit

| Migration                                        | From                                                                                                 | To                                                                                           | Prerequisites in the source app                                                                                     | Consumers                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Flame graph                                      | Loginu `crates/loginu-core/src/flame.rs`, `src/lib/flame.ts`, `FlameGraph.tsx`                       | `bestiaire-logparse` (or `bestiaire-flame`), `@bestiaire/log-render` (or `@bestiaire/flame`) | Rendering free of Loginu's stores; colours as props or theme variables (`--source-*` today)                         | Loginu, Baku                                               |
| .NET diagnostics library, SQL capture companions | Loginu `dotnet/`                                                                                     | `dotnet/` in the kit (new, ADR)                                                              | Library / CLI split; messages without translated text; a `dotnet test` job in the kit's CI                          | Loginu, Baku                                               |
| OTLP metrics, trace index                        | — (new)                                                                                              | `bestiaire-logingest`                                                                        | —                                                                                                                   | Baku, Loginu                                               |
| Coverage readers                                 | — (new)                                                                                              | `bestiaire-coverage`, `@bestiaire/coverage`                                                  | —                                                                                                                   | Baku, Makeneko (later)                                     |
| ER diagram, EF libraries                         | Datanuki `src/lib/diagram/`, `src/components/diagram/`, `src/lib/edmx/`, `src/lib/efcore/`, `tools/` | `@bestiaire/diagram`, `@bestiaire/ef`                                                        | Neutral schema types; split the view from Datanuki's stores; Datanuki adopts the kit (submodule, `BESTIAIRE_TOKEN`) | Datanuki, Baku                                             |
| HTTP engine                                      | Kodama `crates/kodama-core`, parts of `kodama-convert`                                               | `bestiaire-http`, `@bestiaire/http`                                                          | Merge to `main`; consume `bestiaire-ai`; texts out of the core; one rustls provider                                 | Kodama, Baku (Makeneko later: "run a Trail" action, E13.5) |

Each migration follows the existing rule: one issue per prerequisite in the source app, the move
in `bestiaire` (tag `kit-vX.Y.Z`), the source app switched to the kit, then Baku bumps
`vendor/bestiaire` (`build(kit): …`).

## 9. ADRs to write

| #                                          | Decision                                                                                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [0011](adr/0011-dotnet-code-in-the-kit.md) | **.NET code in the Bestiaire kit**: `dotnet/` folder, shared diagnostics library, public names of the SQL capture packages kept, how apps build and bundle it, CI    |
| [0012](adr/0012-diagnostics-host.md)       | **Diagnostics host**: a separate `Baku.DiagnosticsHost` process, its lifetime, plugin contexts (ClrMD, decompiler), what is bundled and what is downloaded           |
| [0013](adr/0013-captures.md)               | **Captures**: file types opened as documents, storage in app data per workspace, retention, dumps and snapshots treated as secrets, symbol server off by default     |
| [0014](adr/0014-code-coverage.md)          | **Code coverage**: collector policy (the project's own, coverlet.console fallback), formats, Microsoft.Testing.Extensions.CodeCoverage only if referenced, kit crate |
| [0015](adr/0015-decompilation.md)          | **Decompilation**: Roslyn LS first, ICSharpCode.Decompiler plugin next, read-only documents, legal notice, SourceLink opt-in                                         |
| [0016](adr/0016-telemetry-of-runs.md)      | **Telemetry of runs**: OTLP environment injection, automatic instrumentation downloaded on first use, CLR profiler and startup hook conflicts, gRPC or not           |
| [0017](adr/0017-endpoint-tester.md)        | **Endpoint tester**: Kodama's engine in the kit, `.http` support, split of features between Baku and Kodama                                                          |
| [0018](adr/0018-ef-manager.md)             | **EF manager**: runtime probe as the model's source of truth, EF versions supported, diagrams and EF libraries in the kit, diagram files, generated code previewed   |

All eight are accepted (2026-11-03). Plus a specification update (§1, §12), not an ADR.

## 10. Open decisions (all areas)

All accepted by the author as recommended (2026-11-03), each recorded in the ADR or the specification section named in the last column.

| #   | Decision                                    | Options                                                                                     | Recommendation                                                                                      | Status                                                                                            |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | Order of the milestones                     | As in section 7, or profiling first, or EF first                                            | Section 7: coverage, EF read, profiling, OpenTelemetry, memory, mini-Kodama, EF edit, decompilation | Accepted: [specification §12](specification.md#12-roadmap)                                        |
| 2   | Diagnostics engine                          | Own host on the libraries; dotnet-* CLIs; workspace host                                    | Own host (`Baku.DiagnosticsHost`)                                                                   | Accepted: [ADR 0012](adr/0012-diagnostics-host.md)                                                |
| 3   | Home of the .NET diagnostics code           | Kit `dotnet/`; copy into Baku; installed Loginu                                             | Kit, with an ADR                                                                                    | Accepted: [ADR 0011](adr/0011-dotnet-code-in-the-kit.md)                                          |
| 4   | Flame graph                                 | Loginu's into the kit; speedscope embedded; d3-flame-graph                                  | Loginu's into the kit                                                                               | Accepted: [ADR 0012](adr/0012-diagnostics-host.md)                                                |
| 5   | .NET Framework profiling                    | Out of scope; ETW with elevation                                                            | Out of scope until asked (dumps on Windows only)                                                    | Accepted: [ADR 0012](adr/0012-diagnostics-host.md)                                                |
| 6   | Where captures are stored                   | App data per workspace; workspace `.baku/`                                                  | App data, explicit export                                                                           | Accepted: [ADR 0013](adr/0013-captures.md)                                                        |
| 7   | ClrMD version                               | 4.x (Azure.Identity); 3.1                                                                   | 4.x, symbol server off by default                                                                   | Accepted: [ADR 0013](adr/0013-captures.md)                                                        |
| 8   | Coverage collector policy                   | Project's own + coverlet.console fallback; always coverlet.console; add a package           | Project's own + coverlet.console fallback                                                           | Accepted: [ADR 0014](adr/0014-code-coverage.md)                                                   |
| 9   | Microsoft.Testing.Extensions.CodeCoverage   | Drive it when referenced; never                                                             | Drive it when referenced, with a note on its terms                                                  | Accepted: [ADR 0014](adr/0014-code-coverage.md)                                                   |
| 10  | Coverage parsers                            | Kit crate now; `baku-core` first                                                            | Kit crate now                                                                                       | Accepted: [ADR 0014](adr/0014-code-coverage.md)                                                   |
| 11  | Decompilation MVP                           | Roslyn LS's built-in; ICSharpCode.Decompiler directly                                       | Roslyn LS                                                                                           | Accepted: [ADR 0015](adr/0015-decompilation.md)                                                   |
| 12  | SourceLink downloads                        | Opt-in; never                                                                               | Opt-in                                                                                              | Accepted: [ADR 0015](adr/0015-decompilation.md)                                                   |
| 13  | Instrumentation of runs                     | OTLP environment then automatic instrumentation; documentation only                         | OTLP environment, then automatic instrumentation                                                    | Accepted: [ADR 0016](adr/0016-telemetry-of-runs.md)                                               |
| 14  | OTLP over gRPC                              | Now (tonic); when asked                                                                     | When asked                                                                                          | Accepted: [ADR 0016](adr/0016-telemetry-of-runs.md)                                               |
| 15  | Mini-Kodama approach                        | Kodama engine in the kit; plugin driving the CLI; "Open in Kodama" only                     | Engine in the kit, built-in                                                                         | Accepted: [ADR 0017](adr/0017-endpoint-tester.md)                                                 |
| 16  | `.http` support                             | In the kit engine; Baku only                                                                | In the kit engine                                                                                   | Accepted: [ADR 0017](adr/0017-endpoint-tester.md)                                                 |
| 17  | rustls provider for the suite               | aws-lc-rs; ring                                                                             | aws-lc-rs (the kit's)                                                                               | Accepted: [ADR 0017](adr/0017-endpoint-tester.md)                                                 |
| 18  | EF model source                             | Runtime probe; static analysis                                                              | Runtime probe, class diagram as fallback                                                            | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 19  | EF diagrams and libraries                   | Extract from Datanuki into the kit; copy                                                    | Extract into the kit                                                                                | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 20  | Database-first                              | `dotnet ef dbcontext scaffold`; kit scaffolder with Datanuki's reader; hand off to Datanuki | `dotnet ef dbcontext scaffold`                                                                      | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 21  | EF6 classes from an EDMX                    | Kit generator; `dotnet-t4`; Visual Studio                                                   | Kit generator (after a `dotnet-t4` spike)                                                           | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 22  | EF versions                                 | EF Core 6+ and EF6 6.4+; EF Core 8+ only                                                    | EF Core 6+ and EF6 6.4+                                                                             | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 23  | EF Core diagram positions                   | Workspace `.baku/ef/`; app data                                                             | Workspace                                                                                           | Accepted: [ADR 0018](adr/0018-ef-manager.md)                                                      |
| 24  | Specification §1 ("profilers out of scope") | Amend; keep                                                                                 | Amend                                                                                               | Accepted: [specification §1](specification.md#1-vision), [ADR 0012](adr/0012-diagnostics-host.md) |

## 11. Risks

| Risk                                                                                                                | Mitigation                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Kodama is not merged: the mini-Kodama has nothing to reuse                                                          | Milestone P2-M6 late; merge and kit adoption tracked in Kodama first                                                |
| Datanuki's diagram view is tied to its stores (1 322 lines): the extraction is a refactor, not a move               | Pure modules first (layout, align, svg, validation, history), the canvas second; Datanuki's tests kept green        |
| The EF probe across EF Core 6 to 10 (and EF6) breaks on API differences or on startup code that needs services      | Reflection over the stable metadata interfaces; design-time factories first; spike on EF Core 6, 8 and 10 before M2 |
| TraceEvent's native Windows binaries end up in the installer                                                        | Exclusion in the host's project, a check in `scripts/dotnet-build.mjs` that fails on `msdia140.dll`                 |
| Microsoft changes the licence of Microsoft.CodeCoverage (MIT today) back to the .NET Library terms                  | Baku never redistributes it; licence re-checked when the pinned test fixtures are updated                           |
| Dumps and heap snapshots leak secrets                                                                               | App data storage, explicit export, never sent to AI, deletion actions, size cap                                     |
| Installer growth (diagnostics host and libraries, roughly 6 to 10 MB of managed code with ClrMD and the decompiler) | Native TraceEvent files excluded; ClrMD and the decompiler as plugins that could move to "downloaded on first use"  |
| Actions minutes (new .NET jobs in the kit and in Baku)                                                              | Linux only, filtered by paths, as the existing jobs                                                                 |
