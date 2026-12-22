# 0023. Workspace trust and restricted mode

- Status: **accepted** (2026-12-22, the author asked for every finding of the
  [security audit](../security-audit-2026-11-07.md) to be fixed; this is finding H1)
- Related: [ADR 0003](0003-language-servers-on-demand.md), [ADR 0010](0010-plugins.md),
  [ADR 0021](0021-rust-and-cpp.md)

## Context

Opening a repository was enough to run its code: a TypeScript server committed in
`node_modules`, MSBuild targets run by Roslyn's design-time builds, `build.rs` and procedural
macros run by rust-analyzer. A repository cloned to have a look, or an archive received by mail,
got the user's rights, their files and the keychain.

## Decision

- Baku **runs nothing of a folder the user has not trusted**. The first time a workspace is shown,
  a dialog asks: trust the folder (and, if ticked, the folder that holds the user's projects), or
  stay in **restricted mode**. Closing it leaves the folder restricted.
- **Restricted mode** keeps what only reads or writes text: explorer, search, editing, Git state,
  highlighting, and the TypeScript, Angular, HTML, CSS and JSON servers **with the versions Baku
  downloads**, never the workspace's. Checked with the real packages: neither the planted
  `tsserver.js`, nor a `plugins` entry of `tsconfig.json`, ran.
- Everything else is refused: .NET host (MSBuild evaluation), Roslyn, rust-analyzer, clangd,
  builds, tests, debugging, tasks, terminals, restores, formatters, plugins' programs.
- **The core enforces it** (`baku_core::trust::require`, error `workspace-untrusted`), at the
  functions that start a program: the UI only asks and explains. A test
  (`crates/baku-core/tests/trust_guard.rs`) fails when a file that starts a program neither asks
  nor is listed with a reason.
- A decision covers the folder and what it contains; the nearest one wins. They are kept in
  `trust.json` in Baku's configuration folder, never in the workspace, and listed in Settings ›
  General.
- A folder that carries the mark of the web (Windows) or of the quarantine (macOS) is asked about
  even inside a trusted one.
- Web images of a Markdown document load at once in a trusted workspace only.

## Consequences

- One question per new folder; ticking "the other projects of…" once is enough for a usual
  `source/` folder. The workspaces opened before this version are asked about once.
- A new feature that starts a program calls `trust::require`, or explains in the guard test why it
  does not concern a workspace.
- A trusted folder has the user's full rights: this is a decision, not a sandbox.
