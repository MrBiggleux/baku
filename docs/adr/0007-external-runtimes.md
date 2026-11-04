# 0007. .NET SDK and Node.js from the machine

- Status: **accepted** (2026-11-02)
- Specification: §2, §4

## Proposal

- The .NET workspace host (sidecar) is published **framework-dependent**
  (`RollForward=LatestMajor`); Roslyn LS and MSBuild need an installed .NET SDK anyway.
- Node servers and js-debug run on the **system Node.js** (minimum version checked).
- Without them, Baku still opens folders and solutions (Rust parsing) and says what is
  missing and how to install it.
