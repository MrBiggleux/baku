# 0014. Code coverage

- Status: **accepted** (2026-11-03, author)
- Specification: §12 (tests runner)
- Part 2 plan: [section 4.5](../part2-plan.md#45-test-coverage); covers **decisions 8, 9 and 10**
  of [section 10](../part2-plan.md#10-open-decisions-all-areas)
- Milestone: P2-M1

## Context

The test explorer (#45, #47) discovers and runs .NET tests (VSTest and
Microsoft.Testing.Platform) and Vitest / Jest / Playwright tests, and reads their reports from a
report folder. Coverage needs a collector, and most projects already have one: `coverlet.collector`
is in the `dotnet new` xUnit and NUnit templates, Microsoft.CodeCoverage comes with
Microsoft.NET.Test.Sdk, and MSTest.Sdk projects use Microsoft.Testing.Extensions.CodeCoverage.
The licences of these collectors differ (MIT for coverlet, Microsoft terms for some of
Microsoft's).

## Decision

### Collector policy (decision 8)

Baku uses **the project's own collector**, and **coverlet.console** as the fallback:

- VSTest: `coverlet.collector` → `--collect "XPlat Code Coverage"` (Cobertura); else
  Microsoft.CodeCoverage → `--collect "Code Coverage;Format=cobertura"`.
- Microsoft.Testing.Platform: `coverlet.MTP` or Microsoft.Testing.Extensions.CodeCoverage → their
  own options (`--coverlet…`, `--coverage --coverage-output-format cobertura`), checked against
  the help of the pinned versions.
- None of them: **coverlet.console**, downloaded on first use (ADR 0003), wraps the run.
- Vitest: `--coverage.enabled --coverage.reporter=json` when `@vitest/coverage-v8` or `-istanbul`
  is installed (else Baku says what to install); Jest: `--coverage --coverageReporters=json`.
- Baku **never adds a package to the user's project** by itself; it may offer one through the
  NuGet manager.
- `testing/command.rs` builds these command lines; the reports go to Baku's report folder.
- Debugging and coverage are exclusive.

### Microsoft.Testing.Extensions.CodeCoverage (decision 9)

Baku passes `--coverage` **only to a project that references the extension**, and the first run
shows a note on its terms (including Microsoft's data collection). Baku never bundles nor
downloads it.

### Parsers in the kit (decision 10)

A new kit crate **`bestiaire-coverage`** from the start: Cobertura (quick-xml, streaming),
Istanbul `coverage-final.json` and LCOV, one model (files → lines → hits, branches), merge of
several reports, paths mapped to the workspace; types in `@bestiaire/coverage`. Makeneko is the
second consumer (coverage of its .NET test actions, thresholds, macros).

## Alternatives rejected

- **Always coverlet.console**: ignores the collector the project chose and configured.
- **Add a package to the project**: Baku does not change the user's project behind their back.
- **Never touch Microsoft.Testing.Extensions.CodeCoverage**: MSTest.Sdk projects would get no
  coverage without a package change; driving the user's own dependency is compatible with
  specification §9 ("used if installed").
- **Parsers in `baku-core` first**: a second consumer is already known, and moving later costs
  more than starting in the kit (ADR 0004).

## Consequences

- UI: `store/coverage.ts` per main tab; editor bands through Monaco's `linesDecorationsClassName`
  (the glyph margin stays for breakpoints), hover with hit counts, a lazy Coverage panel
  (solution → method, virtualised), explorer badges; colours as `--cov-*` tokens, never colour
  alone ("partly covered" has a pattern or glyph).
- Later: diff coverage from git, coverage of a run configuration, opening an existing report,
  history and thresholds, per-test coverage where the collector gives it.
- Microsoft's dynamic instrumentation (a CLR profiler, Windows) conflicts with OpenTelemetry's
  automatic instrumentation: Baku refuses the combination (ADR 0016).
- Platform limits: .NET Framework test projects are covered on Windows only, where they run.

## Licences

- coverlet.collector, coverlet.msbuild, coverlet.MTP **10.1.0** (MIT): used if installed.
- coverlet.console **10.1.0** (MIT, nupkg 4.4 MB): downloaded on first use, pinned with SHA-256 in
  `tools.json`.
- Microsoft.CodeCoverage **18.11.0** (MIT by nuspec expression, native Microsoft binaries inside:
  covrun, `msdia140.dll`, the Instrumentation Engine): **driven, never redistributed**; its licence
  is re-checked for every version, because the same code base also ships under Microsoft's
  proprietary terms.
- Microsoft.Testing.Extensions.CodeCoverage **18.12.0** ("Microsoft .NET Library" licence terms,
  not open source): **only when the project references it, never bundled nor downloaded**. The
  terms allow use "to design, develop and test your applications", forbid standalone
  distribution and reverse engineering, and include data collection by Microsoft with a partial
  opt-out.
- dotnet-coverage **18.12.0** (same Microsoft terms): **not used**.
- ReportGenerator **5.5.12** (Apache-2.0, with paid PRO features): **not used**, and its PRO
  features never; Baku parses and renders reports itself.
- quick-xml **0.42.0** (MIT): in the kit crate.
- @vitest/coverage-v8 / -istanbul 5.1.0 (MIT), istanbul-lib-coverage (BSD-3-Clause),
  v8-to-istanbul, c8, nyc (ISC): the user's dependencies; nothing bundled for the MVP.
- **Excluded**: JetBrains dotCover and the Visual Studio Enterprise coverage UI (proprietary).
