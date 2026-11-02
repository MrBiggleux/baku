# 0008. Measuring performance

- Status: **accepted** (2026-11-02)
- Specification: §11

## Proposal

- Rust benchmarks (solution parsing, search, explorer of a generated 100-project solution) and
  a Playwright benchmark in demo mode (start-up, keystroke-to-paint, scrolling) run on
  **Linux only**, on `main` and on demand (label `ci:perf`), never on every PR.
- Results are kept as a trend (artifact + `docs/performance.md`); a regression of more than
  20 % fails the job. Absolute targets are checked on the author's Windows machine before
  each release.
- Explorer in two stages: Rust parsing within the 2 s budget, MSBuild evaluation by the
  sidecar afterwards, cached on disk.
