# Architecture

See the overview in [specification §2](specification.md#2-architecture-overview).

```
src/                 React UI (zustand stores, components, lib)
  lib/backend/       contract with the engine: index.ts (interface), tauri.ts, demo.ts
  lib/themes.ts      list of the themes; colours in styles/themes.css (--syn-*, --editor-*)
  hooks/useTheme.ts  applies theme, contrast, motion, focus, density and text size on <html>
  i18n/              translations: engine.ts (createI18n), index.ts (useT, t, useLocale),
                     errors.ts (describeError), locales/{fr,en,sr}/<zone>.ts
  store/settings.ts  appearance and general settings (persisted: baku.settings)
  lib/docking.ts     docking model (zones, groups of tabs, pure and generic over panel ids)
  lib/panels.ts      Baku panel ids and default layout (DEFAULT_DOCKING)
  store/layout.ts    docking and zone sizes (persisted: baku.layout, createLayoutStore)
  store/drag.ts      pointer drag and drop (never HTML5 drag and drop: Tauri intercepts it)
  components/dock/   Dock (zones around the centre slot, tabs, drop guides), PanelsMenu,
                     panels.tsx (registry: title, icon, component), DockMenu (local menu)
  components/        shared UI kit: Select / Combobox, Menu (ContextMenu), Modal, ConfirmHost,
                     Toasts, NotificationCenter, TooltipLayer (`data-tip`), Splitter,
                     CommandPalette, ui.tsx (Switch, Segmented, Setting, Field, Kbd, Keys…);
                     styles in styles/kit.css, texts in the `ui` locale zone
  lib/commands.ts    command registry (palette, shortcuts: hooks/useCommandShortcuts.ts)
  lib/shortcuts.ts   named shortcuts (SHORTCUTS), overridable by a preset (useShortcutBindings)
  lib/confirm.ts     askConfirm (promise), shown by components/ConfirmHost.tsx
  store/toasts.ts    notify, attempt, withProgress; history in store/notifications.ts
  store/updates.ts   update checks (persisted: baku.updates); UI in components/updates/
crates/baku-core/    Rust engine, no Tauri: workspace, solution parsing, search, tasks
src-tauri/           Tauri commands, plugins, window; updater.rs (updates from the Bestiaire
                     website, docs/SIGNATURE.md)
scripts/publication.mjs  local publication (shared by the suite, kept identical, in French)
  store/terminal.ts  terminals per main tab (killed with it); components/terminal/: light
                     TerminalPanel, lazy TerminalView + sessions.ts (xterm.js, out of start-up)
crates/baku-core/    Rust engine, no Tauri: workspace, solution parsing, search, tasks,
                     shells.rs (shell detection per OS)
src-tauri/           Tauri commands, plugins, window; terminal.rs (portable-pty, coalesced
                     `baku://terminal` events)
vendor/bestiaire/    shared Bestiaire packages (git submodule, ADR 0004) — to come
dotnet/              .NET workspace host (sidecar): Baku.WorkspaceHost (+ tests), Baku.sln
crates/baku-core/src/dotnet/  dotnet lookup, JSON-RPC client, host process, evaluation cache
src-tauri/src/dotnet_host.rs  one host per main tab, dotnet_* commands
src/store/dotnet.ts  SDK status and MSBuild evaluations per tab (Dependencies in the explorer)
crates/baku-core/src/watch.rs  file watcher (notify): per-folder on Linux (ignored folders left
                     out), batches of 300 ms (2 s at most), changed files and directories
src-tauri/src/watch.rs  one watcher per main tab, watch_start / watch_stop, `baku://fs` events
src/store/fsWatch.ts follows the tabs, dispatches the batches: explorer listings, search
                     "outdated" hint, open documents (src/editor/: reload or notice)
crates/baku-core/src/tools.rs  tools downloaded on first use (ADR 0003): SHA-256, atomic
                     unpacking (zip / nupkg / tar.gz), offline bundle import
crates/baku-core/src/lsp/  LSP client: server process and documents (server.rs), servers per
                     tab and language with restart (manager.rs), Roslyn LS (roslyn.rs)
src-tauri/tools.json pinned tools (version, URL, size, SHA-256 per platform), compiled in
src-tauri/src/lsp.rs lsp_* and tools_* commands, starters, `baku://lsp` events
src/editor/lsp.ts    Monaco bridge: providers, markers, semantic tokens (semantic.ts),
                     conversions (lspConvert.ts); src/store/lsp.ts: status bar state
scripts/tools-bundle.mjs  offline bundle (`npm run tools:bundle`)
```

## Language servers (issues #24–#26)

- **Tools** (ADR 0003): `src-tauri/tools.json` pins each tool (version, licence, entry point,
  required .NET runtime) and, per platform, the archive's URL, size and SHA-256. On first use
  `ToolStore::ensure` streams the archive to a temporary file while hashing it (progress in the
  status bar, cancellable between chunks), refuses any size or digest mismatch
  (`tool-checksum`), unpacks the `root` folder of the archive (paths leaving the folder
  refused, links ignored) into a temporary folder, writes a marker file last and renames the
  folder to `<app data>/tools/<name>/<version>/`. The **offline bundle** is a stored zip of the
  original archives (`<name>-<version>-<platform>.<ext>`, `npm run tools:bundle`): importing it
  goes through the same digest check, so a bundle can only install what the manifest pins.
- **Servers** (ADR 0009): one process per main tab and language, started by the first
  document of that language (`lsp_open`, never at start-up), restarted after a crash (1, 2, 4,
  8 s; failed after five crashes in three minutes), stopped with the tab and when Baku exits.
  The JSON-RPC client is the workspace host's (`dotnet/rpc.rs`) with a handler for the
  server's own requests (`workspace/configuration`, progress tokens, registrations, refreshes).
- **Documents**: the bridge sends `didOpen` with the text of the Monaco model, then the changes
  of each animation frame as incremental `didChange`, one call after the other; a request
  carries the version it was made on and the engine waits for it. Diagnostics are **pulled**
  (`textDocument/diagnostic`, 300 ms after the last change, all open documents when the server
  asks or has loaded the projects) or taken from `publishDiagnostics`.
- **Contract**: requests go through as LSP JSON (`lsp_request`, `textDocument/…` and
  `completionItem/resolve` only); the engine adds the document URI and a relative `path` next
  to every URI of the answer, so the UI never parses URIs. Conversions to Monaco are pure
  (`lspConvert.ts`, tested); semantic tokens are mapped onto Baku's token types so that they take
  the `--syn-*` colours (`semantic.ts`); places in files that are not open are read into
  read-only models for the peek views, and "go to" opens them through `openLocation`.
- **C#**: Roslyn LS (`roslyn-language-server.<rid>` on nuget.org, MIT) runs as
  `dotnet Microsoft.CodeAnalysis.LanguageServer.dll --stdio --telemetryLevel off …` in the
  workspace root; Baku sends `solution/open` or `project/open` (`--autoLoadProjects` for a
  folder) and shows the server as ready on `workspace/projectInitializationComplete`. It needs
  a .NET 10 runtime (`dotnet-runtime-missing` otherwise, checked before downloading). Quirks:
  `crates/baku-core/src/lsp/roslyn.rs`; timings: docs/performance.md.

## .NET workspace host (sidecar)

The explorer has two stages (ADR 0008, spec review §1.2). The Rust core parses `.sln`, `.slnx`
and project files at once (`crates/baku-core/src/workspace/`); the **.NET workspace host**
(`dotnet/Baku.WorkspaceHost`, C#) then evaluates the projects with the MSBuild of the installed
.NET SDK, and the explorer fills in the Dependencies node and the target frameworks.

- **Process**: `dotnet Baku.WorkspaceHost.dll`, framework-dependent, `net8.0` with
  `RollForward=LatestMajor` (ADR 0007): the host runs on the newest installed runtime, as the
  MSBuild of a newer SDK requires. MSBuild is located by `Microsoft.Build.Locator` (registered
  before any MSBuild type is loaded; `global.json` of the workspace honoured, since the host is
  started in the workspace root) and never shipped. Built by `npm run dotnet:build` into
  `src-tauri/resources/dotnet/` (not tracked), bundled by Tauri as the `dotnet/` resource.
- **Lifetime** (ADR 0009): one host per main tab, started on the first evaluation of the tab
  (never at start-up: the UI asks 600 ms after a workspace opens), restarted if it died or if
  the tab shows another workspace, stopped when the tab closes (`dotnet_stop`) and when Baku
  exits (`RunEvent::Exit`). The host also exits when its stdin closes.
- **Protocol**: JSON-RPC 2.0 over stdin / stdout with LSP framing (`Content-Length: n\r\n\r\n`
  then n bytes of UTF-8 JSON). Stdout carries protocol messages only; logs go to stderr, whose
  last lines Baku keeps for error reports. Hand-written on both sides (`Protocol/` in C#,
  `dotnet/rpc.rs` in Rust): five methods do not justify StreamJsonRpc's dependencies and
  start-up cost, and the framing is the one Baku's LSP client will use anyway.

| Method                 | Parameters                                                             | Result                                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialize`           | `{ processId? }`                                                       | `{ hostVersion, runtimeVersion, msbuild?: { version, sdkVersion, path }, msbuildError? }`                                                                                                                     |
| `solution/load`        | `{ path }`                                                             | `.sln` / `.slnx` through Microsoft.VisualStudio.SolutionPersistence: `{ format, folders[{ path, name, parent?, files }], projects[{ path, name, typeId?, parent? }], buildTypes, platforms, configurations }` |
| `project/evaluate`     | `{ path, configuration?, platform?, targetFramework?, solutionPath? }` | One evaluated project (below)                                                                                                                                                                                 |
| `project/evaluateMany` | `{ projects: [same], configuration?, platform?, solutionPath? }`       | `{ projects: [...], durationMs }`, in request order; a failing project has `error` and does not fail the batch                                                                                                |
| `shutdown`, `exit`     | —                                                                      | As in LSP; `$/cancelRequest { id }` cancels a request (error `-32800`)                                                                                                                                        |

An evaluated project has `sdk`, `targetFramework` (inner evaluation or single target),
`targetFrameworks`, `outputType`, `assemblyName`, `rootNamespace`, `langVersion`, `nullable`,
`packageReferences` (`name`, `version` from `VersionOverride`, `Version` or the central
`PackageVersion`, `central`, `implicit`), `projectReferences`, `items` (Compile / None / Content
counts; absent for the outer evaluation of a multi-targeted project, where the SDK defines no
default items), `imports` (files outside the SDK and the NuGet cache) and `durationMs`. Paths
are relative to the solution directory with `/` separators. Error codes: `-32001` MSBuild not
found, `-32002` unreadable solution, standard JSON-RPC codes otherwise.

- **Batches**: `project/evaluateMany` uses one `ProjectCollection` and one shared
  `EvaluationContext` per request (imports and SDK resolution parsed once per batch), evaluated
  in parallel (up to 8 at a time). The UI sends a first batch of 8 projects, then batches of 32, so that the tree fills in
  progressively.
- **Cache**: `EvaluationCache` (`crates/baku-core/src/dotnet/cache.rs`) keeps one JSON file per
  project under the app cache directory (`msbuild/`), valid while the project file, the
  `Directory.Build.*` / `Directory.Packages.props` / `global.json` of every parent directory,
  the imports reported by the host and the SDK folder keep their modification times. Reopening
  a solution shows its dependencies without starting the host.
- **Errors**: `dotnet-sdk-missing` (no `dotnet`, or MSBuild not found), `dotnet-host-missing`
  (DLL not installed), `dotnet-host-failed` (exit, protocol error; detail = stderr), `timeout`
  (60 s + 10 s per project). Without an SDK, the explorer keeps the fast stage and the status
  bar says “.NET SDK not found”.

## Provenance

Code taken from other apps of the suite (copied with a provenance header until it moves to the
shared packages).

| Module                                                                                                                                           | From                                                                                   | Differences                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/check-bundle.mjs`, `vite.config.ts` chunking, ESLint and Prettier configuration                                                         | Gitsune `ae9906a`                                                                      | English messages, Tauri import restricted to `backend/tauri.ts`                                                                                                                                                                                        |
| Backend contract pattern (`src/lib/backend/`)                                                                                                    | Gitsune `ae9906a`                                                                      | —                                                                                                                                                                                                                                                      |
| i18n engine `src/i18n/engine.ts` (`createI18n`, typed keys, plurals)                                                                             | Inkoi `d5ddf2a` (`src/bestiaire/i18n/`)                                                | English comments; in `src/i18n/` until the shared packages exist                                                                                                                                                                                       |
| `src/i18n/{index,languages,errors}.ts`, `i18n.test.ts`                                                                                           | Gitsune `ae9906a`, Inkoi `d5ddf2a`                                                     | Built on `createI18n`; language in the settings store; `describeError(error, t)` with a short variant without subject (`errors.bare`)                                                                                                                  |
| `src/store/settings.ts`                                                                                                                          | Gitsune `ae9906a`, Makeneko `08ae795`                                                  | Appearance and general fields only; `textScale`, `strongFocus` from Makeneko; IDE row heights; key `baku.settings`                                                                                                                                     |
| `src/styles/themes.css`, `src/lib/themes.ts`, `themeName.ts`, `themes.test.ts`                                                                   | Gitsune `ae9906a`, Makeneko `08ae795` (Visual Studio palettes)                         | Baku lavender palettes; `--syn-*` extended to TextMate scopes and `--editor-*` chrome in every palette; no `--source-*`; tests of every variable and of the editor contrasts                                                                           |
| `src/hooks/useTheme.ts`                                                                                                                          | Gitsune `ae9906a`, Makeneko `08ae795`                                                  | `data-focus`, `data-density`, text size through `backend.setZoom`                                                                                                                                                                                      |
| `src/styles/app.css` (base rules)                                                                                                                | Gitsune `ae9906a`, Makeneko `08ae795`                                                  | Generic rules only; stronger focus and forced colours from Makeneko                                                                                                                                                                                    |
| `src/lib/docking.ts`, `docking.test.ts`                                                                                                          | Makeneko `08ae795`, Loginu `d1cbe0a`                                                   | Generic over the panel ids (`Docking<P>`, app ids in `lib/panels.ts`); `balanced` / `groupShare` from Makeneko; `closeGroup`, `togglePanel`, `panelShown` and `hidden` fixes from Loginu; no legacy formats                                            |
| `src/store/layout.ts`, `layout.test.ts`                                                                                                          | Makeneko `08ae795`, Loginu `d1cbe0a`                                                   | `createLayoutStore` factory; docking and zone sizes only (Loginu's minimums, no fixed maximum); key `baku.layout` v1; `mergeLayout` instead of the legacy migrations                                                                                   |
| `src/store/drag.ts`, `src/components/DragGhost.tsx`                                                                                              | Makeneko `08ae795`, Loginu `d1cbe0a`                                                   | Makeneko's version (accepts, preview, auto-scroll, hold) with the `panel` kind only; surfaces without `accepts` take everything; `pointercancel`; CSS fade instead of `motion`                                                                         |
| `src/components/dock/` (`Dock`, `PanelsMenu`, `panels`), `src/styles/dock.css`                                                                   | Loginu `d1cbe0a`, Makeneko `08ae795`                                                   | Centre slot; mounted panes (Makeneko); keyboard tabs, tab menu (Shift+F10) and handles; local `DockMenu` until the UI kit's menu; placeholders; forced colours                                                                                         |
| `src/components/Select.tsx`, `src/lib/listbox.ts` (+ test)                                                                                       | Gitsune `ae9906a` (identical in Makeneko `08ae795`, Loginu `d1cbe0a`, Inkoi `d5ddf2a`) | English comments                                                                                                                                                                                                                                       |
| `src/components/Menu.tsx`, `src/lib/contextMenu.ts`                                                                                              | Inkoi `d5ddf2a` (`src/bestiaire/`), Gitsune `ae9906a`                                  | Keyboard opening and focus return from Inkoi; Gitsune class names; named shortcuts shown for the system                                                                                                                                                |
| `src/components/Modal.tsx`, `src/hooks/useModalSize.ts` (+ test)                                                                                 | Inkoi `d5ddf2a`, Loginu `d1cbe0a`, Gitsune `ae9906a`                                   | Focus trap from Inkoi; icon, `modal-body`, maximise and remembered size (`baku.modal.<key>`); translated labels; `aria-labelledby`                                                                                                                     |
| `src/lib/confirm.ts` (+ test), `src/components/ConfirmHost.tsx`                                                                                  | Inkoi `d5ddf2a`                                                                        | Default cancel label translated                                                                                                                                                                                                                        |
| `src/components/TooltipLayer.tsx`                                                                                                                | Loginu `d1cbe0a`                                                                       | Escape hides the tooltip; kept in the window horizontally                                                                                                                                                                                              |
| `src/store/toasts.ts`, `src/store/notifications.ts`, `src/lib/notifications.ts` (+ tests), `src/components/Toasts.tsx`, `NotificationCenter.tsx` | Gitsune `ae9906a`                                                                      | Generic (`source` instead of a repository, no Git progress events, no logs folder); relative times with `Intl`; no OS notifications                                                                                                                    |
| `src/components/Splitter.tsx`                                                                                                                    | Gitsune `ae9906a`, Makeneko `08ae795`                                                  | Size and bounds passed as props (no layout store)                                                                                                                                                                                                      |
| `src/components/ui.tsx` (`Switch`, `Segmented`, `Setting`, `Field`, `Spinner`, `Empty`, `Kbd`, `Keys`)                                           | Gitsune `ae9906a`, Makeneko `08ae795` (`Keys`)                                         | Generic controls only; `Segmented` as a radio group                                                                                                                                                                                                    |
| `src/lib/shortcuts.ts` (+ test)                                                                                                                  | Makeneko `08ae795`                                                                     | Baku shortcuts; overrides for presets (#28); physical key `code`                                                                                                                                                                                       |
| `src/components/CommandPalette.tsx`, `src/lib/commands.ts` (`fuzzyScore`, + test)                                                                | Gitsune `ae9906a`                                                                      | Generic command registry instead of built-in Git actions; accents and camelCase humps in the scoring                                                                                                                                                   |
| `src/styles/kit.css`                                                                                                                             | Gitsune `ae9906a`, Loginu `d1cbe0a`, Inkoi `d5ddf2a`                                   | Theme variables only (`--scrim` added to the families for backdrops)                                                                                                                                                                                   |
| `src/help/{types,index}.ts`, `help.test.ts`, `src/components/help/{HelpDialog,Inline,ReleaseNotes}.tsx`, `helpText.ts`, `src/styles/help.css`    | Gitsune `ae9906a`                                                                      | Baku topics (content in `src/help/{fr,en,sr}.ts`); texts of the dialog in the `help` locale zone; shortcut table with `<Keys>`; dialog and texts loaded with `React.lazy`; forced colours                                                              |
| `src/lib/releaseNotes.ts` (+ test), `src/store/onboarding.ts`, `src/store/help.ts`                                                               | Gitsune `ae9906a`                                                                      | English `CHANGELOG.md` is the original, translations in `src/help/changelog/{fr,sr}.md`; sections mapped by emoji to translated headings; key `baku.onboarding`; `loaded` flag for the lazy dialog                                                     |
| `src-tauri/src/updater.rs` (+ tests), `update_*` commands                                                                                        | Gitsune `ae9906a`                                                                      | App id `baku`, `BAKU_UPDATE_PUBKEY`; HTTP client without total timeout; progress through a Tauri channel; codes `network`, `timeout`, `update-*`                                                                                                       |
| `src/store/updates.ts`, `src/components/updates/` (`UpdateBadge`, `UpdateDialog`, `UpdateSettings`), `src/styles/updates.css`                    | Gitsune `ae9906a`                                                                      | Badge in the title bar (starts the checks, hosts the lazy window); window state in the store; plain-text notes; key `baku.updates`                                                                                                                     |
| `scripts/publication.mjs`, `scripts/lib/publication.mjs` (+ test)                                                                                | Gitsune `ae9906a` (shared by the six apps of the suite)                                | **Unchanged**, French comments included: the one exception to the English rule (identical in all apps); settings in package.json                                                                                                                       |
| `docs/SIGNATURE.md`                                                                                                                              | Gitsune `ae9906a`                                                                      | English; local publication instead of the release workflow; `.sig` not listed by the website yet                                                                                                                                                       |
| `scripts/dotnet-build.mjs`, resources entry `resources/dotnet/` of `tauri.conf.json`                                                             | Loginu `d1cbe0a` (`scripts/dotnet-bundle.mjs`)                                         | English; publishes the workspace host (`--no-self-contained`, no PDB); `npm run dotnet:build`                                                                                                                                                          |
| `crates/baku-core/src/watch.rs` (+ tests), `src-tauri/src/watch.rs`                                                                              | Gitsune `ae9906a` (`src-tauri/src/watch.rs`)                                           | No Git state, `.git` never watched; `.gitignore` through the `ignore` crate instead of libgit2; Baku exclusions (`node_modules`, `bin`, `obj`, `.vs`); changed directories reported; rescan = everything; keyed by main tab; generic core + Tauri glue |
