# Specification review (v0.1)

Review of [specification.md](specification.md) before any code: what is unrealistic or risky,
what changes, and the proposed answers to its open decisions (§13). Decisions are recorded as
ADRs in [adr/](adr/) once accepted.

Status: all decisions accepted (2026-11-02). See [adr/](adr/README.md).

## 1. Challenges to the specification

### 1.1 Scope of the MVP

The MVP is roughly "a small VS Code plus a solution model": workspace, explorer, editor,
two highlighting layers, two language servers, Markdown, search, terminal, build, tasks, output.
It is achievable only if Baku **hosts** components (Monaco, xterm.js, language servers) and
writes glue, never re-implements them. It is cut into milestones that each give a usable app:

| Milestone       | Content                                                                                                                                              | Usable for                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| M0 Foundations  | Repo, CI, suite shell (themes, i18n, dock, help, updater, settings), icon, demo backend                                                              | —                            |
| M1 Read         | Open folder / sln / slnx / csproj, explorer (Solution + Files, icons, watcher), editor tabs, TextMate highlighting, Markdown preview (GFM + Mermaid) | Reading code                 |
| M2 Work         | Global search, terminal with shell picker, output panels (ANSI), npm tasks, `dotnet build` + Error List                                              | Editing without intelligence |
| M3 Intelligence | LSP host, C# (Roslyn LS) and TypeScript: completion, diagnostics, definition, implementation, usages, semantic tokens                                | Daily driver (MVP done)      |

### 1.2 Performance targets (§11)

- **"Explorer visible < 2 s for a 100-project solution"** is not reachable through MSBuild
  evaluation (typically 5–20 s cold for 100 projects, plus sidecar start-up). The explorer must
  be built in two stages:
  1. **Rust, immediately**: parse `.sln` / `.slnx` (simple formats) and SDK-style project files
     (default globs, `Compile Remove`, `ProjectReference`, `PackageReference`), cached per file
     hash. This is what is shown within the 2 s budget.
  2. **Sidecar, progressively**: MSBuild evaluation (target frameworks, conditions, imports,
     `Directory.Build.props`) refines the tree; results are cached on disk and keyed by the
     hashes of the project and its imports.
- **Cold start < 1 s**: realistic only if Monaco, the sidecar and language servers are loaded
  **after** the shell is interactive (`React.lazy`, warm-up after first paint). WebView start-up
  varies per OS (WebView2 cold start alone can take 300–500 ms on Windows).
- **"Measured in CI"**: the repositories are private and Actions minutes are counted. Proposal:
  Rust micro-benchmarks and a Playwright demo-mode benchmark (start-up, keystroke-to-paint,
  explorer of a generated 100-project solution) on **Linux only**, on `main` and on demand
  (label `ci:perf`), tracked as a trend with a regression threshold rather than a hard
  absolute gate (CI runners are noisy). Absolute targets are checked by hand on the author's
  Windows machine before each release (`docs/performance.md`).

### 1.3 External runtimes required on the machine

- **.NET SDK**: required anyway by Roslyn LS and MSBuild. The sidecar ships framework-dependent
  (small, `RollForward=LatestMajor`), never with a bundled runtime. Without an SDK, Baku still
  opens solutions (Rust stage) and says why intelligence is unavailable.
- **Node.js**: required by `typescript-language-server`, `vscode-langservers-extracted`,
  `@angular/language-server` and `vscode-js-debug`. Web developers have it; Baku uses the
  system Node (detected, minimum version checked) instead of bundling ~40 MB per platform.

### 1.4 Roslyn Language Server

- It is **not designed as a standalone server**: the client must send the custom
  `solution/open` / `project/open` notifications and handle
  `workspace/projectInitializationComplete`. Baku knows the solution, so this fits, but it is
  undocumented API that changes between versions → pin the version and cover it with an
  integration test.
