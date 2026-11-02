# Performance

Targets: [specification §11](specification.md#11-non-functional-requirements); measurement
method: [ADR 0008](adr/0008-performance-in-ci.md).

## Engine benchmarks

```bash
cargo run --release -p baku-core --example perf            # generated solution, 100 projects
cargo run --release -p baku-core --example perf -- 1000    # 1 000 projects
cargo run --release -p baku-core --example perf -- path/to/App.sln
```

| Date       | Machine        | Case                          | Open solution | Read projects | Total   |
| ---------- | -------------- | ----------------------------- | ------------- | ------------- | ------- |
| 2026-11-02 | Linux cloud VM | generated, 100 SDK projects   | 0.08 ms       | 0.6 ms        | 0.7 ms  |
| 2026-11-02 | Linux cloud VM | generated, 1 000 SDK projects | 1.3 ms        | 9.9 ms        | 11.2 ms |

The fast stage of the explorer is far below the 2 s budget for a 100-project solution; the
budget is left to the UI (tree rendering) and to the cold start of the window.

## MSBuild evaluation through the .NET workspace host

```bash
npm run dotnet:build                                        # the host, once
cargo run --release -p baku-core --example dotnet_perf               # 20 and 100 projects
cargo run --release -p baku-core --example dotnet_perf -- 20 100 500
```

Generated solutions: SDK-style projects with central package management,
`Directory.Build.props`, a chain of project references, one project in four multi-targeted,
five source files each. “Cold” is the first batch of a freshly started host (JIT, SDK
resolution), “warm” the same batch again; the UI sends a first batch of 8 projects, then batches of 32.

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz), .NET SDK 8.0.133 (MSBuild 17.8), best of
two runs; the very first run after boot (cold disk and JIT caches) took 3.7 s for the
100-project batch.

| Projects | Host start + `initialize` | One batch (cold host) | Same batch (warm host) | Batches 8 + 32 (UI) | Disk cache (all hits) |
| -------- | ------------------------- | --------------------- | ---------------------- | ------------------- | --------------------- |
| 20       | 0.19 s                    | 0.59 s                | 0.42 s                 | 0.38 s              | 1 ms                  |
| 100      | 0.25 s                    | 1.86 s                | 1.59 s                 | 1.54 s              | 4 ms                  |
| 500      | 0.20 s                    | 6.95 s                | 4.33 s                 | 3.51 s              | 17 ms                 |

Even these minimal projects (no restore, so no `nuget.g.props` imports, no analyzers) take
the whole 2 s budget at 100 projects, and 3.7 s on a cold machine; real solutions import much
more. This confirms the spec review (§1.2): MSBuild evaluation **cannot** be on the 2 s path of
the explorer. The explorer shows the Rust stage first (0.7 ms for 100 projects, above),
evaluates after start-up, fills the tree batch by batch (a first batch of 8, then 32: each
request re-parses the SDK's imports in its own `ProjectCollection`, so very small batches cost
more in total), and serves later openings from the disk cache (4 ms for 100 projects).
