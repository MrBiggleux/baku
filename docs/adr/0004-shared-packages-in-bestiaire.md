# 0004. Shared Bestiaire packages live in the `bestiaire` repository

- Status: **accepted** (2026-11-02)
- Specification: §10b, open decision 4; continues Inkoi ADR 0001 (option c)
- Update (2026-12-22): `bestiaire` is public, `BESTIAIRE_TOKEN` is no longer needed

## Context

Connectors (Inkoi, Gitsune) and the log engine (Loginu) must be shared by Inkoi, Gitsune,
Loginu and Baku instead of copied. All repositories are private and Actions minutes are
counted. npm cannot install a sub-folder of a git repository.

## Decision

- Shared code lives in **`MrBiggleux/bestiaire`** (today the suite's website), next to the site:
  - `crates/bestiaire-*`: Rust crates in a Cargo workspace at the repository root;
  - `packages/*`: TypeScript packages (`@bestiaire/*`), sources only (no build step).
  - The site stays at the root; its build, lint and tests ignore `crates/` and `packages/`
    unless they import them.
- Apps consume it as a **git submodule** at `vendor/bestiaire`, pinned to a commit:
  Cargo `path` dependencies and a Vite / TypeScript alias `@bestiaire/*`. One mechanism for
  Rust and TypeScript, editable in place, exact pin per app.
- Releases of the packages are tagged `kit-vX.Y.Z` (never `v*`, which publishes the site).
- CI of each app checks out the app with `GITHUB_TOKEN`, then the submodule with a read-only
  fine-grained token (`BESTIAIRE_TOKEN`, contents: read on `bestiaire` only).
- Each package has its own tests, run by a `kit` job in `bestiaire` CI, filtered by paths.

## Consequences

- One fix, one PR in `bestiaire`, then a submodule bump in each app.
- The author creates the `BESTIAIRE_TOKEN` secret in each consuming repository.
- Migration order and package list: [shared-packages.md](../shared-packages.md).
