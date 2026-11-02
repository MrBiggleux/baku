# 0003. Language servers and debug adapters downloaded on first use

- Status: **accepted** (2026-11-02)
- Specification: §4, §6b, open decision 3

## Decision

- Installers ship **no** language server or debug adapter.
- On first use of a language, Baku downloads the pinned version from its official source
  (NuGet / public Azure DevOps feed for Roslyn LS, npm registry for the Node servers, GitHub
  releases for netcoredbg and js-debug), checks its **SHA-256** against the manifest compiled
  into Baku (`src-tauri/tools.json`), and unpacks it under the app data folder
  (`tools/<name>/<version>/`).
- Versions are bumped by PR (manifest + licence check in [licenses.md](../licenses.md)).
- An **offline bundle** (zip of the same folder, produced by `npm run tools:bundle`) can be
  imported for machines without internet access.
- Progress is shown in the status bar; the editor stays usable meanwhile.

## Consequences

Small installers, servers updated without an app release, no redistribution of third-party
binaries. First use of a language needs network access (or the offline bundle).
