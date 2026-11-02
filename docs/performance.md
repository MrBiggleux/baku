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

## Find in files

```bash
cargo run --release -p baku-core --example search               # generated, 20 000 files
cargo run --release -p baku-core --example search -- 50000      # generated, 50 000 files
cargo run --release -p baku-core --example search -- path/to/repo
```

Generated tree: 20 000 C#-like files of ~60 lines (~1.2 M lines) and 2 000 `.gitignore`d files
in `bin/`. Limit of 20 000 matches (`DEFAULT_MAX_RESULTS`), batches every 50 ms; the first
file is sent at once. Second run of each search (file cache warm), 4 vCPU Linux cloud VM,
2026-11-02:

| Search                              | Files searched | Matches        | Total | First batch |
| ----------------------------------- | -------------- | -------------- | ----- | ----------- |
| literal, common (`Order`)           | 2 003          | 20 000 (limit) | 21 ms | 2 ms        |
| literal, rare (`Service1234`)       | 20 001         | 11             | 85 ms | 51 ms       |
| whole word, case sensitive (`Task`) | 4 002          | 20 000 (limit) | 36 ms | 8 ms        |
| regex (`Get\w+Async`)               | 4 002          | 20 000 (limit) | 36 ms | 9 ms        |
| no match, ignored files included    | 22 001         | 0              | 81 ms | –           |

A full pass over the 20 000 files takes under 100 ms; a common term stops at the limit in a
few tens of milliseconds. The UI debounces typing (300 ms) and cancels the previous search
on each change, so a search never waits for the one before it.