- Distribution: nuget.org holds a single, stale version (`Microsoft.CodeAnalysis.LanguageServer.<rid>`
  5.0.0-1.25277.114, June 2025, **MIT**). Current builds are on the public Azure DevOps feed
  used by the C# extension (`vs-impl`). The licence of each pinned package must be re-checked
  and recorded in [licenses.md](licenses.md). _Update (#26, 2026-11-02): Roslyn now publishes
  the server as a .NET tool on nuget.org, `roslyn-language-server.<rid>` (MIT); Baku pins
  5.13.0-1.26514.10, which needs a .NET 10 runtime._
- **Razor / cshtml** intelligence requires extra components (Razor cohosting) and is not in the
  MVP; cshtml gets lexical highlighting only.

### 1.5 Debugging (v1)

- netcoredbg 3.2.0 ships `linux-amd64`, `linux-arm64`, `osx-arm64` and `win64` builds (MIT):
  all target platforms are covered. Known limits compared with vsdbg: no Hot Reload, partial
  "set next statement", weaker evaluation of some expressions. Acceptable, and the only
  licence-clean option.
- vscode-js-debug publishes a standalone DAP server (`js-debug-dap-*.tar.gz`) on its releases.

### 1.6 Other points

- **Embedded languages** (SQL in C# strings) and **Markdown export to PDF** move to v1.x:
  they are costly and not needed to read and edit code daily.
- **Keymap presets** (Rider / Visual Studio) are cheap with Monaco and critical for adoption:
  moved from v1 to the **end of the MVP** (M3).
- **Linux WebKitGTK** is noticeably slower than WebView2 / WKWebView for a large editor;
  Linux performance targets are measured but not blocking.
- **GitHub Project**: cloud agent sessions have no GraphQL access, and Projects v2 is
  GraphQL-only. The project board is created and synchronised from the author's machine
  (as in Inkoi, ADR 0014); issues are created from here.
- **Credentials of connectors**: OS keychain (`keyring`, through the shared `bestiaire-secrets`
  crate) or Kagiryu; never in workspace files, never sent to the UI (`hasToken` booleans only).

## 2. Open decisions (§13)

Decisions 1–4 were accepted as proposed except decision 4 (shared packages in the existing
`bestiaire` repository, ADR 0004).

| #   | Decision                    | Proposal                                                                                                                                                                                                                                                                   | Why                                                                                                                                                                                                                                                                                |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Editor component            | **Monaco**, behind a thin `Editor` facade; 2-day spike on a 50 000-line file to confirm keystroke < 16 ms                                                                                                                                                                  | Multi-cursor, column selection, minimap, sticky scroll, folding, find widget, **diff editor** (PR review, AI edits), semantic tokens and inline hints are built in. CodeMirror 6 would require writing most of them. Bundle size is irrelevant for a desktop app once lazy-loaded. |
| 2   | Highlighting                | **TextMate grammars** (`vscode-textmate` + `vscode-oniguruma`, WASM) for the lexical layer; LSP semantic tokens on top. Tree-sitter later in the Rust core for outline / folding if needed                                                                                 | VS Code grammars (MIT) exist and are battle-tested for every listed language, including Razor and Angular templates; Tree-sitter grammars for Razor, PL/SQL and Angular are weak, and Monaco has no native Tree-sitter integration.                                                |
| 3   | Language servers            | **Download on first use**, pinned versions with SHA-256 checked, from the official sources (NuGet / Azure feed, npm, GitHub releases), stored in the app data folder; "offline bundle" zip for air-gapped machines                                                         | Keeps installers small (Roslyn LS is ~60–100 MB per platform), lets servers update without an app release, avoids redistributing third-party binaries.                                                                                                                             |
| 4   | Shared packages             | **Accepted**: in the `bestiaire` repository, consumed as a git submodule ([ADR 0004](adr/0004-shared-packages-in-bestiaire.md))                                                                                                                                            |                                                                                                                                                                                                                                                                                    |
| 5   | GitHub split Baku / Gitsune | **Baku**: issues, PR list and checks, PR review comments shown inline in the editor, Actions logs (log engine). **Gitsune**: history, branches, graph, rich diff, merge / rebase, PR merge. Baku offers "open in Gitsune" for those                                        | Baku stays an editor; Gitsune stays the git reference app (spec §10b).                                                                                                                                                                                                             |
| 6   | Markdown → Confluence       | Decided at v1.x. Default policy: GFM core + code blocks (`code` macro) + alerts (info / note / warning panels) + Mermaid as PNG attachment with the source kept in the page; unknown Confluence macros preserved as opaque blocks on import; round trip tested on fixtures | Fidelity beyond that is a rabbit hole; the safe default is lossless for what Baku itself produces.                                                                                                                                                                                 |

## 3. Shared Bestiaire packages

See the inventory in [shared-packages.md](shared-packages.md) (connectors, log engine, UI
foundations, AI layer).
