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
