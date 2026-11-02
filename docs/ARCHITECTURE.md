# Architecture

See the overview in [specification §2](specification.md#2-architecture-overview).

```
src/                 React UI (zustand stores, components, lib)
  lib/backend/       contract with the engine: index.ts (interface), tauri.ts, demo.ts
crates/baku-core/    Rust engine, no Tauri: workspace, solution parsing, search, tasks
src-tauri/           Tauri commands, plugins, window
vendor/bestiaire/    shared Bestiaire packages (git submodule, ADR 0004) — to come
dotnet/              .NET workspace host (sidecar) — to come (#15)
```

## Provenance

Code taken from other apps of the suite (copied with a provenance header until it moves to the
shared packages).

| Module                                                                                   | From              | Differences                                                     |
| ---------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------- |
| `scripts/check-bundle.mjs`, `vite.config.ts` chunking, ESLint and Prettier configuration | Gitsune `ae9906a` | English messages, Tauri import restricted to `backend/tauri.ts` |
| Backend contract pattern (`src/lib/backend/`)                                            | Gitsune `ae9906a` | —                                                               |
