# 0012. Diagnostics host and profiling

- Status: **accepted** (2026-11-03, author)
- Specification: §1 (amended), §6c
- Part 2 plan: [section 3.1](../part2-plan.md#31-a-net-diagnostics-host),
  [section 4.1](../part2-plan.md#41-profiling-cpu-and-net-live-counters); covers **decisions 2,
  4, 5 and 24** of [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestone: P2-M3 (the host, CPU profiling, live counters); reused by P2-M5 (memory)
- Implementation: first slice on 2026-11-07 (see [Implementation](#implementation-2026-11-07))

## Context

Profiling, live counters, memory snapshots, dumps and, later, the assembly explorer need .NET
libraries (Microsoft.Diagnostics.NETCore.Client, TraceEvent, ClrMD, ICSharpCode.Decompiler).
Baku already runs one .NET process, the workspace host (`dotnet/Baku.WorkspaceHost`), but there
is one per main tab (ADR 0009) and it loads MSBuild, while a profile targets any process of the
user.

Loginu already has a flame graph (`crates/loginu-core/src/flame.rs`, `src/lib/flame.ts`,
`FlameGraph.tsx`, the call tree and endpoint views), themed and keyboard-friendly, and the kit's
`bestiaire-logparse` already reads speedscope, Chrome trace and V8 `.cpuprofile` files.

Specification §1 said "profilers … are out of scope" while §6c and §12 planned full profiling.

## Decision

### The host (decision 2)

- A separate process **`Baku.DiagnosticsHost`**: net8.0, framework-dependent with
  `RollForward=LatestMajor` (ADR 0007), the same JSON-RPC framing (LSP headers) as the workspace
  host, built and bundled the same way.
- **One per Baku**, not per workspace, so it can attach to any process. Started on first use,
  never on the start-up path (ADR 0008), stopped with Baku, supervised by `process::lifetime`
  (#59).
- Methods: `processes/list` (the user's .NET processes, from the diagnostic ports),
  `profile/start { pid | launch }`, `profile/stop`, `counters/start`, `counters/stop`. Samples are
  aggregated per window by the kit's `StackAggregator` (ADR 0011) and sent as notifications; the
  Rust core folds them with the kit's `from_samples` and keeps the tree. The UI receives pages and
  summaries (trees cut at `MAX_CHILDREN`), never a whole trace.
- **Plugin contexts**: heavy readers load as plugins in their own `AssemblyLoadContext`, on first
  use only, as the NuGet plugin does (#35): ClrMD for dumps (ADR 0013), ICSharpCode.Decompiler for
  the assembly explorer (ADR 0015). The plan names both hosts for the decompiler (section 3.1:
  this one; section 4.4: the workspace host); P2-M8's first issue settles it, with the same
  plugin pattern either way.
- **Bundled**: the host with NETCore.Client and TraceEvent (managed parts only), and the ClrMD
  and decompiler plugin folders. **Not run**: `dotnet-trace`, `dotnet-counters`, `dotnet-gcdump`,
  `dotnet-dump` stay a source reference; their MIT code is copied where needed, with provenance
  headers (counter payload parsing, the gcdump reader).
- "Profile" sits next to Run and Debug (launch profiles of `dap/launch.rs`); a profiled run is a
  supervised process tree with an Output channel, like a task. Node and browser profiles go
  through js-debug's `startProfile` / `stopProfile` on a debug session, and the file is read by
  the kit's `cpu_profile` reader.
- Counters: EventPipe `System.Runtime` EventCounters (.NET Core 3.0+) and
  `System.Diagnostics.Metrics` meters (.NET 8+). Charts are Baku's own SVG sparklines with a value
  table; uPlot only if they are not enough. They are shared with OTLP metrics (ADR 0016).

### The flame graph (decision 4)

Loginu's flame graph moves to the kit: `flame.rs` into `bestiaire-logparse` next to
`cpu_profile.rs` (or a small `bestiaire-flame` crate, chosen at the move), the layout of
`lib/flame.ts` and `FlameGraph.tsx` into `@bestiaire/log-render` (or `@bestiaire/flame`).
Prerequisites in Loginu: rendering free of its stores, colours as theme variables. Loginu switches
to the kit; Baku consumes it. Colours are `--flame-*` tokens of `themes.css`; the call tree is the
keyboard and table alternative of the flame graph.

### .NET Framework (decision 5)

.NET Framework profiling is **out of scope until asked**: it has no EventPipe, and sampling needs
ETW, an elevated session (or the Performance Log Users group) and TraceEvent's native parts. The
process picker lists .NET Framework processes as "not supported" with the reason, as it does for
processes started with `DOTNET_EnableDiagnostics=0`, in a container or with another `TMPDIR`.
.NET Framework dumps on Windows stay in scope (ADR 0013).

### Scope of the specification (decision 24)

Specification §1 is amended: JetBrains-class profilers are not cloned; Baku offers the
profiling, counters and memory tools built on `dotnet/diagnostics` and on js-debug, as planned
in the [part 2 plan](../part2-plan.md).

## Alternatives rejected

- **Drive the `dotnet-*` command-line tools** (MIT, downloaded on first use): file-based or
  console output, brittle to parse, no live flame graph, four tools to pin and download.
- **Extend the workspace host**: one host per main tab while a profile targets a process;
  TraceEvent and ClrMD loaded beside MSBuild; a native crash in a dump reader would kill the
  explorer's evaluations.
- **Embed speedscope** (MIT): its WebGL UI ignores Baku's themes, keyboard model and
  translations. It stays a file format read by the kit.
- **d3-flame-graph** (Apache-2.0): not needed, Loginu's renderer is already themed and accessible.
- **ETW profiling of .NET Framework** now: needs administrator rights or a group membership and
  native binaries that the host excludes.
- **Keep §1 as it was**: it contradicted §6c and §12.

## Consequences

- One more .NET project to maintain, built by `scripts/dotnet-build.mjs` with the workspace host.
- Installer growth of roughly 6 to 10 MB of managed code with ClrMD and the decompiler; those two
  plugins may move to "downloaded on first use" (ADR 0003) if it matters.
- Platform limits: .NET Core 3.0+ on Windows, Linux and macOS, same user, no administrator
  rights; the diagnostic port is a named pipe on Windows and a socket in `$TMPDIR` elsewhere.
  Sampling costs a few percent plus a rundown per window.
- Every graphical view has a keyboard path and a table alternative; animations respect "reduce
  motion"; each view gets a demo engine (`demoProfiler.ts`), F1 help and a screenshot.

## Implementation (2026-11-07)

First slice, cross-platform, for .NET Core 3.0+ processes; architecture in
[ARCHITECTURE.md](../ARCHITECTURE.md#profiler-adr-0012). Differences from the decision above:

- The UI **polls** (`counters/read` and `cpu/status` every second) instead of receiving
  notifications: the host keeps the last 600 points per counter and aggregates the CPU windows
  itself; `cpu/stop` returns the heaviest folded stacks, which the UI turns into the kit's flame
  tree (`flameFromSamples`). The Rust core only relays (`baku_core::diagnostics`).
- **Heap snapshots** (`gcdump/collect`, part of P2-M5 with ADR 0013) come with this slice: the
  kit's gcdump code, the type statistics compared by the UI, and an AI analysis.
- **AI analysis**: the chat's `profile` action receives a summary (hot spots and stacks, or the
  snapshots' comparison and the heap's trend), never the whole profile, and searches the
  workspace for the code responsible with the chat's tools (issue #58) and proposes the fix with
  `propose_edit`.
- **Run and profile** (panel, palette): the startup project runs as "Run without debugging"
  does (`store/run.ts`), and the profiler follows the first .NET process named like it or whose
  command line holds its assembly (`findStartedProcess`), new processes first.
- **Metrics**: the meters chosen in the panel (`System.Diagnostics.Metrics`, .NET 8+) go with
  the counter session; each series keeps its tags, a histogram plots its 95th percentile.
- **GPU load**, best effort (`baku_core::gpu`): the process's own on Windows ("GPU Engine"
  counters through `typeperf`), the whole card's with `nvidia-smi`, amdgpu's sysfs or macOS's
  `ioreg`; no card without a source.
- **JavaScript profiles**: the focused js-debug session (Node, a page) records with
  `startProfile` / `stopProfile`; the session keeps the file of `profileStarted`, and
  `baku_core::js_profile` folds the `.cpuprofile` (the kit's reader) into the shape of a .NET
  profile. Checked against a real Node program (`tests/js_debug.rs`).
- **Unsupported processes** (decision 5): `baku_core::profiler_processes` lists the .NET
  processes of the machine (`dap::processes`, the CoreCLR confirmed by the modules on Linux and
  Windows) that the host's list lacks, Baku's host apart, each with why: .NET Framework,
  another user, `DOTNET_EnableDiagnostics=0` (Linux reads `/proc/<pid>/environ`), another mount
  namespace (a container), another `TMPDIR`, else no port found. The picker shows them greyed
  under "Not supported"; the empty panel explains each. Checked against a real process started
  with diagnostics closed (`tests/diagnostics_host.rs`).

## Requests view (2026-11-08)

What a request did, as Stackify Prefix shows it, for ASP.NET Core and without changing the
application: one EventPipe session of the diagnostics host (`Requests.cs`, `requests/start`,
`requests/read`, `requests/stop`), no administrator rights.

- **Sources**: `Microsoft-Diagnostics-DiagnosticSource` with explicit payloads (the request:
  method, path, status, `TraceId` and `SpanId`; `HttpClient`'s outgoing calls; EF Core's
  `CommandExecuted` / `CommandError` with the SQL text, duration and rows; SqlClient's
  `WriteCommand*` for ADO.NET), the runtime's `ExceptionThrown` (caught exceptions too), and
  `Microsoft-Extensions-Logging`'s formatted messages.
- **Correlation**: `TplEventSource`'s activity flow gives every event the EventSource activity
  of its scope across `await`s, and each scope its parent: an event belongs to the first open
  request up its parents. A spike against an ASP.NET Core 8 + EF Core application checked it
  (an N+1 loop, a caught exception, logs, an outgoing call to itself: one trace, two requests).
- **Two traps found**: a quiet process keeps its last events between the runtime's buffers and
  TraceEvent's ordering until other events come, so the session also follows `System.Runtime`'s
  counters every second; and the first outgoing call after attaching misses its start (the
  listener is created meanwhile), which unbalances the EventSource activities, so a request's
  stop is also matched by its span id.
- **View**: `RequestsView.tsx`, `lib/requests.ts` (pure, tested): the list, live, filtered; the
  timeline, SQL grouped (a command run 3 times or more in a request: likely N+1), HTTP calls,
  exceptions (caught or not), logs; "Analyse with AI" sends a summary (`profilePrompt`
  `request`). End to end: `tests/requests.rs` (real host, real application).
- **Limits**: SQL parameter values are not given (EF Core: `EnableSensitiveDataLogging` only);
  ASP.NET Core only (.NET Core 3.0+, the activities need .NET 5+); requests running when the
  session starts may be missed. **.NET Framework** has no EventPipe: see below.

## Requests of .NET Framework applications (2026-11-08)

A .NET Framework process has no EventPipe; Prefix traces it with a CLR profiler loaded at the
process start (`COR_PROFILER`), which rewrites the IL of ASP.NET and ADO.NET. Writing one is out
of reach; **OpenTelemetry .NET Automatic Instrumentation** (Apache-2.0, v1.19.1) is such a
profiler, maintained, and exports OTLP, which Baku already receives.

- **Traced run** (Requests view, no process chosen): the startup project runs as "Run without
  debugging" does, IIS Express included, with the instrumentation's environment
  (`baku_core::otel_requests::instrumentation_env`, as its `instrument.sh`: `COR_*` and
  `CORECLR_*` profilers, the startup hook, the OTLP endpoint, a short export delay,
  `OTEL_DOTNET_AUTO_SQLCLIENT_NETFX_ILREWRITE_ENABLED` for the text of plain SqlClient commands
  on the .NET Framework). The instrumentation is a tool of `tools.json` (pinned, SHA-256 of the
  release's checksums), downloaded on the first traced run; nothing is installed machine-wide.
- **Reception**: `Ingest::trace_port`, the user's OTLP reception when it listens, else Baku's
  own on a free loopback port. The kit writes spans and logs as JSON lines of `otel-<service>`;
  `otel_requests::Requests` assembles them: a `server` span is a request, the spans below it
  its SQL (the outermost database span of nested ones: EF Core's holds the ADO.NET one) and
  outgoing calls, recorded exceptions and the logs of those spans. Same shape as the host's
  requests, so the view is the same (commands `traced_*`).
- **Providers**: the instrumentation's `ADONET` rewrites `DbCommand` itself: any ADO.NET
  provider is traced (SQL Server, Oracle, PostgreSQL, MySQL, SQLite), with EF 6, EF Core or
  plain ADO.NET. Checked end to end on Linux with .NET 8 (`tests/otel_requests.rs`: EF Core's
  commands counted once, a plain SQLite command as ADO.NET). The .NET Framework's own profiler
  path (`COR_*`, IIS Express) needs Windows, to be checked there.
- **Limits**: exceptions caught by the code are not seen (only those recorded on spans), nor
  `ILogger` logs on the .NET Framework (log4net and NLog are); full IIS would need machine-wide
  settings (not done); an application already running cannot be traced.

## Licences

- Microsoft.Diagnostics.NETCore.Client **0.2.750501** (MIT): bundled.
- Microsoft.Diagnostics.Tracing.TraceEvent **4.0.0** (MIT): bundled, **native DLLs excluded**
  (see ADR 0011).
- dotnet-trace, dotnet-counters (dotnet/diagnostics **10.0.750501**, MIT): source reference only,
  copied with provenance; `licenses.md` no longer lists them as downloaded on first use.
- speedscope **1.25.0** (MIT): format only. uPlot **1.6.32** (MIT): only if needed.
  vscode-js-debug **1.140.0** (MIT): already pinned (#43).
- **Excluded**: JetBrains dotTrace and the Visual Studio profiler (proprietary).
