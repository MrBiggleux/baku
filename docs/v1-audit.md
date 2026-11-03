# v1 audit (2026-11-03)

Comparison of the specification (§1–§12 with its amendments) and of issues #1–#70 with the code
of `claude/friendly-franklin-487tim`. Sizes: S, M, L. Outline (#70) and Angular tests (#48) were
in progress and are left out. Every issue is still open because nothing is merged into `main`
yet; this list keeps only real gaps.

## A. Missing v1 features

| #   | Spec | Gap                                                                                                                                      | Size |
| --- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| A1  | §10  | Gitsune integration: git status in the explorer and gutter, blame, "Open in Gitsune" (hand-offs only copy text today)                    | L    |
| A2  | §10  | Other suite integrations: Kodama (`.http`, OpenAPI), Datanuki (connection strings), Makeneko (build scripts as tasks), Kagiryu (secrets) | L    |
| A3  | §4   | HTML / CSS / SCSS / JSON language servers (vscode-langservers-extracted)                                                                 | M    |
| A4  | §5   | Replace in files with preview and per-occurrence selection                                                                               | M    |
| A5  | §4   | Split editor views and real pinned tabs                                                                                                  | M–L  |
| A6  | §4   | Manual language override per file                                                                                                        | S    |
| A7  | §4   | Markdown editing helpers: tables, list continuation, paste image, link completion                                                        | M    |
| A8  | §4   | Markdown diagnostics: broken links and anchors, markdownlint                                                                             | M    |
| A9  | §4   | Markdown export to HTML                                                                                                                  | S    |
| A10 | §7   | Terminal: splits, search in buffer, clickable file paths, default shell per workspace                                                    | M    |
| A11 | §6   | .NET "Run" without debugging                                                                                                             | S–M  |
| A12 | §6   | Target framework selector for builds                                                                                                     | S    |
| A13 | §6b  | Run to cursor, set next statement                                                                                                        | S–M  |
| A14 | §6b  | Exception breakpoints per exception type                                                                                                 | M    |
| A15 | §6b  | Just My Code toggle (hard-coded on)                                                                                                      | S    |
| A16 | §3   | Open editors restored per workspace                                                                                                      | S–M  |
| A17 | §3   | Configurable exclusions (supported by the core, no setting)                                                                              | S    |
| A18 | §3   | Renaming a `.cs` file renames its type                                                                                                   | S–M  |
| A19 | §8   | AI exclusion list (`.env`, secrets in `appsettings.*`, user secrets)                                                                     | S    |
| A20 | §10b | GitHub sign-in by device code (needs an OAuth app)                                                                                       | S    |
| A21 | §10b | Jira: log work, create from a selection or a TODO, sprint, issue in the status bar, key in commit messages, sub-tasks and attachments    | M    |
| A22 | §10b | Confluence: page tree per space, recently viewed, the current issue's spec in a side panel                                               | M    |
| A23 | §10b | Cross-links: GitHub `#n` and Confluence links; links in Output, logs and Markdown preview                                                | M    |
| A24 | §10b | Workspace bound to Jira projects and Confluence spaces                                                                                   | S    |
| A25 | §5   | "Settings" category in Search everywhere                                                                                                 | S    |
| A26 | §10b | Webhook on a failed task                                                                                                                 | S    |
| A27 | §4   | Formatting with Prettier or `dotnet format` (`.prettierrc` ignored today)                                                                | S–M  |
| A28 | §4   | `.env` and PL/SQL file types                                                                                                             | S    |
| A29 | §4   | Minimap setting                                                                                                                          | S    |
| A30 | §11  | Idle memory measured in CI                                                                                                               | S–M  |

## B. Unfinished or stubbed

| #   | Gap                                                                                                 | Size    |
| --- | --------------------------------------------------------------------------------------------------- | ------- |
| B1  | Markdown preview: workspace images other than SVG show a placeholder (`markdown/enhance.ts`)        | S       |
| B2  | Legacy ASP.NET (IIS Express), Docker and WSL launch profiles are not launched                       | M       |
| B3  | Signed updates only when `BAKU_UPDATE_PUBKEY` is compiled in (bestiaire#8 done on the website side) | S (ops) |
| B4  | Loginu's .NET companion not bundled; no flame graph for the profiler                                | M       |
| B5  | "Unload project" in the explorer                                                                    | S       |

## C. Bugs and inconsistencies

| #   | Severity | Issue                                                                                                                                         |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Low–Med  | Help "Getting started" still says the code editor comes later                                                                                 |
| C2  | Low      | Help "Search" says results select the file in the explorer and that replace comes next                                                        |
| C3  | Low      | Help "Panels" lists milestones M1–M3 and only 7 of 19 panels                                                                                  |
| C4  | Low      | Help "Panels": the "Shortcuts" item is duplicated                                                                                             |
| C5  | Med      | Help says a legacy ASP.NET app can be debugged by attaching: netcoredbg only supports CoreCLR, so .NET Framework processes cannot be debugged |
| C6  | Low      | Hard-coded fallback accent colour in `SettingsDialog.tsx`                                                                                     |

## D. Only checked in the demo engine

- The real Loginu .NET companion (B4).
- C# class and usage diagrams against the real Roslyn server (only TypeScript has a real test).

## E. Documented limits worth an issue

- NuGet `packages.config`: content files, `install.ps1`, `.xdt` transforms, cleanup of `packages/`.
- Retarget: no SDK-style conversion, no `app.config` / `web.config` update, no workloads.
- Build diagnostics read from the console text rather than a structured MSBuild logger.
- Loginu ignores the path given on its command line (cross-repo issue in Loginu).
- Plugins: no catalogue, no signature.
- Performance: baseline from a CI runner, Roslyn LS and idle memory measured.
- .NET Framework debugging is impossible with netcoredbg (decision and documentation, see C5).
- Razor / cshtml intelligence (outside the MVP, spec review §1.4): tracking issue.
- Notification centre: no front-end log on disk.

## F. Complete as far as audited

Workspace and main tabs, explorer (views, menus, nesting, references, attached roots), editor
(Monaco, TextMate and semantic tokens, whitespace and indentation, translated UI), Markdown
preview, language servers (C#, TypeScript, Angular, rename, code actions, formatting),
navigation and keymaps, find in files (without replace), output and logs (ANSI, structured,
sources, traces), tasks and builds (npm, .NET, .NET Framework, process lifetime), debugging
(.NET, JS, compound sessions, attach), tests (.NET and JS, JS debugging), .NET tooling
(properties, solution editing, NuGet, retarget, resx and settings editors), plugins (host, API,
CodeQL, SonarQube, Jira, Confluence, GitHub, webhooks), AI (chat, edits, tools, spec coverage),
diagrams and templates, shell (dock with auto-hide, notifications, themes, i18n), tools manager,
updater, CI and performance workflows; the UI ↔ engine contract is aligned.
