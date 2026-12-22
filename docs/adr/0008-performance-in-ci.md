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

## Amendment (2026-11-02, #41)

The keystroke target is split in two measurable parts: main-thread work per keystroke < 16 ms
(p95, "frame work") and keystroke-to-paint ≤ 2 frames (≤ 33 ms p95). An empty `<div>` already
measures 16.3 ms p95 keystroke-to-paint in headless Chromium, so "< 16 ms end to end" cannot be
met by any editor. Measured after #41: frame work p95 5.7 ms, keystroke-to-paint p95 26 ms, no
long task while typing.

## Amendment (2026-11-25)

The CI runs of commits and PRs are removed (counted Actions minutes): the benchmarks run on the
author's machine (`node scripts/bench.mjs`, `node scripts/bench-compare.mjs`) before a release,
and only the release workflow stays on Actions.

## Amendment (2026-12-22)

The repository goes public, where standard runners are free: pull requests are checked again
(`ci.yml`) and the installers are built by `release.yml`. The benchmarks stay on the author's
machine: shared runners are too irregular for a 20 % threshold.
