# 0016. Telemetry of runs

- Status: **accepted** (2026-11-03, author)
- Specification: §6 (logs and traces), §12
- Part 2 plan: [section 4.2](../part2-plan.md#42-opentelemetry); covers **decisions 13 and 14**
  of [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestone: P2-M4

## Context

Baku already receives OTLP/HTTP logs and traces on loopback and shows them (#57, #60: Trace pane
with waterfall and critical path), through the kit's `bestiaire-logingest`, which has no
`/v1/metrics` and no gRPC. An app reports to Baku only if it is told where to send its telemetry,
and only if it has the OpenTelemetry SDK or an automatic instrumentation.

## Decision

### Instrumentation of runs (decision 13)

A run configuration gets an **instrumentation** option, in this order:

1. **OTLP environment**: Baku turns its receiver on (loopback) for the run and sets
   `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`,
   `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`, for apps that already use the SDK. A
   **Traces** view lists the received traces and opens the Trace pane.
2. **Automatic instrumentation**: the OpenTelemetry .NET automatic instrumentation, **downloaded on
   first use** (ADR 0003: release zip per OS, pinned with SHA-256), injected into the run's
   environment only, never installed machine-wide. Node: `@opentelemetry/auto-instrumentations-node`
   through `NODE_OPTIONS=--require`, only when the project has it.

Environment variables of several tools are merged: `DOTNET_STARTUP_HOOKS` entries (the SQL
capture, the automatic instrumentation) are joined with the path separator.
`CORECLR_ENABLE_PROFILING` is a single slot: automatic instrumentation cannot run with another
CLR profiler (Microsoft's dynamic coverage instrumentation on Windows), so **Baku refuses the
combination with a message**.

### OTLP over gRPC (decision 14)

**Not until asked.** Baku's runs use `http/protobuf`; gRPC (port 4317) only matters for apps
started outside Baku with the .NET exporter's default.

### Engine work in the kit

`bestiaire-logingest` gains `/v1/metrics` (prost, already a dependency) and a trace index (root
spans, durations), so the list does not scan every stream; Loginu benefits too. Endpoint
statistics and the spans flame graph come from the kit's flame module (ADR 0012). OTLP metrics
feed the counters dashboard; the service map uses the #54 diagram view; span attributes
(`code.filepath`, `code.lineno`, `code.function`) and exception stack traces jump to code.

## Alternatives rejected

- **Only document how to add the SDK**: no zero-code path, which is the point for an existing app.
- **gRPC now with tonic**: a new dependency for apps that Baku did not start.
- **.NET Aspire dashboard** (MIT): a separate UI without Baku's themes, translations and links to
  code.
- **Machine-wide installation** of the automatic instrumentation (GAC registration for .NET
  Framework): needs administrator rights and changes the machine.

## Consequences

- Platform limits: automatic instrumentation on .NET 8+ on Windows, Linux (glibc and musl) and
  macOS; **.NET Framework 4.6.2+ on Windows only**, per run, and Baku points to the NuGet-package
  deployment in the user's project instead of a GAC install.
- Reception stays loopback only by default (#60); a container or another machine needs "accept
  other machines".
- Demo engine, F1 help and screenshots for the Traces view, endpoint statistics and service map.

## Licences

- OpenTelemetry .NET automatic instrumentation **1.18.0** (Apache-2.0, release zips with a native
  CLR profiler per OS and architecture): downloaded on first use; its **NOTICE is kept**.
- OpenTelemetry .NET SDK and OTLP exporter **1.20.1** (Apache-2.0): the user's dependency, never
  bundled.
- `@opentelemetry/auto-instrumentations-node` **0.82.0** (Apache-2.0): used only when installed in
  the project.
- opentelemetry-proto through prost (Apache-2.0): already in the kit.
- tonic **0.14.9** (MIT): not used until gRPC is asked for.
