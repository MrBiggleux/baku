# Baku — Product Specification (draft v0.1)

> Baku (獏) is the yokai that devours nightmares. Here, it devours bugs.
> A free, fast, local-first IDE for .NET and web development, member of the
> Bestiaire suite.

## 1. Vision

Replace JetBrains Rider and Visual Studio for day-to-day .NET + web work
(C#, ASP.NET, Angular/AngularJS, React, TypeScript), without subscriptions,
accounts or telemetry.

**Not** a goal: matching Visual Studio feature for feature. Designers
(WinForms/WPF/XAML), Azure tooling and enterprise features are out of scope.
JetBrains-class profilers are not cloned: Baku offers the profiling, counters and
memory tools built on the MIT-licensed `dotnet/diagnostics` libraries and on
js-debug (§6c; amended 2026-11-03, [part 2 plan](part2-plan.md) decision 24,
[ADR 0012](adr/0012-diagnostics-host.md)). From part 3, Baku also develops for the
boards of the Arduino ecosystem (sketches, serial and USB, debugging where the board allows it;
[ADR 0019](adr/0019-embedded-boards.md)), without becoming an embedded IDE for every tool
chain. Success means: *the author opens Baku
every morning instead of Rider.*

### Guiding principles
- **Fast first**: instant startup, editor usable before indexing finishes,
  no UI freeze ever (all heavy work off the UI thread, cancellable).
- **Language intelligence through LSP / DAP**: Baku is a host for language
  servers and debug adapters, not a reimplementation of compilers.
- **Bestiaire foundations**: same stack, themes, accessibility, localization,
  dock panels, signed auto-updates, AI integration pattern (Gitsune is the model).
- **Free and license-clean**: every bundled component must allow free
  redistribution and use outside Microsoft/JetBrains products (see §9). Baku itself is
  under the MIT licence; the code it writes in the user's projects is theirs
  ([ADR 0024](adr/0024-licence-mit.md)).

## 2. Architecture overview

```
┌───────────────────────── React UI (Tauri webview) ──────────────────────────┐
│ Editor (Monaco or CodeMirror 6) · Solution explorer · Dock panels · Terminal │
└──────────────────────────────────── IPC ─────────────────────────────────────┘
┌──────────────────────────────── Rust core ───────────────────────────────────┐
│ Workspace & file watcher · Search (ripgrep crates) · PTY (portable-pty)      │
│ Task runner (build, npm) · LSP/DAP client multiplexer · Settings · Updater   │
└───────┬───────────────────────────┬──────────────────────────┬───────────────┘
        │ JSON-RPC (stdio)           │ JSON-RPC (stdio)         │ child processes
┌───────▼─────────────┐   ┌──────────▼──────────────┐   ┌───────▼──────────────┐
│ .NET workspace host │   │ Language servers        │   │ dotnet / msbuild /   │
│ (sidecar, C#)       │   │ Roslyn LS, TS server,   │   │ npm / pnpm / shells  │
│ sln/slnx, MSBuild   │   │ HTML/CSS/JSON, Angular  │   │                      │
└─────────────────────┘   └─────────────────────────┘   └──────────────────────┘
```

- **Rust core**: everything language-agnostic and performance-sensitive.
- **.NET workspace host** (C# sidecar): solution and project model, because the
  best tooling for this lives in .NET:
  - `Microsoft.VisualStudio.SolutionPersistence` (MIT) for `.sln` and `.slnx`
  - MSBuild evaluation (target frameworks, references, configurations)
- **Language servers** are external processes, started lazily per language.

## 3. Workspace

| Feature | v1 | Notes |
|---|---|---|
| Open a folder as a workspace | ✅ | `.gitignore`-aware, configurable exclusions |
| Open `.sln` / `.slnx` | ✅ | Solution folders, projects, virtual items |
| Open `.csproj` directly | ✅ | Implicit single-project solution |
| Detect `package.json` / `angular.json` | ✅ | Exposes npm scripts as tasks |
| Attach folders to a solution (front-end `/UI` next to the API) | ✅ | As Rider's "Attach Existing Folder"; saved by Baku, never in the `.sln` (#38) |
| Recent workspaces, restore open tabs and layout | ✅ | Bestiaire session pattern |
| **Workspaces as main tabs** | ✅ | Opening another solution opens a new main tab, like Rider on macOS (ADR 0009); each tab has its own explorer, editors, tasks and language servers |
| Multiple windows | ➖ | v2 (a main tab can later be detached into its own window) |

### Solution explorer
- Two views: **Solution** (projects, dependencies, NuGet, solution folders) and
  **Files** (raw file system).
- File-type icons from an MIT-licensed set (Material Icon Theme or vscode-icons)
  or an original Bestiaire set; folder icons for well-known folders
  (`src`, `tests`, `Controllers`, `node_modules`, `.github`…).
- Badges: git status (shared with Gitsune), build errors per file/project.
- Actions: new file from templates (class, interface, record, component…),
  rename (with symbol rename for C# files), move, delete, reveal in OS,
  copy path, open in terminal.
- Live sync with the file system (file watcher).

## 4. Editor

- Tabs, split views (horizontal/vertical), preview tab, pinned tabs.
- Bracket matching, folding, multi-cursor, column selection, minimap (optional),
  sticky scroll.

### Syntax highlighting
- Two layers:
  1. **Lexical** highlighting chosen by file type (extension, shebang, modeline,
     content sniffing): C#, Razor/cshtml, TypeScript, JavaScript, HTML, Angular
     templates, CSS/SCSS/LESS, JSON/JSONC, XML/csproj/props/targets, YAML, SQL,
     PL/SQL, PowerShell, Bash, Dockerfile, Markdown, `.http`, `.env`, INI/TOML.
  2. **Semantic** highlighting from the language server (LSP semantic tokens):
     classes vs interfaces vs structs, static members, parameters, unused code…
- Manual language override per file, embedded languages (SQL in C# strings,
  CSS/JS in HTML, code blocks in Markdown).
- Every Bestiaire theme defines both token and semantic colors.

### Markdown (native)
- Live side-by-side preview with scroll sync, or rendered-only reading mode.
- GitHub-flavoured Markdown: tables, task lists, footnotes, alerts
  (`> [!NOTE]`), emoji shortcodes.
- **Mermaid** diagrams and syntax-highlighted code blocks in the preview.
- Editing helpers: table formatting, list continuation, paste image as file,
  link completion to workspace files and headings, outline panel.
- Diagnostics: broken links and anchors, markdownlint rules (configurable).
- Export to HTML/PDF; publish to Confluence (see §11).
- EditorConfig support, format on save (via LSP / `dotnet format` / Prettier).
- Large file handling (degraded mode above a size threshold).

### Language intelligence (via LSP)

| Feature | C# | TypeScript / JS | HTML / CSS / SCSS / JSON | Angular templates |
|---|---|---|---|---|
| Completion | ✅ | ✅ | ✅ | v1.x |
| Diagnostics | ✅ | ✅ | ✅ | v1.x |
| Go to definition | ✅ | ✅ | ✅ | v1.x |
| Go to implementation | ✅ | ✅ | — | — |
| Find usages | ✅ | ✅ | — | — |
| Rename symbol | ✅ | ✅ | — | — |
| Hover / signature help | ✅ | ✅ | ✅ | v1.x |
| Code actions / quick fixes | ✅ | ✅ | — | — |
| Decompiled sources (go to definition into NuGet) | v2 | — | — | — |

Language servers:
- **C#**: Microsoft's Roslyn Language Server (`Microsoft.CodeAnalysis.LanguageServer`,
  from the MIT-licensed `dotnet/roslyn` repository, as used by Zed and Neovim).
  Fallback if needed: a custom LSP built on Roslyn `MSBuildWorkspace` inside the
  .NET workspace host.
- **TypeScript / JavaScript**: `typescript-language-server` (tsserver).
- **HTML / CSS / JSON**: `vscode-langservers-extracted` (MIT).
- **Angular**: `@angular/language-server` (MIT).

### Navigation
- Go to file (fuzzy), go to symbol in file / in workspace, go to line.
- Back / forward navigation history.
- Command palette with every action, rebindable shortcuts.
- **Keymap presets: Rider and Visual Studio** (critical for adoption).

## 5. Search

- Global find in files (ripgrep `grep` + `ignore` crates): regex, case, whole word,
  include/exclude globs, results grouped by file, live preview.
- Global replace with preview and per-occurrence selection.
- "Search everywhere" (Rider-style double-Shift): files, symbols, actions, settings.

## 6. Build, run and tasks

- **.NET**: build / rebuild / clean / run / test for the solution or a project,
  configuration and target framework selectors, launch profiles from
  `launchSettings.json`.
- Build output parsed into a structured **Error List** panel (errors, warnings,
  messages), clickable to jump to source. Prefer MSBuild binary logs or a custom
  logger over regex parsing.
- **npm / pnpm / yarn**: scripts from every `package.json` listed in a Tasks panel,
  run, stop, restart, output per task.
- Custom tasks (command + args + cwd + env), stored in the workspace.
- `.NET Framework` legacy projects: build through MSBuild from Visual Studio
  Build Tools when installed (detect with `vswhere`); check licensing (§9).

### Formatted, colored logs
- Every output panel (build, run, tasks, tests, debug console) renders
  **ANSI colors** and recognises log structure.
- Automatic detection of common formats: Serilog / NLog / log4net text layouts,
  Microsoft.Extensions.Logging console, JSON / CLEF structured logs, npm / Angular
  CLI output.
- Per-level colors and icons (trace → critical), timestamps aligned, structured
  properties shown as expandable fields, multi-line entries and stack traces
  collapsed by default.
- Stack frames, file paths and `file:line` references are clickable.
- Filter by level / text / regex / category, pause auto-scroll, export.
- **Reuse Loggy's parsing and rendering engine** (shared Bestiaire package).

## 6b. Debugging (via DAP)

| Target | Debug adapter | License |
|---|---|---|
| .NET (console, ASP.NET Core, tests) | netcoredbg | MIT |
| Node.js, TypeScript, browser (Chrome/Edge) for Angular/React | vscode-js-debug | MIT |

- Breakpoints: conditional, hit count, logpoints, function breakpoints,
  exception breakpoints (thrown / user-unhandled, per exception type).
- Call stack, threads, variables, watches, hover evaluation, debug console
  (evaluate expressions), step in / over / out, run to cursor, set next statement
  if supported.
- Launch from run configurations, attach to process (process picker).
- **Compound sessions**: debug the ASP.NET API and the Angular front together.
- Source mapping for TypeScript; Just My Code toggle.
- Hot Reload (`dotnet watch`) integration: v2.

## 6c. Profiling

- **.NET**, built on the MIT-licensed `dotnet/diagnostics` tools
  (EventPipe, `dotnet-counters`, `dotnet-trace`, `dotnet-gcdump`):
  - Live counters dashboard: CPU, GC (gen 0/1/2, heap size, pause time),
    allocation rate, thread pool, exceptions, HTTP requests
  - CPU sampling → flame graph and hot-path call tree, jump to source
  - Memory: GC heap snapshots, compare two snapshots, top types by size/count
- **Node / browser**: CPU profiles via the Chrome DevTools Protocol
  (`--cpu-prof`), same flame graph view.
- Profiling sessions saved locally (speedscope / nettrace formats) and reopenable.

## 7. Terminal

- Integrated terminal panel (xterm.js + `portable-pty`), multiple tabs and splits.
- Shell selection with auto-detection: cmd, Windows PowerShell, PowerShell 7 (pwsh),
  Git Bash, WSL distributions, bash, zsh, fish.
- Default shell per workspace, opens in the selected folder, clickable file paths
  and URLs, copy/paste, search in buffer.

## 8. AI integration (Gitsune as the reference)

- Reuse Gitsune's AI architecture, provider abstraction and settings.
- Disabled by default; local models (Ollama) preferred; remote providers only
  with explicit opt-in. Never send secrets (`.env`, `appsettings.*.json` secrets,
  user-secrets) — configurable exclusion list.
- v1: chat panel aware of the current file / selection, "explain", "generate tests",
  "fix this diagnostic", commit message generation via Gitsune integration; documents of the
  plugins (Confluence pages, Jira issues) as context, and a spec coverage review (#64).
- v2: inline completions (ghost text), agent-style multi-file edits with diff review.

## 9. Licensing constraints (must check before bundling)

| Component | Status |
|---|---|
| Roslyn Language Server | MIT (dotnet/roslyn) — OK |
| **vsdbg** (Microsoft .NET debugger) | **Not allowed**: licensed only for Microsoft products |
| C# Dev Kit | **Not allowed**: proprietary |
| netcoredbg (Samsung) | MIT — the .NET debugger to use |
| vscode-js-debug | MIT — JS / TS / browser debugging |
| dotnet/diagnostics (trace, counters, gcdump) | MIT — .NET profiling |
| JetBrains dotTrace / dotMemory, Visual Studio profiler | **Not allowed**: proprietary |
| Visual Studio Build Tools | Do not bundle; use if installed, verify license terms |
| Icon sets | MIT sets only, with attribution |

## 10. Bestiaire integration

- **Gitsune**: git status in explorer and gutter, blame, "open in Gitsune";
  shared git backend if Gitsune exposes one.
- **Kodama**: open `.http` files / OpenAPI specs in Kodama, or run them in place.
- **Datanuki**: connection strings detected in `appsettings.json` → "open in Datanuki".
- **Makeneko**: run a Makeneko build script as a task.
- **Kagiryu**: fetch secrets for run configurations without writing them to disk.

## 10b. Built-in connectors: Jira, GitHub, Confluence

These are the team's daily tools (tasks, source code, documentation/specs),
so they ship **built-in**, not as plugins. They are the only network features
besides updates and opt-in AI, and each is disabled until configured.

### Reuse from Inkoi and Gitsune (do not rewrite)
- **Inkoi** holds the most advanced connectors of the suite: **Jira, Confluence,
  Webhooks**, and an early **GitHub** connector. **Gitsune** also has a Jira
  connector, less advanced.
- Step 1: compare the Jira implementations of Inkoi and Gitsune, keep Inkoi's as
  the base and merge anything Gitsune does better.
- Step 2: extract the result (Jira, Confluence, Webhooks, GitHub) into a
  **shared Bestiaire connectors package**, consumed by Inkoi, Gitsune and Baku.
  Baku adds UI and workflows, never a second connector.
- The team uses **Jira Cloud and Confluence Cloud**: test against Cloud first;
  Data Center support comes with the shared package.
- **GitHub**: complete Inkoi's early connector in the shared package. Gitsune
  remains the git reference app: where a feature already lives in Gitsune
  (history, branches, rich diff), Baku hands off to it ("open in Gitsune")
  instead of duplicating it.
- **Webhooks**: available to Baku for outgoing notifications (e.g. build or test
  run finished, task failed), configured per workspace.

### Common foundations
- Connector abstraction (auth, pagination, rate limiting, caching, offline read
  of cached items) lives in the shared package, so others (GitLab, Azure DevOps,
  Linear…) can be added later for the whole suite.
- Credentials in the OS keychain (or Kagiryu), never in workspace files.
- Workspace binding: a workspace knows its Jira project(s), GitHub repository
  and Confluence space(s).
- **Cross-linking everywhere**: Jira keys (`PROJ-123`), GitHub refs (`#42`) and
  Confluence links detected in code comments, commits, branch names, Markdown
  and logs become clickable and show a hover card.
- Remote content is untrusted: Confluence/Jira HTML is sanitized before display.
- AI: Jira/Confluence content is company data — never sent to a remote model
  without the explicit opt-in described in §8.

### Jira
- Auth: Jira Cloud (email + API token, or OAuth 2.0 3LO) and Jira Data Center
  (Personal Access Token).
- "My work" panel: assigned issues, current sprint, saved JQL filters.
- Issue detail view: description, comments, sub-tasks, linked issues, attachments.
- Actions: transition status, comment, assign, log work, create issue/sub-task
  from a selection or a TODO comment.
- **Start work on an issue**: creates the branch (naming template, e.g.
  `feature/PROJ-123-short-title`), moves the issue to "In Progress".
- Current issue shown in the status bar; key prefilled in commit messages.

### GitHub
- Auth: OAuth device flow (no client secret on the desktop) or Personal Access Token.
- Pull requests: list, checkout, review in the diff viewer with inline comments,
  approve / request changes, merge; CI checks status.
- Issues: list, view, comment, create; Actions runs and logs (rendered by the
  log engine).
- Completes Inkoi's early connector in the shared package (see above); Inkoi
  and Gitsune gain the same GitHub features.

### Confluence
- Auth: same Atlassian credentials as Jira (Cloud token or Data Center PAT).
- Search the configured spaces, read pages inside Baku (rendered, sanitized),
  page tree per space, recently viewed.
- Open the spec linked to the current Jira issue in a side panel.
- **Markdown ↔ Confluence**: publish or update a Markdown file as a page
  (conversion to Confluence storage format, attachments, Mermaid rendered as images);
  import a page as Markdown.
- Pages usable as AI context (with the §8 opt-in rules).

## 11. Non-functional requirements

- Cold start to interactive editor < 1 s (excluding language server warm-up).
- Keystroke-to-render: main-thread work per keystroke < 16 ms (p95) and the change painted
  within the next two frames (≤ 33 ms p95 at 60 Hz). A strict < 16 ms end to end is not
  measurable: a keystroke waits for the next display refresh even on an empty page (decided
  2026-11-02, #41).
- Opening a 100-project solution: explorer visible < 2 s, intelligence progressive.
- Idle memory footprint well below Rider / Visual Studio (measure and track in CI).
- Accessibility: high-contrast themes, hard focus, keyboard-only operation,
  screen reader support (WCAG 2.2 AA).
- Localization: French (source), English, Serbian, changelog included.

## 12. Roadmap

**MVP (daily-driver for reading and editing)**
Workspace (folder / sln / slnx) in main tabs, solution explorer with icons, editor with tabs,
lexical + semantic syntax highlighting, C# + TS language servers (completion,
diagnostics, definition, implementation, usages), native Markdown with preview,
global search, terminal, .NET build + Error List, npm tasks, colored output panels.

**v1 (replace Rider for daily work)**
Debugging (.NET + JS/browser, compound sessions), run configurations,
structured log rendering (Loggy engine), Jira, Confluence (reading), GitHub and
Webhooks through the shared connectors package (from Inkoi), rename,
code actions, search everywhere, keymap presets, tests runner, Angular language
server, AI chat panel, Bestiaire integrations (Gitsune first), project properties window
and solution editing (projects, solution folders; decided 2026-11-02, #33, #34), NuGet
package manager for .NET and .NET Framework (moved from v2, #35), framework retargeting of
the whole solution (#36), plugin API (ADR 0010) with CodeQL and SonarQube as its first
plugins (#52) and Jira / Confluence / GitHub / webhooks as built-in plugins (#49), unit test
explorer (#45, #47), project dependency, class and usage diagrams (#54), spec coverage review
(#64: Confluence pages and Jira issues as AI context through the plugins' `aiContext`, then a
review of the branch's code against their requirements, with `file:line` evidence).

**v1.x**
Markdown → Confluence publishing, live preview of React and Angular
components with a props grid (#39). (.NET live counters moved to part 2, P2-M3.)

**Part 2** (accepted 2026-11-03, in this order: [part 2 plan](part2-plan.md), section 7;
decisions recorded in ADRs 0011 to 0018)

1. **P2-M1**: test coverage (MVP and diff coverage); decompiled sources through Roslyn LS.
2. **P2-M2**: Entity Framework manager, read: discovery, model probe, model view, ER diagram,
   migrations panel, scaffold.
3. **P2-M3**: CPU profiling (.NET, Node, browser), .NET live counters, open profile files.
4. **P2-M4**: OpenTelemetry: run with telemetry, trace list, automatic instrumentation,
   endpoint statistics, OTLP metrics, service map, span → code.
5. **P2-M5**: memory: GC heap snapshots and comparison, Node heap snapshots, then full dumps.
6. **P2-M6**: mini-Kodama: `.http` files, Kodama collections, endpoints explorer and lenses,
   assertions as tests, trace link (after Kodama's merge).
7. **P2-M7**: Entity Framework manager, model creation and editing (EF Core code, EF6 EDMX,
   update from database, class generation).
8. **P2-M8**: decompilation, full: assembly explorer, decompiled debugger frames; spike on
   breakpoints in decompiled code.

**Part 3** (accepted 2026-11-04: [embedded boards plan](embedded-plan.md), section 7;
decisions recorded in [ADR 0019](adr/0019-embedded-boards.md))

1. **E-M1**: sketches and boards: arduino-cli, board and port detection, Verify, Upload,
   compiler errors in the Error List, cores on demand, C / C++ grammars.
2. **E-M2**: serial monitor and plotter, serial output as a log source, USB devices and hotplug.
3. **E-M3**: language intelligence for `.ino` / `.cpp` (arduino-language-server, clangd),
   library manager, examples, formatting.
4. **E-M4**: debugging through probe-rs's DAP server, `arduino-cli debug` fallback.

**v2**
Hot Reload, inline AI completions, multi-window, refactorings beyond LSP, additional
connectors. (Full profiling and decompilation moved to part 2.)

## 13. Open decisions

1. Editor component: **Monaco** (richest IDE features, mature LSP client) vs
   **CodeMirror 6** (lighter, faster, more work). Prototype both on a large file.
2. Highlighting: TextMate grammars vs Tree-sitter.
3. Ship language servers inside the installer vs download on first use.
4. Shared Bestiaire packages (UI kit, AI layer, connectors from Inkoi/Gitsune,
   git backend, Loggy log engine): extraction order and repository layout
   (monorepo vs shared packages published from each app).
5. Split of GitHub features between Baku and Gitsune (what Baku shows inline,
   what it hands off).
6. Markdown → Confluence conversion fidelity (macros, panels, code blocks).
