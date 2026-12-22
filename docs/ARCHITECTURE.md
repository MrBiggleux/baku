# Architecture

See the overview in [specification §2](specification.md#2-architecture-overview).

```
src/                 React UI (zustand stores, components, lib)
  lib/backend/       contract with the engine: index.ts (interface), tauri.ts, demo.ts
  lib/themes.ts      list of the themes; colours in styles/themes.css (--syn-*, --editor-*)
  hooks/useTheme.ts  applies theme, contrast, motion, focus, density and text size on <html>
  hooks/useSeason.ts occasion of the day for the "Seasons" themes (shared midnight clock)
  components/seasons/  animated sky, greeting and logo accessory of the "Seasons" themes
  i18n/              translations: engine.ts (createI18n), index.ts (useT, t, useLocale),
                     errors.ts (describeError), locales/{fr,en,sr}/<zone>.ts
  store/settings.ts  appearance, general and editor settings (persisted: baku.settings)
  lib/editorconfig.ts  `.editorconfig` parser and resolution (templates #55, editor #63)
  lib/textRules.ts   indentation, line ends, save rules, hidden symbols (#63); applied to the
                     Monaco models by src/editor/textRules.ts and index.ts
  lib/docking.ts     docking model (zones, groups of tabs, pinned or auto-hide groups, pure and
                     generic over panel ids)
  lib/panels.ts      Baku panel ids and default layout (DEFAULT_DOCKING)
  store/layout.ts    docking and zone sizes (persisted: baku.layout v2, createLayoutStore), flyout
                     of an unpinned panel (not saved)
  store/drag.ts      pointer drag and drop (never HTML5 drag and drop: Tauri intercepts it)
  components/dock/   Dock (zones around the centre slot, tabs, drop guides), AutoHide (edge
                     strips and flyouts of unpinned groups, #68), DockParts (pane, zone handle),
                     PanelsMenu, panels.tsx (registry: title, icon, component), DockMenu
  components/        shared UI kit: Select / Combobox, Menu (ContextMenu), Modal, ConfirmHost,
                     Toasts, NotificationCenter, TooltipLayer (`data-tip`), Splitter,
                     CommandPalette, ui.tsx (Switch, Segmented, Setting, Field, Kbd, Keys…);
                     styles in styles/kit.css, texts in the `ui` locale zone
  lib/commands.ts    command registry (palette, shortcuts: hooks/useCommandShortcuts.ts)
  lib/shortcuts.ts   named shortcuts (SHORTCUTS, chords), overridable by a preset (useShortcutBindings)
  lib/keymaps.ts     keymap presets (Baku, Rider, Visual Studio), scopes, conflicts, editor
                     commands; applied by store/settings.ts (keymap, keyOverrides), given to
                     Monaco by editor/keybindings.ts; Settings › Keymap (KeymapSettings.tsx)
  lib/confirm.ts     askConfirm (promise), shown by components/ConfirmHost.tsx
  store/toasts.ts    notify (notify.event: key events with an action, #68), attempt, withProgress;
                     history in store/notifications.ts, bell (NotificationCenter) in the status bar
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
vendor/bestiaire/    Bestiaire kit (git submodule, ADR 0004): `bestiaire-logparse` (Rust) and
                     `@bestiaire/log-render` (TS), see "Bestiaire kit" below
crates/baku-core/src/process.rs  tasks and builds: piped processes, output decoded by the kit
                     (`LineDecoder`, ANSI, build profiles), batches every 50 ms, kill tree
crates/baku-core/src/process/lifetime.rs  no child outlives Baku (#59): process trees, job
                     objects, watchdog, death signal (see "Process lifetime")
crates/baku-core/src/tasks.rs    npm / pnpm / yarn scripts of the package.json files, custom
                     tasks (`.baku/tasks.json`), `dotnet build | rebuild | clean` command line
src-tauri/src/process.rs  process_* / tasks_* / dotnet_build commands, `baku://process` events
src/store/output.ts  output channels per main tab (one per task, one for the builds)
crates/baku-core/src/logs.rs  structured logs (#57): documents of events (kit's decoder, facts,
                     filters, rows), followed files; loginu.rs: Loginu's executable
crates/baku-core/src/logs_view.rs  views of several sources (#60): files, folders, streams merged
                     by time, offsets, follower, traces; logs_ingest.rs: network reception (kit);
                     logs_dotnet.rs: Loginu's .NET companion (profiler, SQL capture)
src-tauri/src/logs.rs  logs_* and loginu_* commands, `baku://logs` events
src/components/logs/ structured log view (lazy): filters, virtualised table, details, exceptions;
                     Logs panel, Sources and Trace panes, .NET companion dialog (#60);
                     src/lib/logs/ (stack frames, jump to source, live batching, trace),
                     src/store/logView.ts, logIngest.ts, logSessions.ts
src/store/tasks.ts   tasks of each tab; src/store/build.ts: configuration, build, diagnostics
src/components/{output,tasks,build}/  Output panel (<LogLines> of the kit), Tasks panel and
                     editor, Error List, build items of the status bar
src/lib/diagnostics.ts, tasks.ts  diagnostics and locations of the output, task command lines
dotnet/              .NET workspace host (sidecar): Baku.WorkspaceHost (+ tests), Baku.sln
crates/baku-core/src/dotnet/  dotnet lookup, JSON-RPC client, host process, evaluation cache
src-tauri/src/dotnet_host.rs  one host per main tab, dotnet_* commands
src/store/dotnet.ts  SDK status and MSBuild evaluations per tab (Dependencies in the explorer)
crates/baku-core/src/additions.rs  "Add existing": files and folders copied into the workspace,
                     projects and loose files of a folder for the solution
crates/baku-core/src/watch.rs  file watcher (notify): per-folder on Linux (ignored folders left
                     out), batches of 300 ms (2 s at most), changed files and directories
src-tauri/src/watch.rs  one watcher per main tab, watch_start / watch_stop, `baku://fs` events
src/store/fsWatch.ts follows the tabs, dispatches the batches: explorer listings, search
                     "outdated" hint, open documents (src/editor/: reload or notice)
crates/baku-core/src/git/  Git state (#75, git2): info (branch, ahead / behind), status (whole,
                     or the paths of a batch), lines against HEAD, blame, Git directory watcher,
                     Gitsune detection; src-tauri/src/git.rs: git_* commands, `baku://git`
src/store/git.ts     Git state per tab, explorer decorations (src/lib/git/), editor gutter and
                     blame column (src/editor/git.ts), status bar item and dialogs (src/components/git/)
crates/baku-core/src/workspace/attached.rs  folders attached to a workspace (workspaces.json)
src/lib/locations.ts locations `@<id>/…` of the attached folders, `onDisk` for the engine
src/lib/attachActions.ts  attach, detach, rename the label of an attached folder
crates/baku-core/src/tools.rs  tools downloaded on first use (ADR 0003): SHA-256, atomic
                     unpacking (zip / nupkg / tar.gz), offline bundle import
crates/baku-core/src/lsp/  LSP client: server process and documents (server.rs), servers per
                     tab and key with restart (manager.rs), Roslyn LS (roslyn.rs),
                     typescript-language-server (typescript.rs)
crates/baku-core/src/node.rs  Node.js of the machine (PATH, usual folders, nvm, Volta), version check
src-tauri/tools.json pinned tools (version, URL, size, SHA-256 per platform), compiled in
src-tauri/src/lsp.rs lsp_* and tools_* commands, starters, `baku://lsp` events
src/editor/lsp.ts    Monaco bridge: providers, markers, semantic tokens (semantic.ts),
                     conversions (lspConvert.ts); src/store/lsp.ts: status bar state
src/editor/nls/      Monaco's own texts: French pack or Baku's Serbian table (sr.ts), set
                     before the editor chunk loads (WorkspaceCenter.tsx); English otherwise
scripts/tools-bundle.mjs  offline bundle (`npm run tools:bundle`)
crates/baku-core/src/dap/  debugging (DAP): client (client.rs), sessions with Baku's hit counts
                     and logpoints (session.rs), sessions per tab (manager.rs), launch profiles
                     (launch.rs), process list for attach (processes.rs)
src-tauri/src/debug.rs  debug_* commands, netcoredbg downloaded on first use, `baku://debug`
src/store/debug.ts   sessions per tab: build, launch, events, stack; store/breakpoints.ts;
                     store/run.ts (run without debugging), store/projectLoad.ts (unloaded
                     projects), lib/debug/exceptions.ts (exception settings, #73)
src/editor/debug.ts  glyph margin (breakpoints, current statement), hover evaluation, F9
src/components/debug/  toolbar of the title bar, Variables, Watch, Call Stack, Breakpoints,
                     Debug Console panels, breakpoint editor, process picker
src/lib/debug/       launch configuration, breakpoints, trees of values (pure, tested)
crates/baku-core/src/testing/  unit tests: test projects (detect.rs), source scan (scan.rs),
                     command lines (command.rs), `--list-tests` (listing.rs), reports (report.rs)
src-tauri/src/testing.rs  tests_discover / tests_list / tests_command / tests_results
src/store/tests.ts   tests of each tab: discovery, states, runs (build first, debug attach)
src/lib/tests/       tree rows, reports applied, lens lines, debug hooks (pure, tested)
src/components/tests/  Tests panel (lazy); src/editor/tests.ts: "Run | Debug | Coverage" lenses
crates/baku-core/src/testing/coverage.rs  coverage: collector policy, command lines, reports
crates/baku-core/src/git/branch.rs  lines changed on the branch (diff coverage)
src/store/coverage.ts  coverage of each tab: projects, by location, editor toggle, diff, export
src/lib/coverage/    rows, texts, HTML summary, collectors (pure, tested)
src/components/coverage/  Coverage panel (lazy); src/editor/coverage.ts: bands and line tints
packages/plugin-api/  `@baku/plugin-api`: manifest schema, types, protocol, worker boot (ADR 0010)
crates/baku-core/src/plugins/  manifests, permissions, registry, native sides, services, SARIF
src-tauri/src/plugins.rs  plugin host commands (permission checks, network, keychain, processes)
src/plugins/         UI host: workers, router, contributions, Findings panel, Settings › Plugins
examples/plugins/hello/  sample plugin (tests, demo, docs/plugins.md)
src-tauri/src/connectors/  services jira, confluence, github, webhooks of the built-in plugins
                     (#56): services.rs, settings.rs, migrate.rs (#49 → plugins), Actions logs
                     (actions_log.rs), repository of a workspace (repo.rs)
src/plugins/builtin/  sources of the built-in Jira, Confluence, GitHub and webhooks plugins,
                     bundled into src-tauri/resources/plugins/*/main.js (npm run plugins:build)
crates/baku-core/src/diagrams.rs  project files read for the dependency diagram (#54);
                     src-tauri/src/diagrams.rs: diagram_projects, files_save_base64 (PNG export)
src/lib/diagrams/    graph model, cycles, builders (projects, classes, usages over `LspPort`),
                     declarations read from the text, dagre layout (layout.worker.ts), exports;
                     src/store/diagrams.ts; src/components/diagrams/ (lazy window, view, list);
                     src/editor/diagrams.ts (editor menu), `diagramPort` in src/editor/lsp.ts
src/templates/       design pattern templates (#55): built-ins (patterns/<language>/<id>/:
                     template.json + .tpl files), editor snippets (snippets.ts)
src/lib/templates/   pure engine: placeholders and conditions (engine.ts), manifests, project facts
                     (context.ts), generation, DI registration sites and edits,
                     registry of the sources; workspace.ts reads them through the engine;
                     src/store/patterns.ts; src/components/templates/ (lazy dialog, diagram)
```

## Attached folders (issue #38)

Like Rider's "Attach Existing Folder": a folder outside the solution (the Angular or React `UI`
next to an API) joins the workspace of a tab.

- **Storage**: `baku_core::workspace::AttachedStore`, one JSON file in the configuration folder
  of Baku, `<app config>/workspaces.json` (`version`, then `workspaces` by path opened, each
  with its `attached` list of `{ id, name, path }`), keyed by the path of what was opened
  (`/` separators, without case on Windows). Never written into the user's `.sln` / `.csproj`.
  A damaged file reads as empty (opening a workspace never fails because of it); writes are
  atomic, other fields of an entry are kept. `workspace_open` returns the folders with the
  workspace (`Workspace.attached`); `workspace_save_attached` replaces the list. Demo:
  `localStorage` (`baku.demo.attached`), Contoso.Shop has `/demo/contoso-ui` attached by
  default.
- **Locations** (`src/lib/locations.ts`). **Decision**: the UI keeps addressing every file by
  one string relative to the workspace, and a file of an attached folder is written
  `@<id>/<path>` (`@ui/src/app/app.component.ts`, the root of the folder is `@ui`). So editor
  documents, explorer keys (`d:@ui/src`, `f:@ui/src/main.ts`), listings, search results,
  diagnostics, file watcher events and `openLocation` need no second field, and the path
  helpers (`parentOf`, `joinName`, `isInside`, `movedPath`) work unchanged. Only the engine calls
  translate a location: `onDisk(root, location)` gives `[absolute root, relative path]` (every
  file command already takes `root` + `path`), `relocate` brings returned paths back. A
  location is attached only when its first segment names a known folder (ids are random,
  `[A-Za-z0-9_-]`): a real `@types` folder stays an ordinary path. The known folders of every
  open tab are kept by `store/workspace.ts` (`setKnownFolders`), so that code knowing only the
  root (editor facade, Markdown images) resolves them too. `displayPath` shows the label instead
  of the id (tab tooltips, search results, tasks); "Copy relative path" copies the path relative
  to its own root. A move or paste between two roots is refused (`onDiskAll`).
  The rejected alternative, a `{ rootId, path }` object everywhere, would have changed every
  store key, memoised row prop and engine event for the same result.
- **Explorer**: the attached folders are roots of both views, in their order (key `d:@<id>`,
  kind `attached`, icon `folder-shared`, depth 0; issue #66, as Rider): after the solution row
  in the Solution view (shown when the solution is collapsed too), after the workspace folder in
  the Files view (`root:`). Their keys are the same in both views, so expanded folders and
  "reveal" (`revealInExplorer`, no `sln:` to open) carry over.
- **Empty area of the explorer** (issue #66, `components/explorer/emptyMenu.tsx`): a right click
  below the rows, or Shift+F10 / the Menu key with no selection (Escape clears it), opens the
  menu of the view: Solution view, Add (the solution's `addEntries` of `rowMenu.tsx`), Attach
  folder, Open in the Files view, Collapse all, sort order, Refresh; Files view, New file,
  pattern, New folder, Paste at the root, Attach folder, Refresh.
- **Watcher**: one engine watcher per root; an attached folder is watched with the key
  `<tab id>@<folder id>` (no change in `src-tauri/src/watch.rs`), its batches prefixed by
  `store/fsWatch.ts`.
- **Search**: one engine search per root (`searchRoots`), started together, results prefixed
  and merged after the workspace root's, summaries added up; an include glob `@<id>/…` ("Find
  in folder") searches that folder only.
- **Tasks**: `tasks_discover` on every root; an attached folder's scripts run in it.
- **Language servers**: a server runs in the main root of its tab; a document of an attached
  folder is sent by its absolute path (`serverPath`), and absolute paths of the answers and
  diagnostics inside an attached folder come back as `@<id>/…` locations (`fromServerPath`).
  Roslyn is not rooted on attached folders (their projects are not loaded: misc files). The
  TypeScript server is (issue #27): an attached folder with its own `tsconfig.json`,
  `jsconfig.json` or `package.json` gets its own server, key `typescript@<id>`, rooted in the
  folder; its documents are sent relative to it and its answers come back with the `@<id>/`
  prefix (`fromServerKeyPath`).

## Workspace trust (ADR 0023)

- **Core**: `baku_core::trust` keeps the decisions (`trust.json`, configuration folder) and
  `trust::require(folder)` refuses (`workspace-untrusted`) at every function that starts a program
  for a workspace. `tests/trust_guard.rs` lists the files that start programs without asking, each
  with its reason. Not installed (tests, benchmarks): everything is allowed.
- **Language servers** (`src-tauri/src/lsp.rs`): Roslyn, rust-analyzer, clangd and the Arduino server
  are refused; TypeScript and Angular run with Baku's own packages; HTML, CSS and JSON are unchanged.
- **UI**: `store/trust.ts` asks the engine about the root and the attached folders of each opened
  workspace; `TrustHost` shows the question, `TrustStatus` the restricted mode, `TrustSettings` the
  list. After a decision, the servers restart, the .NET host starts or stops and the tasks are read
  again. A refusal shown as a toast offers to review the trust.
- **Demo**: every workspace is trusted, except those of `localStorage['baku.demo.trust']`.

## Workspace names

- **Name in Baku**: `store/workspace.ts` keeps `aliases` (workspace path → name, persisted with the
  tabs in `baku.workspaces`), shown on the main tab (`WorkspaceTabs.tsx`, edited in place: double
  click, F2, menu, palette `workspace.rename`), the start page, the status bar and the workspace's
  home through `useWorkspaceName`; nothing is written to disk, an empty name removes the alias.
- **Solution file**: "Rename solution…" on the solution row (F2) edits the name without its
  extension (`RenameInput` `solution`), `renameSolution` (`lib/solutionActions.ts`) renames the
  `.sln` / `.slnx` through `renameEntry` (nested files offered), moves what is keyed by the
  workspace path (alias, recent entry, debug choice, AI history: `followRename`) and reads the
  workspace again from the new path in the same tab.
- **Edit as text**: the solution and project rows open their `.sln`, `.slnx` or `.csproj` in the
  editor; saving it goes through the file watcher (`followDotnetFiles`: the solution read again,
  the projects evaluated again).

## Language servers (issues #24–#27, #51)

- **Tools** (ADR 0003): `src-tauri/tools.json` pins each tool (version, licence, entry point,
  required .NET runtime or Node.js version) and, per platform (or `any` for an npm tarball), the archive's URL, size and SHA-256. On first use
  `ToolStore::ensure` streams the archive to a temporary file while hashing it (progress in the
  status bar, cancellable between chunks), refuses any size or digest mismatch
  (`tool-checksum`), unpacks the `root` folder of the archive (paths leaving the folder
  refused, links ignored) into a temporary folder (or its `into` subfolder:
  `node_modules/@angular/language-service`, for Node.js to resolve the package), writes a marker file last and renames the
  folder to `<app data>/tools/<name>/<version>/`. The **offline bundle** is a stored zip of the
  original archives (`<name>-<version>-<platform>.<ext>`, `npm run tools:bundle`): importing it
  goes through the same digest check, so a bundle can only install what the manifest pins.
- **Servers** (ADR 0009): one process per main tab and server key (the language, or
  `<language>@<folder id>` for a server rooted in an attached folder), started by the first
  document of that language (`lsp_open`, never at start-up), restarted after a crash (1, 2, 4,
  8 s; failed after five crashes in three minutes), stopped with the tab and when Baku exits.
  The JSON-RPC client is the workspace host's (`dotnet/rpc.rs`) with a handler for the
  server's own requests (`workspace/configuration`, progress tokens, registrations, refreshes).
- **Documents**: the bridge sends `didOpen` with the text of the Monaco model, then the changes
  of each animation frame as incremental `didChange`, one call after the other; a request
  carries the version it was made on and the engine waits for it. Diagnostics are **pulled**
  (`textDocument/diagnostic`, 300 ms after the last change, all open documents when the server
  asks or has loaded the projects) or taken from `publishDiagnostics`.
- **Contract**: requests go through as LSP JSON (`lsp_request`, `textDocument/…`,
  `completionItem/resolve`, `workspace/symbol`, `codeAction/resolve`, Roslyn's
  `codeAction/resolveFixAll` and `workspace/executeCommand` only); the engine adds the document URI and a relative `path` next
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
- **TypeScript / JavaScript**: typescript-language-server (npm, Apache-2.0 and MIT) runs as
  `node lib/cli.mjs --stdio` on the system Node.js (ADR 0007, `node-missing` below the version
  of its `engines`, checked before downloading), for the `typescript`, `angular-ts`,
  `typescriptreact`, `javascript` and `javascriptreact` documents (`languageId` from the
  extension). `initializationOptions.tsserver.path` is the workspace's
  `node_modules/typescript/lib/tsserver.js` when there is one (in the root or a parent folder),
  else the pinned TypeScript, downloaded only then; automatic typings acquisition is off.
  Diagnostics are published. Its semantic tokens keep two modifiers, `declaration` (bold) and
  `readonly` (`--syn-readonly`), through Monaco theme rules `type.modifier…` (`semantic.ts`,
  `theme.ts`). Quirks: `crates/baku-core/src/lsp/typescript.rs`.
- **Angular** (issue #51): `@angular/language-server` (npm, MIT) runs as `node index.js --stdio`
  on the same Node.js, one per main tab and root like TypeScript's (keys `angular`,
  `angular@<folder id>`, paths relative to the same root). **Activation** (`editor/angular.ts`):
  a `.html` or `.ts` document is attached only when one of its folders, up to the root of its
  location (the workspace or an attached folder), has an `angular.json` or an Nx `project.json`
  that builds with Angular (each folder listed once). The server loads `@angular/language-service`
  and TypeScript through `--ngProbeLocations` / `--tsProbeLocations`: the workspace's pair when
  the root (or an Angular project below it, such as `ClientApp`) resolves both, else Baku's
  pinned 22.2.4 with TypeScript 6.0.3 (`--tsdk`), never a mix, since the compiler inside the
  language service refuses a TypeScript outside its range. **Merging**: templates have the
  Angular server only; a `.ts` file keeps TypeScript as its server (outline, colours, the
  rest) and gets the Angular server as a companion (`companions` in `lsp.ts`). The Angular
  server runs in `angularOnly` mode, so `routeFor` sends it references and rename everywhere
  (its answer adds the template usages to TypeScript's), and completion, hovers, definitions,
  signatures and code actions only inside a `@Component` / `@Directive` decorator; a completion
  triggered by a character only Angular knows (`(`, `[`, `|`…) goes to it alone, and its
  items are resolved by it (`bakuCompanion` mark). `mergeAnswers` joins lists without
  duplicates (place: file and start; edit: range; completion: label and kind). Diagnostics
  keep one Monaco marker owner per server (`lsp`, `lsp-angular`), Angular's minus those
  TypeScript already reports. The server has no semantic tokens: templates keep their
  TextMate colours (`--syn-*`), and the bridge maps any it would offer like the others.
  Quirks: `crates/baku-core/src/lsp/angular.rs`; timings: docs/performance.md.

### Code actions, formatting and search everywhere (issue #50)

- **Code actions** (`src/editor/codeActions.ts`, pure part `src/lib/codeActions.ts`): Monaco's
  light bulb and menu (`features/codeAction`), opened by Alt+Enter (`codeActions`, Baku's
  `baku.codeActions`; Monaco's own Ctrl+. stays), "Refactor…" and "Source Action…". The diagnostics
  of the range are sent as the server published them (`lspDiagnostics`). Monaco only gets titles
  and Baku's command `baku.applyCodeAction`: choosing an action resolves it on the version it was
  offered for (`codeAction/resolve`), applies its `WorkspaceEdit` (one file at once, an open
  document as one undo step; several files through the rename preview, `RenameRequest.preview`),
  then runs its command (`workspace/executeCommand`).
- **Server shapes** (recorded from the real servers, `src/lib/fixtures/`, with
  `BAKU_LSP_RECORD=<dir>` on the integration tests): Roslyn gives its actions without their edit
  (`data`), groups variants under `roslyn.client.nestedCodeAction` (listed as "Action › Variant"),
  and offers "fix all" through `roslyn.client.fixAllCodeAction`, one entry per scope resolved by
  `codeAction/resolveFixAll` (`{ title, data, scope }`). typescript-language-server gives the edit
  with a quick fix plus a command to run afterwards, and refactorings as commands only
  (`_typescript.applyRefactoring`), organising imports only when asked for that kind.
- **Commands**: while `workspace/executeCommand` runs, the engine accepts the server's
  `workspace/applyEdit` and keeps the edits, and its `_typescript.rename` (the new name of an
  extraction); the answer is `{ result, edits, rename }`: the UI applies the edits like an action's,
  then opens the rename dialog on the new name. Outside a command, `applyEdit` is refused.
- **Formatting** (`src/editor/formatting.ts`): `textDocument/formatting` and `rangeFormatting`
  behind Monaco's "Format Document" / "Format Selection"; "Format on save" (setting
  `formatOnSave`, off by default) formats before the write, never waiting more than 1.5 s.
- **Search everywhere** (`src/components/search/SearchEverywhere.tsx`, lazy, opened by
  `SearchEverywhereHost`): Shift twice (a `double` stroke, `doubleTapDetector` in
  `lib/shortcuts.ts`, watched in the capture phase so that a capital typed in the editor breaks
  it), Ctrl+T in the Visual Studio preset. Tabs All, Files, Types, Symbols, Actions, Text; rows from
  `everywhereSources.tsx`: the file index at each key (`findFiles`, as Go to file), then
  `workspace/symbol` of every server of the tab after 150 ms, each server's answer shown as it
  comes (`workspaceSymbols(…, onServer)`), the registered commands, and the text search engine of
  the Search panel after 250 ms (streamed batches). Ranking `lib/everywhere.ts` (recent items first,
  per workspace root, `store/searchEverywhere.ts`); the list is virtualised.

### References peek

Monaco's references peek (`features/referenceSearch`) is kept, with its list on the left and the
preview on the right (`editor/referencesPeek.ts`, installed by `editor/monaco.ts`): while the
widget fills its body, the second view added to its split view (the tree) goes first, and the
stored ratio stays the preview's share, as Monaco writes it. Internal modules, typed in
`editor/monaco-internals.d.ts` and checked again on each Monaco update. Monaco's tree chevrons
are `content-box` (`styles/editor.css`): Baku's global `border-box` made them overlap the label.

### Inlay hints

- Monaco's `inlayHints` feature is loaded (`editor/monaco.ts`); `editor/lsp.ts` registers an
  inlay hints provider per language: `textDocument/inlayHint` for the visible range when the
  server declares `inlayHintProvider`, converted by `toInlayHints` (`lspConvert.ts`: label parts
  kept with their tooltip, locations and commands dropped). `workspace/inlayHint/refresh` from a
  server becomes a `refresh` event (`what: inlay-hints`); a server ready or a document opened
  asks again.
- Servers: Roslyn answers `workspace/configuration` with the hints of Rider and Visual Studio
  (parameter names of literals and `new`, `var` and lambda types, suppressed when the argument
  says it; `lsp/roslyn.rs`); typescript-language-server gets the `includeInlay…` preferences in
  its initialization options (`lsp/typescript.rs`). Whether hints show is the editor's setting
  `inlayHints` (`on`, `pressed`: while Ctrl+Alt / ⌃⌥ is held, `off`), Monaco's
  `inlayHints.enabled`; colours `editorInlayHint.*` from the palette (`editor/theme.ts`).
- Demo: `lib/backend/demoInlayHints.ts` (types of literal `var`s and of a few known calls,
  parameter names of literal arguments of the methods of the workspace).

### Decompiled sources and SourceLink (issue #78, ADR 0015)

- **Roslyn decompiles** (`crates/baku-core/src/lsp/roslyn.rs`): Baku answers
  `navigation.dotnet_navigate_to_decompiled_sources` from `roslyn::Options` (Settings › Languages
  and files, on by default; `lsp_decompiled_sources` changes it and sends
  `workspace/didChangeConfiguration` to the running C# servers, `LspManager::notify_all`), and
  `true` to `navigation.dotnet_navigate_to_source_link_and_embedded_sources` (sources embedded in
  a PDB or on disk: local only, since Roslyn LS 5.13 downloads SourceLink sources only through C#
  Dev Kit's debugger services, absent here). Go to definition, implementation, type definition
  and peek on a symbol of an assembly answer a `file:` location in Roslyn's
  `<temp>/MetadataAsSource/<guid>/DecompilationMetadataAsSourceFileProvider/<guid>/Console.cs`:
  decompiled C# (ICSharpCode.Decompiler 9.1.0.7988 inside the server), or the signatures only
  with decompiled sources off. Opening that file (`didOpen` of its URI) puts it in Roslyn's
  metadata workspace: hover, definition (to another decompiled type), references (the
  workspace's calls included), symbols and semantic tokens work inside it. Checked for real by
  `crates/baku-core/tests/roslyn_decompiled.rs` (ignored by default; timings in
  docs/performance.md).
- **Read-only documents outside the workspace** (`src/lib/decompiled.ts`): their location is
  `decompiled:<absolute path>`. `fromServerPath` turns Roslyn's `MetadataAsSource` paths into such
  locations, `serverPath` back into the absolute path the engine sends as a URI. The editor facade
  reads them with `decompiled_read` (`lsp::decompiled::read`: only files of that folder or of the
  SourceLink cache, `outside-workspace` for any other path), never saves them (`isReadOnly`),
  reads no `.editorconfig` for them, shows no diagnostics, does not reveal them in the explorer
  and does not restore them with the session. The header of the text gives the `Origin`
  (`decompiled`, `metadata`, `embedded`, `source-link`; assembly, version, file, decompiler, first
  type): the banner (`DecompiledBanner`) and the tab's badge (`EditorDoc.origin`) show it.
- **Notice** (`decompileAccepted` in `src/editor/lsp.ts`): the first document of an assembly opened
  through the editor opener asks once that the user is responsible for the right to decompile
  (`decompileNoticeAccepted`); never on a hover: until then, peeks list such places without
  reading them.
- **SourceLink** (opt-in, decision 12): the banner's "Original source" asks the workspace host of
  the tab for `pdb/sources` (`PdbSources.cs`, `System.Reflection.Metadata`: the PDB embedded in the
  assembly, named by its debug directory or beside it; the documents of the type's methods,
  nested types and `TypeDefinitionDocuments`; the module's SourceLink JSON). `baku_core::sourcelink`
  maps them to addresses (exact keys and `*` prefixes, longest first), refuses anything but
  `https` on well-known hosts (`WELL_KNOWN_HOSTS`: GitHub, GitLab, Bitbucket, Azure DevOps,
  Codeberg; `source-host-denied`), and downloads through the kit's `bestiaire-net` (public
  internet, checked redirects to a well-known host only, 8 MB, 30 s) into
  `<app cache>/sourcelink/<hash of the address>/<File.cs>` with its `.origin.json`. The UI asks
  before each download unless `sourceLinkDownloads` is on, then opens the cached file read-only
  at the type's declaration.
- **Demo engine** (`demoDecompiled.ts`): go to definition of `ILogger` or `LogInformation` in the
  demo controller answers a decompiled document of Microsoft.Extensions.Logging.Abstractions, and
  its SourceLink original "downloads" from a simulated cache.

### Whitespace, indentation and .editorconfig (issue #63)

![Hidden symbols in a legacy C# file](screenshots/whitespace-dark.png)

- **Hidden symbols** (settings `whitespace`, `invisibleCharacters`, `indentGuides`, `rulers`; Settings
  › Editor, `components/settings/EditorSettings.tsx`): Monaco's `renderWhitespace`,
  `renderControlCharacters`, `unicodeHighlight` (invisible characters, strings included),
  `guides` (plain: the active bracket pair; coloured: every pair) and `rulers`, given to every view
  through `ViewOptions` (`symbolOptions` in `src/editor/index.ts`). "Show whitespace" toggles `all`
  and back: the palette (`view.toggleWhitespace`) and an editor action (`baku.toggleWhitespace`,
  `src/editor/whitespace.ts`) bound to `toggleWhitespace` (Visual Studio's Ctrl+R Ctrl+W, unbound
  in the Rider preset, where Ctrl+R is Replace). Colours: `--editor-whitespace` (also the rulers),
  `--editor-indent-guide`, `--editor-indent-guide-active`, `--editor-invisible`, the bracket pair
  guides from `--syn-*`; contrasts tested in `lib/themes.test.ts`.
- **Rules** (`lib/textRules.ts`, pure): `resolveRules(global, languageOverride, editorconfig)`:
  `.editorconfig` wins, then the language override (`indentOverrides`, groups of editor languages:
  C#, TypeScript / JavaScript, JSON, XML, Razor, Markdown, YAML, CSS, HTML), then the global
  `indentation`; detection (Monaco's `model.detectIndentation`) only when neither `.editorconfig`
  nor the language sets the indentation. Defaults: YAML two spaces, Markdown keeps its trailing
  spaces (a line break there).
- **`.editorconfig`** (`lib/editorconfig.ts`, moved from `lib/templates/`): sections and globs,
  `root = true`, `unset`, `indent_size = tab`; `indent_style`, `indent_size`, `tab_width`,
  `end_of_line`, `trim_trailing_whitespace`, `insert_final_newline`, `charset` (`latin1` is not
  written: ignored). `src/editor/textRules.ts` reads each folder's file once per root (an attached
  folder stops at its own root), resolves each document once and keeps both; a batch of the file
  watcher that touches an `.editorconfig` forgets them and the facade applies the rules again.
  The opening never waits: the model starts with the settings, then takes the file's properties.
- **Model** (`src/editor/index.ts`): `applyRules` sets `tabSize`, `indentSize`, `insertSpaces` on
  the model (or detects them), again when the settings or an `.editorconfig` change; a choice of the
  status bar (indent using, detect, convert) stays until the document closes. Nothing runs on a
  keystroke: the status (`useTextFormat` in `store/editors.ts`, per main tab) is published when a
  document is shown, when its options change, after a save or a change of line ends.
- **Save** (`saveDocument`): "Format on save" (#50), then `applySaveRules` (`src/editor/formatting.ts`):
  trailing spaces and tabs removed, a final line end, the `end_of_line` of `.editorconfig`
  (`pushEOL`), one undo step; then the write in the encoding asked for ("Save with encoding") or
  the `charset` of `.editorconfig` when it differs from the file's (`files_write` takes an optional
  `encoding`, `baku_core::files::write_text_as`; the existing file's encoding otherwise).
- **Status bar** (`components/editor/TextFormatStatus.tsx`, in the start-up chunk, no Monaco):
  "Spaces: 4" / "Tab size: 4" (tooltip: where it comes from), encoding, LF / CRLF; a click opens
  a menu above the item (`openMenuAbove`, the shared `ContextMenu`). Its actions go through
  `TextFormatPort` (`store/editors.ts`), which the facade registers when it loads.
- **Commands** (palette, `EditorArea.tsx`): indent using spaces / tabs, detect, convert to spaces /
  tabs (`indentationEdits`), reindent the selection or the document (Monaco's
  `editor.action.reindent*`, from the `indentationRules` of the brace, JSON and markup families in
  `languageConfig.ts`, VS Code's patterns), line endings LF / CRLF.
- **Demo**: Tailspin.Intranet's `.editorconfig` (tabs, CRLF, UTF-8 with a BOM for C#) and
  `ReportService.cs` (tabs, a line of spaces, trailing whitespace, a no-break and a zero-width
  space); its C# files read as UTF-8 with a BOM, "Save with encoding" remembered (`demo.ts`).

### Outline panel (issue #70)

![Outline of a C# file, following the cursor](screenshots/outline-dark.png)

![Outline of a note: its titles as a tree, following the cursor](screenshots/outline-note-dark.png)

- **Model** (`src/lib/outline.ts`, pure, tested): an `OutlineSymbol` tree (name, detail, kind,
  whole range with its end included, the name to select, a Markdown anchor) whatever the source;
  kinds are LSP's `SymbolKind` plus Baku's own `OUTLINE_KINDS.heading` and `.element`, drawn by
  `SymbolIcon` (shared with Go to symbol and search everywhere). `keyed` gives each symbol a key
  stable across edits (the path of names, `#2` for an overload), `outlineRows` the visible rows
  (sort by position, name or kind per level, collapsed nodes, a filter that keeps the ancestors
  of the matches), `symbolAt` the innermost symbol under a position.
- **Store** (`src/store/outline.ts`): the outline of the active document of each main tab, written
  only when it changed (`sameSymbols`). Producers, each off the keystroke path and only while the
  panel is docked (`outlineWanted`, `onOutlineWanted` refreshes when it opens):
  - the language server bridge (`scheduleOutline` in `src/editor/lsp.ts`): `textDocument/documentSymbol`
    700 ms after the last edit, at once on a tab switch, when the document is opened and when its
    server becomes ready; hierarchical `DocumentSymbol[]` as they come, flat `SymbolInformation[]`
    nested by `nest` in `lspConvert.ts` (by range, `containerName` when the ranges are only the
    names; Go to symbol and Monaco's own outline get the tree too);
  - the Markdown preview: the headings of each rendering (`markdownOutline`: nested by level, a
    section runs to the next heading of its level or higher); a click in the panel while only the
    preview is shown scrolls it to the anchor (`revealAnchor`);
  - `src/editor/outline.ts` for JSON, XML and plain text models without a server (`.json`, `.jsonc`, `.csproj`,
    `.props`, `.resx`, `.config`, XAML…): `jsonOutline` / `xmlOutline` (`src/lib/outlineStructure.ts`),
    a tolerant linear scan (sticky expressions, no copies of the text) that stops at `MAX_NODES`
    (10,000), 400 ms after the last edit. About 3 ms for a 170 kB `package-lock.json`, 15 ms for
    10,000 nodes: no worker needed; a document over 4 M characters is not scanned. Plain text
    models (`.txt` files, notes) get `textOutline`: their titles (Markdown `#` or underlined
    lines; after a blank line, `[section]`, numbered, capital and short `…:` lines) nested by
    level with `markdownOutline`; a note whose language changes is scanned again.
- **Panel** (`src/components/outline/OutlinePanel.tsx`, `React.lazy`): toolbar (filter, `Select` of
  the order, "Follow the cursor", expand / collapse all; order and follow in the settings,
  `outlineSort`, `outlineFollowCursor`), one virtualised list of `memo` rows. Following the cursor
  reads `useCursorStatus` (once a frame at most) through a selector that returns the key of the
  symbol: moving inside a symbol renders nothing; a new one is selected, revealed (its ancestors
  expanded) and scrolled to. Click or Space goes to the symbol (`useEditors.open` with `at`,
  recorded in the navigation history), Enter also focuses the editor.
- **Demo**: the C# files of the demo give their types and members with whole ranges
  (`demoDocumentSymbols`), the TypeScript ones their classes, interfaces, members, functions and
  constants (`tsSymbols`, whole declarations).

### HTML, CSS and JSON, formatters, exclusions (issue #72)

![JSON schema of a package.json: completion and an error](screenshots/html-css-json-dark.png)

- **Servers** (`crates/baku-core/src/lsp/web.rs`, starters in `src-tauri/src/lsp.rs`): VS Code's
  HTML, CSS (CSS, SCSS, Less) and JSON servers as published by `vscode-langservers-extracted`
  4.10.0, on the system Node.js, one per main tab and language (keys `html`, `css`, `json`) in
  the main root. The package is not bundled: `tools.json` pins its runtime packages as the
  tool's `dependencies` (`ToolDependency`), each tarball checked like the archive and unpacked
  into `node_modules/<name>` of the tool folder before the marker (`tools.rs`; offline bundle:
  `npm-<name>-<version>.tgz`, `scripts/tools-bundle.mjs`). Formatting needs
  `initializationOptions.provideFormatter`; the HTML and CSS servers read their options through
  `workspace/configuration`, the JSON server through one `workspace/didChangeConfiguration`
  after `initialized`. Diagnostics are pulled (CSS, JSON, the `<style>` / `<script>` blocks of
  HTML). The UI routes `html`, `css`, `scss`, `less`, `json`, `jsonc` to them (`SERVER_OF` in
  `src/editor/lsp.ts`); a template of an Angular project keeps the Angular server alone. Tested
  for real by `crates/baku-core/tests/web_servers.rs` (ignored by default: completion and
  diagnostics in the three languages, a schema from the cache, formatting).
- **JSON schemas** (`lsp/schemas.rs`): the JSON server is started with
  `handledSchemaProtocols: ["file"]`, so it asks the client for every `http(s)` schema
  (`vscode/content`). The SchemaStore catalogue is read when a JSON server starts (never at
  start-up): from `<app cache>/schemas/catalog.json`, downloaded first when absent (10 s at
  most), refreshed in the background after a week; its `fileMatch` patterns (without YAML and
  TOML ones) become `json.schemas`. A schema is answered from the cache, else downloaded on a
  thread while the request fails, and the server is told with `json/schemaContent`, which
  validates again. The generic handler of `server.rs` answers the server's own requests through
  `ServerConfig::requests` (a `RequestHook` with a `Notifier` for the later notification).
  Setting `schemaDownloads` (Settings › Languages and files, `lsp_schema_downloads`): off, no
  catalogue and no download; cached schemas still serve.
- **Formatters** (`crates/baku-core/src/formatters.rs`, `src-tauri/src/languages.rs`,
  `src/editor/projectFormatters.ts`, pure choice in `src/lib/formatters.ts`): per language group
  (`store/languages.ts`, `baku.languages`) automatic, language server, Prettier or
  `dotnet format`. Prettier is the workspace's own (`node_modules/prettier` from the file's
  folder up to the root, its `bin` run with the system Node.js, `--stdin-filepath`, in the
  folder of that `node_modules`: `.prettierrc` and `.prettierignore` apply), never downloaded.
  `dotnet format` formats files on disk: the text is written to the file, `dotnet format
whitespace <folder> --folder --include <file>` (then `style <project> --include` when asked)
  runs, the result is read and the file put back as it was. "Automatic" is Prettier when it is
  installed and configured, else the language server; a missing tool falls back to the server.
  Both "Format Document" (the LSP provider asks `projectFormatEdits` first; Markdown and YAML
  get a Prettier-only provider) and "Format on save" (`formatBeforeSave`, before the save rules)
  take the same path; the result is one minimal edit (`minimalEdit`), one undo step.
- **Rename a type with its file** (`src/lib/csharpTypes.ts`, `src/editor/typeRename.ts`): a
  tolerant scan finds the top-level types of a C# file (comments, strings and preprocessor
  lines skipped, block and file-scoped namespaces). Renaming `Order.cs` to `PurchaseOrder.cs`
  (`renameEntry`) when the file declares only `Order` asks, then renames the type with
  `textDocument/rename` on the old path (the server knows it), applies the edits, saves the
  file if it is open, and only then renames the file. After F2 on such a type, `offerFileRename`
  offers the file name.
- **Exclusions** (`crates/baku-core/src/exclusions.rs`): `.gitignore`-style patterns per root,
  given by the UI (`files_set_exclusions`), applied by the explorer listing (`files::list_dir`),
  the search (`filter_entry` of the walker, even with ignored files shown), the file index (walk
  and watcher batches; walked again on a change) and the watcher. The patterns are the user's
  (`store/languages.ts`) and the workspace's `files.exclude` of `.baku/settings.json`
  (`lib/workspaceSettings.ts`, `store/workspaceSettings.ts`, read when a tab opens it and on
  each change of the file, written by Settings › Languages and files).
- **AI exclusions** (`src/lib/ai/exclusions.ts`): the user's list (Settings › AI, defaults
  `.env*`, `secrets.json`, `*.pfx`, `*.key`) and the workspace's `ai.exclude`, matched without
  case in every root (`aiExcludedIn`). The tools refuse to read or propose an excluded file
  and leave it out of `find_files`, `search`, the language servers' places and the diagnostics
  (`ToolEnv.excluded`); the context chips leave it out (`composeChips`, `gatherContext`, the
  `@` picker). The values of the secret settings of `appsettings*.json` (`Password`, `ApiKey`,
  `ClientSecret`, anything under `ConnectionStrings`…) are masked by key name before they leave
  (`redactSecretValues`, `redactSecretLine`), with the line layout kept.
- **Demo**: `demoWeb.ts` simulates the three servers (CSS properties and warnings, HTML elements,
  JSON syntax and the schemas of `package.json`, `tsconfig.json`, `appsettings*.json`,
  `launchSettings.json`, `global.json`), `demoLanguages.ts` the formatters and the exclusions.

### Editor groups, replace in files, restored editors (issue #71)

![Two editor groups, a tab dragged to the second one](screenshots/split-editor-dark.png)

![The grid of groups: two columns, the right one cut in two, and the tab menu's Move submenu](screenshots/move-editor-dark.png)

- **Groups** (`src/store/editors.ts`, pure operations tested in `editors.test.ts`): each main tab
  has `groups` (their tab paths, pinned first, and the active one), `activeGroup`, `split` (`row`:
  side by side, `column`: stacked) and `weights` (flex shares). The groups form a two-level grid:
  `split` lays out the lanes, and the groups sharing a `lane` id stack the other way inside theirs
  (a group without one is a lane of its own, so a single direction, and older sessions, are the
  plain case). `weights` holds a group's share in its lane (in the area for a plain group) and a
  lane's share in the area. `normalizeGrid` (called by every operation) keeps a lane's groups
  together, turns a lane of one group back into a plain group with the lane's share, and a single
  lane of several groups into plain groups the other way. A split or a move along `split` makes a
  new lane, across it a new group in the lane; `directionTarget` / `moveInDirection` (tab menu
  "Move" › left, right, up, down, and palette commands) go to the group on that side (the one at
  the same place in a lane of several), else to a new group there, and do nothing when that would
  only put the same layout back.
  `docs` keeps every open document once with its flags (preview, dirty, pinned) and `active` is the
  active group's document, so that the features reading "the open files" and "the current file"
  did not change. `openDoc` opens in the active group, or activates the group that already shows
  the file (as Rider and Visual Studio); `splitGroup`, `moveToGroup` (another group, or a new one
  beside a group), `closeInGroup` (a document still shown elsewhere stays open; an empty group
  closes), `setPinned`, `joinGroups`. `closeGroupDocuments` (`lib/editorActions.ts`) asks only
  for the modified documents no other group shows.
- **Views** (`EditorArea.tsx`): one `EditorGroupView` per group with its tab strip and its own
  Monaco view (`createView`), laid out by `GridLine` (the lanes, and inside a lane of several its
  groups the other way), resizable `Splitter`s between the cells (sizes measured by a
  `ResizeObserver`; flex grows from `src/lib/flexShares.ts`, the weights scaled to add up to the
  number of cells: a group left alone with a share of 0.5 would otherwise fill only half the
  area), the tab bar a size container (a narrow group hides its tools before its tabs), the
  commands of the tab acting on the active group's view. A document has one
  model shared by the groups; each view keeps its own view state per document (a `WeakMap`),
  `entry.viewState` being the last one of any view. The focused view publishes the status bar.
  Tabs move by the tab menu, the palette, shortcuts of the presets (`splitEditor`,
  `moveEditorToNextGroup` / `Previous`, `pinTab`; Rider leaves the moves and the pin unbound) and
  pointer drag (`DragData` kind `editor`): onto a strip at the marked index, onto the middle of an
  editor into its group, onto any edge into a new group on that side (a new lane, or a group in the
  lane).
- **Pinned tabs**: kept first in their group, never replaced by a preview, left by "close
  others"; their close button is a pin that unpins.
- **Restored editors** (`src/store/editorSession.ts`, `snapshot` / `restoredState` tested): the
  groups (with their lanes and shares), files, pinned tabs, active file and each file's Monaco view state (cursor, scroll,
  folding, collected through `ViewStatePort`) are kept per workspace path in `localStorage`
  (`baku.editorSession`, 30 workspaces), saved 600 ms after a change or a cursor move and on
  `pagehide`. Once a tab's workspace is loaded and the window idle (`requestIdleCallback`), only
  the store is restored; the editor chunk then loads as for a file opened by hand (ADR 0008:
  nothing of Monaco on the start-up path), and `loadDocument` applies the saved view state
  (`takeViewState`) when the document is first shown. Setting `restoreEditors`.
- **Replace in files** (`crates/baku-core/src/replace.rs`, tested): `preview` recomputes the
  matches of the search (the same matcher) in the files of the results, in parallel, on the
  editor's text for loaded documents (`DocumentPort`, `src/store/documents.ts`) or the disk's,
  with the replacement interpolated by `grep-matcher` (`$1`, `${name}`, `$0`; Baku adds `$&`, and
  `\n` / `\t`, `\n` being the file's own line end) and a fingerprint of the text (FNV-1a);
  `apply` writes a closed file only if its fingerprint is unchanged (`changed-on-disk`), through
  `write_text` (its encoding and BOM kept, #63), and returns the edits that undo it. Commands
  `search_replace_preview` / `search_replace_apply`; demo: `demoReplace.ts`. The UI
  (`lib/replace.ts`, `lib/replaceActions.ts`) shows the rename's multi-file preview (#41) with one
  checkbox per occurrence (`RenameFile.occurrences`), edits the loaded documents through their
  models (one undo step each) and the others through the engine; "Undo" (toast, palette) takes
  the whole operation back while nothing changed since.
- **Language override** (`src/store/languageOverrides.ts`, `LanguageDialog.tsx`): a language
  chosen per file (absolute path) or per extension, from the status bar or the palette, kept in
  `localStorage` (`baku.languages`); the facade re-languages the open models at once (TextMate,
  rules, language server detached and attached again). `.env` (`dotenv`) and PL/SQL (`plsql`)
  are detected by name, with their grammars from `tm-grammars`.
- **Minimap** (`minimap` setting: shown, side, size), and a **Settings** tab in search everywhere
  (`lib/settingsIndex.ts`: every setting by its title and description keys, opened in its section
  and scrolled to).

### .NET Framework projects in Roslyn LS

Roslyn LS evaluates a legacy project with Visual Studio's MSBuild when it finds it (Windows),
else with the .NET SDK, which has no .NET Framework reference assemblies: the project loads
without `mscorlib`, every type is unknown, and names that do not exist are not reported
(Visual Studio 2022 has no targeting pack before 4.6.2 either). The C# starter
(`src-tauri/src/lsp.rs`) plans the workspace's compile check (`netfx::plan`) and gives the
server's build hosts its files through environment variables, which MSBuild reads as properties
(`netfx::language_service`): `CustomAfterMicrosoftCommonTargets` (the reference assemblies, and
without Visual Studio the workarounds of the compile check) and, without Visual Studio,
`VSToolsPath` (empty stand-ins of its targets). Missing downloads run once before the server
starts (`netfx::run_restore`, the `BakuPackagesConfig` target of `check.proj`). Covered by
`tests/roslyn_netfx.rs`.

The diagnostic of Settings › Prerequisites (`netfx::diagnose`, `NetfxDiagnostic.tsx`) lists the
.NET Framework projects and versions, the Developer Packs installed (`Reference Assemblies` of
Windows) or the reference assemblies Baku downloaded, the `packages.config` packages missing from
the solution's `packages` folder, and Visual Studio's MSBuild and T4. Its **Restore** and the
palette's command run `netfx::restore_spec` (the `BakuPackagesConfig` target, read as a build in
the Output panel, `store/netfx.ts`), then restart the C# server and the explorer's evaluations.
The restore Roslyn's starter runs before the server shows as a `$/progress` of its own. Timings of
a 120-project solution: docs/performance.md.

Roslyn only says "There were problems loading project X" once, in a toast Baku ignores; its log
has `Warning while loading <project>: <message>` lines. The server reads them
(`roslyn::load_problem`) and sends them after each project load (`LspEvent::LoadProblems`); the
status bar shows the projects loaded badly (`LanguageServerStatus.tsx`).

## .NET workspace host (sidecar)

The explorer has two stages (ADR 0008, spec review §1.2). The Rust core parses `.sln`, `.slnx`
and project files at once (`crates/baku-core/src/workspace/`); the **.NET workspace host**
(`dotnet/Baku.WorkspaceHost`, C#) then evaluates the projects with the MSBuild of the installed
.NET SDK, and the explorer fills in the Dependencies node and the target frameworks.

- **Process**: `dotnet Baku.WorkspaceHost.dll`, framework-dependent, `net8.0` with
  `RollForward=LatestMajor` (ADR 0007): the host runs on the newest installed runtime, as the
  MSBuild of a newer SDK requires. MSBuild is located by `Microsoft.Build.Locator` (registered
  before any MSBuild type is loaded; `global.json` of the workspace honoured, since the host is
  started in the workspace root) and never shipped. Built by `scripts/dotnet-build.mjs` into
  `src-tauri/resources/dotnet/` (not tracked), bundled by Tauri as the `dotnet/` resource. Tauri
  runs it before every build (`beforeBuildCommand`, `--require`: an installer without a .NET SDK
  fails instead of shipping without the host) and every dev session (`beforeDevCommand`,
  `--if-missing`: rebuilt when its sources are newer), so `tauri build`, `npm run app:build`,
  `npm run publication` and the release workflow all bundle it.
- **Lifetime** (ADR 0009): one host per main tab, started on the first evaluation of the tab
  (never at start-up: the UI asks 600 ms after a workspace opens), restarted if it died or if
  the tab shows another workspace, stopped when the tab closes (`dotnet_stop`) and when Baku
  exits (`RunEvent::Exit`). The host also exits when its stdin closes.
- **Protocol**: JSON-RPC 2.0 over stdin / stdout with LSP framing (`Content-Length: n\r\n\r\n`
  then n bytes of UTF-8 JSON). Stdout carries protocol messages only; logs go to stderr, whose
  last lines Baku keeps for error reports. Hand-written on both sides (`Protocol/` in C#,
  `dotnet/rpc.rs` in Rust): five methods do not justify StreamJsonRpc's dependencies and
  start-up cost, and the framing is the one Baku's LSP client will use anyway.

| Method                        | Parameters                                                                                                                                                                                                                                                                           | Result                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialize`                  | `{ processId? }`                                                                                                                                                                                                                                                                     | `{ hostVersion, runtimeVersion, msbuild?: { version, sdkVersion, path }, msbuildError? }`                                                                                                                                                                                                                                                                                                                                               |
| `solution/load`               | `{ path }`                                                                                                                                                                                                                                                                           | `.sln` / `.slnx` through Microsoft.VisualStudio.SolutionPersistence: `{ format, folders[{ path, name, parent?, files }], projects[{ path, name, typeId?, parent? }], buildTypes, platforms, configurations }`                                                                                                                                                                                                                           |
| `project/evaluate`            | `{ path, configuration?, platform?, targetFramework?, solutionPath? }`                                                                                                                                                                                                               | One evaluated project (below)                                                                                                                                                                                                                                                                                                                                                                                                           |
| `project/evaluateMany`        | `{ projects: [same], configuration?, platform?, solutionPath? }`                                                                                                                                                                                                                     | `{ projects: [...], durationMs }`, in request order; a failing project has `error` and does not fail the batch                                                                                                                                                                                                                                                                                                                          |
| `project/properties`          | `{ path, solutionPath?, names? }`                                                                                                                                                                                                                                                    | Properties window (#33): `{ sdkStyle, sdk?, configurations, properties[{ name, value?, raw?, origin: { kind: project \| import \| sdk \| global \| environment \| none, file?, line?, condition? }, configurations? }], projectReferences[{ path, inProject }], packages, packagesConfig, imports }`                                                                                                                                    |
| `project/setProperties`       | `{ path, changes?[{ name, value \| null, configuration?, file? }], addReferences?, removeReferences?, addAssemblies?, removeAssemblies?, solutionPath? }`                                                                                                                            | `{ written, properties }`: written with `ProjectRootElement` (`preserveFormatting`), where the property is defined in the workspace, else in the project file; one configuration in a `'$(Configuration)' == 'X'` group; the web settings of legacy projects (`IISUrl`, `UseIIS`, `DevelopmentServerPort`…) go to `ProjectExtensions` (`WebProjectSettings.cs`)                                                                         |
| `project/fileProperties`      | `{ path, file, solutionPath? }`                                                                                                                                                                                                                                                      | The item of a file (`FileProperties.cs`): `{ project, file, sdkStyle, buildAction?, actions[], copyToOutputDirectory?, generator?, customToolNamespace?, logicalName?, defaultManifestName?, manifestName?, dependentUpon?, origin }`; the manifest name follows MSBuild's `CreateCSharpManifestResourceName` / `CreateVisualBasicManifestResourceName`, absent when it depends on more than the path (culture, `.resx` of a class, F#) |
| `project/setFileProperties`   | `{ path, file, buildAction?, metadata?, solutionPath? }` (`buildAction: ""`: out of the project; a `null` value removes one)                                                                                                                                                         | `{ written, properties }`: an `Update` when the SDK's globs give the item, else `Remove` + `Include`, edited in place in a classic project; the result is evaluated in memory before the file is written                                                                                                                                                                                                                                |
| `project/includeFiles`        | `{ path, files[], solutionPath? }`                                                                                                                                                                                                                                                   | `{ written, included }`: lists new files in a classic project; no effect on an SDK-style one                                                                                                                                                                                                                                                                                                                                            |
| `project/createKey`           | `{ path, name }`                                                                                                                                                                                                                                                                     | A strong name key pair (`.snk`, RSA 1024, CryptoAPI private key blob) written next to the project, never over an existing file: `{ path, name }` (`StrongNameKey.cs`); the properties window then sets `SignAssembly` and `AssemblyOriginatorKeyFile`                                                                                                                                                                                   |
| `regex/check`                 | `{ patterns[{ pattern, options[] }] }`                                                                                                                                                                                                                                               | The C# editor's patterns checked by .NET (`RegexCheck.cs`): `[{ ok, offset?, error?, message? }]`, `error` the `RegexParseError` name                                                                                                                                                                                                                                                                                                   |
| `solution/edit`               | `{ path, operations[{ op: addProject \| removeProject \| addFolder \| renameFolder \| removeFolder \| move \| addFile \| removeFile, project?, folder?, name?, to?, file? }] }`                                                                                                      | The new solution model (as `solution/load`); all or nothing, files on disk never touched (#34)                                                                                                                                                                                                                                                                                                                                          |
| `solution/configurations`     | `{ path }`                                                                                                                                                                                                                                                                           | The configuration manager's view: the solution's build types and platforms, each project's declared ones (`<Configurations>` / `<Platforms>`, or its conditioned groups) and its cell per solution configuration (project configuration, platform, build, deploy)                                                                                                                                                                       |
| `solution/editConfigurations` | `{ path, operations[{ op: addBuildType \| addPlatform \| renameBuildType \| renamePlatform \| removeBuildType \| removePlatform \| setProject, name?, to?, copyFrom?, createInProjects?, project?, buildType?, platform?, projectBuildType?, projectPlatform?, build?, deploy? }] }` | The new view; the mapping rewritten as explicit rules, then distilled by SolutionPersistence; `createInProjects` declares the new one in each project and copies the conditioned property groups of `copyFrom` (MSBuild construction API, `ConfigurationManager.cs`)                                                                                                                                                                    |
| `resx/generate`               | `{ path, root }`                                                                                                                                                                                                                                                                     | `Designer.cs` of a `.resx` (issue #62): `{ written[], reason? }` (`no-project`, `no-generator`, `unsupported-language`)                                                                                                                                                                                                                                                                                                                 |
| `settings/generate`           | `{ path, root }`                                                                                                                                                                                                                                                                     | `App.config` / `Web.config` and `Settings.Designer.cs` of a `.settings` (issue #62): `{ written[], reason? }`                                                                                                                                                                                                                                                                                                                           |
| `solution/migrate`            | `{ path }`                                                                                                                                                                                                                                                                           | The `.slnx` written next to the `.sln` (Baku uses `dotnet sln migrate` from SDK 9.0.200 on)                                                                                                                                                                                                                                                                                                                                             |
| `shutdown`, `exit`            | —                                                                                                                                                                                                                                                                                    | As in LSP; `$/cancelRequest { id }` cancels a request (error `-32800`)                                                                                                                                                                                                                                                                                                                                                                  |

An evaluated project has `sdk`, `targetFramework` (inner evaluation or single target),
`targetFrameworks`, `outputType`, `assemblyName`, `rootNamespace`, `langVersion`, `nullable`,
`packageReferences` (`name`, `version` from `VersionOverride`, `Version` or the central
`PackageVersion`, `central`, `implicit`), `projectReferences`, `items` (Compile / None / Content
counts; absent for the outer evaluation of a multi-targeted project, where the SDK defines no
default items), `imports` (files outside the SDK and the NuGet cache), `assemblyReferences`
(issue #65: `Reference`, `COMReference` and `COMFileReference` items written in the workspace,
`{ include, hintPath?, com, inProject }`, absent when there is none; cache format 4) and
`durationMs`. Paths are relative to the solution directory with `/` separators. Error codes:
`-32001` MSBuild not found, `-32002` unreadable solution, standard JSON-RPC codes otherwise.

- **Adding what exists**: in the solution (`components/dotnet/AddExistingForms.tsx`), projects,
  files or a folder are referred to where they are; `files_scan_folder`
  (`baku_core::additions::scan`) lists the projects and loose files of a folder (`.gitignore`
  followed, 2,000 files at most) and `folderOperations` (`lib/solutionEdit.ts`, tested) mirrors it
  as solution folders, in one `solution/edit`. Files of the root go in `Solution Items`
  (`itemsFolder`): neither format has another place for them. In a project or a folder on disk
  ("Add existing", `lib/fileActions.ts`), `files_import` (`additions::import`) copies the files
  and folders chosen in the system dialog, everything checked first, links to folders and
  `.git` / `node_modules` / outputs left out, then `project/includeFiles` lists them in a classic
  project.
- **File properties** (`FilePropertiesDialog.tsx`, `lib/fileProperties.ts`): on the files under
  the directory of a C#, F# or Visual Basic project of the solution (the deepest one), never on an
  attached folder's.

- **References from the explorer** (issue #65): on a project ("Add reference" submenu), its
  Dependencies node and groups (`components/explorer/referenceMenu.tsx`): "Add NuGet package…"
  opens the NuGet manager on the project (Browse); "Add project reference…" ticks projects of
  the solution, refusing with the reason a cycle (`cycleThrough`, over the evaluated
  `projectReferences`) or target frameworks that cannot serve the project's
  (`frameworkAccepts`: .NET, .NET Standard and .NET Framework, platform suffixes; unknown
  frameworks are never refused), `lib/references.ts`, tested; "Add assembly / file reference…"
  suggests the workspace's `.dll` / `.exe` / `.winmd` files (`findFiles`) or browses for them
  (`pickFiles(…, 'assembly')`). Both go through `project/setProperties`: `addReferences`, or
  `addAssemblies` (files, absolute or relative to the project: `<Reference Include="Name">` with
  the assembly's own name, else the file name, and a `HintPath` relative to the project; a
  reference of the same name gets the new path); "Remove reference" sends `removeReferences` or
  `removeAssemblies` (an `include`, matched by full or simple name, COM references too). Then
  `lib/referenceActions.ts` restores the project (`useNuget.restore`) and evaluates again. Adding
  COM references (typelibs of the Windows registry) is left to Visual Studio. Windows:
  `ReferenceHost` (palette commands, lazy `ReferenceDialogs`), `store/referenceDialogs.ts`.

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

## NuGet package manager (issue #35)

A window per solution or project (Browse, Installed, Updates, Consolidate), like Rider's NuGet
tool window. Everything that touches feeds or project files runs in the workspace host; the UI
only shows and asks.

- **Plugin** (`dotnet/Baku.WorkspaceHost.NuGet`): the NuGet client libraries (NuGet.Protocol,
  NuGet.Configuration, NuGet.Packaging, NuGet.Versioning, NuGet.Credentials 7.9.0,
  docs/licenses.md) live in a plugin that the host loads on first use into **its own
  `AssemblyLoadContext`** (`Baku.WorkspaceHost/NuGetPlugin.cs`), from the `nuget/` folder next
  to the host (`dotnet/NuGetPlugin.targets` copies it on build and publish). MSBuild loads the
  SDK's own NuGet.Frameworks into the default context for its property functions; a newer SDK
  may ship a newer one than Baku's, and a single context would make one of them fail to load.
  MSBuild itself is shared (the plugin's context defers `Microsoft.Build*` to the default one,
  where Microsoft.Build.Locator resolves it). Only strings, tasks and a cancellation token cross
  the boundary: `Entry.InvokeAsync(method, json)` answers `{ result }` or `{ error }`.
- **Methods** (JSON shapes: the plugin's `Model.cs`, `src/lib/nuget/types.ts`):
  `nuget/sources` (`nuget.config` hierarchy from the solution directory, then user and machine,
  through NuGet.Configuration; credentials never answered, only `hasCredentials`),
  `nuget/search` (every enabled source in parallel, merged by id, one more result than asked
  tells whether a next page exists; a failing source is reported, the others still answer),
  `nuget/metadata` (listed versions, latest stable and latest, deprecation and vulnerabilities of
  the asked versions: one registration request per package, eight at a time, for a whole batch),
  `nuget/details` (licence, authors, owners, dependency groups, and the compatibility of the
  chosen projects' frameworks with the package's groups, by NuGet's `GetNearest`),
  `nuget/projects` (installed packages read by MSBuild: `PackageReference` with `Version`,
  `VersionOverride` or the central `PackageVersion`, the file that holds the version, references
  conditioned on one framework of a multi-targeted project; or `packages.config`),
  `nuget/edit` (operations `{ project, action: install | update | uninstall, id, version? }`),
  `nuget/clearCache`. Answers are cached in the host (search two minutes, metadata five) on top
  of NuGet's HTTP cache; `$/cancelRequest` cancels any of them.
- **Edits** (`Edits.cs`, `PackagesConfig.cs`), all or nothing, every file written once at the
  end through `ProjectRootElement` with its formatting kept (as the properties window):
  `PackageReference` gets its `Version` where it is written (the project, or a file of the
  workspace such as `Directory.Build.props`, reported as `defined-in-import`), else a new item
  in the project; with central package management the `PackageVersion` of
  `Directory.Packages.props` changes (one version for every project, `central-shared`), or the
  project's `VersionOverride`, and a new reference has no version. Uninstall removes the
  project's reference and leaves the central `PackageVersion`.
- **packages.config** (.NET Framework): the package and its missing dependencies (lowest
  version of each range, NuGet's default) are downloaded and extracted into the solution's
  `packages/` folder (`repositoryPath` of `nuget.config`, else next to the solution; signatures
  verified with the client policy of `nuget.config`); `packages.config` gets sorted entries with
  the project's framework (`TargetFrameworkMoniker`); the project gets a `Reference` with its
  `HintPath` for each assembly of the nearest `lib/` group (or the nuspec's `<references>`), the
  framework assemblies the package asks for, the `build/<id>.props` / `.targets` imports with
  Visual Studio's `EnsureNuGetPackageBuildImports` check. An update removes what the previous
  version added; an uninstall removes the package only. **Not supported**: content files,
  `install.ps1` / `uninstall.ps1` and `.transform` / `.xdt` config transformations (a
  `content-skipped` note says so), cleaning the `packages/` folder, `-RemoveDependencies`.
  A package without an assembly for the project's framework is refused.
- **Restore**: after an edit, `dotnet restore` of the solution (or the edited project opened
  alone) runs as a task of the tab (`nuget_restore`, Output panel, kit profile `dotnet-build`
  so that `NU1101`, `NU1902`… are diagnostics). A `packages.config` edit downloads its packages
  itself; the **Restore** button runs the host's command line for them,
  `dotnet Baku.WorkspaceHost.dll restore-packages-config [--solution <sln>] <projects>`
  (missing packages only).
- **Credentials**: `nuget.config` credentials (decrypted by NuGet.Configuration) and NuGet's
  credential providers (Azure Artifacts and other plugins, non-interactive) only; Baku stores
  none, and nothing about them reaches the UI but `hasCredentials`.
- **Signatures on Linux and macOS**: NuGet verifies signed packages against the root
  certificates of the .NET SDK (`trustedroots/*.pem`, looked for in the application directory);
  they are copied from the building SDK next to the host. Windows uses its own store.
- **UI** (`src/store/nuget.ts`, `src/components/nuget/`, logic in `src/lib/nuget/`, tested):
  the window is lazy (`NuGetHost`); searches are debounced (300 ms), cancelled when replaced
  (`nuget_cancel`) and cached; the list is virtualised; the metadata of every installed package
  is one request. Explorer: "Manage NuGet packages" on the solution, a project and its Packages
  node; "Show in the NuGet manager", "Update to …" and "Remove" on a package; badges for an
  update, a vulnerability or a deprecation (the metadata of the evaluated packages, asked once
  per tab when the first package row shows).
- **Engine** (`src-tauri/src/nuget.rs`): `nuget_call` passes the `nuget/*` methods through
  (others refused), `nuget_cancel`, `nuget_restore` (`baku_core::dotnet::nuget::restore_spec`).
- **Demo** (`src/lib/backend/demoNuget.ts`): a catalogue of real package names with plausible
  versions (an update, a vulnerable and a deprecated version, prereleases, a private feed),
  central package management in Contoso.Shop, edits that the explorer follows, a simulated
  restore.
- **Tests**: `NuGetTests.cs` with a local fake feed (hand-made `.nupkg`, `nuget.config` with
  `<clear />`): sources, search, versions, details and compatibility, central versions and
  overrides, `PackageReference` edits keeping comments, `packages.config` install with a
  dependency, update, restore and uninstall. `NuGetNetworkTests.cs` runs against nuget.org
  (`BAKU_NUGET_NETWORK=1 dotnet test dotnet/ --filter NuGetNetwork`): search, vulnerabilities,
  install into an SDK project restored by `dotnet restore`, and into a `packages.config` project
  with signature verification.

## Retargeting a solution (issue #36)

"Change target framework…" moves a whole solution, or some projects, to another framework in
one operation (net6.0 → net10.0, net48 → net481, multi-targeting). The UI decides, the workspace
host reads and writes.

- **Facts** (`project/frameworks { projects, solutionPath? }`, `Baku.WorkspaceHost/Retarget.cs`):
  per project its evaluated frameworks (`TargetFramework`, `TargetFrameworks`, or
  `TargetFrameworkVersion` of a project without SDK, as short names), the **element that holds
  them** (`definition`: file, line, raw value; a value that is only `$(Other)` is followed to
  where `Other` is defined), a `problem` when Baku cannot write it (`expression`, `conditioned`,
  `not-defined`, `sdk`, `global`, `not-netfx`), its `packages.config`, `LangVersion` (and whether
  it is set explicitly) and `Nullable`; and the solution's `global.json` (`sdk.version`,
  `rollForward`).
- **Preview** (`src/lib/retarget/preview.ts`, tested): the target list (known frameworks and
  those of the installed SDKs), the new frameworks of each project by mode (`upgrade`: the
  frameworks of the target's family, platform suffix kept; `replace`; `add`), the rows
  (`change`, `unchanged`, `other-family`, `legacy-conversion`: a project without SDK is never
  converted to .NET, `problem`…), projects sharing one element ticked together, SDK warnings
  (no installed SDK builds the target, `global.json` pins an older one: an installed SDK is
  proposed), C# notes (default version, pinned `LangVersion`, `Nullable` without the
  attributes), the package items and the request.
- **Packages** (`nuget/frameworkCheck`, `Baku.WorkspaceHost.NuGet/Retarget.cs`): every installed
  package against the new frameworks, from the extracted package (global packages folder, or
  the `packages/` folder of `packages.config`), else the dependency groups of the feed:
  `compatible`, `fallback` (.NET Framework assets through the SDK's `AssetTargetFallback`,
  NU1701), `incompatible`, `unknown`, `condition` (referenced only for a framework that goes);
  the newest version with assets for every new framework (`update`, ticked by default), the
  version of a platform package (`Microsoft.Extensions.*`, EF Core, ASP.NET Core…) for the new
  .NET (`aligned`, not ticked), and for `packages.config` whether Visual Studio would ask to
  reinstall it (the nearest `lib` / `build` group changes).
- **Apply** (`project/retarget { changes[{ path, frameworks }], packageUpdates?, globalJsonVersion? }`):
  every change is planned first (frameworks valid, definition writable, one value for an element
  shared by several projects, a project without SDK only to one .NET Framework version), then
  every file the operation may touch (projects, their imports, `packages.config`, `global.json`)
  is kept in memory; the frameworks are written by the properties writer of issue #33
  (`MsBuildProperties.WriteFiles`: once per element, formatting kept, `TargetFramework` ↔
  `TargetFrameworks` renamed in place, `v4.8.1` for `TargetFrameworkVersion`), the package
  updates by `nuget/edit` of the plugin (on the projects as they now are), the `packages.config`
  entries by `nuget/retargetConfig` (`targetFramework`, `requireReinstallation="true"`), and
  `global.json`'s `sdk.version` in place. Any failure puts every file back (packages already
  extracted into `packages/` stay). Answers `{ written, restore, reinstall }`.
- **UI**: `src/store/retarget.ts` (window, `applyRetarget`: evaluations and NuGet projects read
  again, `dotnet restore` through the NuGet manager's `restore`, in the Output panel),
  `src/components/retarget/` (lazy `RetargetDialog`, `RetargetHost` with the palette commands,
  `retargetMenu` for the explorer's solution and project menus); a link in the Build section of
  the properties window. Engine: `src-tauri/src/retarget.rs` (`dotnet_retarget_frameworks`,
  `dotnet_retarget`), `baku_core::dotnet::retarget`; `nuget/frameworkCheck` goes through
  `nuget_call`.
- **Demo** (`src/lib/backend/demoRetarget.ts`): Contoso.Shop from net9.0 to net10.0 with the
  internal `Contoso.Reporting` 3.2.0 (.NET Framework assets only, 4.0.0 offered) and EF Core /
  ASP.NET Core aligned on .NET 10; applying writes the demo project files.
- **Tests**: `RetargetTests.cs` (definitions in `Directory.Build.props` and through `$(…)`, a
  shared element written once and two values refused, multi-targeting switched in place, a
  classic project with `packages.config` and its reinstall flags, rollback after a failed
  package update, `global.json`, package checks on a local feed: fallback with an update,
  aligned platform package, incompatible); `src/lib/retarget/preview.test.ts`.
- **Not done**: converting a project without SDK to SDK-style (or to .NET), `app.config` /
  `web.config` (`supportedRuntime`, `httpRuntime targetFramework`), workloads and targeting
  packs of platform frameworks (`net10.0-android`).

## Bestiaire kit (shared packages)

Code shared by the apps of the suite lives in [`MrBiggleux/bestiaire`](https://github.com/MrBiggleux/bestiaire)
(ADR 0004, its `docs/KIT.md`), consumed as the git submodule **`vendor/bestiaire`**, pinned to a
commit. Fix it there, never in the submodule of Baku, then bump the submodule here.

- **Rust**: the kit is its own Cargo workspace, excluded from Baku's (`exclude = ["vendor"]`);
  `bestiaire-logparse` is a `path` dependency of `baku-core` (`[workspace.dependencies]`).
  `cargo fmt --all` also checks it (with the kit's `rustfmt.toml`); clippy and its tests run in
  the kit's own CI.
- **TypeScript**: `@bestiaire/*` resolves to `vendor/bestiaire/packages/*/src/index.ts` (alias
  in `vite.config.ts`, `paths` in `tsconfig.app.json`; `react` deduplicated: the kit only has
  peer dependencies, never run `npm install` in the submodule). CSS files are imported by path
  (`log-render.css`). ESLint and Prettier ignore `vendor/`; Vitest only runs `src/` and
  `scripts/` tests.
- **After a clone**: `git submodule update --init` (or `git clone --recurse-submodules`).
- **Bump**: `git -C vendor/bestiaire fetch && git -C vendor/bestiaire checkout <commit or kit-vX.Y.Z>`,
  then commit `vendor/bestiaire` (`build(kit): …`).
- **CI**: the `bestiaire` repository is public, so a workflow that needs the kit checks it out with
  `submodules: true`, without a token. The only workflow today, `release.yml`, does not build.

Used today: `bestiaire-logparse` (`LineDecoder::push` / `flush`, `with_ansi`, `build_profiles`:
`dotnet-build`, `tsc`, `npm`) in `baku-core::process`, and `<LogLines>` / `findLocations` of
`@bestiaire/log-render` in the Output panel; for the structured logs (#57), `LineDecoder::feed` /
`entries` / `retract_provisional` / `show_pending`, `builtin_profiles`, `detect_format_bytes`,
`CompiledQuery` and `utf16_ranges` in `baku-core::logs`, `<SyntaxText>`, `levelTone`,
`findLocations` and `BUILTIN_PROFILES` in `src/components/logs/`; for the log sources (#60),
`bestiaire-logingest` (`stream::read` / `revision` / `list`, `folder::scan`, `NamePattern`,
`listen::Listener` / `IngestPorts`) in `baku-core::logs_view` and `logs_ingest`, and
`formatSpanDuration` / `shiftedIndex` (the top line of `<LogLines>` kept when lines are dropped); `bestiaire-connectors` (with `bestiaire-net` and
`bestiaire-secrets`) and `@bestiaire/connectors` for the built-in connector plugins (below);
`bestiaire-coverage` (readers, merge, diff coverage) in `baku-core::testing::coverage` and
`git::branch`, and `@bestiaire/coverage` (totals, merge, sort, `toCobertura`, `diffCoverage`) in
the Coverage panel and the editor (issue #77); `@bestiaire/seasons` (calendar, `<SeasonalSky>`,
`<SeasonalAccessory>`, `seasons.css`) for the "Seasons" themes (below).

## Git and Gitsune (issue #75, ADR 0005)

Baku shows what an editor needs around a file (changed lines, blame, the file's history, the
branch it is on); commits, staging, clone, remotes, merging and the repository graph are
Gitsune's (ADR 0005, amended 2026-12-16). The whole integration can be turned off
(`gitEnabled` setting): `store/git.ts` then follows no tab, so no engine call and no watcher.

- **Engine** (`crates/baku-core/src/git/`, libgit2 through `git2`, no network feature): `info`
  (branch, HEAD, upstream, ahead / behind, operation in progress), `status::status` (the whole
  root, in parallel by top-level folders beyond 20 000 tracked files, or only the literal paths
  of a batch; untracked folders not expanded; capped at 50 000 entries), `lines::line_changes`
  (the editor's text against the HEAD blob, no context lines, HEAD lines kept for the inline
  view), `blame::blame` (the editor's text through `blame_buffer`), `watch::GitWatcher` (the Git
  directory without recursion and `refs/`: a commit, checkout or fetch made elsewhere),
  `history::file_history` (the commits of HEAD that changed a file, renames followed, 500 by
  default, at most 20 000 commits scanned) and `history::file_at` (a blob at a revision,
  `<id>^` of a root commit being no file), `branches::branches` / `branches::checkout` (a safe
  checkout: a remote branch goes through a local tracking branch, local changes in the way are
  listed as `git-local-changes`, never overwritten),
  `gitsune::installed` (registered `gitsune:` scheme: registry key on Windows, `Gitsune.app` on
  macOS, a `.desktop` declaring `x-scheme-handler/gitsune` on Linux). A root outside any
  repository costs a walk up its parents looking for `.git`, then nothing: no watcher, no status.
  Paths are relative to the workspace root, which may be a sub-folder of the repository
  (`prefix`). Repositories stay open between calls (`with_repo`, 8 at most): libgit2 reads a
  large index again only when it changed (timings in `docs/performance.md`).
- **Tauri** (`src-tauri/src/git.rs`): `git_*` commands on the blocking pool, one Git directory
  watcher per main tab (`baku://git { key }`), `gitsune_open` (only `gitsune://` links, 16 KiB at
  most, opened by the system).
- **UI**: `store/git.ts` starts on idle after the first render, reads `info` per tab, then the
  status; each batch of the file watcher (`fsWatch.onFilesChanged`) queues its paths (150 ms,
  a whole status beyond 400 paths), a `baku://git` event reads everything again. The entries
  stay outside the store; the explorer gets `GitDecorations` (`lib/git/decorations.ts`: files,
  folders aggregated, untracked folders) rebuilt once per batch, each visible row looking up its
  state in O(depth). The editor (`editor/git.ts`, installed by `createView`, so in every editor
  group) asks for the lines changed 400 ms after the typing pauses and draws them in the line
  decorations column; a click opens an overlay over a view zone with the HEAD lines and
  **Revert** (confirmed, an undoable edit). The blame annotation (setting, off by default) asks
  one blame per version of a model. The file's blame (`fileBlame` toggle per tab and path in
  `store/git.ts`, no dialog) is a column of `before` injected texts, one per line
  (`showIfCollapsed`, no cursor stop): date and author on the first line of a commit's block,
  its summary on the second, a background by age; a click compares the commit's change. Git
  code lenses (`gitCodeLens` setting) join the LSP lenses (`editor/lsp.ts`): one per document
  symbol line already carrying a lens, resolved by `gitLensOf` from the same blame (last author,
  date, number of authors). Lines and blame compare the editor's text with the HEAD blob in the
  blob's line endings (`with_committed_eol`): a CRLF checkout of an LF file (`core.autocrlf`) is
  not "changed" nor "not committed". `lib/git/gitsuneLinks.ts` builds the links (tested),
  `lib/git/handoff.ts` opens them or copies the useful text. The Jira plugin hands its branches
  through the plugin API 1.3 (`baku.git.createBranch`), the AI panel its commit message
  (`SendToGitsune`, with the branch's Jira key).
- **Revisions in the comparison**: a side `git:<revision>:<location>:<path>`
  (`lib/git/revisions.ts`, tested; `HEAD` or a commit id, `^` for its parent) is read by
  `CompareSource.read` through `git.fileAt`, read-only, named "file @ abc1234". The file history
  dialog (`components/git/FileHistoryDialog.tsx`, lazy) compares a commit with its parent or with
  the current text; a click on the blame column does the same; "Compare with HEAD" is in the
  tab and editor menus, and in the **Git** submenu of the explorer's solution, project and file
  menus (`components/git/gitMenu.tsx`). The branch picker (`BranchPicker.tsx`, lazy, from the status bar's branch)
  refuses to switch while a document is unsaved, then reloads the Git state; the open documents
  follow the files through the file watcher.

## Integrations: Jira, Confluence, GitHub, webhooks (issues #49, #56)

Built-in plugins since #56 (ADR 0010: first built as core integrations in #49), on the kit's
connectors (ADR 0004, 0005, 0006). Off by default, like every plugin: enabled in
Settings › Plugins, nothing runs before.

- **Plugins** (`src-tauri/resources/plugins/{jira,confluence,github,webhooks}/`): manifests,
  locales, and `main.js` bundled by `npm run plugins:build` (`scripts/build-plugins.mjs`) from
  their TypeScript sources `src/plugins/builtin/<name>/main.ts` (+ `shared.ts`), which import
  `@baku/plugin-api` and `@bestiaire/connectors` (`branchJiraKey`, `parseGitRemote`, the kit's
  types). The bundles are committed and checked by `scripts/build-plugins.test.mjs`. Views:
  Jira's _Issues_, Confluence's _Pages_, _GitHub_ (in the Plugin views panel); Jira issue keys
  as `editorPatterns` (`verify`: one batched, cached lookup per document); PR review threads as
  comment threads (reply, resolve); webhooks on `events.on`.
- **Services** (`src-tauri/src/connectors/`): `services.rs` registers the private services
  `jira`, `confluence`, `github` (the kit's actions, plus the code scanning of the CodeQL plugin,
  `code_scanning.rs`, with the GitHub plugin's accounts) and `webhooks` (`send`); `settings.rs`
  builds the kit's settings from the calling plugin's `list` settings and keychain entries,
  keeping only the hosts its `network` permission grants; `actions_log.rs` decodes an Actions
  job log with the log engine (`job_entries`); `repo.rs` reads the branch and remotes of a
  workspace (`workspace.current().repository`). Errors keep the kit's codes
  (`ErrorCode::Kit`, translated in `errors` from `locales/*/connectorErrors.ts`).
- **Settings and secrets**: in the plugins' state (`plugins.json`), the sites, accounts and
  webhooks as `list` settings (`sites`, `accounts`, `hooks`), their tokens and webhook
  addresses in the plugin's keychain namespace (`plugin:baku.jira:sites.<item>.token`…),
  deleted with their item. The UI never sees them (`secretHas` only).
- **Migration** (once): `connectors.json`, `webhooks.json` and the keychain entries
  `connector:<id>:<path>` / `webhook:<workspace>:<id>` of #49 move to the plugins
  (`connectors/migrate.rs`, at the first plugin list, the old files renamed `*.json.migrated`,
  a setting the user already has never overwritten); the integrations turned on
  (`baku.integrations` of the local storage) become enabled plugins (`src/plugins/migrate.ts`).
- **Demo**: the real bundles run in Web Workers; their services are simulated by
  `lib/backend/demoConnectors.ts` (a Jira Cloud site with writes, a Confluence space, the
  `contoso/shop` repository, webhooks answering 200), the demo's sites and accounts given as
  the plugins' settings (`demoPlugins.ts`).
- **Daily work** (issue #74): the kit's `projects`, `issue_types`, `create_issue`, `log_work`,
  `boards` / `board` (active sprint) and the relations of `issue_detail` for Jira; `spaces`,
  `page_tree`, `recent` for Confluence; `issue_titles` for GitHub. The workspace is bound to
  Jira projects and Confluence spaces by `.baku/integrations.json` (docs/plugins.md); the AI's
  commit message gets the branch's Jira key (`lib/ai/commitKey.ts`); a failed task reaches the
  webhooks (`task.finished`).
- **Network**: one request per list or detail (PRs with reviews and checks in one GraphQL
  request of the kit, issues of the editor by `key in (…)`), searches debounced (300 ms by the
  view's bar), retries on 429 / 503 by the kit. GitHub's device-code login needs Baku's OAuth
  app: not offered yet (a personal access token is).

## Plugins (issue #53, ADR 0010)

Authoring guide, manifest and API reference: [plugins.md](plugins.md).

- **Package** `packages/plugin-api` (`@baku/plugin-api`, alias in `vite.config.ts` and
  `tsconfig.app.json`): manifest types and JSON schema, data shapes (SARIF-shaped findings,
  views, decorations, comment threads, events), the message protocol, and `bootWorker`, the
  worker side of the API. `bootWorker` is **self-contained** (its source text is put in front
  of the plugin's module, `worker.test.ts` runs it from its text alone).
- **Core** (`crates/baku-core/src/plugins/`): `manifest.rs` (validation, coded errors
  `plugin-invalid` / `plugin-incompatible`, API and Baku version ranges), `permissions.rs`
  (processes, network hosts with `setting:` entries, workspace, keychain namespace
  `plugin:<id>:<name>`, services; `covers` for the approval of an update), `registry.rs`
  (built-in plugins from the resources, user plugins in `<app data>/plugins/<id>/`, state in
  `<app config>/plugins.json`: enabled per user and per workspace path, approved permissions,
  settings; install from a folder or a `.bakuplugin` zip with the tools' safe unpacking),
  `native.rs` (native side: JSON-RPC client of `dotnet::rpc`, own process group, kill tree),
  `services.rs` + `sarif.rs` (core services, `sarif.read` on the kit's SARIF reader),
  `codeql.rs` and `sonar.rs` (private services of the built-in analysis plugins on the kit's
  `bestiaire-analysis`, issue #52), `kit.rs` (Baku's HTTP identity, the small async runtime of
  the kit's clients, cancellation of a service call), `net.rs` (`{secret:…}` headers,
  device flow answers), `analysis.rs` (`.baku/analysis.json`), `workspace_contains`.
- **Tauri** (`src-tauri/src/plugins.rs`): management commands (Settings › Plugins only) and
  requests of a plugin (`PluginCall { id, workspace, root }`, each starting with
  `PluginRegistry::active`, then the permission check). HTTP through the kit's `bestiaire-net`
  (public internet only, except a host typed in a setting; no redirect followed), secrets
  through `bestiaire-secrets` (service `Baku`), native notifications as `baku://plugin`.
  Processes go through `baku_core::process` (output in the plugin's channel), tracked per
  plugin and stopped with it.
- **UI** (`src/plugins/`): `PluginsHost.tsx` (in the shell; loads `manager.ts` once idle),
  `manager.ts` (one worker per plugin, activation events, router of the API, palette commands,
  events of Baku from the build, tests, debug, output and editor stores), `runtime.ts` (a
  worker from a blob URL, handshake, requests with timeouts and cancellation, heartbeat;
  `inProcessWorker.ts` runs it in the tests), `store.ts` (list, worker states, status items,
  editor contributions, dialogs), `findings/` (model and store), `ui/` (Findings panel,
  Plugin views panel, Settings › Plugins, approval / device code / reply dialogs, Markdown
  without raw HTML), `src/editor/plugins.ts` (markers, hovers, decorations, comment threads,
  editor patterns). Contract: `Backend.plugins` (`src/plugins/types.ts`), engines in
  `tauri.ts` and `lib/backend/demoPlugins.ts`.
- **Start-up** (ADR 0008): nothing of the host is in the start-up chunk; the list is read once
  the window is idle, and a worker starts only on an activation event. The Findings and Plugin
  views panels are `React.lazy`.
- **CSP**: unchanged. Workers come from blob URLs (`worker-src 'self' blob:`); the worker's code
  is one module (boot, then the plugin) so it needs no `script-src blob:`.
- **Demo**: the sample `examples/plugins/hello` (user plugin), the built-in fake analysis
  plugin (`demoAnalysis.plugin.js`: a process, `sarif.read`, findings, an action, issue keys)
  and the real CodeQL and SonarQube plugins on simulated tools (`lib/backend/demoAnalysis.ts`:
  the `codeql`, `sonar` and `github` services, the CodeQL CLI, git, the scanners), in real Web
  Workers; `src/plugins/demo.test.ts` runs them end to end, `src/plugins/builtin.test.ts` tests
  the logic and the texts of the built-in plugins against a fake API.
- **Built-in analysis plugins** (issue #52): `src-tauri/resources/plugins/codeql/` and
  `sonarqube/` (manifest, worker module, `fr` / `en` / `sr` texts), bundled and disabled by
  default. They hold no tool logic: command lines, SARIF, the SonarQube Web API and the GitHub
  code scanning alerts are core services on the kit (`codeql`, `sonar`, `github` in
  `src-tauri/src/code_scanning.rs` with the account of the GitHub plugin); the programs run
  through `processes.run`. Tokens stay in the keychain (`SONAR_TOKEN` filled in by the core).
  Errors of the kit keep their code (`ErrorCode::Kit`), translated in `analysisErrors.ts`.

## Tasks, builds and output (issues #21, #22, #23)

- **Processes** (`baku_core::process`): a command with piped stdout / stderr (no pseudo-terminal:
  the integrated terminal is for interactive shells), owned by a main tab (ADR 0009) and stopped
  with it and when Baku exits. Four threads per process (two readers, a waiter, an emitter): the
  emitter decodes each stream with its own `LineDecoder` of the kit (ANSI sequences removed,
  colours kept as UTF-16 spans, level, `file`, `line`, `column`, `code`, `project`, `message`
  columns of the profile) and sends batches every 50 ms at most (`baku://process`
  `{ id, entries }`), then `{ id, exit: { code, killed, durationMs } }` once both pipes are
  closed (or 500 ms after the exit, when a grandchild keeps them open).
- **Stop = kill tree**: on Unix the child leads its own process group (`process_group(0)`),
  which receives `SIGTERM`, then `SIGKILL` after 1.5 s; on Windows its job object is terminated
  (see "Process lifetime" below).
  `restart` stops, waits up to 5 s for the end (a dev server must free its port), then starts the
  same command again. On Windows, `npm` / `pnpm` / `yarn` (`.cmd` scripts) are found through
  `PATH` and `PATHEXT`.
- **npm tasks** (`baku_core::tasks`): every `package.json` with scripts, `.gitignore` honoured,
  `node_modules`, `bin`, `obj`, `dist` skipped (depth 8), the root first; manager from
  `packageManager`, else the nearest lock file (`pnpm-lock.yaml`, `yarn.lock`,
  `package-lock.json`), else npm. Scripts run as `<manager> run <script>` in their folder with
  `FORCE_COLOR=1` (tools keep their colours on a pipe), read with the `npm` profile (`tsc` for a
  `tsc` script). Custom tasks (`command`, `args`, `cwd` relative to the root, `env`, optional
  `profile`) are saved in `.baku/tasks.json` (`{ "version": 1, "tasks": [...] }`).
- **.NET build**: `dotnet build <target> [-t:Rebuild] -c <configuration> [-p:Platform=…]
-nologo -p:GenerateFullPaths=true` (or `dotnet clean`), with `DOTNET_CLI_UI_LANGUAGE=en` and
  `MSBUILDTERMINALLOGGER=off`. **Decision**: the console output is parsed by the kit's
  `dotnet-build` profile rather than a custom MSBuild logger or a binary log (spec §6 prefers a
  structured logger): it needs nothing shipped or loaded into MSBuild, works with every SDK, and
  the same lines feed the Output panel. Full paths and English messages make the parsing
  reliable; MSBuild repeats each diagnostic in its summary, the UI keeps one of each. A logger
  in the workspace host (structured errors, project of each message, progress per project)
  remains the next step if the parsing falls short.
  `crates/baku-core/tests/dotnet_build.rs` builds a real project with an error and a warning
  through this path (ignored by default: `cargo test -p baku-core --test dotnet_build -- --ignored`,
  to run by hand on each system).
- **.NET Framework compile check** (issue #37, design in
  [spikes/netfx-build-on-macos.md](spikes/netfx-build-on-macos.md)): outside Windows (and on
  Windows without Visual Studio's MSBuild, below), a target with legacy (`TargetFrameworkVersion v4.x`) or SDK-style `net4x` projects is built by
  `crates/baku-core/src/dotnet/netfx.rs` instead: `plan` reads the project files (no
  evaluation) and lists the skipped projects (SSDT, C++, WPF / WinForms without
  `Microsoft.NET.Sdk.WindowsDesktop`); `generate` writes MSBuild files into
  `<app cache>/netfx/<target>-<hash>/` (templates in `dotnet/netfx/`), passed as global
  properties of `dotnet msbuild check.proj -restore`: `netfx.props` (`DirectoryBuildPropsPath`,
  re-imports the solution's own `Directory.Build.props`, `obj/` in the cache),
  `netfx.before.targets` / `netfx.after.targets` (`CustomBefore/AfterMicrosoftCommonTargets`,
  chaining the values the solution or the environment gives them: `bin/` in the cache,
  reference assemblies, package assets read from `project.assets.json` by an inline task,
  satellites with `Csc`, case fixes on Linux, WinFX targets), `VSToolsPath` pointed at empty
  stand-ins of Visual Studio's targets in `<app cache>/netfx/vstools/v17.0/` (`VS_STUBS`: T4,
  web applications, publishing, TypeScript, MSTest, VSIX; an unconditional import resolves;
  the T4 one prints `BAKU006` when `TransformOnBuild` is true; `VisualStudioVersion=17.0`),
  a restore-only project that
  downloads `Microsoft.NETFramework.ReferenceAssemblies.<tfm>` and the `packages.config`
  packages into `<app cache>/netfx/packages/` (the .NET SDK's NuGet does not restore
  `packages.config`: `check.proj` copies them into the solution's `packages/`), and a solution
  filter without the skipped projects. **Decision**: no SDK-internal targets
  (`ResolvePackageAssets`), so no SDK band to pin; notes are MSBuild messages with `BAKU00x`
  codes, read by the same profile and translated by the UI (`store/compileCheck.ts`). The UI
  asks `dotnet_compile_check` for the status bar badge; the setting `netfxBuild` chooses the
  builder (`dotnet`: neither). `crates/baku-core/tests/netfx_build.rs` compile-checks the
  fixture solution `tests/fixtures/netfx` for real (ignored by default, needs nuget.org; it
  includes a project with an unconditional T4 import). A `.sln` older than Visual Studio 2010
  (`Format Version` below 11.00) is no longer read by the MSBuild of recent SDKs (`MSB4025`
  with SDK 10.0.403): its projects are built directly, with the `Solution*` properties a
  solution build gives them.
- **Windows Workflow Foundation 3** (ADR 0020, WF-M0, issue #92): `dotnet/wf3.rs` detects the
  WF3 projects while `netfx::plan` reads the project files (type GUID
  `{14822709-B5A1-4724-98CA-57A101D1B079}`, `System.Workflow.*` / `System.WorkflowServices`
  references, `.xoml` / `.rules` items, an import of `Workflow.Targets`) and counts their XOML
  workflows, code-only workflows (a compiled `*.designer.cs` that sets `CanModifyActivities`)
  and `.rules` files: `CompileCheckProject.wf3` (`{ xoml, codeOnly, rules }`, absent for
  another project). Compile check, workaround H (`netfx/workflow.targets`): for a project that
  imports `Workflow.Targets` below `$(MSBuildExtensionsPath)` (Visual Studio 2005 and 2008),
  `netfx.after.targets` imports the `ImportAfter` wildcards of the real folder, switches them
  off, then points `MSBuildExtensionsPath` (and `32`, `64`) at empty stand-ins in
  `<target>/msbuild/` (`WORKFLOW_STUBS` and the paths the projects write); the project's own
  import comes after `Microsoft.CSharp.targets`, so it finds them and the rest of the project
  compiles against `Microsoft.NETFramework.ReferenceAssemblies.net35`. Every `.xoml` item gets
  the note **`BAKU007`** (info, located on the file: "XOML workflows not compiled: they need
  the WF compiler of .NET Framework"); its `.xoml.cs` code-beside stays in `Compile` (the
  user's class, handlers and properties, which the host references; only the fields of named
  activities, generated by the WF compiler, are missing). An unconditional
  `$(MSBuildToolsPath)\Workflow.Targets` import (Visual Studio 2010+) cannot be stood in
  (reserved property, `MSB4004`): the project is skipped with **`BAKU008`** (warning). The
  workspace host's `project/frameworks` reports `workflow: true` for these projects and the
  retarget dialog notes that `System.Workflow.*` is obsolete on .NET Framework 4.x.
  `crates/baku-core/tests/netfx_wf3.rs` compile-checks the corpus `examples/wf3` for real
  (ignored by default); results and the CoreWF 6.0.3 check in
  [spikes/corewf.md](spikes/corewf.md).
- **WF3 reader** (`dotnet/Baku.Wf3`, ADR 0020 W2–W4, WF-M1; published by
  `scripts/dotnet-build.mjs` into `resources/dotnet/wf3/`, next to the EF probe): net8.0 with
  `RollForward=Major`, run as `dotnet Baku.Wf3.dll read --project <file> --output <file>` (exit
  0 once the file is written, problems inside; 2 for bad arguments; `--format-version` prints
  1). Unlike the EF probe it never loads nor runs the user's code (W3), so it works on every OS:
  the project XML is read as written (`Compile`, `.xoml` / `.rules` items of any type,
  `HintPath`s, `ProjectReference`s followed transitively for their sources), C# is parsed by
  Roslyn without compiling (`Microsoft.CodeAnalysis.CSharp`, syntax only, types matched by
  name), referenced assemblies by `System.Reflection.Metadata`. Readers: `CodeReader` (the
  designer's `InitializeComponent`: `new` activities, properties, handlers, code and rule
  conditions, `ActivityBind`s, parameter bindings, `Activities.Add`), `XomlReader` (elements,
  attributes, `{ActivityBind}`, property elements, line information), `RulesReader` with
  `CodeDomPrinter` (CodeDOM → C#, unknown nodes as `/* unsupported: … */`); `Analysis` adds
  the findings (W8), the complexity and the recommended target (W1), each rule documented in
  its code. Shape: `Model.cs` ↔ `wf3/model.rs` ↔ `lib/wf3/types.ts`; tests in
  `dotnet/Baku.Wf3.Tests` (the corpus, the printer, an assembly-only custom activity compiled
  by Roslyn in the test, the JSON shape).
- **WF3 conversion** (ADR 0020 W1, W6–W8, WF-M2 and WF-M3): `dotnet Baku.Wf3.dll convert --request <file>
--output <file>`, target `csharp` or `corewf`. The request and the result are
  `lib/wf3/conversion.ts` ↔ `wf3/model.rs` ↔ `Conversion.cs`; the engine (`baku_core::wf3::
convert`, command `wf3_convert`) writes nothing. `Converter` and `WorkflowConverter` turn each
  workflow into a class with `RunAsync` (the activity mapping of the ADR), its rules into
  methods, its external events into an events class (`WorkflowEvent<T>`), and copy the support
  types without WF3 so the new project builds alone; `CodeWriter` records the exact line of
  every `// TODO(wf3)`. The UI (`components/wf3/Wf3ConvertDialog.tsx`, `store/wf3.ts`) previews
  each file in Monaco's diff editor, then writes the files and `MIGRATION.md`
  (`lib/wf3/convert.ts`), adds the project to the solution, updates `.baku/wf3/migration.json`
  and builds the project. Tests: the corpus and a synthetic XOML project, compiled by Roslyn
  in `Baku.Wf3.Tests`; `crates/baku-core/tests/wf3_read.rs` (ignored) converts the corpus.
  **CoreWF target** (WF-M3, `WorkflowConverter.CoreWf.cs`, `CoreWfSupport.cs`): the same
  planning, handlers, rules, support types and TODO tracking, but the class becomes
  `<Name>Data` (its fields, handlers and rules, `[Serializable]`, members the activities call
  made `internal`) and the activity tree a CoreWF `Activity` built in C# (`<Name>.cs`:
  `Implementation` returns `Sequence` / `If` / `While` / `Pick` / `Parallel` / `ForEach` /
  `TryCatch` / `StateMachine`…, lambdas on the data through `LambdaValue`, no expression
  compiler); external events are bookmarks (`WaitForEvent<TData, TArgs>`, names in
  `<Name>.Events.cs`), local services are workflow extensions (`CallService<TService, TData>`),
  custom activities become `CodeActivity` stubs. `<Name>Host.cs` derives the shared
  `WorkflowHost<TData>` (`WorkflowApplication` per instance: `Start`, `ResumeAsync`, `Raise…Async`,
  unload on persistable idle, wake of due `Delay`s); `FileInstanceStore.cs` is an `InstanceStore`
  with one XML file per instance (`DataContractSerializer` with type names, owner and lock
  handshake, `Unloaded` fires). The csproj references `UiPath.Workflow` 6.0.3. The tests compile
  the output against `UiPath.Workflow.Runtime` and run it in a collectible `AssemblyLoadContext`
  (both corpus paths, the state machine, a persistence round trip).
- **WF3 host code** (ADR 0020 W8, WF-M4): `dotnet Baku.Wf3.dll hosts --request <file> --output
<file>` (exit 0 once written, unreadable files in `problems`; 2 for bad arguments or an invalid
  request). The request lists every C# project of the solution; the result is
  `lib/wf3/host.ts` ↔ `wf3/` ↔ `Hosts.cs`. `HostScanner` parses each project's `Compile` items
  (SDK style: the folder's `*.cs` minus `bin`/`obj`) with Roslyn, without compiling: types are
  matched by name (aliases followed), with the declared type or initializer of a local,
  parameter, field or property, casts, `GetService<T>()` and `CreateWorkflow` / `GetWorkflow`
  giving a `WorkflowInstance`. It finds the runtime (`new`, start, stop, `Dispose`, the `using`
  on it), `CreateWorkflow(typeof(X))` (X resolved in the sources of the request and of the
  projects they reference) or of an `XmlReader` (XOML), instance control, runtime events, services
  (SQL persistence and tracking, scheduler, `ExternalDataExchangeService` and its local services
  by their `[ExternalDataExchange]` interfaces, others), dynamic update, WCF hosting; runtime code
  only in files naming `System.Workflow` or `WorkflowServiceHost`. In classes implementing an
  `[ExternalDataExchange]` interface it reports each raised event: `E(…)`, `E?.Invoke(…)`, a
  local copy of `E`, the backing field of an explicit `add`, and `Raise(E, …)` when that method
  of the class invokes its parameter. `HostConfig` reads the projects' `.config` files (items and
  `App.config` / `Web.config`): `workflowRuntime` sections (default names and any `<section>` of
  type `WorkflowRuntimeSection`, WCF's behaviour) and their `<Services>` entries, with XML line
  information. Connection strings are never written: a literal is masked (`Password`, `Pwd`,
  `User ID`, `UID`, `User` values become `••••••`, in `detail` and `code`), a
  `ConnectionStrings["X"]` gives `X`; `persistence.connectionStrings` holds the names (a
  literal: the `.config` entry with that value, else `literal:<Initial Catalog>`). Tests in
  `HostsTests` (the corpus host, extended with SQL tracking and a `WorkflowRuntime` section).
- **Visual Studio's MSBuild** (issue #69): the .NET SDK's MSBuild sets `VSToolsPath` to its own
  folder, where Visual Studio's targets do not exist, so `dotnet build` fails with `MSB4019`
  on legacy projects. On Windows, `dotnet/netfx/msbuild.rs` finds `MSBuild.exe` with
  `vswhere -latest -prerelease -products * -requires Microsoft.Component.MSBuild -find
MSBuild\**\Bin\MSBuild.exe` (`parse_vswhere`, pure; a found path is kept while it exists),
  and `netfx::plan_build` picks the builder (`msbuild::choose`, pure): setting `auto` (default)
  → Visual Studio's MSBuild on Windows when found, else the compile check; `visual-studio` →
  always (missing: `tool-unavailable`, no fallback); `compile-check`; `dotnet`. The command is
  `MSBuild.exe <target> -restore -p:RestorePackagesConfig=true -t:<action> -m -nologo -v:m
-clp:Summary -p:GenerateFullPaths=true -p:Configuration=… [-p:Platform=…]` (no restore for a
  clean), `VSLANG=1033` for English messages, read by the same `dotnet-build` profile (same
  console logger; tested on a sample of its output) and run as a process tree like any build
  (`process::lifetime`). It needs no .NET SDK. `CompileCheck.builder` / `msbuild` tell the
  status bar badge which one builds.
- **UI**: `store/output.ts` keeps one channel per task key and per tab (a new run replaces the
  output of its channel; 50 000 lines at most); events that arrive before `start` returns are
  kept and replayed. `store/build.ts` turns the entries with a code into diagnostics
  (`lib/diagnostics.ts`: paths brought back to the workspace, deduplicated, counted by project
  for the explorer badges) and shows the Error List when a build has errors.
- **Demo** (`lib/backend/demoProcess.ts`): `ng build` with a warning, `ng serve` that keeps
  running, `ng test`, `ng lint`, two custom tasks, and `dotnet build` of Contoso.Shop with one
  error and two warnings located in real demo files.
- **Fast up-to-date check** (as Visual Studio's): `baku_core::dotnet::uptodate::build_stamp`
  sums the inputs of a project and of the projects it references (size and modification time of
  every file of their folders, `bin/`, `obj/`, `node_modules/`… left out, plus their imports and
  the `global.json`, `NuGet.config`, `Directory.*.props` above them). `store/build.ts` keeps the
  stamp taken when MSBuild starts (after T4) once the build succeeded with the same stamp at its
  end; `buildAndWait` (every start: debug, run, profiler) skips `dotnet build` when the stamp
  is the same and the output exists (setting `upToDateCheck`). The Build buttons always build.
- **Locked outputs**: before a build a start needs, `freeOutputs` (store/debug.ts) asks to stop
  the programs of the tab that run (debugged or run), whose files the build would fail on.

## Environment of the login shell (macOS, Linux)

Started from the Finder, the Dock or a desktop menu, Baku gets the launchd / session environment
(`PATH=/usr/bin:/bin:/usr/sbin:/sbin` on macOS): no Homebrew, nvm, fnm, volta or
`~/.dotnet/tools`. A `dotnet build` whose MSBuild targets run `npm` or `sass` then fails (a
generated `wwwroot/css/*.min.css` is missing for the static web assets) while it succeeds in a
terminal or in Rider, which loads the shell environment.

`baku_core::shell_env::load_into_process`, the first call of `run()` (only thread, so
`set_var` is sound), runs `$SHELL -i -l -c` once, reads `env -0` between two markers and adds it to
Baku's environment, inherited by every child (builds, tasks, terminals, language servers,
debuggers). `PATH` is replaced, other variables are only added. Skipped on Windows, when started
from a shell (`SHLVL` set) and with `BAKU_SHELL_ENV=0`; the shell sees
`BAKU_RESOLVING_ENVIRONMENT=1`; after 5 s it is killed with its process group and nothing changes.
The outcome is logged at start-up.

## Process lifetime (issue #59)

No process started by Baku outlives it, however Baku ends: closed normally, crashed, killed
(`kill -9`, Task Manager), or ended with the session (logout). `baku_core::process::lifetime`
holds the design; every long-running child goes through it.

- **Trees**: each child is the root of a `Tree`, the root and everything it starts.
  `lifetime::spawn` starts a child as a root, `Supervised` keeps a root without a waiter thread
  (its reaps go through it), `adopt_terminal` adopts a shell started by `portable-pty`.
  `Tree::terminate` asks the tree to end (`SIGTERM`; `SIGHUP` + `SIGCONT` for a terminal's
  session), `Tree::kill` kills it, `stop_trees` does both for several trees at once (grace
  shared, so an exit waits once). A root that ends **by itself** releases its tree
  (`Tree::release`): what it left on purpose (an MSBuild node or the compiler server after a
  build, a background job after `exit` in a terminal) is not tracked any more, and a group id
  that may be reused is never signalled again. A tree dropped without a release is killed.
- **Windows**: one job object per tree, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (and
  `BREAKAWAY_OK`, so that a process asking to leave, such as an installer, starts instead of
  failing), assigned right after the spawn (`windows-sys`); descendants join it by themselves,
  including processes whose parent ended (which `taskkill /T` missed). Stop: `TerminateJobObject`.
  When Baku dies, the system closes its handles and every job kills its processes. The
  assignment happens just after `CreateProcess`: a child that starts a process in its first
  microseconds could escape (std offers no suspended start); `taskkill /T /F` remains the
  fallback when a job cannot be created.
- **Unix**: the root leads its own process group (a terminal's shell its own session, found
  with `ps -t <tty>`, POSIX: its jobs have groups of their own). Signals go to the group and to
  the root itself (a shell with job control may leave its first group). `stop_trees` also stops
  the descendants that left the group (`setsid`, Node's `detached`, as js-debug starts a
  browser), found by parent with `ps` while their roots still run; after an abrupt end of Baku,
  only the job object (Windows) still catches those.
- **Abrupt end (Linux, macOS): the watchdog.** On the first tree, Baku starts `/bin/sh` with a
  tiny loop (`watchdog::SCRIPT`), in its own process group, ignoring `HUP` / `INT` / `TERM`
  (Ctrl+C in the terminal Baku was started from). Baku writes `+g<pgid>` / `-g<pgid>` (and
  `s<sid>` for a terminal) on its stdin; when that pipe closes, which the kernel does whatever
  the way Baku ends, the watchdog kills what is still listed (`kill -KILL -- -<pgid>`,
  `pkill -KILL -s <sid>`) and exits. **Decision**: a pipe rather than kqueue `NOTE_EXIT` or a
  helper binary: the same code on Linux and macOS, nothing to ship or sign, and it is never on
  the start-up path. A watchdog that was killed is started again on the next tree, with the
  whole list.
- **Linux**, in addition: `PR_SET_PDEATHSIG = SIGKILL` on every root (in `pre_exec`, with a
  check that Baku did not die before it), in case the watchdog itself was killed. The signal
  follows the **thread** that spawned the child, not the process, so roots are spawned by one
  `process-spawner` thread that lives as long as Baku: a root spawned by a Tokio blocking thread
  would be killed when that thread retires after 10 s idle.
- **Terminals** (`src-tauri/src/terminal.rs`): closing a terminal (or its tab) hangs up its
  session, then kills what is left after 500 ms (a `nohup` job included), off the UI thread.
  Closing the PTY alone was not enough: a job that ignores `SIGHUP`, or one in another process
  group, kept running. On Unix, an abrupt end of Baku also hangs up the PTY (the kernel signals
  the session) and the watchdog kills the session.
- **Managers**: tasks and builds (`process.rs`; plugin processes, CodeQL / Sonar scanners and
  NuGet restores run as tasks), test listings (`testing/listing.rs`, killed on time-out),
  language servers (`lsp/server.rs`: `shutdown`, then `exit`, two seconds each at most, then the
  tree: tsserver under typescript-language-server, the Angular server's own), the workspace host
  (`dotnet/host.rs`), debug adapters (`dap/session.rs`: netcoredbg and its debuggee, js-debug
  with its Node targets and browser; what an adapter leaves when it ends is killed with it),
  plugin native sides (`plugins/native.rs`). Short commands that Baku waits for at once
  (`node --version`, `ps`, the SDK list of `dotnet`) are left as they are; Loginu, opened from
  the logs, and the installer started by the updater are meant to outlive Baku: not trees.
- **Exit** (`src-tauri/src/lib.rs`, `RunEvent::Exit`): reached on every exit route Tauri
  handles (last window closed, Cmd+Q, menu or Dock Quit, `app.exit` of the updater; a second
  launch is handed to the running instance by the single-instance plugin and exits before
  starting anything). The managers stop **together** (`std::thread::scope`), so the wait is the
  longest graceful stop, not their sum: hosts, watchers, **terminals** (they were not stopped
  before #59), tasks (`stop_all` now waits for the `SIGKILL` itself, which a thread left alone
  lost when Baku exited), log files, language servers, debug sessions, plugins.
- **Tests** (`crates/baku-core/tests/process_lifetime.rs`, Unix, in the default run, about
  2 s): each manager starts a fake child that starts a grandchild
  (`tests/fixtures/lifetime/fake-server.sh` answers JSON-RPC and DAP), is stopped or dropped,
  and no pid of the tree may survive; a task ignoring `SIGTERM` is killed by `stop_all`, one
  whose child left the group (`setsid`, Linux) too; a task that ends by itself releases its
  leftovers; the test binary re-runs itself as a helper holding
  a tree and is killed with `SIGKILL` (the watchdog kills the tree; on Linux, without the
  watchdog, the root still dies by its death signal). The debug adapter (`dap::session`) and
  the terminals (`src-tauri`, a `set -m` job ignoring `SIGHUP`) have the same tests next to
  their code; the plugin native side's is in `plugins/native.rs`.

**Manual checks** (no CI runs them; after a change to `lifetime.rs`, `terminal.rs` or the exit
handler). Open a workspace with a .NET project and an Angular or Vite project, then start: a
terminal running `npm start` plus a second one running `ping -t localhost` (Windows) or
`nohup sleep 600 &` (macOS), the `ng serve` task, a .NET build, a C# and a TypeScript file
(Roslyn, typescript-language-server and tsserver), a .NET debug session and a JavaScript one
that opens Chrome. Note the processes: Task Manager › Details with the "Command line" column
(Windows), `ps -axo pid,ppid,pgid,command` (macOS). Then check that none of them remains:

1. after closing the window (Windows) / Cmd+Q, menu Baku › Quit and Dock › Quit (macOS);
2. after ending Baku abruptly: Task Manager › End task, then End process tree on another run
   (Windows); `kill -9 <pid of Baku>` and Activity Monitor › Force Quit (macOS);
3. after an update installed from Settings (Windows: the installer must still run and restart
   Baku);
4. Windows only: Baku started from Windows Terminal, closed: the terminal's own processes
   survive, Baku's do not; and logging off with Baku open.

## Structured logs (issue #57)

The output of a run, of a debug session or of a task, and log files, read by the kit's log engine
(Loginu's, ADR 0004) as events with columns, shown by a lighter Loginu.

- **Engine** (`baku_core::logs`): a `LogDocument` keeps every event of its source in the kit's
  decoder (`feed` mode: the last multi-line event may still grow, a followed file's last line is
  shown provisionally), plus three facts per event computed once, in parallel (rayon): common
  level, category (interned: `logger` / `SourceContext` / `Category`) and correlation id
  (interned). The correlation id is the first non-empty column named `TraceId`, `RequestId`,
  `CorrelationId`, `x-correlation-id`, `reqId` or `OperationId` (also as `…:TraceId`, the
  kit's `@tr` → `traceId`), else one written in the text by the console formats
  (`=> SpanId:…, TraceId:…`, `RequestId:…`). The filtered view is a list of event indices;
  new data only decodes and filters the events from the first that changed (`LogUpdate.from` is
  the first filtered position to read again). Filters (`LogQuery`): shown levels (an event
  without a level counts as INFO), category prefix (without case), text (the kit's
  `CompiledQuery` over the event and all its values; matches of the message returned as UTF-16
  ranges) and correlation id; evaluated by blocks of 64 K events in parallel, a newer query for
  the same document cancels an older one between blocks (`cancelled`). Rows (`LogRow`): time
  (as written, and in ms when the format has one), level, category, message without its
  exception, exception (the `exception` column of JSON formats; else the next lines of a
  multi-line event, or the lines of a message from the first that starts an exception or a
  stack trace, the six-space indentation of the ASP.NET Core console removed), correlation id
  and the other non-empty columns as properties (64 at most, values clipped at 4 000
  characters). 2 000 rows per call at most.
- **Sources**: an Output channel (`logs_create`, then `logs_append` with the text of its new
  lines, one call after the other: the UI already holds the lines, decoded by the process
  pipeline, and a channel is at most 50 000 lines); a log file of a root (`logs_open_file`,
  `resolve_inside`): read at once by blocks of 4 MB, then followed by a thread that looks at
  its size every 300 ms (`TAIL_EVERY`): appended bytes are decoded (`baku://logs` update), a
  smaller file (truncated, rotated) is read again from its start (`reset`). **Decision**:
  polling rather than the workspace watcher: logs often sit in ignored folders (`logs/`,
  `bin/`), outside the workspace or on network shares, and a rotation replaces the file.
  Documents belong to a main tab and are closed with it (`logs_close_tab`, ADR 0009) and when
  Baku exits.
- **Format**: chosen in the view's **Format** list (remembered per task key or file path), or
  detected among the kit's `builtin_profiles` (CPU profiles and HAR left out): from the first
  64 KB of a file; for a stream, again at each batch while its first 200 lines arrive (the
  document is rebuilt from the sample when the format changes, `reset`). Up to eight leading
  lines that no format recognises are skipped (`dotnet run` prints "Building…"). The kit
  recognises the consoles of Microsoft.Extensions.Logging (`aspnetcore` simple,
  `aspnetcore-systemd`, JSON with `State` and `Scopes` as properties), Serilog
  (`serilog-console`, `serilog` file, CLEF), NLog, log4net, pino and winston (error objects)
  and generic JSON lines; `aspnetcore-systemd`, `serilog-console`, the .NET JSON console's
  scopes and pino's `err.stack` were added to the kit for this issue.
- **UI** (`src/components/logs/`, its own chunk loaded by `React.lazy`): `LogView` (document
  lifecycle, filters, Loginu), `LogTable` (`@tanstack/react-virtual` over the filtered count,
  rows measured when expanded; rows read by blocks of 200 by `useLogRows`, adapted from
  Loginu's `useRows`; memoised rows with stable props; keyboard: arrows, pages, Home / End,
  Enter / Space / → / ← to expand, Menu key for the actions), `LogDetails` (message,
  exception, properties, actions). Exceptions (`lib/logs/exception.ts`): frames (`at …`,
  `File "…", line n`) with the last `file:line` location of the line, framework frames
  (`System.`, `Microsoft.`, `node:`, `node_modules`…) folded by runs of two or more. **Jump to
  source** (`lib/logs/source.ts`): a location inside the workspace or an attached folder
  (`toWorkspacePath`), else the file of the same name (`findFiles`) whose path ends the most
  like the printed one (a container's `/src/App/…`).
- **Where**: the Output panel's **Structured view** button (per channel, remembered per task key
  in `baku.logView`); the debug console's **Program output** tab (the session's `debug:<name>`
  channel); `*.log`, `*.clef` and `*.ndjson` files in the editor area (`isLogPath`): the
  viewer by default, **Logs | Text** in the tab bar (Monaco only loads the file in the text
  mode; remembered per file).
- **Loginu** (`baku_core::loginu`): found like the browsers: `LOGINU_PATH`, then
  `%LOCALAPPDATA%\Loginu\loginu.exe` and `%ProgramFiles%\Loginu\` (Windows),
  `Loginu.app` in `/Applications` or `~/Applications` (macOS), `loginu` on `PATH`, `/usr/bin`
  or `~/.local/bin` (Linux; an AppImage has no fixed place: `LOGINU_PATH`). "Open in Loginu"
  starts it detached with the file as its argument. **Limit**: Loginu does not read a path from
  its command line yet (no `argv` handling, no `RunEvent::Opened`), so the UI also copies the
  path to the clipboard and says so; the argument works as soon as Loginu reads it.
- **Demo** (`lib/backend/demoLogs.ts`): a small decoder of the formats the demo writes (JSON
  console of ASP.NET Core, CLEF, pino / winston lines, the simple console, Serilog's console
  and file formats) with the same filters, rows and facets; the custom tasks "API (JSON console
  logs)" and "API (Serilog console)" of Contoso.Shop (three requests, one failing with an
  exception in `Order.AddLine`, TraceId and RequestId in the scopes); `logs/api-20261103.clef`
  (followed: two events every 3 s; frames under `/src/…`, found again by their end) and
  `logs/api-20261103.log`; `logs/generated/perf-1m.log` (ignored by Git), 1 000 000 events
  made on demand, for the scrolling measure (docs/performance.md).

## Log sources, network reception and traces (issue #60)

Loginu's sources in Baku: several files, folders and network streams in one view, the Trace view
of a request, Loginu's .NET companion, and live refresh of every log view. The reception code
moved first from Loginu into the kit (`bestiaire-logingest`: `crates/loginu-ingest`,
`loginu-core/src/stream.rs`, `folder.rs`, `source.rs`), which Loginu now consumes too.

- **Views of several sources** (`baku_core::logs_view::LogView`, behind `LogStore`): one
  `LogDocument` per source (a file, a file of a followed folder, a network stream or an Output
  channel), each with a clock offset in minutes. Each event gets a merge key: its time plus the
  offset, never below the previous event's key (an event without a time, or written late, stays
  after its predecessor); the merged view is the kept events of every source ordered by
  `(key, source, position)`. **Decision**: an incremental merge rather than Loginu's sorted order
  computed again: new data in a source merges again only from the key of its last unchanged
  event (a binary search in each source, then a heap over the sources), so a live source costs
  what arrived. One source: no merged view at all (the positions are the document's). A late
  event (an older time) is placed at its source's running maximum rather than moved back.
  `locate(source, index)` finds an event's position (selection and scroll kept by the UI),
  `trace(source, index)` the events of its trace id in every source: spans (an event with a
  `spanId`, a `duration` and a time: OTLP's `span` lines) and logs, with their positions.
- **Live**: one follower thread per view (`log-follow`) polls its sources every 250 ms
  (`TAIL_EVERY`): appended bytes of the files (a smaller file is read again: truncation,
  rotation), what arrived in the streams (`stream::read` from the last offset; nothing to do
  while `stream::revision` did not move; a stream whose start was dropped is read again), and
  every 10 polls the new files of the folders (`folder::scan`: the 200 newest matching the
  patterns). One `baku://logs` update per poll, whatever arrived: `from` is the first merged
  position to read again. Measured under load in docs/performance.md.
- **Network reception** (`logs_ingest::Ingest`, `bestiaire_logingest::listen`): HTTP
  (`POST /ingest[/{source}]`, `/api/events/raw` of Seq: `Serilog.Sinks.Seq`), UDP (log4j XML),
  syslog over UDP and TCP (RFC 5424 and 3164) and OTLP/HTTP (`/v1/logs`, `/v1/traces`, protobuf or
  JSON; a stream per service, `otel-<service>`, spans with `traceId`, `spanId`, `parentSpanId`,
  `duration`, `operation`). **Off by default**: the settings (Settings › Logs, `store/logIngest.ts`,
  `baku.logIngest`) give one port per protocol (5341, 7071, 5514, 4318), on the loopback unless
  "accept other machines"; nothing listens and no runtime is built while every port is off (a
  small runtime of two threads, `baku-log-ingest`, built when reception is first turned on).
  Reconfiguring only reopens the protocols that changed; a busy port is reported, coded
  (`failures`: `inUse`, `denied`), the others listen. Sizes bounded by the kit (16 MB per HTTP
  request, 64 MB inflated, one datagram, 256 KB per syslog message) and each stream keeps at most
  the size set (8 to 512 MB, its oldest half dropped beyond).
- **Loginu's .NET companion** (`logs_dotnet::Companions`): `loginu-dotnet ps --json`, `profile
--pid` (live profiler, stream `profile-<name>-<pid>`) and `run --attached` (SQL capture of EF
  Core and EF6 by Loginu's startup hook, streams `sql-<name>` and `console-<name>`), sending to the
  HTTP reception (`IngestOff` when it does not listen). Each run is a supervised process tree
  (`process::lifetime`, #59). Found: the path set in Settings › Logs (a `.dll` runs through
  `dotnet`), the `dotnet/loginu-dotnet.dll` of an installed Loginu (next to its executable, or
  in `Contents/Resources`, `/usr/lib/Loginu`), `loginu-dotnet` on `PATH`. **Limit**: Baku does
  not bundle the companion yet (its sources live in Loginu's repository, not in Baku nor the kit;
  `scripts/dotnet-build.mjs` cannot build it) and shows the profiler's stacks as events, without
  Loginu's flame graph.
- **UI**: the **Logs** dock panel (`components/logs/LogsPanel.tsx`, lazy; sources per main tab in
  `store/logSessions.ts`): a start screen (a folder or file, the received streams), then a
  `LogView` of kind `sources` with the **Sources** pane (`LogSourcesPane.tsx`: sources and
  folders with their counts and offsets, add a file, folder or stream, received streams) and a
  **Source** column in the table. A log file's viewer opens it in the panel with other sources.
  **Trace** pane (`LogTrace.tsx`, lazy, "Show the trace" in an event's details or menu): the
  waterfall of `lib/logs/trace.ts` (span tree, critical path, ticks), spans coloured by operation
  (`--ft-*`), logs on their span's row, a click selects the event, read again while the view
  grows. `CompanionDialog.tsx`: processes to profile, an application to run with SQL capture,
  the runs. Settings › Logs: `components/settings/LogSettings.tsx`.
- **Live refresh in the UI**: a channel's lines go to the engine through `LineBatcher` (one
  request in flight, the lines that arrive meanwhile leave together), the updates of a view merge
  until the next animation frame (`frameBatcher`), and `LogTable` keeps the selection, the
  expanded events (keyed by source and index) and, without "follow", the row at the top of the
  screen on their event: when an update starts before them (`from`) or the filters change, it
  asks `locateLog`. The raw Output keeps its top line when the oldest lines are dropped
  (`<LogLines>` of the kit); the debug console gets a "follow" toggle and keeps its top line too.
- **Demo** (`lib/backend/demoLogSources.ts`, `demoLogs.ts`): views of several sources over the
  demo files (a billing worker's file whose clock is two minutes ahead), simulated senders once a
  port is on (Seq CLEF of `Contoso.Shop.Api`, syslog of a reverse proxy, OTLP traces of
  `POST /api/orders` with an EF Core query and a payment call, one in four failing), and a
  "found" companion.

## Debugging (issues #42, #43)

Debugging goes through the **Debug Adapter Protocol**: Baku is the client, a debug adapter per
session drives the program. For .NET the adapter is **netcoredbg** (MIT, Samsung), pinned in
`src-tauri/tools.json` and downloaded on first use like the language servers (ADR 0003); never
vsdbg, licensed only for Microsoft's products. Node.js, Chrome and Edge are debugged by
**vscode-js-debug** (MIT, Microsoft) through the same client, sessions and panels (see
"JavaScript debugging and compound sessions" below). Sketches on Arduino boards are debugged
by **probe-rs** (MIT OR Apache-2.0, E-M4): `probe-rs dap-server` on stdio (`dap/probe.rs`), the
chip and the ELF from `arduino-cli debug --info` (`arduino/debug.rs`), flashing in the launch
(`FLASH_TIMEOUT`), RTT channels opened with `rttWindowOpened` and their text sent as the
program's output; `arduino-cli debug` (GDB over OpenOCD) in a terminal is the fallback
(docs/spikes/probe-rs.md).

- **Client** (`crates/baku-core/src/dap/client.rs`): DAP frames its messages like LSP
  (`Content-Length`, `dotnet::rpc::{read_frame, write_frame}`) but has its own shapes (`seq`,
  `request` / `response` with `request_seq` and `success`, `event`). A reader thread answers the
  waiting callers and sends the events to a channel; the adapter's own requests are handed to
  the session (`startDebugging`, answered at once, the child started by another thread) or
  refused (`runInTerminal`). A request that times out, or that the UI cancels (a hover left
  early), is forgotten and cancelled on the adapter when it supports `cancel`.
- **Session** (`session.rs`): netcoredbg runs as `netcoredbg --interpreter=vscode` in its own
  process group. Start: `initialize`, `launch` (an `.dll` is started by the `dotnet` Baku found)
  or `attach`, the `initialized` event, `setBreakpoints` per file, `setFunctionBreakpoints`,
  `setExceptionBreakpoints` (`all` = thrown, `user-unhandled`), `configurationDone`, then the
  answer of `launch`. An event pump (its own thread: handling an event may need a request) turns
  the adapter's events into `DebugEvent`s (`baku://debug`); the program's `stdout` / `stderr`
  are decoded by the log engine (`process::OutputDecoder`) and sent as `ProcessEvent`s whose id
  is the session id, so the UI shows them in an Output channel like a task. Stop:
  `disconnect` (`terminateDebuggee` for a launch, a detach for an attach), then the adapter's
  process tree (netcoredbg does not exit by itself). Sessions belong to a main tab and stop
  with it (ADR 0009), and with Baku.
- **Hit counts and logpoints by Baku**: netcoredbg 3.2 supports conditions but neither
  `hitCondition` nor `logMessage`. The session keeps them: at a stop on such a breakpoint it
  reads the top frame (`stackTrace`, one level), counts the hit, evaluates the `{expressions}`
  of a log message, then continues silently (the `continued` event of that resume is not
  shown). An adapter that supports them gets them as they are.
- **Launch** (UI, `src/store/debug.ts`, `src/lib/debug/launch.ts`): the startup project of the
  tab (remembered per workspace) is built with the build store, its launch profile read
  (`Properties/launchSettings.json`, comments accepted, order kept: `launch.rs`), its program is
  MSBuild's `TargetPath` (evaluated by the workspace host, a new field of `EvaluatedProject`)
  or `bin/<Configuration>/<tfm>/<AssemblyName>.dll`. As `dotnet run`: `applicationUrl` becomes
  `ASPNETCORE_URLS`, the project folder is the working directory, `DOTNET_LAUNCH_PROFILE` is set.
  A failed build asks before launching the last one (as Visual Studio).
- **Startup projects and web projects** (issue #67, `startupKind`): the SDK decides before the
  `OutputType` (`Microsoft.NET.Sdk.Web`: MVC, Razor Pages, Blazor Server, Web API;
  `Microsoft.NET.Sdk.Worker`), then a test project (`Microsoft.NET.Test.Sdk`), then `Exe` /
  `WinExe`; a library or a Razor class library is left out. A legacy ASP.NET application (the
  `ProjectTypeGuids` the workspace host now evaluates hold `{349c5851-…}`) is listed with why it
  is not started (`startupBlocker`: IIS Express needs Windows, and Baku does not launch it yet).
  Every profile of `launchSettings.json` is offered; IIS Express, Docker… are disabled with the
  reason (`profileBlocker`). A `Project` profile with `launchBrowser` opens its `launchUrl` (relative
  to the first URL) with the system's opener once the server accepts connections
  (`debug_wait_server`, `js::wait_for_server`, three minutes at most).
- **Attach to a process** (`dap/processes.rs`, `AttachDialog`, `lib/debug/processes.ts`): each
  process comes with its owner and whether it is the user's (Linux: the effective uid of
  `/proc/<pid>/status`, names by `getpwuid_r`; macOS: `ps -o uid=,tty=`; Windows: the token's
  user, `OpenProcessToken` + `LookupAccountSidW`, another user's process unreadable without
  elevation), its session (Linux: the session id; macOS: the terminal; Windows: the session
  number of `Win32_Process`), its main window's title (Windows, `Get-Process`) and its kind
  (.NET, Node.js, other). The table shows "My processes" (all of them when the system could
  tell none), the debuggable ones by default; sorting, widths and the scope are saved with the
  debug choices. A .NET process is attached by netcoredbg, a Node.js one by js-debug
  (`processId`: it opens the inspector); the others are shown but cannot be attached.
- **Breakpoints** (`src/store/breakpoints.ts`): kept by Baku per workspace path (never in the
  solution), by location (lib/locations.ts) and line; the editor's decorations follow the edits
  and write the moved lines back. Changes while a session runs are sent per file (only the files
  that changed, 150 ms after the last edit); the answers mark them verified or not.
- **Paths**: the engine gives the adapter's answers as they are, with absolute paths; the UI maps
  a frame's `source.path` to a location of the workspace or an attached folder
  (`toWorkspacePath`), frames outside them being the framework's ("[External code]").
- **Demo** (`src/lib/backend/demoDebug.ts`): a simulated session on Contoso.Shop (an ASP.NET Core
  host, requests reaching `OrdersController.Create`, steps, variables that follow them).
- Timings of a real session: docs/performance.md.

### JavaScript debugging and compound sessions (issue #43)

- **js-debug** (`crates/baku-core/src/dap/js.rs`): its standalone DAP server
  (`js-debug-dap-v<version>.tar.gz` of its releases, one archive for every platform, entry
  `src/dapDebugServer.js`) runs on the **system Node.js** (ADR 0007, version 20 or newer, checked
  before the download: `node-missing`) as `node dapDebugServer.js 0 127.0.0.1`: it prints the free
  port it listens on, and **each connection is a session** (`Transport::Server`; netcoredbg is
  `Transport::Stdio`). Its `PATH` starts with Node's folder, so that `npm` finds `node` even when
  Baku was opened from a desktop menu.
- **Child sessions**: the session Baku starts only launches (a Node process, a browser); for each
  target, js-debug sends the reverse request `startDebugging` with a `__pendingTargetId`. The
  session answers at once and, on its own thread, opens a new connection to the same port and runs
  the usual start sequence with that configuration and its own current breakpoints and exception
  filters (`DebugSession::spawn_child`). Children register in the manager (the UI reaches them by
  id), send their program output to the root's channel, end with a `terminated` event (or when
  their connection closes) and are stopped first when their parent stops (`disconnect` on each,
  then the server's process tree). `started` events carry `parentId`, `name` and `type`.
- **Launch arguments**: `pwa-node` (a script or a runtime such as `npm run start`, the Node.js
  found by default, `outputCapture: std` since dev servers write to stdout, child processes
  attached, `<node_internals>` and with "Just My Code" `node_modules` skipped), attach to an
  inspector port or a process; `pwa-chrome` / `pwa-msedge` (the browser found by
  `baku_core::browsers`, a profile of its own, `url`, `webRoot` for the source maps), attach to
  `--remote-debugging-port`. `__workspaceFolder` is the workspace root: without it js-debug drops
  its default `outFiles`, and a breakpoint in a `.ts` file never binds before the compiled script
  runs. Source maps are resolved by js-debug: breakpoints are set on the `.ts` files, frames come
  back with them.
- **Browsers** (`crates/baku-core/src/browsers.rs`): `CHROME_PATH` / `EDGE_PATH`, then the usual
  installation folders (Program Files and LocalAppData on Windows, `/Applications` and
  `~/Applications` on macOS, `PATH` and `/opt` on Linux; Chromium accepted for Chrome);
  `browser-missing` names the browser and where Baku looked. A browser of a compound configuration
  that also launches its dev server waits for the server's port to answer (180 s at most,
  cancellable) before it opens.
- **Launch configurations** (`crates/baku-core/src/dap/configurations.rs`, `.baku/launch.json`,
  next to `.baku/tasks.json`, meant to be committed): `configurations` (`type` `dotnet` with a
  `project` and a `profile`, `node` with a `program` or an `npmScript`, `chrome` / `msedge` with a
  `url` and a `webRoot`, `request` `attach` with a `port`; paths relative to the root) and
  `compounds` (`configurations` by name, `stopAll`, true by default). Comments accepted, defaults
  left out when saved. The UI resolves them (`src/lib/debug/configurations.ts`: absolute paths,
  checks before saving) and edits them in `LaunchConfigDialog`.
- **UI** (`src/store/debug.ts`): a tab holds several sessions, the roots it started (their ids
  chosen by the UI, `<tab>:s<n>`, so that events never race the start) and js-debug's children
  after their parent; one is **focused** (a session that stops takes the focus; the call stack
  gives it on a click), and the toolbar, the steps, Variables, Watch, the console and the editor's
  current line follow it. F5 starts what the title bar's list chose: the startup project, a
  configuration or a compound one (its .NET projects built first, then every member at once, each
  in its own Output channel `debug:<name>`); Shift+F5 stops every session, and a compound with
  `stopAll` ends as a whole. Each session receives the breakpoints of the files its adapter
  handles (C#, F#, VB, Razor for netcoredbg; JS, TS, JSX, TSX, Vue, Svelte, HTML for js-debug) and
  its own exception filters (`user-unhandled` or `uncaught`); what each says about a breakpoint is
  merged (bound when one session bound it; the launcher's "pending" answers are ignored).
- **Demo** (`src/lib/backend/demoJsDebug.ts`): Contoso.Shop's `.baku/launch.json` holds the API,
  `ng serve` (npm start) and Chrome, and the compound "API + web": the dev server's child session
  stops in `proxy.conf.js`, the page's in `orders.component.ts`, the API in `OrdersController`
  (screenshots `debug-js`).
- Timings of real Node.js and Chrome sessions: docs/performance.md.

### Run, build, debugger controls and terminal (issue #73)

- **Title bar** (`components/debug/RunBuildButtons.tsx`, next to the startup project): the
  **framework** of a multi-targeted startup project (`frameworksOf` / `frameworkOf` of
  `lib/debug/launch.ts`, remembered with the debug choice; the build gets `-f <tfm>` through
  `BuildOptions`, or `-p:TargetFramework` with Visual Studio's MSBuild, and the program is looked
  for in that framework's folder: the evaluated `TargetPath` with its framework segment
  replaced), a split **Build** button (the startup project; its menu builds, rebuilds or cleans
  the project or the solution), **Run without debugging** and **Just My Code**. Keys:
  `runWithoutDebugging` (Ctrl+F5; Rider Shift+F10, ⌃R), `build` (Ctrl+Shift+B; Rider Ctrl+F9).
- **Run without debugging** (`store/run.ts`, `lib/debug/run.ts`): what F5 would debug is built,
  then each launch is turned into a `ProcessSpec` (`runSpec`: an `.dll` started by the `dotnet`
  of the SDK status, an executable itself, a Node.js script or `npm run`) and started with
  `useOutput.getState().run` in its own channel `run:<name>`, so through `process::lifetime` like
  any task; a compound configuration runs every member (an attach is skipped, a browser
  configuration opens its page in the system's browser, after its dev server answers). A
  `launchBrowser` profile opens its page once the server answers (`debug_wait_server`). The ■
  button stops every run of the tab (and a build started for them); a failed build asks, as
  Visual Studio does, before running the last one.
- **Capabilities checked** against the adapters Baku ships (their `initialize` answers):
  netcoredbg 3.2.0-1092 announces `supportsExceptionFilterOptions` (its `all` filter takes a
  condition: exception type names, `A, B` or `!A, B`, compared exactly; checked with a real
  program), not `supportsExceptionOptions`, not `supportsGotoTargetsRequest` (`gotoTargets` fails
  with `E_NOTIMPL`); js-debug 1.140.0 announces `supportsExceptionFilterOptions` (a JavaScript
  condition over `error`), not `supportsExceptionOptions`, `supportsGotoTargetsRequest: false`.
- **Exception settings** (`lib/debug/exceptions.ts`, `ExceptionSettingsDialog`, saved per
  workspace with the breakpoints, older settings completed by `validExceptions`): `.NET` types
  that break when thrown (a default and the types that differ from it), `user-unhandled`, and
  JavaScript's `all` / `uncaught` with an optional condition. `exceptionConfigFor` gives each
  adapter its `filters` and `filterOptions`; the engine sends `filterOptions` only when the
  adapter announces them (`session::exception_arguments`: without them, a conditional filter is
  left out rather than breaking on everything), and keeps them for js-debug's child sessions.
- **Just My Code**: a setting (`justMyCode`, default on) given to every launch (netcoredbg
  `justMyCode`, js-debug's `skipFiles` of `node_modules`); neither adapter changes it while
  running, so the toolbar toggle restarts the launched sessions (an attach applies it next time).
- **Run to cursor**: a temporary breakpoint (`run-to-cursor`) merged into the breakpoints sent
  to the sessions that handle the file, then continue; it goes at the next stop, wherever it is.
  Without a session, debugging starts with it. **Set next statement**: `gotoTargets` then `goto`
  (`stopped` with reason `goto` follows), offered only with `supportsGotoTargetsRequest`; the
  command palette and the editor say why otherwise (`setNextBlocker`). Both are Monaco actions
  of the editor's menu, with keys from the preset (Ctrl+F10 / Ctrl+Shift+F10, Rider Alt+F9).
- **Unload / reload project** (`store/projectLoad.ts`, `baku_core::workspace::unloaded`):
  `.baku/projects.json` (`{ "version": 1, "unloaded": [...] }`, paths relative to the root,
  never the `.sln`). The explorer greys the project, the startup list leaves it out, a build of
  the solution goes through a solution filter written in Baku's cache (`builds/<name>-<hash>.slnf`,
  checked with `dotnet build`), and Roslyn opens the other projects (`project/open` instead of
  `solution/open`), restarted on a change. The compile check of .NET Framework solutions (#37)
  still builds every project.
- **.NET Framework is not debuggable**: netcoredbg only supports the CoreCLR. On Windows, the
  process list reads the modules of the user's own processes (Tool Help snapshot,
  `processes::runtime_of`): `coreclr.dll` is .NET, `clr.dll` / `mscorwks.dll` without it is the
  .NET Framework (`ProcessKind::Netfx`), listed with an explanation and not attachable; an attach
  to such a process is refused by the engine with `netfx-not-debuggable`. Legacy ASP.NET
  applications are listed as startup projects but not started (IIS Express), and cannot be
  attached either. **Decision**: no vsdbg (licensed for Microsoft's products only), and no other
  free .NET Framework debugger exists; Visual Studio stays the tool for them.
- **Terminal** (`store/terminal.ts`, `components/terminal/`): a sub-tab holds a group of split
  terminals side by side (`group`: the key of its first one; the focused pane is the active
  terminal), `terminalSplit` (Ctrl+Shift+5, ⇧⌘5 on macOS) and the panel's button split the active one in
  its folder and shell. Find in the buffer with `@xterm/addon-search` (MIT, `TerminalFind`,
  `terminalFind`: Ctrl+F in a terminal, as in VS Code). File paths of the output
  (`lib/terminalLinks.ts`: `path:line:col`, `File.cs(12,5)`, `:line 42`, a path with a folder)
  are links (an xterm.js link provider) opened in the editor, relative to the terminal's folder.
  The default shell can be set per workspace (by path, in Baku's data: a shell is the
  machine's), over the setting.
- **Demo**: Contoso.Shop.Api targets `net9.0;net8.0`; a program run without debugging prints the
  ASP.NET Core host's start-up lines; `dotnet build` in a demo terminal prints file paths.
  Screenshots `run-build-buttons`, `exception-settings`, `terminal-split`.
- **Process id**: the adapter's `process` event (`systemProcessId`) becomes
  `DebugEvent::Process`; the UI keeps it on the session (`pid`), for the profiler to follow a
  program being debugged ("Start debugging with the profiler", the toolbar's profiler button).
- **Start menu** (`StartButton`, RunBuildButtons.tsx): debug, debug with the profiler, run, run
  with the profiler; the profiler's store is loaded with its panel (dynamic import).

## Unit tests (issues #45, #48)

A test explorer and runners for .NET and JavaScript / TypeScript: the **Tests** panel (lazy),
"Run | Debug" lenses in the editor, palette commands. Logic in `baku_core::testing` (no Tauri);
the UI keeps the tree and the states (`store/tests.ts`, pure parts in `src/lib/tests/`).

- **Test projects** (`detect.rs`): a .NET project of the solution is a test project when its
  file, the nearest `Directory.Build.props` or the packages the workspace host evaluated say so
  (`IsTestProject`, `Microsoft.NET.Test.Sdk`, `xunit*`, `xunit.v3*`, `NUnit*`, `MSTest*`,
  `MSTest.Sdk`; `IsTestProject=false` wins). It runs on **Microsoft.Testing.Platform** with
  `UseMicrosoftTestingPlatformRunner`, `EnableMSTestRunner`, `EnableNUnitRunner`,
  `TestingPlatformDotnetTestSupport`, `MSTest.Sdk` (unless `UseVSTest`) or the .NET 10
  `global.json` switch (`"test": { "runner": "Microsoft.Testing.Platform" }`); on **VSTest**
  otherwise. JavaScript: the `package.json` files the Tasks panel lists (`tasks::discover_npm`,
  every root of the workspace), one unit runner each (Vitest, else Jest, else Karma: `karma`
  or a `:karma` builder in `angular.json`) and Playwright Test (`@playwright/test`, config
  files); a package with both shares its files out by the `@playwright/test` import.
- **Angular's test builders (issue #48)**: an `angular.json` (comments accepted), or the Nx
  `project.json` files of a folder with `nx.json` (its own, one and two levels down), is read
  for the builder of each project's `test` target: `@angular/build:unit-test` (Vitest, or Karma
  with `runner: "karma"`), `@angular/build:karma`, `@angular-devkit/build-angular:karma`. When
  one of them is found, they decide the package's unit runners (Playwright Test still comes
  from the package): one test project per Angular project (`TestProject.angular`: the project,
  the builder, its `sourceRoot` where its tests are looked for, the version of `@angular/build`
  or `@angular-devkit/build-angular` installed, else the range of `package.json`, the runner's
  own config file: `runnerConfig`, `karmaConfig`, or `true` for `vitest-base.config.*` /
  `karma.conf.js`), named after the package when it is the only one (`shop`), `<package> ›
<project>` with an id `<runner>:<package.json>#<project>` for several. **Decision**: Angular
  21's `ng new` puts `vitest` in the dependencies, but a plain `vitest run` fails on its specs
  (`describe is not defined`: the builder supplies Vitest's globals, the Angular compilation,
  the TestBed setup and the in-memory bundles): such a project always runs through `ng test`
  (`nx test` for Nx). Other builders (Analog's `vitest.config.ts`, Jest builders) keep the
  detection by dependencies.
- **Discovery**. **Decision**: the tests come from a light scan of the sources (`scan.rs`), not
  from `--list-tests`: the panel and the lenses fill in at once, without a build, with the file
  and line of each test, and a C# test has the id TRX gives it (`Ns.Class.Method`, nested
  classes `Outer+Inner`). C#: comments and strings blanked, then attributes (`Fact`, `Theory`,
  `Test`, `TestCase*`, `TestMethod`, `DataTestMethod`, `*Fact`, `*Theory`; `Skip =`, `Ignore`)
  before a method of a class, with block or file-scoped namespaces; F#: the same attributes on
  `let` / `member` functions of modules and types; JavaScript / TypeScript: `describe` / `it` /
  `test` (and `.only`, `.skip`, `x…`, `test.describe`…) with a literal title, nested by braces.
  `DiscoveryCache` keeps each file's tests while its size and modification time stay. After a
  successful build, `--list-tests` (VSTest, or the test application) adds what the sources do
  not show (inherited, generated tests), cached per project while its `bin/**/<name>.dll` keeps
  its time; the run reports add the rest. The UI discovers again 700 ms after a test file
  changes on disk, after a build and when the MSBuild evaluations end.
- **Runs** (`command.rs`), one project after the other, each in its own Output channel
  (`test:<project>`, a task-like process stopped with its tree; "Run again" goes through the
  store). .NET projects are built first by the build store (one project, or the solution for
  several; diagnostics in the Error List), then run with `--no-build`:
  - VSTest: `dotnet test <project> --logger trx --results-directory <dir> --filter
FullyQualifiedName=<id>|…` (`~` for NUnit, which names a parameterised test with its
    arguments);
  - Microsoft.Testing.Platform: `dotnet run --project <project> -- --report-trx …` (xUnit.net
    v3: `--report-xunit-trx`, `--filter-method`), or `dotnet test … -- …` for a project with
    `TestingPlatformDotnetTestSupport`, or `dotnet test --project …` in the .NET 10 mode;
  - Vitest and Jest: the package's binary (`node_modules/.bin`, up to the root; else `npx
--no-install`, `pnpm exec`, `yarn`), JSON reporter to a file, `-t ^(?:full name|…)$`;
    Playwright: `test <file>:<line>…`, `list,json` reporters; Karma: `ng test --watch=false`.
    The `-t` pattern joins the suites and the title with a space (Jest, Vitest up to 4) or `>`
    (Vitest 5 builds its full names that way): `^(?:math(?: > | )adds)$`;
  - Angular's builders: `ng test <project> --watch=false --no-progress` (`nx test` for Nx).
    Vitest under `@angular/build:unit-test` (21+): `--reporters=default --reporters=json
--output-file=<dir>/vitest.json` (the builder passes them to Vitest; the report is the same
    Jest-style JSON, its file names the `.spec.ts` sources), `--include <file>` relative to the
    source root and `--filter <pattern>` (Vitest's `testNamePattern`) for a selection. Angular
    20's experimental builder has none of `--output-file`, `--filter`, `--runner-config`: the
    whole project runs, its results in the output only (the report is not found). Karma:
    `--include` the same way, its output read as before.
    The engine builds the command (`tests_command`) and a fresh report folder under the system's
    temporary folder; the UI starts it with `process_start` (or hands it to a debugger), then
    `tests_results` reads the reports of that folder and removes it.
- **Reports** (`report.rs`, fixtures from real runs in `testing/fixtures/`): TRX of every
  producer (VSTest's logger, the platform's TRX extension, xUnit.net v3's): `UnitTest` gives
  the class and method (the id), `UnitTestResult` the outcome of each test or case, message,
  stack, `StdOut`; Jest-style JSON (Vitest, Jest; a file that fails to load becomes a failed
  result); Playwright JSON (one case per Playwright project); Karma's output (failures and
  counts: the other tests passed, `othersPassed`). The UI groups the cases under their test,
  keeps the state of the tests a filtered run did not touch, and adds unknown tests.
- **Debugging a test** (`lib/tests/debug.ts`):
  - .NET: the run sets `VSTEST_HOST_DEBUG=1` (VSTest) or `TESTINGPLATFORM_WAIT_ATTACH_DEBUGGER=1`
    (platform); the host prints `Process Id: <pid>` and waits; the store attaches netcoredbg
    through `useDebug.attach` (issue #42), so breakpoints stop in the test; the session ends
    with the run.
  - Vitest and Jest (issue #47): a debug run adds `--no-file-parallelism --testTimeout=0
--hookTimeout=0` (Vitest) or `--runInBand --testTimeout=86400000` (Jest: no "no timeout")
    to the command, so that the files run in one worker and a test paused at a breakpoint does
    not fail. store/debug.ts registers a `JsTestDebugger` (`start`, `stop`) with
    `registerJsTestDebugger`; `launchTests` starts a root session of its own (`<tab>:s<n>`, no
    "Debug" channel) with a `pwa-node` launch whose `runtimeExecutable` and `args` are the
    `ProcessSpec`'s, its `cwd` and `env`, the workspace as `__workspaceFolder` and the
    workspace's JS breakpoints. js-debug attaches to the runner and to its workers (child
    sessions); breakpoints in `.test.ts` / `.spec.ts` files bind through Vite's (or ts-jest's)
    source maps. The engine already sends the program output of every child session as process
    events of the root's id and the root's end as an exit (`killed` when stopped), so the tests
    store hands that id to `useOutput.run` as for a process: the Output channel, `onExit`, then
    the JSON report work unchanged. js-debug sends no `exited` event for a Node launch: the exit
    has no code, and the store settles the channel's status from the report
    (`useOutput.settle`). Cancel (or the Output panel's stop) calls `stop`, which stops the
    tab's sessions, also while js-debug is still being downloaded; the engine's stop kills the
    adapter's process tree, runner and workers included. Restarting the session from the debug
    toolbar does nothing: "Run again" in the Output panel or the Tests panel runs it again.
  - Vitest under `@angular/build:unit-test` (issue #48): the same `pwa-node` launch, `ng test`
    as the runtime. The builder accepts no Vitest command-line option, so a debug run writes a
    runner config of Baku's in the report folder (`baku-vitest.config.mjs`, passed with
    `--runner-config`): `fileParallelism: false`, `testTimeout: 0`, `hookTimeout: 0` over the
    project's own config when it has one (imported by its absolute path: Vite bundles both, the
    project's imports such as `vitest/config` resolved from its folder; a function config is
    called). js-debug attaches to `ng`, then to Vitest's worker; breakpoints in `.spec.ts` bind
    through the builder's source maps (its esbuild bundles, served in memory to Vitest).
  - **Karma of Angular's builders (issue #48). Decision**: attaching to the browser Karma
    starts races the run (Karma runs every spec as soon as the browser connects, before the
    breakpoints bind) and needs a fixed `--remote-debugging-port`. It goes the other way round:
    the run is a normal process `ng test <project> --watch=false --no-browsers
--karma-config=<dir>/baku-karma.conf.cjs` (`--runner-config` for the unit-test builder's
    Karma runner, whose `--browsers` takes names only), so Karma starts no browser and waits;
    the store reads `server started at http://localhost:9876/` in its output (the port Karma
    chose) and js-debug opens that page in Chrome (`pwa-chrome`, `JsTestDebugger.openPage`,
    store/debug.ts `launchTestPage`), which Karma captures and runs the specs in: js-debug is
    attached from the first script, and a breakpoint in a `.spec.ts` file binds before the spec
    runs (js-debug pauses each script that has a source map until its breakpoints are set).
    `tests_command` returns the page's `webRoot` (the workspace folder) and `pathMapping`
    (`/base/` and `/_karma_webpack_/` → the workspace folder): the esbuild builders serve their
    bundles from `/base/` with maps naming `src/app/…` relative to the workspace, webpack's
    (`@angular-devkit/build-angular`, `builderMode: browser`, still its default) from
    `/_karma_webpack_/` with `webpack:///src/app/…` sources. Baku's Karma config loads the
    project's `karma.conf.js` when it has one, else rebuilds the builder's built-in one (the
    `karma-jasmine`, `karma-chrome-launcher`, `karma-jasmine-html-reporter`, `karma-coverage`
    plugins loaded from the workspace; webpack's framework and plugin in webpack mode), then
    sets `browsers: []`, `browserNoActivityTimeout`, `pingTimeout` and Jasmine's
    `timeoutInterval` to a day: Karma's defaults (30 s without a message, 5 s for the socket's
    ping, 5 s for an async spec) would drop a page paused at a breakpoint. The page's session
    stops when Karma ends; stopping it from the debug toolbar stops Karma; cancelling stops
    Karma, then the page. Karma prints "Disconnected … server shutting down" at its end, as the
    page is still open: the run's results are not affected. Karma without Angular's builders
    (a `karma.conf.js` run another way) stays "not debugged" (`debugBlocker`), as Playwright
    Test (listed, not debugged).
- **Editor** (`src/editor/tests.ts`): a CodeLens provider for C#, F#, TypeScript and
  JavaScript; Monaco calls it after its own debounce, the lookup reads a few lines per test of
  the file (`lib/tests/lenses.ts`: the discovered line, else the nearest declaration) and puts
  the lens above the attributes.
- **Demo** (`lib/backend/demoTests.ts`): Contoso.Shop.Tests (xUnit: a failure with its stack, a
  theory, a skipped test) and the Vitest specs of `shop-web` (Analog's Angular plugin,
  `vitest.config.ts`), found in the demo files; runs print as `dotnet test` and `vitest run`
  do. The attached back-office `contoso-ui` is an Angular 21 app whose `test` target uses
  `@angular/build:unit-test`: its specs run as `ng test contoso-ui` prints (the builder's
  bundle, then Vitest with the project's name; screenshot `angular-tests`). A debugged Vitest run goes to the simulated js-debug (`demoJsDebug.ts`): `vitest` and its
  worker as child sessions, a stop at a breakpoint of `orders.service.spec.ts` ("sends the page
  size"), the results once continued (screenshot `tests-debug-js`).
- **Real runs of Angular's builders**: `crates/baku-core/tests/angular_tests.rs` (ignored by
  default, network, Node.js, Chrome for Karma, js-debug for the debug parts) makes an Angular 22
  app with `ng new --defaults` (`--minimal` leaves the test runner out: no `test` target),
  installs it, adds a failing spec, then discovers, runs the project and one test, reads the
  JSON report and debugs the test under js-debug (breakpoint in the `.spec.ts` file held past
  Vitest's timeout); then the same with an Angular 20 app (Karma, `@angular/build:karma`): a
  run in a headless Chrome, then a debugged run through Karma's page, the breakpoint held 35 s
  (past Karma's 30 s inactivity timeout). Also passed on an Angular 19 app
  (`@angular-devkit/build-angular:karma`, webpack). Timings in docs/performance.md.
- **Real runs**: `crates/baku-core/tests/unit_tests.rs` makes xUnit, NUnit and MSTest projects
  with `dotnet new`, an xUnit.net v3 project on the platform and a Vitest package, and runs
  them through this path (ignored by default, network needed:
  `cargo test -p baku-core --test unit_tests -- --ignored --nocapture`). On Linux with the .NET
  8 SDK: discovery under 4 ms per project, `--list-tests` 0.9 to 1.9 s, a run of a built
  project 1.2 to 2.1 s (VSTest) and 1.2 s (platform), Vitest 0.8 s. A debugged Vitest run:
  `crates/baku-core/tests/js_debug.rs` (`debugs_a_vitest_test`), timings in
  docs/performance.md.

### Legacy .NET Framework test projects

A project that is not SDK-style is a test project from its `<Reference>` items
(`nunit.framework`, `xunit.core`, MSTest's QualityTools and TestFramework), its `packages.config`
or the test project type GUID (`detect.rs`); `TestProject.legacy` is set and no coverage
collector is offered. `dotnet test` cannot run such a project (no `VSTest` target), so the run
gives it the built assembly (`command::netfx_assembly`: the project's `OutputPath` for the
configuration, `bin/<configuration>`, or the compile check's outputs in Baku's cache, the newest)
and the adapters of its `packages.config` (`--test-adapter-path`). VSTest runs it with the
.NET Framework test host of Microsoft's SDK (Windows only); a debug run is refused
(`tests-netfx`, netcoredbg debugs the CoreCLR only) and the Debug buttons say why.

## Code coverage (issue #77, ADR 0014)

"Run with coverage" in the Tests panel (toolbar, context menu), the editor's **Coverage** lens
and the palette; a lazy **Coverage** panel; bands and line tints in the editor. Decisions 8, 9
and 10 of the part 2 plan (§4.5).

- **Collector policy** (`baku_core::testing::coverage`, decision 8): the project's own
  collector, detected with the test project (`detect.rs`: the package references the workspace
  host evaluated, then the project files; `TestProject.coverage`):

  | Project                                                                                                                                    | Options added to the run                                                                                                                                                         |
  | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | VSTest + `coverlet.collector`                                                                                                              | `--collect "XPlat Code Coverage"` (Cobertura)                                                                                                                                    |
  | VSTest + `Microsoft.NET.Test.Sdk` (Microsoft.CodeCoverage)                                                                                 | `--collect "Code Coverage;Format=cobertura"`                                                                                                                                     |
  | Microsoft.Testing.Platform + `coverlet.MTP`                                                                                                | `--coverlet --coverlet-output-format cobertura` (to `--results-directory`)                                                                                                       |
  | Microsoft.Testing.Platform + Microsoft.Testing.Extensions.CodeCoverage (MSTest.Sdk's default profile, not `TestingExtensionsProfile=None`) | `--coverage --coverage-output-format cobertura --coverage-output coverage.cobertura.xml`                                                                                         |
  | None of them                                                                                                                               | **coverlet.console** wraps the run (below)                                                                                                                                       |
  | Vitest + `@vitest/coverage-v8` / `-istanbul`                                                                                               | `--coverage.enabled --coverage.reporter=json --coverage.reportOnFailure --coverage.reportsDirectory=<dir>/coverage` (`--coverage.provider=istanbul` when only that one is there) |
  | Jest                                                                                                                                       | `--coverage --coverageReporters=json --coverageDirectory=<dir>/coverage`                                                                                                         |

  Vitest without a provider is `vitest-missing`: the UI says what to install. Karma, Playwright
  and Angular's builders have no collector yet. The options of coverlet.MTP 10.1.0 and of
  Microsoft.Testing.Extensions.CodeCoverage 18.12.0 were checked against their documentation and
  the option names in their assemblies. Baku never adds a package to the project.

- **coverlet.console** (fallback, ADR 0003): `coverlet-console` in `src-tauri/tools.json`
  (10.1.0, nupkg pinned by size and SHA-256, only `tools/net8.0/any` unpacked), downloaded by the
  `ToolStore` of the language servers on the first run that needs it (progress on
  `baku://tests`, shown by the Coverage panel). The run is `dotnet exec --roll-forward Major
coverlet.console.dll <test dll> --target dotnet --targetargs "<the run, --no-build>" --format
cobertura --output <dir>/coverage/coverage.cobertura.xml`: the test assembly
  (`test_assembly`: `bin/<configuration>/<tfm>/<AssemblyName>.dll`, or the artifacts layout) is
  instrumented in place, so the run never builds (the tests store builds first); the arguments
  of the inner run are quoted with the rules .NET splits them by (`quote_arg`).
- **Microsoft.Testing.Extensions.CodeCoverage** (decision 9): only for a project that references
  it; the first run with coverage of such a project asks once, with a note on its terms
  (`coverage.terms`, remembered in the browser storage of the app).
- **Reports**: in the run's report folder (`<dir>/coverage`, or `<dir>/<guid>/` for the VSTest
  collectors), never in the project. `tests_results(…, coverage)` reads them with the kit's
  `bestiaire_coverage::read_dir` (Cobertura, OpenCover, LCOV, Istanbul; merged; relative paths
  resolved against the Cobertura `sources`, else the folder the tests ran in) and leaves out the
  test project's own sources (Microsoft.CodeCoverage counts them, coverlet does not); a report
  that cannot be read comes back as `coverageError` next to the test results. The TRX and
  Jest-style readers skip the coverage files (`coverage-final.json` is no Jest report).
- **Debugging and coverage are exclusive**: `coverage::run_spec` refuses `debug`
  (`coverage-unavailable`, detail `debug`), the tests store before it.
- **UI**: `store/coverage.ts` per main tab: each project's report with its files mapped to
  workspace locations (`toWorkspacePath`, attached folders included), merged by location for the
  editor (`mergeReports`: hits added, the highest count of taken branches kept), the editor
  toggle, coverlet.console's download, the diff coverage. A run with coverage replaces the
  previous coverage and brings the Coverage panel forward. The panel
  (`components/coverage/CoveragePanel.tsx`, `lib/coverage/rows.ts`) lists projects then files,
  with line and branch percentages (bar and text, never the colour alone) and the count of lines
  never run; sortable headers (`aria-sort`), filter, virtualised rows in `memo`, keyboard as a
  tree. `editor/coverage.ts` draws a band per instrumented line in Monaco's line decorations
  column, right of the Git bar (`linesDecorationsClassName`: solid, striped when a branch was
  never taken, hollow when never run; the glyph margin stays for breakpoints), a tint of the
  line, and the hits in the band's tooltip; colours `--cov-*` in `themes.css`, derived from the
  palette's states (stronger in the high contrast palettes).
- **Diff coverage**: `git::branch::branch_changes` (libgit2) diffs the working tree, index and
  untracked files included, against the merge base of HEAD and the base branch
  (`origin/HEAD`, else `origin/main`, `origin/master`, `main`, `master`; HEAD on the base branch
  itself), added and modified lines only; `diffCoverage` of the kit keeps the instrumented ones,
  never run or partly covered. Main root only (an attached folder is another repository).
- **Export**: Cobertura 1.9 (`toCobertura` of the kit, the same text as `cobertura::write`) and
  an HTML summary (`lib/coverage/html.ts`: Baku's own page in the theme's colours, no
  ReportGenerator), both through `saveText`.
- **Demo engine**: `demoCoverage.ts` (Order.cs as coverlet would report it, the other files
  from their statements; a branch with changed lines of Order.cs and OrderService.cs);
  screenshots `coverage`, `coverage-editor`.
- **Real runs**: `crates/baku-core/tests/coverage_tests.rs` (ignored by default, network:
  `cargo test -p baku-core --test coverage_tests -- --ignored --nocapture`): an xUnit project
  with coverlet.collector 10.1.0, one with Microsoft.CodeCoverage (Microsoft.NET.Test.Sdk 17.6;
  the 18.x data collector needs the test platform of the .NET 10 SDK), an xUnit.net v3 project on
  Microsoft.Testing.Platform without collector (coverlet.console downloaded and checked by the
  `ToolStore`), and a Vitest 5.1 package without then with `@vitest/coverage-v8`. On Linux with
  the .NET 8 SDK: a run with coverage 2.6 s (coverlet.collector), 3.4 s
  (Microsoft.CodeCoverage), 1.6 s (coverlet.console, after its download + check + unpack in
  1.0 s), Vitest 0.8 s; each finds the same 10 of 17 lines and 3 of 8 branches of the sample as
  coverlet's own summary.

## Diagrams (issue #54)

Three diagrams in one window (`components/diagrams/DiagramWindow.tsx`, loaded on first use by
`DiagramHost`; only `store/diagrams.ts` is on the start-up path), opened from the explorer menus
(solution, project, folder, file: `diagramMenu.tsx`), the editor menu ("Show class diagram",
"Show usages diagram": `editor/diagrams.ts`) and the palette ("Diagram: …").

- **Model** (`lib/diagrams/model.ts`): nodes (kind, label, detail, badges, members, place,
  group), edges (reference, package, inherits, implements, association, calls, references, with
  their places), nested groups. Pure algorithms in `graph.ts`: cycles (Tarjan, iterative, a
  shortest path shown per component), transitive dependencies / dependents for the highlight,
  merging of expansions, folding of the biggest groups above 220 nodes (`clusterGraph`).
- **Project dependencies** (`projects.ts`, `sources.ts`): `diagram_projects` reads every project
  file of the solution with `workspace::parse_project` (references resolved against the
  project's folder, no MSBuild), at once; the MSBuild evaluations already in `store/dotnet.ts`
  replace them when they are there (target frameworks, references after conditions and imports;
  implicit packages left out). Options: NuGet packages, attached folders with the npm packages
  of their `package.json`, a solution folder filter (projects outside it that a shown project
  references stay, faded), highlight of the dependencies or dependents of the selection.
- **Class diagrams** (`classes.ts`): `textDocument/documentSymbol` of each file (a folder: its
  source files, 80 at most; a namespace: the C# files of its project that declare it), members
  completed from the declaration text (`declarations.ts`: visibility, static, abstract, types,
  parameters, base list, primary constructor); `textDocument/hover` only for a field or
  property whose type is not written (TypeScript inference), 60 at most. Inheritance from
  `textDocument/prepareTypeHierarchy` + `typeHierarchy/supertypes|subtypes` when the server has
  a `typeHierarchyProvider` (Roslyn); typescript-language-server 6.0.2 has none: the names of
  the base list are resolved with `textDocument/definition`, the subtypes with
  `textDocument/implementation` (transitive answers reduced to the direct relations).
  Associations: field, property and primary constructor parameter types that name a shown type
  (`*` for collections). Types outside the workspace are external nodes.
- **Usages** (`usages.ts`): `textDocument/prepareCallHierarchy`, then
  `callHierarchy/incomingCalls|outgoingCalls`, one level, plus `textDocument/references` for
  the usages that are not calls; without a call hierarchy (or on a type or a field), the
  references alone, each one shown as the member that contains it (document symbols, cached per
  file). Grouped by type inside their project (or attached folder); each node expands one more
  level of callers (`I`) or callees (`O`).
- **Language servers** (`lspPort.ts`): the builders only see `LspPort`; the real one is
  `diagramPort` of `editor/lsp.ts`, registered with `setPortFactory` when the editor chunk
  loads; with no editor shown yet, the window loads that chunk as the editor area does (Monaco's
  texts first, then `EditorArea`): importing the editor facade from another lazy chunk would put
  the shared editor modules, and Monaco, into the start-up "app" chunk (`check-bundle.mjs`).
  A file the editor has open is asked through `request` (pending changes sent, the Angular
  companion's answer merged as for the editor); another file gets a model attached like a
  document, released a minute after its last use or when the editor opens the file
  (`releasePeekModel`). Item requests go to the server that gave the item; answers come back
  with locations (`fromServerKeyPath`). The engine allows `typeHierarchy/*` and
  `callHierarchy/incoming|outgoingCalls` (`lsp.rs`), and the client declares both
  capabilities (typescript-language-server only offers its call hierarchy to a client that
  does). The window waits for a server that loads its projects (Roslyn's `loading` state). All
  requests run four at a time and stop with the window (`AbortSignal`, `$/cancelRequest`).
- **Layout** (`layout.ts`, `layout.worker.ts`, `layoutClient.ts`): dagre (MIT) in a module
  worker; node sizes measured on the UI thread from the texts (`METRICS`, kept in step with
  `diagrams.css`), groups as compound nodes, frames drawn around their nodes afterwards. dagre's
  compound layout fails on some graphs ("Not possible to find intersection inside of the
  rectangle"): they are laid out flat, keeping the frames that hold only their own nodes. A new
  layout stops the running one with its worker. Projects top to bottom, base types above their
  subtypes, callers left of callees. Makeneko's `lib/diagram/layout.ts` lays a structured
  flowchart out by blocks and does not apply to a general graph; elkjs is excluded (EPL-2.0).
- **View** (`DiagramView.tsx`, pan and zoom from Makeneko): only the nodes, frames and edges in
  view are drawn; minimap; edges clickable (wide transparent stroke); a member opens its code;
  keyboard: Tab enters, arrows go to the nearest node in that direction, Enter opens the code,
  Space selects, `+ - 0` zoom and fit, Shift + arrows pan. **List** view (`DiagramList.tsx`):
  the same graph as a virtualised tree (nodes, then their relations), the accessible alternative.
  **Details** of the selection: members, relations, places, expansions.
- **Exports** (`export.ts`): Mermaid (`flowchart` with subgraphs, `classDiagram` with
  annotations; saved in a `.md` file that the Markdown preview draws, or copied), PlantUML,
  SVG with the palette's colours read from the CSS variables, PNG (that SVG drawn on a canvas at
  twice its size, written by `files_save_base64`).
- **Demo** (`demoDiagrams.ts`): the demo project files, and the simulated C# server answers like
  Roslyn (document symbols with members, type and call hierarchies) from a small C# scanner
  (strings and comments masked, braces matched, calls resolved by receiver) over Contoso.Shop,
  which has `OrderService.PlaceOrder` and its caller `CheckoutController` for the usages.
- **Tests**: pure modules (`*.test.ts`); classes and usages through the demo server (Roslyn's
  shapes: Roslyn needs a .NET 10 runtime) and answers recorded from typescript-language-server
  (`fixtures/typescript.json`, written by `crates/baku-core/tests/diagrams_typescript.rs` with
  `BAKU_RECORD_DIAGRAMS`); timings in docs/performance.md.

## Entity Framework manager (issue #79, ADR 0018)

Read side of P2-M2: the contexts of the solution, their model as a document and a diagram,
migrations and scaffolding. Only `store/ef.ts` and the palette commands (`EfHost`) are on the
start-up path; the **EF** dock panel (`components/ef/EfPanel.tsx`), the document view
(`EfDocument.tsx`) and the dialogs (`EfDialogs.tsx`) load on first use.

- **Discovery** (`baku_core::ef::discover`, `ef_discover`): files only, in milliseconds. EF
  packages of each project (`PackageReference`, central versions of `Directory.Packages.props`,
  `packages.config`), providers, `Microsoft.EntityFrameworkCore.Design`, target frameworks,
  .NET Framework, executables (startup candidates) and project references; in the C# sources
  (`bin`/`obj` skipped, 5 000 files of 1 MB at most): concrete `DbContext` classes (directly,
  through Identity's contexts or another context), design-time factories
  (`IDesignTimeDbContextFactory<T>`, EF6 `IDbContextFactory<T>`), `DbSet<T>` entity sets with
  the place of their class or record, migrations (`[Migration]` + `[DbContext]`, EF6
  `IMigrationMetadata.Id`); connection string **names** of `appsettings*.json`, `app.config`
  and `web.config`; `.edmx` files; `dotnet-ef` (`tool::find_tool`: the nearest
  `dotnet-tools.json` up to the file system root, as `dotnet` looks, else
  `~/.dotnet/tools/dotnet-ef` and the version of its `.store`).
- **Probe** (`dotnet/Baku.EfProbe`, decision 18; published by `scripts/dotnet-build.mjs` into
  `resources/dotnet/efprobe/`): net6.0, no EF reference. Baku builds the startup project
  through `useBuild` (the Error List and the Output panel as for any build), finds both
  assemblies from the MSBuild evaluation (`TargetPath`, `programOf`; the assembly of the
  contexts is taken first from the startup project's output folder, where the build copied
  it, since an evaluated `TargetPath` can name an output the build does not produce), then runs
  `dotnet exec --depsfile <startup>.deps.json --runtimeconfig <startup>.runtimeconfig.json
--additionalprobingpath <NuGet packages> Baku.EfProbe.dll --assembly … --startup-assembly …
--output <file> --working-dir <startup project>` in the startup project's folder
  (`ef::probe::run`, 120 s at most, supervised process tree), as `dotnet ef` runs `ef.dll`. The
  probe creates every context with the application's own `DbContextActivator` (design-time
  factory, then the application's host or minimal hosting through `HostFactoryResolver`, then
  a parameterless constructor), or without the Design package the factory or the
  constructor; it reads EF Core 6+'s design-time model (`IDesignTimeModel`, every annotation)
  and writes it through the public metadata interfaces **by reflection** (`Meta`: the
  object's type, its interfaces with their default methods, then the extension methods of the
  loaded EF assemblies; a member missing in a version reads as nothing). Column names are asked
  in the entity's table (`StoreObjectIdentifier`), so owned and complex properties get their
  prefixed columns. EF6: `EdmxWriter.WriteEdmx` (code first), read by the same EDMX reader as
  a file. The result goes to a file, never to stdout (the application's host logs there); a
  context that throws is reported alone, the others are read. Model shape:
  `ModelWriter.cs` ↔ `ef/model.rs` ↔ `lib/ef/types.ts`.
- **EDMX** (`ef::edmx`): a minimal reader (roxmltree) of the conceptual model (entity types,
  keys, properties, inheritance, complex types, associations, navigations and their inverses,
  many-to-many) and of the mapping (tables, schemas, columns, column types of the storage
  model), for EDMX v1 to v3 (local names). The kit's `@bestiaire/ef` (24007af) reads the
  storage side (tables, routines) and refuses EDMX v1/v2: the full library replaces this
  reader with model editing (P2-M7).
- **Model as a document**: `ef:context:<project>#<Context>` and `ef:edmx:<path>` are virtual
  paths of the editor area (`lib/ef/documents.ts`), shown by `EfDocument` instead of Monaco, not
  restored with the session. Views: **Model** (a section per entity: store, base type and
  discriminator, properties with type, column, column type and notes, relations, indexes;
  filter) and **Diagram**.
- **Diagram** (`lib/ef/graph.ts`): the model mapped to the graph of #54 (entity nodes with
  `PK` / `FK` member tags, inheritance, foreign keys and ownership as associations named after
  their navigation), laid out by dagre in the worker and drawn by `DiagramView`, which can now
  move nodes (`onMoveNode`: drag, or Alt + arrows). Moved nodes keep their place over the
  automatic layout (`withPositions`: their edges become straight lines from border to border);
  positions in `.baku/ef/<Context>.diagram.json` (decision 23, `ef_diagram_read|write`,
  written at the end of a move, sorted and rounded for git). The kit's ER canvas will replace
  this view (decision 19).
- **Fallback**: no successful build, a startup project without a runtime configuration (a
  library), or an application on the .NET Framework (the probe would need `ef6.exe`'s AppDomain
  set-up, Windows only): the panel and the document say why (`ef-not-built`,
  `ef-unsupported` with a coded reason) and offer the class diagram of #54 of the files of the
  contexts and their entity classes (`ClassScopeRequest` `files`).
- **Commands** (`ef::tool`): `command_spec` builds the `dotnet ef` line (local tool:
  `dotnet dotnet-ef`, global: its executable) with `--project`, `--startup-project`,
  `--context`, `--configuration`, `--json` where the command has it, `--prefix-output`;
  `parse_prefixed` keeps the tools' own `data:` / `error:` / `warn:` / `info:` lines (padded to
  nine characters) and drops the application's logging. Lists and `dbcontext info` run to their
  end (`ef_migrations`, `ef_context_info`); add, remove, script (into the project's `obj/ef`,
  then opened), `database update` and scaffold run in the **EF** Output channel (`ef_run`), then
  the lists are read again. `database update` first reads `dbcontext info` and names the
  server (`dataSource`) and database in the confirmation: never the connection string.
  Scaffolding only takes a **named** connection string (`Name=ConnectionStrings:…`, decision
  20; a value with `=` or `;` is refused by the engine and the dialog). A missing tool opens
  "Install dotnet-ef" at the project's EF Core version (`dotnet tool install dotnet-ef
--version … --create-manifest-if-needed`, or `--global`). EF6: `ef6.dll` with the startup
  application's deps and runtime configuration, `ef6.exe` on the .NET Framework (Windows only);
  EF6 has no remove, info nor scaffold, and lists only the applied migrations.
- **Demo** (`demoEf.ts`): Contoso.Shop's `ShopDbContext` (EF Core 9, SQL Server), its model,
  three migrations (one pending), `dotnet ef` runs simulated in the Output panel, and
  `Legacy/Pricing.edmx`.
- **Tests**: `ef::*` unit tests (discovery, EDMX reader on a code-first EDMX written by EF6
  6.5.2 and a designer one, prefixed output recorded from `dotnet ef` 8.0.11, command lines,
  probe output recorded on an EF Core 8 application); `crates/baku-core/tests/ef_probe.rs`
  (ignored: a temporary EF Core 8 application built and probed); `dotnet/Baku.EfProbe.Tests`
  (xUnit: a model built in memory by EF Core 8 with inheritance, owned, complex, keyless,
  many-to-many, the writer, the discovery and an end-to-end run); `lib/ef/ef.test.ts`. The spike
  on EF Core 6, 8 and 10 and EF6: `docs/spikes/ef-probe.md`.

## Boards of the Arduino ecosystem (issues #81–#83, ADR 0019)

Milestone E-M1 of the [embedded boards plan](embedded-plan.md): a sketch opened as a folder
workspace, the board and port chosen in the title bar, Verify and Upload. arduino-cli (GPL-3.0)
is **driven as a separate process only** (decisions E1, E2): never linked, no code copied.

- **Tool** (`tools.json`, ADR 0003): arduino-cli 1.5.1 for `linux-x64`, `linux-arm64`,
  `osx-arm64` and `win-x64`, downloaded on first use from its GitHub release (SHA-256 checked),
  progress on `baku://boards` (`download`); then `core update-index` once (a marker in the
  tool folder). Without a configuration file arduino-cli uses the user's own
  `arduino-cli.yaml` and the standard **Arduino15** folder, shared with Arduino IDE 2
  (decision E3); the setting `arduinoPrivateData` makes Baku write `<app data>/arduino/
arduino-cli.yaml` with `directories` of its own (`arduino_configure`).
- **Core** (`crates/baku-core/src/arduino/`): `sketch` finds the sketches of a root (a folder
  whose `.ino` or `.pde` has its name, 6 levels deep, `.gitignore`d folders skipped) and reads
  and writes the `default_*` keys of `sketch.yaml` line by line (the profiles and comments are
  kept; no YAML library for four scalar keys); `cli` builds the command lines (`--json
--no-color`, `--config-file` when private; `compile` and `upload` in text mode) and reads
  arduino-cli 1.5's JSON (`board listall`, `board list`, `board list --watch` events split from
  the stream by brace depth, `core list`) and the summary lines of a run (`Sketch uses … bytes`,
  `Global variables use … bytes`, `New upload port: …`); `ports` lists the serial ports of the
  machine (`serialport`, MPL-2.0, no `libudev`: VID / PID, serial number, manufacturer,
  product; macOS `/dev/tty.*` twins dropped) and merges them with the detected ports, so a
  device no core knows still shows; `runs` starts a Verify or Upload as a supervised process
  tree (`process::lifetime`, killed with the tab and with Baku), decodes its output live with
  the kit's **`gcc` profile** (`bestiaire-logparse`, d3558e3: `file:line:column: level:
message [-Wflag]`, tool errors, `Compilation error: …`, `Error during Upload: …`) and sends
  it as `ProcessEvent`s on the run's id like a task's (one batch every 50 ms), then a
  `RunResult` (the memory use, the counts of located errors and warnings, the port after an
  upload, arduino-cli's last error line) on `baku://boards`.
- **Tauri** (`src-tauri/src/arduino.rs`): `arduino_status` / `arduino_install` /
  `arduino_cancel_install`, `arduino_sketches`, `arduino_set_defaults`, `arduino_boards`,
  `arduino_cores`, `arduino_ports`, `arduino_core_install` (a task of the tab, text output),
  `arduino_watch` / `arduino_unwatch` (one `board list --watch` process for the whole app,
  started by the first tab, stopped by the last, its events merged with the serial ports and
  sent as the whole list), `arduino_compile` / `arduino_upload` / `arduino_run_stop`,
  `arduino_stop_tab`; everything stopped when Baku exits. `arduino-cli-missing` is the error
  before the installation (the UI offers it), `arduino-cli-failed` carries the command and its
  `error` field.
- **UI**: `store/boards.ts` (per tab: sketches, status, boards, ports, the run; per workspace,
  persisted: the chosen sketch, and per sketch the last board and port when the `sketch.yaml`
  has none; the choices written to `sketch.yaml` so Arduino IDE 2 and the team share them),
  `components/boards/BoardsToolbar.tsx` in the title bar (sketch when several, board by core
  with the sketch's own first when no core has it, port with the detected board or the USB
  product as a hint, refresh, Verify, Upload, stop, "Install Arduino CLI" with its progress, the
  missing core of the chosen board with its install). A Verify runs in the `boards` Output
  channel (kind `build`); its diagnostics go to the Error List through `reportBuild`
  (store/build.ts), the result to the notification centre with the program storage used. An
  Upload is a Verify then the upload; a board back on another port (`updatedPort`) is chosen.
  Palette: `boards.verify`, `boards.upload`, `boards.refreshPorts`, `boards.installCli`,
  `boards.updateIndex`. Settings › General: the private data folder, the gcc warning level.
- **Editor**: `cpp` and `c` grammars of `tm-grammars` (MIT, lazy chunks), languages `cpp`,
  `c` and `arduino` (`.ino`, `.pde` on the C++ grammar), the Arduino file icon.
- **Demo** (`demoBoards.ts`, `demoData.ts`): the `WeatherStation` sketch workspace (an UNO on
  `/dev/ttyACM0`, an ESP32 bridge on `/dev/ttyUSB0`), the AVR, UNO R4 and ESP32 cores, a
  Verify with a located warning and the memory use, an Upload with avrdude's lines.
- **Tests**: `arduino::*` unit tests (sketch discovery and `sketch.yaml` round trips,
  arduino-cli JSON fixtures, watch stream splitting, command lines, port merging, a simulated
  run), `store/boards.test.ts`.
- **Boards manager** (#83, `components/boards/BoardsPanel.tsx`, panel `boards`, hidden until
  "Boards: manage the cores"): the cores of `core search` (`cli::cores_available`: name,
  maintainer, boards, installed and latest versions, deprecated; installed ones first), filtered
  by name, id, maintainer or board, virtualised rows; install, upgrade and uninstall as tasks
  of the tab (`arduino_core_run`, `CoreAction`), the indexes downloaded again by the toolbar;
  the additional board manager URLs of the settings (`arduinoAdditionalUrls`, `--additional-urls`
  on every command through `arduino_configure`). **New file › Arduino sketch**
  (`fileTemplates.ts`): `<Name>/<Name>.ino` (letters, digits and `_`) and `sketch.yaml`.
- **Not done**: a `sketch.yaml` schema (Baku has no YAML language server to read one) and
  keymap entries for Verify / Upload (the palette commands stand in).

### Serial Monitor, Plotter and USB devices (issue #84, E-M2)

Decisions E4 and E5 of ADR 0019: Baku opens the ports itself (`serialport`), not through
arduino-cli's pluggable monitor, so every setting and the DTR / RTS lines are reachable.

- **Core** (`crates/baku-core/src/serial.rs`): sessions owned by a main tab (ADR 0009). A
  reader thread (50 ms read timeout, never drops bytes), an emitter that coalesces as the
  terminal does (16 ms or 32 KB) and hands raw bytes to the sink, a writer fed by a channel (a
  board that stops reading never blocks `write`). `configure` changes the speed, frame, flow
  control and signals of an open port; `set_signals` drives DTR / RTS (the reset pulse). A
  port open twice is refused with `serial-busy` (also EBUSY: another program holds it); an
  unplugged board ends its session as `lost`. `close` waits for the threads (≤ 500 ms) so an
  upload can follow. Tests: settings, coalescing, a pty pair on Unix (read, write, close).
- **USB** (`crates/baku-core/src/usb.rs`, nusb 0.2.9, MIT / Apache-2.0): the devices with the
  descriptors read without opening them (ids, strings, class, speed, `bcdUSB`, bus and address,
  interfaces) and their serial ports (matched with `serialport`'s enumeration on VID, PID and
  serial number); a hotplug watch (`watch_devices`, polled on its own thread by a small
  `Waker`: no async runtime) started once, whose events reach the UI while the Devices view
  listens. Enumeration and watch only: raw transfers need WinUSB or udev rules (not in v1).
- **Tauri** (`src-tauri/src/serial.rs`, `usb.rs`): `serial_sessions`, `serial_open`,
  `serial_write`, `serial_configure`, `serial_set_signals`, `serial_close`, `serial_close_tab`
  (with the tab), events `baku://serial` (`data` in base64 for the hex view, `closed` with its
  reason); `usb_devices`, `usb_watch`, events `baku://usb` (`added`, `removed`). Every session
  is closed when Baku exits.
- **UI**: `store/serial.ts` (per tab: monitors, one per port, kept when their session ends;
  persisted per port: the settings; the line ending, timestamps, the echo and the view), the
  lines in a mutable `LineBuffer` per monitor (`lib/serial/lines.ts`: lines cut at `\n`, an
  open line shown, 50 000 kept, the plotter's samples of numeric lines; the store bumps a
  `version` instead of copying arrays). `components/serial/SerialPanel.tsx` (panel `serial`,
  lazy): monitor tabs with their status, speed and settings menu, DTR / RTS, reset, the text and
  hex views virtualised (`memo` rows keyed by absolute position, the top line kept in place when
  old lines go), search, save, clear, the send field (line endings, history, hex bytes);
  `SerialPlotter.tsx` (lazy): SVG curves in `--serial-1…6` with a dash per series, legend
  toggles, a window of 100 to 2 000 samples, freeze, and the value table. "Send to Logs" appends
  the completed lines to an Output channel `serial:<port>` read by the log engine (structured
  view on). `DevicesPanel.tsx` (panel `devices`): boards first, details, a port opens the
  monitor, new devices marked and announced. Uploads release the monitors on their port and
  reopen them on the port the board came back on (`lib/serial/release.ts`, a registry so the
  serial store stays off the start-up path). The first open from the boards toolbar uses the
  sketch's `Serial.begin(…)` speed (`sketchBaud`). Palette: `serial.open`, `serial.show`,
  `devices.show`.
- **Demo** (`demoSerial.ts`, `demoUsb.ts`): the UNO prints the WeatherStation's readings at
  115200 baud and answers `help`, `status`, `reset` (a wrong speed garbles the bytes, DTR
  resets it); the ESP32 prints its boot ROM lines and JSON logs; the USB list has both boards, a
  keyboard and a hub, and a Pico in BOOTSEL is plugged a few seconds after the view opens.
- **Tests**: `serial::*` and `usb::*` (Rust), `lib/serial/lines.test.ts`, `store/boards.test.ts`
  (`sketchBaud`).

### Code assistance in sketches (issue #85, E-M3)

Decision E6 of ADR 0019, amended by the spike ([spikes/arduino-language-server.md](spikes/arduino-language-server.md)).

- **Tools** (`tools.json`): arduino-language-server 0.7.7 (AGPL-3.0, driven as a process only)
  and Arduino's clangd 14.0.0 build (`tar.bz2`: `tools.rs` reads it with `bzip2`, pure Rust),
  both downloaded when the first sketch source opens.
- **Core** (`lsp/arduino.rs`): the server's command line (`-cli`, `-cli-config`, `-clangd`,
  `-fqbn`) and its `Limits`: the LSP manager sends only the methods it implements (others are
  answered `null`) and leaves out of `initialize` the client capabilities that would make
  clangd send it requests it does not implement (`ServerConfig::limits`, `lsp/server.rs`).
  `Cli::language_server_config` gives it a configuration file: Baku's private one, or the
  user's effective configuration (`config dump`) written to `<app data>/arduino`.
- **Tauri** (`arduino_starter`, `src-tauri/src/lsp.rs`): arduino-cli installed, the board of
  the sketch (`default_fqbn` of its `sketch.yaml`, else `arduino-board-missing`), its core
  installed (else `arduino-core-missing`), then the downloads.
- **UI** (`editor/arduino.ts`, `editor/lsp.ts`): `.ino` files and the C / C++ sources of a
  sketch folder (its own files and its `src` tree) go to the server `arduino@<sketch folder>`
  (`sketchServerKey`, paths relative to the folder: `fromServerKeyPath`). Every source of the
  sketch is opened in it from the disk ("shadow" documents, again after a restart), and a
  source closed in the editor goes back to its disk text: a location in a file it has not
  opened ends the server. The boards store restarts the sketch's server when its board changes
  and every Arduino server after a core is installed. Formatting is clangd's with the server's
  Arduino style (or the sketch's `.clang-format`).
- **Demo** (`demoArduino.ts`): completion of `Serial.`, `lcd.`, `sensors.` and of the Arduino
  API, hover, signatures, symbols, definitions in the sketch, a misspelt member and an unused
  variable, formatting.
- **Tests**: `lsp::arduino::*`, `tools::*` (`tar.bz2`), the real server in
  `crates/baku-core/tests/arduino_language_server.rs` (ignored by default),
  `editor/arduino.test.ts`, `lib/locations.test.ts`, `demoArduino.test.ts`.

### Library manager and examples (issue #108, E-M3)

- **Core** (`arduino/cli.rs`): `Cli::libraries` (`lib list`, with a board `--all --fqbn`: the
  core's and the IDE's libraries too; `release` gives a newer version), `Cli::library_search`
  (`lib search --omit-releases-details`, at most `SEARCH_LIMIT` results, merged with the
  installed copies: version, folder, examples, `provides_includes`), `library_command_spec`
  (`lib install <name>[@version] | upgrade | uninstall`, a task of the tab).
  `update_index` downloads the library index with the package indexes.
  `sketch::copy_example` copies an example folder into the workspace as a new sketch
  (`HelloWorld`, `HelloWorld_2`… with its main file renamed to match; links skipped).
- **Tauri** (`src-tauri/src/arduino.rs`): `arduino_libraries`, `arduino_library_search`,
  `arduino_library_run`, `arduino_example_copy`.
- **UI**: the `libraries` panel (`components/boards/LibrariesPanel.tsx`, hidden until the
  palette's _Boards: manage the libraries_) and its store (`store/libraries.ts`), both lazy
  (`LAZY_VIEW_MODULES`). Without a search it lists the installed libraries with those of the
  active sketch's core; a search (debounced, stale answers dropped) lists the index. Install,
  update, remove and "install another version" run through `useOutput.run` and restart the
  sketches' language servers. _Include in the sketch_ adds the `#include` lines
  (`lib/boards/libraries.ts`: after the includes at the top, else after the opening comments)
  to the active sketch source, else the sketch's main file: an open document through the
  editor's port (`loadedEditorPort`, one undo step, Monaco never loaded for it), any other
  file on the disk. An example is copied with `exampleCopy`, opened, made the active sketch,
  and given the board of the sketch active before.
- **Demo** (`demoLibraries.ts`): a small index, LiquidCrystal and Servo installed (Servo with
  an update), Wire, SPI and EEPROM in the AVR core; examples copied into the simulated disk
  (the demo's `sketches` lists them).
- **Tests**: `arduino::cli::tests::reads_and_merges_the_libraries`,
  `arduino::sketch::tests::copies_an_example_as_a_new_sketch`, `lib/boards/libraries.test.ts`,
  `demoLibraries.test.ts`.

## Design pattern templates (issue #55)

Format, sources and tests: [templates.md](templates.md).

- **Data**: a template is a folder (`template.json` + files with `{{placeholders}}`). Built-ins
  in `src/templates/patterns/` are bundled with the dialog's chunk (`import.meta.glob` with
  `?raw`); the user's (`<app config>/templates`, `templates_user_dir`), the workspace's
  (`.baku/templates/`) and the plugins' (`contributes.templates`, folders of active plugins) are
  read with `files_list` / `files_read`, merged by id (`lib/templates/registry.ts`).
- **Engine** (`lib/templates/`, pure TypeScript, no `eval`): `engine.ts` renders placeholders,
  filters, `#if` / `#each` and the nullable marks; `generate.ts` checks the parameters, renders
  the files, wraps C# in its namespace and writes the `.editorconfig` style (`lib/editorconfig.ts`,
  shared with the editor); `context.ts` turns
  the MSBuild evaluation (`store/dotnet.ts`) and `angular.json` / `package.json` into the values
  of a template; `registration.ts` finds `IServiceCollection` extension methods and `Program.cs`
  statements (the engine's search) and builds the edit, as LSP text edits applied with
  `applyEdits` of the rename (#41).
- **UI**: `store/patterns.ts` (start-up path: explorer menu "New from pattern…", palette command
  `patterns.new`); `components/templates/PatternHost.tsx` loads `PatternDialog` on first use:
  catalogue by category, Mermaid diagram of the structure (`PatternDiagram`, the Markdown
  preview's lazy Mermaid chunk and palette, `markdown/diagramTheme.ts`), parameters, then the
  preview of the files (the rename preview's look) and of the registration, applied only when
  ticked; files created with `createFiles` of the explorer.
- **Snippets**: `src/editor/snippets.ts` registers the live templates of `src/templates/
snippets.ts` for C#, TypeScript and Angular TypeScript (first word of a line only).
- **Demo**: `lib/backend/demoTemplates.ts` (a user template and a workspace template of
  Contoso.Shop); Contoso.Shop's Program.cs is the registration site of the screenshots.

## Coming from another IDE: settings, launch configurations, tasks

Help topic `migrate`. Nothing is written in the other IDE's files; Baku keeps its own.

- **Settings and shortcuts**: `baku_core::ide_import` (command `import_sources`) finds the
  settings folders of the machine: VS Code / Insiders / VSCodium (`<config>/Code/User`), Rider
  (`<config>/JetBrains/Rider<version>`, newest first) and Visual Studio on Windows
  (`%LOCALAPPDATA%\Microsoft\VisualStudio\<version>_<id>\Settings\CurrentSettings.vssettings`).
  The UI reads the files with `files_read` against that folder and converts them in pure
  TypeScript (`src/lib/import/`): `vscodeSettings.ts` (`settings.json`, `keybindings.json`, JSONC
  by `jsonc.ts`), `visualStudio.ts` (`.vssettings`: `<UserShortcuts>`, Fonts and Colors, Text
  Editor tabs) and `rider.ts` (`options/*.xml`, custom keymaps and their parents), the XML read
  with regular expressions (no DOM in the tests). Key formats of the three IDEs: `keys.ts`. Each
  reader returns a `SettingsImport` (values, keymap preset, bindings, settings left aside);
  `settingsImport.ts` turns it into the lines of the window and the change of `useSettings`
  (`applyImport`: partial values merged, bindings equal to the preset's dropped).
- **UI**: `store/settingsImport.ts` and `components/settings/ImportSettingsDialog.tsx` (lazy,
  mounted by `App.tsx` while open); entry points on the start page (first-start keymap question),
  Settings › General and Keymap (`ImportSettingsSetting.tsx`) and the palette
  (`app.importSettings`). A file can also be chosen (`pickSettingsFile`).
- **VS Code launch configurations and tasks**: `lib/import/vscodeWorkspace.ts` converts
  `.vscode/launch.json` (coreclr → the solution's project of the assembly, C# Dev Kit `dotnet`,
  node / chrome / msedge and `pwa-*`, compounds) and `.vscode/tasks.json` (`shell` through
  `cmd /c` or `sh -c` when the line needs a shell, `process`, platform sections, `$msCompile` /
  `$tsc` profiles); `${workspaceFolder}` is the root, other variables leave the entry out with a
  reason. `store/vscodeImport.ts` offers the import once per workspace (notification, remembered
  under `baku.vscodeImport`) when Baku has neither configurations nor tasks, writes
  `.baku/launch.json` / `.baku/tasks.json`, and backs the buttons of the launch configurations
  editor (entries added to the draft) and of the Tasks panel, and the palette command
  `workspace.importVscode`.
- **Demo**: `lib/backend/demoImport.ts` (a machine with VS Code, Rider and Visual Studio settings;
  `.vscode/` files in Contoso.Shop and Fabrikam.Logging).
- **Opening from the system**: `baku_core::launch_args` keeps the existing paths of a command line
  (`baku .`, `baku Shop.sln`); `src-tauri` stores them in `LaunchPaths` at start-up, from the
  single-instance callback (a second launch) and from macOS's `RunEvent::Opened`, then emits
  `baku://open`. `store/launchPaths.ts` takes them (`launch_paths_take`) at start-up and on each
  event: a folder, solution or project opens as a workspace, another file opens its folder then
  the file (or the open workspace that holds it). `tauri.conf.json` associates `.sln` / `.slnx`
  (`bundle.fileAssociations`).
- **Windows Jump List and macOS Dock menu**: `store/jumpList.ts` sends the recent workspaces
  (`useWorkspace.recent`) and the translated category title to `jump_list_set`
  (`src-tauri/src/jump_list.rs`, `ICustomDestinationList` on the blocking pool on Windows,
  `NSDocumentController` on the main thread on macOS, no-op on Linux), debounced and skipped when
  unchanged. Each entry is a shell link to `baku.exe "<path>"` (quoting and the choice of entries
  in `baku_core::jump_list`, tested), so a click goes through the launch path above. The command
  returns the entries the user removed from the list, which the UI forgets (Windows refuses a
  list that adds them back). `run()` first gives the process the AppUserModelID
  `io.github.mrbiggleux.baku` (the `identifier`, written by the NSIS and MSI installers on the
  shortcuts; a test keeps them equal), so the window, the pinned button and the list are one
  taskbar entry. On macOS the recent documents are cleared and noted again, the oldest first, at
  most the system's "recent items" count; the Dock lists them in Baku's menu and a click arrives
  as `RunEvent::Opened`. AppKit keeps only documents of a declared type, so `tauri.conf.json`
  declares `public.folder` (no extension, rank `Alternate`: Baku appears in Finder's "Open With",
  never as the default opener of folders; a test checks it). The Dock menu has no per-item
  removal: the command returns none there.

## Local history

- **Engine**: `baku_core::local_history` keeps a version of a file per save in
  `<app data>/history/<16 hex digits of the SHA-256 of its absolute path>/` (`index.json` and one
  `<id>.txt` per version). The first save also keeps the disk's previous text (`original`); a
  text equal to the last version or above 2 MB is not stored; at most 100 versions and 30 days
  per file (the last one stays). Commands `history_record`, `history_list`, `history_read`
  (`src-tauri/src/history.rs`, one writer at a time).
- **UI**: `saveDocument` (`editor/index.ts`) calls `recordVersion` (`store/localHistory.ts`) before
  writing, so the baseline is read before the disk changes; a failure never blocks the save.
  `components/editor/LocalHistoryDialog.tsx` (lazy, mounted by `App.tsx`) lists the versions,
  shows Monaco's diff editor through the editor port (`lib/ai/editorPort.ts` `createDiff`) and
  restores a version as one edit of the document (`applyEdits`); the next save is labelled
  `restore`. Entry points: the tab menu and the palette command `editor.localHistory`.
- **Demo**: `lib/backend/demoHistory.ts` (in memory; Order.cs has three earlier versions).

## Developer toolbox

- **UI**: `components/devtools/` (lazy window, mounted by `DevToolsHost` in `App.tsx`; button in
  the title bar, palette commands `devtools.*`). Every tool is pure logic in `lib/devtools/`
  (tested): `json.ts` (own parser: line and column of errors in every web view, numbers kept as
  written, JSONC, C# classes), `xml.ts` (own well-formedness check, formatting that keeps mixed
  content and `xml:space`, XPath through the web view), `hash.ts` (MD5 and CRC-32 here, SHA through
  WebCrypto, HMAC), `guid.ts` (v4, v7, .NET and Visual Studio formats), `color.ts` (CSS, XAML
  `#AARRGGBB`, `Color.FromArgb`, OKLCH, WCAG contrast), `encode.ts` (Base64, URL, HTML, string
  literals, JWT, timestamps with .NET ticks, case, number bases), `regex.ts` (matches, .NET
  differences, C# code) run in `regex.worker.ts`, stopped after 1.5 s (`regexClient.ts`).
  Inputs live in `store/devTools.ts` only (never written to disk: tokens, HMAC keys).
- **Compare**: Monaco's diff editor through the editor port (`createDiff`, editable both sides,
  `ignoreWhitespace`); the explorer's "Select for compare" / "Compare with…" and the editor's
  "Compare with clipboard" fill it.
- **Engine**: `baku_core::hashing` hashes a file by blocks with MD5, SHA-1, SHA-2 and CRC-32 in
  one reading (`md-5`, `sha1`, `sha2`, `crc32fast`); commands `tools_hash_file` and
  `tools_hash_cancel` (`src-tauri/src/devtools.rs`, a new request stops the running one).
- **Editor** (`editor/devTools.ts`): `guid` / `uuid` completion per language (always
  "incomplete" and with the servers' trigger characters, else Monaco never asks it again in a
  session), colour swatches and Monaco's picker (`features/colorPicker`, `findColors`), context
  menu "Insert new GUID", "Open selection in developer tools" (`lib/devtools/guess.ts`) and
  "Compare with clipboard".
- **Demo**: `hashFile` hashes the simulated files; the other tools need no engine.
- **Regular expressions in the code** (`lib/regex/`, `editor/regex.ts`): `locate.ts` finds the
  patterns (C# `new Regex`, `Regex.*` statics, `[GeneratedRegex]`, `[RegularExpression]`,
  `// lang=regex`; TS/JS `/…/` literals, `new RegExp`, `Validators.pattern`; HTML `pattern`,
  `ng-pattern`) and the replacement of `Regex.Replace` / `.replace`; `literal.ts` decodes each
  literal (C# regular, verbatim, raw; JS literal and strings; HTML attribute) with an offset map
  and encodes back; `parse.ts` parses both flavours (.NET numbering, faults with positions),
  `explain.ts` / `describe.ts` explain them, `complete.ts` / `library.ts` complete them. The
  editor shows the explanation on hover, underlines faults (owner `baku-regex`), completes inside
  the pattern (written with the literal's escaping), offers quick actions (test, verbatim, raw,
  lost JS backslashes) and opens the tester, which writes the pattern back (`applyEdits`,
  checked against the text it was opened from). For C#, the host's `regex/check`
  (`RegexCheck.cs`: `new Regex` and `RegexParseException`) is the reference when Baku's parser
  sees no fault.
- **Configuration keys** (`lib/config/keys.ts`, `editor/config.ts`): `findConfigUses` finds the
  keys C# reads (`configuration["A:B"]`, `GetValue<T>`, `GetSection` chains, `GetRequiredSection`,
  `GetConnectionString`) in the literals of `locate.ts`; `jsonKeys` reads every key of a JSONC
  file with its offset (tolerant of a file being typed), `indexConfig` merges the
  `appsettings*.json` files (case-insensitive keys, base file first), `maskValue` hides secrets.
  The files are those of the nearest folder above the document with an `appsettings.json`, else
  those of the sibling projects; listings and texts are kept until the file watcher reports a
  change of an appsettings or project file, and an open appsettings document is read from its
  model. Completion level by level, hover with each file's value, definition into the files,
  Info marker for a key no file has (owner `baku-config`).
- **Package versions** (`lib/packages/`, `editor/packages.ts`): `references.ts` finds the
  references with the offsets of their name and version (`PackageReference`, `PackageVersion`,
  `GlobalPackageReference`, `Version` / `VersionOverride` attribute or element; the dependency
  sections of a package.json, tolerant of an entry being typed); `advice.ts` turns the feeds'
  answers into the update to propose (npm keeps `^` / `~`, prereleases only for a range that
  names one, no step back from an unpublished version), vulnerabilities and deprecation. The
  editor asks NuGet through the workspace host (`nuget/metadata`, `nuget/search`) and npm
  through the engine (`npmMetadata`, `npmAdvisories`, `npmSearch`), batched and kept per tab for
  the session, 800 ms after the last edit; hints at the end of the line (`pkg-hint*` classes),
  markers (owner `baku-packages`), hover, quick fixes ("Update to…", every package of the file),
  completion of names and versions.
- **Typing aids** (`lib/assist/`, `editor/assistShared.ts` and one editor module each): pure
  logic tested apart, the editor modules only find the strings (`codeStrings`: C#, script and
  JSON literals decoded with their offset map, `plainString` for YAML values and attributes) and
  turn the answers into hovers, markers and completions.
  - `connection.ts` / `editor/connectionStrings.ts`: ADO.NET connection strings in C# literals,
    JSON values and web.config `connectionString`; the provider from the call (`UseNpgsql`,
    `new SqlConnection`), `providerName` or the keys; keys checked against each provider's list
    (owner `baku-connection-strings`, clear passwords reported).
  - `cron.ts` / `editor/cron.ts`: 5-field, 6-field (seconds first: NCRONTAB, Cronos) and Quartz
    expressions; described as data (`describeCron`) that the editor turns into phrases; next runs
    computed day by day over five years, in UTC for the schedulers that work in UTC.
  - `formats.ts` / `editor/formats.ts`: .NET date and numeric formats (standard and custom,
    sections, digit placement) and Angular pipes previewed in the UI's culture (names and
    separators from Intl, .NET's patterns for fr-FR, en-GB, en-US, sr-Latn-RS); the slips
    (`mm` for the month, `YYYY`, `hh` without AM/PM) as markers (owner `baku-formats`).
  - `translations.ts` / `editor/translations.ts`: ngx-translate, Transloco and angular-translate
    keys in templates and scripts, the `<lang>.json` files of the usual folders of the project
    (nearest package.json), cached until the file watcher reports a change.
  - `values.ts` / `editor/values.ts`: hover of timestamps, ticks, JWT, GUID, Base64 and `0x…`
    literals in any document, decoded with the toolbox (`lib/devtools`).
    Monaco hides completion items of kind `Text` (Baku sets `suggest.showWords: false`): the aids
    use other kinds.

## AI chat panel (issue #58)

Conventions, providers and what is sent: [AI.md](AI.md). The AI layer is the kit's
(`bestiaire-ai`, `@bestiaire/ai`): Baku keeps its prompts, its tools and its UI.

- **Engine** (`src-tauri/src/ai.rs`): `AiState` builds the kit's `Ai` on first use (client with
  Baku's identity, keychain service `Baku`, policy `BAKU_AI`). Commands `ai_policy`,
  `ai_key_status`, `ai_set_key`, `ai_check`, `ai_models`, `ai_stream` (a `Request` with messages
  and tools; `AiStreamChunk` events through a channel, the `Reply` as answer), `ai_cancel`,
  `copilot_status`, `copilot_login` (device code through a channel), `copilot_login_cancel`.
  Tested against the kit's mock server and recorded streams.
- **Contract**: `backend.ai` (`lib/ai/backend.ts`), `tauri.ts` and the simulated provider of the
  demo (`lib/backend/demoAi.ts`: a scripted reply with a tool call and a two-file edit).
- **Pure parts** (`lib/ai/`, tested): `chat.ts` (items shown, messages sent, history per
  workspace), `context.ts` (chips, context block within the budget, redacted), `tools.ts` (tool
  schemas and `runTool` over a `ToolEnv`), `edits.ts` (snippet edits, line hunks, LSP edits),
  `prompts.ts`, `markdown.ts` (answers drawn as React elements, never HTML).
- **Store** (`store/aiChat.ts`, loaded with the panel): the turns (stream, tools, confirmations,
  up to 12 rounds), the real `ToolEnv` (files, Find in files, `findFiles`, the language servers'
  `diagramPort`, Error List, build and tests stores), the proposals (applied with
  `applyFileEdits` of the rename, several files through its preview, undone), the history
  (`baku.ai.history`). Settings: `store/aiSettings.ts` (`baku.ai.settings`), status:
  `store/ai.ts`.
- **Editor** (`lib/ai/editorPort.ts`, `src/editor/ai.ts`): selection, open documents, Monaco
  markers, edits, the rename preview and Monaco's diff editor, loaded on first use only.
- **UI** (`components/ai/`): `AiPanel` (lazy dock panel `ai`, closed and off by default),
  `ChatView`, `Composer` (chips, `@` files), `AiDiffDialog` (diff and hunks), `AiSettings`
  (Settings › AI), `AiHost` (palette commands once AI is on).
- **Documents of the plugins and spec coverage review** (issue #64): the plugin API 1.2 adds
  `contributes.aiContext` (`search`, `fetch`, `comment`, routed by `plugins/aiContext.ts`, which
  checks the provider and the answers); the built-in Confluence and Jira plugins answer it
  through their services (`page_body`, `issue_detail`, the kit's Confluence `comment` added for
  this). A picked document is a `document` chip (`lib/ai/context.ts`, `ContextPicker`). The
  review: `lib/ai/specReview.ts` (pure: chunks, step schemas, validation and repair, diff,
  exports), `store/specReviewRun.ts` (the run on the kit's tool calling, budgets, cancellation),
  `aiChat.reviewSpec` (a `review` item of the conversation, `runGit`), `SpecReviewSetup`,
  `SpecReviewView`; demo `lib/backend/demoSpecReview.ts`.
- **Explain the Output** (`ai.output`, the Output toolbar's "Explain" button, the notification of
  a failed build without compiler error or of a failed restore): `lib/ai/outputDigest.ts` (pure,
  tested) turns a channel into a digest within the context budget (status and exit code, unique
  errors with their count, warnings grouped by code with their projects, failing tests with the
  lines that follow them, the output around the first error without a location, the last lines
  without the coded diagnostics already listed) and tells the kind of run (`build`, `restore`,
  `tests`, `npm`, `generic`); `prompts.ts` `outputPrompt` asks for the root cause and the fix
  (or, after a success, what is worth acting on) with hints per kind. No chip is sent: the
  model reads the files at the locations through its tools.

## .NET Aspire

- **Model** (`lib/aspire/appModel.ts`, pure, tested): an AppHost is a project whose file names
  `Aspire.AppHost.Sdk`, `IsAspireHost` or `Aspire.Hosting.AppHost`; its model is read from
  `AppHost.cs`, else `Program.cs` (the file that calls `DistributedApplication.CreateBuilder`):
  comments blanked, top-level statements, then each call chain (`var x = builder.AddY("n")
.WithZ(…)`): `Add*` with a name is a resource (kind from the method: projects, Node.js,
  Python, containers, executables, parameters, connection strings, databases, any other
  integration as a service named after its method), called on a resource it is its child;
  `WithReference`, `WaitFor*`, `WithParentRelationship`, `WithReplicas`, `WithLifetime`,
  `With*Endpoint(port:)`, `WithExternalHttpEndpoints` are read, other `With*` listed. Project
  resources are matched to the solution by the class Aspire generates (`Projects.A_B`) or their
  path. `startOrder` puts each resource after its parent, what it waits for and references.
  Not a compiler: resources added by helper methods or loops are not seen (said in the help).
- **Run time** (`lib/aspire/runtime.ts`, pure, tested): from the first 400 lines of the run's
  output, the version, the dashboard's login address (`Login to the dashboard at …`, token
  included), started, a missing container runtime; from `listProcesses`, the processes of a
  project resource (its assembly name as process name or as the first words of the command
  line, the user's own).
- **Store and UI**: `store/aspire.ts` (discovery, start as F5 / Ctrl+F5 after making the AppHost
  the startup project, process polling every 4 s while the application runs and the panel is
  shown, attach through `useDebug.attach`), `components/aspire/AspirePanel.tsx` (lazy dock panel
  `aspire`, hidden until "Aspire: show the panel"), `store/aspireWatch.ts` (started by `App`:
  the notification offering the dashboard once per run).
- **Not done**: the resource states of the dashboard's gRPC resource service, the IDE execution
  protocol (`DEBUG_SESSION_PORT`, where the IDE launches the project resources itself and debugs
  them all at once) and sending the resources' telemetry to Baku's receiver instead of the
  dashboard. Attaching needs the AppHost run without debugging (one session at a time).
- **Demo**: `lib/backend/demoAspireFiles.ts` (an AppHost in Contoso.Shop: Redis, SQL Server and
  its database, a parameter, a container, the API with two replicas, the Angular app),
  `demoAspire.ts` (its run's output); the API's process is among the demo processes.

## C# scratches and the SQL console

- **Host** (`dotnet/Baku.Scratch`, net8.0, roll-forward): run alone, or like the EF probe with an
  application's deps file and runtime configuration (`dotnet exec --depsfile … --runtimeconfig …
Baku.Scratch.dll --app <app>.dll --working-dir <project>`), so a scratch sees the
  application's assemblies (the trusted platform assemblies), its namespaces (imported), its
  DbContexts (found and created by the EF probe's `Contexts.cs`, linked) and its appsettings'
  connection strings. Protocol: JSON lines; `run` and `sql` one at a time, `complete`,
  `diagnose`, `hover` beside them; `dump` and `console` events during a run (the scratch's
  console is captured, stdout belongs to the protocol). A run is stopped by ending the process.
- **Compiler** (`dotnet/Baku.Scratch.Compiler`, Roslyn 5.0): loaded in its own assembly load
  context from the host's folder (an application's own Roslyn, EF Core Design's, stays in the
  default one), called by reflection with JSON strings. A scratch is a C# script compilation
  (top-level statements and await, the trailing expression as its value) with a `db` prologue
  (`#line 1` keeps the user's lines), emitted and run in a collectible load context
  (`Submission#0.<Factory>`). Completion through `SemanticModel.LookupSymbols` (members after a
  dot, extension methods included), quick info with the XML documentation next to each
  assembly. `.Dump()` (`Dumper`): grids of sequences of objects, tables of objects, nested
  values, an EF query's `ToQueryString`, bounded (1 000 rows, depth 6, 60 000 nodes).
- **SQL console** (`Sql.cs`): the DbContext's connection (`GetDbConnection`, EF6's
  `Database.Connection`), or a provider factory of the application (SqlClient, Npgsql, SQLite,
  MySQL) with a connection string of its appsettings; each result set a grid of 5 000 rows.
- **Engine** (`baku_core::scratch`, `src-tauri/src/scratch.rs`): one kernel per scratch
  document, `scratch_start` / `scratch_request` / `scratch_stop`, events `baku://scratch`.
- **UI**: `.csx` is the language `csharp-scratch` (C#'s grammar, no language server);
  `editor/scratch.ts` (completion, hover, live diagnostics, Ctrl+Enter), `store/scratch.ts`
  (choices per workspace, the project built when the kernel starts, a later build restarts it),
  `components/scratch/` (Scratch panel, `DumpView`). Tests: `dotnet/Baku.Scratch.Tests` (runs,
  compile errors, completion, an EF Core query with its SQL, the SQL console on SQLite).

## Stack trace analysis, prerequisites, npm packages

- **Stack traces** (`lib/stackTrace.ts`, `store/stackTrace.ts`, `StackTraceDialog`): the log
  viewer's frame parsing, frames of the user's code without location kept; build-machine paths
  matched to the workspace by their longest common end ("Go to file" index), frames without a
  file by `Type.cs` and the method's declaration; "Explain with AI" (`aiChat` action `stack`).
- **Prerequisites** (`baku_core::prerequisites`, `prerequisites_check`; `lib/prerequisites.ts`,
  Settings › Prerequisites): tools found on the PATH and their usual folders, `--version` with a
  timeout, in parallel; install commands per system run in the Output panel or copied when they
  need administrator rights; the tools the workspace needs first. Rust and C/C++ are listed
  apart (ADR 0021).
- **npm packages** in the window of the NuGet manager: `store/nuget.ts` is a factory
  (`createPackageStore(adapter)`); the window reads its store from a React context, so the same
  views, filter chips (updates by kind, vulnerabilities by severity, deprecations), Update all,
  Consolidate and Export serve both. The npm adapter (`store/npmPackages.ts`) answers the
  `nuget/*` methods from the workspace's `package.json` files (installed version read in
  node_modules, written range kept) and `baku_core::npm`: `.npmrc` registries, scoped registries
  and tokens; search; abbreviated metadata (versions and deprecation messages); the registry's
  bulk advisories (`-/npm/v1/security/advisories/bulk`, the source of `npm audit`) matched to the
  installed versions by `lib/npm/semver.ts`. Edits run the project's package manager (from
  `packageManager` or the lock file, `lib/npm/packages.ts`) in the Output panel.

## T4 text templates

- **Editor**: Baku's own grammar (`src/editor/grammars/t4.json`: directives, the three kinds of
  blocks with a one-line C# subset, since a C# block opened in one `<# … #>` may close in
  another); `lib/t4.ts` (pure, tested) reads blocks and directives, finds the problems and the
  context of the cursor; `editor/t4.ts` registers completion, hover and markers.
- **Generation**: `store/t4.ts` runs dotnet-t4 (the local tool of `.config/dotnet-tools.json`,
  else the global `t4`) on save (`saveDocument`), by command, and before a .NET build for the
  templates declared with `TextTemplatingFileGenerator` / `TextTemplatingFilePreprocessor`
  (`store/build.ts`: a failure stops the build, its errors in the Error List). dotnet-t4 reports
  errors on a temporary copy: only the file name is kept (`parseT4Error`).

### Visual Studio's T4 and stale templates

Before a build, only the declared templates newer than their generated file (`LastGenOutput`,
`files_modified`) are transformed, as Visual Studio transforms on save; a failure stops the build
only when the generated file is missing. On Windows, `msbuild::t4_tools` (vswhere) finds Visual
Studio's `TextTransform.exe` and the folders of its `.ttinclude` files (Entity Framework's
`EF.Utility.CS.ttinclude`): templates of legacy projects run with it (the .NET Framework that
Entity Framework 4 to 6 templates need), and both tools get the include folders (`-I`).

## Rust and C/C++ (ADR 0021)

- **Servers**: rust-analyzer (key `rust`) and clangd (key `cpp`, for C and C++; `.ino` stays
  with arduino-cli) are the machine's (`baku_core::native`: `rustup which rust-analyzer`,
  LLVM's and Visual Studio's folders, `xcrun`), configured in `lsp/native.rs`: deep Cargo
  workspaces as `linkedProjects`, clangd's `--compile-commands-dir` from the newest
  `compile_commands.json` of the usual build folders. Integration test:
  `crates/baku-core/tests/native_servers.rs` (ignored, needs the tools).
- **Projects**: `native_projects` reads the Cargo workspaces (`baku_core::cargo`:
  `cargo metadata --no-deps --offline`) and the CMake projects (`baku_core::cmake`: the
  top-level `CMakeLists.txt` with a `project()`, presets with their `include`s);
  `lib/nativeTasks.ts` turns them into tasks of the Tasks panel (`store/tasks.ts runNative`, a
  build whose diagnostics go to the Error List through `reportBuild`).
- **Output**: the `cargo` profile of `baku_core::process` decodes cargo's JSON messages
  (`--message-format=json-diagnostic-rendered-ansi`) into rustc's rendered lines, the first
  carrying the primary span; CMake builds use the kit's `gcc` profile (MSBuild's on Windows,
  which reads MSVC's messages).

## Profiler (ADR 0012)

- **Host**: `dotnet/Baku.DiagnosticsHost` (net8.0, `RollForward=LatestMajor`, the workspace
  host's JSON-RPC framing linked from `Baku.WorkspaceHost/Protocol`), one per Baku, started on
  the first profiler call and stopped with Baku. It wraps the kit's `Bestiaire.Diagnostics`:
  `processes/list`, `counters/start|read|stop` (the last 600 points per series),
  `cpu/start|status|stop` (2 s sampling windows aggregated into folded stacks, the heaviest
  returned at the end), `gcdump/collect` and `gcdump/read` (type statistics, 400 types at
  most). The kit's errors become `{ code: 'diagnostics-failed', subject: <kit code> }`
  (`processNotFound`, `attachFailed`, `unsupportedRuntime`…).
- **Rust**: `baku_core::diagnostics::DiagnosticsHost` (start, call with a timeout);
  `src-tauri/src/diagnostics.rs` holds the host and exposes `diagnostics_*` commands; snapshots
  go to the app cache (`snapshots/`). Published by `scripts/dotnet-build.mjs` into
  `resources/dotnet/diagnostics` (the script fails if TraceEvent's native DLLs reach it).
- **UI**: `store/profiler.ts` (process, counters polled every second, CPU recording, the last
  ten snapshots, the two chosen ones), `components/profiler/ProfilerPanel.tsx` (lazy bottom
  panel: counter cards with sparklines, the kit's `FlameGraph` / `CallTree` and a hot-spot
  table, snapshot types and comparison). `lib/profiler.ts` is pure and tested: formats, trend
  per minute, snapshot comparison and leak suspects (application types first), hot spots, and
  the summaries sent to the AI. Flame colours are the `--flame-*` variables of `themes.css`.
- **Unsupported processes**: `baku_core::profiler_processes::unsupported` (command
  `diagnostics_unsupported`, the host's pid left out) gives the .NET processes missing from
  the host's list with a reason (`netfx`, `other-user`, `diagnostics-disabled`, `container`,
  `other-tmpdir`, `unreachable`); `store/profiler.ts` reads them after the list, the picker
  greys them, `UnsupportedList` explains them.
- **Requests**: host `Requests.cs` (`RequestTracer`: EventPipe providers and the
  correlation of events to requests by EventSource activities; `RequestSessions`: the last
  1000 requests of a session, read by `seq`), commands `diagnostics_requests_*`,
  `store/profiler.ts` (session started when the view opens, polled every second, paused,
  cleared), `lib/requests.ts` (N+1, flags, timeline, filter, AI summary), `RequestsView.tsx`.
  Demo: `lib/backend/demoRequests.ts`.
- **Traced runs** (.NET Framework requests): `src-tauri/src/traced.rs` (`traced_env`: the
  OpenTelemetry instrumentation of `tools.json` installed, `Ingest::trace_port`,
  `otel_requests::instrumentation_env`; `traced_start` / `_read` / `_stop`: `Requests` over the
  stream `otel-<service>`), `store/run.ts` (`run(tabId, { traceEnv })`: the variables added to
  the startup project, IIS Express included), `store/profiler.ts` (`traceRun`, one poll for both
  sources).
- **AI**: "Analyse with AI" calls `explainProfile` (`store/aiChat.ts`, chat action `profile`):
  the summary (top lists only, redacted) is wrapped as data in `profilePrompt`, and the
  assistant searches the workspace and proposes the fix with `propose_edit`.
- **Demo**: `lib/backend/demoDiagnostics.ts` simulates two processes of Contoso.Shop, one of
  them leaking (`OrderSnapshot` kept by an event handler), with plausible CPU stacks.
- **Picker**: `describeProcess` (lib/profiler.ts) tells applications from tools by their
  command line (MSBuild nodes, compiler server, language servers, Baku's hosts, test hosts, the
  .NET CLI); tools are hidden unless asked (`showTools`, kept in `localStorage`). "Run and
  profile" and "Debug with the profiler" follow a program the tab already runs instead of
  starting it again. "Stop the process": a debugged program ends its session, another is
  stopped by `baku_core::process::kill_pid` (`process_kill`) after a confirmation.
  The memory and start time of each process come from the system
  (`baku_core::process_details`: `ps` on Linux and macOS, `GetProcessTimes` /
  `GetProcessMemoryInfo` on Windows), added by `diagnostics_processes` to the host's list.

## Assembly explorer (ADR 0015)

- **Host**: the diagnostics host (ADR 0012, one per Baku) references ICSharpCode.Decompiler;
  `Decompiler.cs` keeps one `CSharpDecompiler` per assembly file (the eight last used, dropped
  when the file changes) and answers `assembly/load` (types without the compiler's own),
  `assembly/members` (signatures by `CSharpAmbience`), `assembly/decompile` (C# by the
  decompiler, IL by `ReflectionDisassembler`), with Roslyn's `#region Assembly …` header,
  `assembly/search` (members by name, 200 at most) and `assembly/saveProject`
  (`WholeProjectDecompiler`; `FrameworkReferences` writes the framework's references as plain
  `<Reference>`). .NET Framework assemblies resolve against NuGet's reference assemblies.
  Errors are coded (`notAnAssembly`, `typeNotFound`, `memberNotFound`, `decompileFailed`) and
  arrive as `diagnostics-failed` with that subject.
- **Rust**: `src-tauri/src/decompiler.rs` (`decompiler_outputs`, `_load`, `_members`, `_open`);
  `_open` writes the text at `baku_core::lsp::decompiled::explorer_document` (`<app
cache>/decompiled/<assembly>-<hash>/<namespace>/<type>.cs|.il`), which `decompiled_read`
  accepts like Roslyn's folder and the SourceLink cache. `baku_core::assemblies` finds the
  newest build output of each project (`bin/<configuration>[/<framework>]/<project>.dll`).
- **UI**: `store/assemblies.ts` (the list, persisted; entries, members loaded on expansion,
  the C# / IL choice; the first decompilation asks for the notice of P2-M1),
  `lib/assemblies.ts` (pure, tested: the tree's rows, filter, member order),
  `components/assemblies/AssembliesPanel.tsx` (lazy side panel, virtualised tree, keyboard and
  context menus). The palette and the explorer's menu of a `.dll` hand paths over through
  `lib/assemblyQueue.ts`, so the store stays out of the start-up chunk.
- **Debugger frames without source**: `DebugSession::module_path` (netcoredbg's `module`
  events), `debug_module_path`, `decompiler_frame` (host `assembly/frame`: type and method from
  the frame's name, the method's line); `store/debug.ts` `reveal` decompiles a .NET frame
  without source when the user picks it (or at a stop once the notice is accepted, never a
  dialog at a pause), and the Call Stack marks such frames **decompiled**. The notice is shared
  (`lib/decompileNotice.ts`).
- **Breakpoints in decompiled code**: host `assembly/symbols` writes a portable PDB of the
  decompiled assembly (`PortablePdbWriter`, sources embedded) next to it, under the name of its
  CodeView entry (netcoredbg looks nowhere else), then extracts the sources into `<app
cache>/decompiled/symbols/<assembly>-<hash>/` with `symbols.json` (assembly, PDB size and
  time, top-level type → document). A PDB is Baku's only while the manifest matches it: one of
  the build is never overwritten (`symbolsExist`) nor removed. `baku_core::symbols` reads the
  manifests; `SymbolMap` (in `Runtime`, loaded by `debug.rs` for .NET sessions) sends a
  breakpoint of an extracted file under its document name (`Shop.Lib/Pricing.cs`) and turns the
  frames of `stackTrace` back into the extracted file, `source.origin = "decompiled"`, which
  `frameLocation` opens as a `decompiled:` document. `decompiler_load` reports the symbols,
  `decompiler_open` opens a type in its generated source (a member at its first sequence point,
  host `assembly/symbolLine`), and `read_in` marks those documents `debuggable` (the banner;
  `editor/debug.ts` refuses a breakpoint in any other decompiled document, with the hint).
- **Demo**: `lib/backend/demoAssemblies.ts`: Contoso.Shop's API and domain, their types and
  members, C# and IL documents registered with `demoDecompiled.ts`; framework frames of the
  demo debugger (`demoDebug.ts`) carry modules and decompile to plausible types; symbols are
  kept in memory.

## Classic ASP.NET, AngularJS and React

- **Sass and Less** (`lib/styles.ts`, pure and tested): `.sass` highlighted with tm-grammars'
  grammar (SCSS and Less also go to the CSS server). `editor/styles.ts` answers "Go to
  definition" on `@use` / `@forward` / `@import` (partials, `_index`, `~package` and bare
  packages of node_modules, angular.json's `stylePreprocessorOptions.includePaths`), the first
  candidate that reads. New Angular components take angular.json's component style
  (`schematics`, else `inlineStyleLanguage`). Sites without a CLI (AngularJS, ASP.NET MVC):
  `store/styleCompile.ts` reads Web Compiler's `compilerconfig.json` files and, after a save
  (`saveDocument`, loaded by `import()`), runs `npx sass` / `npx lessc` for the entry saved (or
  the entries of the same family for a partial) in the Output panel; commands compile them all
  and add a sheet. The AngularJS preview links the page's sheets, a source replaced by its
  compiled CSS; React and Angular previews import global Sass / Less sheets when `sass` / `less`
  is installed.

- **IIS Express** (audit B2): a legacy web project run with Ctrl+F5 is built, then served by
  `iisexpress.exe /path: /port:` at its `IISUrl` (`lib/debug/iisExpress.ts`, `store/run.ts`).
  A Visual Studio "Web Site" (startup kind `web-site`, its folder) is served the same way without
  a build, on the `VWDPort` of its `WebsiteProperties` in the solution (`webSiteUrlOf`).
- **Configuration transforms** (`lib/xdt.ts`: a small XML tree keeping the text, XDT
  transforms and Match / Condition locators; `TransformPreviewDialog`): `Web.Release.config`
  applied to `Web.config` in Monaco's diff editor.
- **AngularJS navigation** (`lib/angularjs.ts`, `editor/angularjs.ts`): registrations found by
  one search, cached 30 s; definitions from templates and scripts.
- **React**: file templates (component with CSS module and test, hook, context), snippets
  (`editor/reactSnippets.ts`), "New project" React + Vite (`lib/frontendTemplates.ts`: `npm
create vite`, `npm install`, an `.esproj` added to the solution).
- **Live component preview** (`lib/preview/harness.ts`, `store/preview.ts`,
  `components/preview/PreviewPanel.tsx`): a page written in the project
  (`node_modules/.baku-preview/react|angular`, `.baku/preview/angularjs` for AngularJS) and
  served by the project's own Vite (React: its config; Angular: Analog's plugin, the component
  created by `createComponent` and `setInput`; AngularJS: angular.js and the module's scripts
  with a `<base>` at the web project). Props as JSON sent by `postMessage` (no reload), `"action"`
  values reported, errors shown; Vite's hot reload applies the saved file. The CSP allows frames
  of `localhost`. Checked against a real Vite + React project during development.
- **Blazor** (`.razor`): `blazorHarness` writes a Blazor Web App in `.baku/preview/blazor`
  (`BakuPreview.csproj` referencing the nearest `.csproj`, the component found by its full name
  in that assembly, then by its simple name) run by `dotnet watch` (Development: the library's
  static web assets and scoped CSS; no browser refresh script). `PreviewHost` is the interactive
  server page: `DynamicComponent` with the props converted to the `[Parameter]` types
  (`EventCallback` → an action, `RenderFragment` → text) through JS interop. Shown in Baku's
  frame: antiforgery's `X-Frame-Options` suppressed, WebSocket compression off (no
  `frame-ancestors 'self'`). Checked against a real Blazor project and a Razor class library
  (rendering, actions, props without reload, hot reload).

## File nesting and .NET resource editors (issues #61, #62)

- **Nesting** (`src/lib/nesting/`): rules in Visual Studio's `.filenesting.json` format
  (schema `vs-nesting.json`: `extensionToExtension`, `fileSuffixToExtension`, `addedExtension`,
  `pathSegment`, `allExtensions`, `fileToFile`, each `child → potential parents`, applied in file
  order, the first existing parent wins). Levels merged as Visual Studio does: Baku's built-in
  rules (`BUILTIN_NESTING`, Visual Studio's and Rider's defaults), the root's `.filenesting.json`,
  then the project's; `root: true` stops the merge, `remove` takes rules out. MSBuild's
  `DependentUpon` wins over the rules: read without MSBuild by `baku_core::nesting` (with the rules
  files, `nesting_read`, once per workspace and again when a project or rules file changes), then
  from the evaluation (`dependentUpon` of an evaluated project, cache format 3). `store/nesting.ts`
  builds the nesting function of a tab (`nestFolder`), the same object while its sources do not
  change; it computes each listed folder once (WeakMap on the listing). `explorerTree.ts` puts the
  children after their parent (key `f:<parent>` to expand it), `fileActions.ts` offers to rename
  (children sharing the parent's stem), move or delete the nested files with their parent. Setting
  `fileNesting` (on), toolbar button.
- **Views** (`store/resourceView.ts`): `.resx` and `.settings` open in a table, `appsettings.json` in
  the text editor with **Configuration** on demand; the mode is remembered per file
  (`baku.resourceView`). Monaco does not load the file while its view is shown; switching modes
  with unsaved changes saves them first (one side edits a file at a time). `file.save` goes to the
  view's session.
- **`.resx`** (`src/lib/resx/`): `xml.ts` reads XML with the offsets of everything, `resx.ts` the
  resources (strings, linked files, base64 data, other types) and writes them back by splicing the
  text (header, schema, comments and unknown elements kept byte for byte), `grid.ts` the table of a
  neutral file and its cultures (pure operations, `writeTable`), `tsv.ts` Excel's TSV.
  `store/resx.ts` keeps one session per open document: files, table, undo / redo stacks, the tab's
  "modified" dot; a save writes the changed files, creates a new culture's file from the neutral
  header, then asks the workspace host for the `Designer.cs`. `components/resx/ResxEditor.tsx`:
  virtualised table, search, sort, "missing only", cell editor, previews (`ResourcePreview`, images
  read by `files_read_base64`), "Find usages" (the property of `Designer.cs`, then the language
  server's references: `reveal.references`).
- **`Designer.cs`** (`dotnet/Baku.WorkspaceHost/ResxGenerator.cs`, `resx/generate { path, root }`):
  the project is the nearest one up to the root; its evaluated `EmbeddedResource` item says whether
  and how to generate (`Generator` = `ResXFileCodeGenerator` / `PublicResXFileCodeGenerator`, or
  `StronglyTypedLanguage` with `PublicClass`; `CustomToolNamespace`, `StronglyTypedNamespace`,
  `StronglyTypedClassName`, `LastGenOutput`, `LogicalName`). The text is what
  `StronglyTypedResourceBuilder` writes through CodeDom: namespace `RootNamespace.Folder`, resource
  manager named after the manifest resource, properties sorted without case, names made valid,
  doc comments with the value (escaped, 512 characters, lone LF continued with `///`), CRLF, the
  existing file's tool version and runtime line kept. Compared with a Visual Studio output fixture
  and built in a temporary SDK project by the tests. The project file is never written.
- **`.settings`** (`lib/resx/settings.ts`, `store/settingsFile.ts`, `SettingsEditor.tsx`): name,
  type, scope and value, written in place (a connection string's `DesignTimeValue` follows).
  `settings/generate` (`SettingsGenerator.cs`) then keeps `App.config` / `Web.config` in sync
  (`configSections`, `userSettings` / `applicationSettings`, `connectionStrings` named
  `Namespace.Settings.Name`; `XmlDocument` with whitespace kept, new elements indented like their
  neighbours) and writes `Settings.Designer.cs` (`ApplicationSettingsBase`, CodeDom's quoting:
  strings split every 80 characters) when the item's generator is `SettingsSingleFileGenerator` or
  `PublicSettingsSingleFileGenerator`.
- **appsettings** (`lib/resx/appsettings.ts`, `AppSettingsView.tsx`): JSON with comments, keys
  flattened as Microsoft.Extensions.Configuration does (`:`, array indices, case ignored), the base
  file then `appsettings.<Environment>.json` (environments from the folder's files), each value
  with its source and the values it replaces. Read-only; unsaved text of an open file is used.
- **Demo** (`lib/backend/demoResources.ts`, `demoResourceEngine.ts`): `SharedResource.resx` of
  Contoso.Shop.Api with `fr` and `sr-Latn` (one missing translation), an image and a linked SVG;
  `appsettings.Production.json`; nested styles; the legacy WPF tool of Tailspin.Intranet with its
  `Settings.settings`, `App.config` and `DependentUpon`.

## Markdown editing, diagnostics and export (issue #74)

- **Editing** (`src/editor/markdown.ts`, installed by `createView`; pure logic in
  `src/markdown/editing.ts`, tested): Enter continues a list item or a quote (an editor command
  under `editorLangId == 'markdown'`, else Monaco's own Enter); _Format the table_ (an editor
  action and the palette command `markdown.formatTable`); an image pasted from the clipboard is
  written to `assets/<document>-<date>.<ext>` next to the document by `backend.createBase64`
  (`files_create_base64`, `baku_core::files::create_file_bytes`: never replaces a file, 8 MB)
  and linked; link completion after `](` (the engine's file index, `findFiles`, relative paths)
  and `#` (headings of the document, or of the Markdown file before the `#`).
- **Diagnostics** (owner `markdown`, debounced 600 ms per model): broken links (a listing per
  folder, the headings of linked Markdown files cached 10 s) and **markdownlint** 0.42 in a
  module worker (`src/markdown/lint.worker.ts`, `?worker`, `#node-imports` resolved to its
  browser build), configured by the workspace's `.markdownlint.json(c)`, else every rule but
  MD013.
- **Preview**: workspace images in base64 (`readBase64`, cached 30 s, `img` only); the matches
  of the plugins' link patterns linked in the text (`linkPluginMatches`, not in code or links).
- **Export to HTML** (`src/markdown/exportHtml.ts`, lazy): the preview's rendering and
  sanitising, images embedded as `data:` addresses, a stylesheet of system colours only
  (`color-scheme: light dark`), saved with `saveText`.
- **Plugin links outside the editor** (`src/plugins/textLinks.ts`): the `link` patterns of the
  enabled plugins applied to the Output (`<LogLines findLinks onLinkClick>` of the kit), the
  logs (`<SyntaxText links onLinkClick>`) and the preview, `verify` batched per pattern.

## Comparison tab

![A file compared with the clipboard, in a group beside the file](screenshots/compare-dark.png)

- **Documents** (`src/lib/compare/documents.ts`, tested): `compare:<left>|<right>`, each side
  URI-encoded, is a tab of the editor area like `wf3:` and `ef:` (the editor shows the comparison,
  never a text model of its own), so it goes into a group beside other files. A side is a
  location of the workspace, an absolute path outside it (read against its own folder:
  `outsideFile`), a note, a document of an assembly, or `clipboard:<id>` (a copied text kept in
  memory: such a comparison is not restored with the session, `restorableCompare`).
- **View** (`src/editor/compare.ts`, the facade's only diff editor of a tab): a side open in the
  tab is its live model (unsaved edits shown at once, editable there; the revert arrows copy a
  change to the right side, `file.save` saves the edited sides); a side not open is a read-only
  model read from the disk and read again on `onFilesChanged`. The facade (`index.ts`,
  `setCompareSource`) tells it when a document is opened (its live model replaces the copy) and
  just before one is closed (a copy of its text, then the disk's). `CompareDocument.tsx`: the bar
  (sides, their state, the count, next / previous, side by side or inline, whitespace, folded
  regions kept in `baku.compareView`, open both side by side). Diff colours: the palette's
  `--ok` / `--error` (`theme.ts`), for every diff editor.
- **Entry points** (`components/editor/compareActions.ts`): the tab menu's **Compare with**
  (other open documents, the one selected for compare, the clipboard, a file of the project chosen
  in search everywhere's pick mode `pickFile`, a file on the disk), the explorer's **Select for
  compare** / **Compare with** (`devToolsMenu.tsx`), the editor's **Compare with clipboard** (a
  selection stays in the toolbox's Compare tool), and the palette (`compare.*`: the two visible
  editors, next / previous difference on Alt+F5 / Shift+Alt+F5, swap).
- **Split button** at the end of each group's tab bar (editor groups, above).

## Notes and "Open in Baku"

- **Notes** (scratchpad, à la Notepad++): untitled texts kept by Baku, global (not per workspace),
  in `<app data>/notes/<id>.txt` (`baku_core::notes`: list with a one-line preview, atomic UTF-8
  writes, ids `[A-Za-z0-9_-]{1,64}`; commands `notes_*`; the demo engine keeps them in
  `localStorage`). In the editor a note is the virtual document `note:<id>`
  (`src/lib/notes/documents.ts`): never dirty, written 400 ms after the last change
  (`src/editor/notes.ts`, flushed on `pagehide` and when hidden), no `.editorconfig` and no
  language server. Its language is detected from the text (`src/lib/notes/detect.ts`: JSON, XML,
  HTML, YAML, SQL, Markdown, C#) until one is chosen (the language overrides, keyed by the note's
  path). Format and Minify for JSON and XML (`src/lib/notes/format.ts`, one undo step, the place
  of a syntax error selected). Titles "Note N" in `localStorage` (`baku.notes`, store
  `src/store/notes.ts`). A note closed empty is deleted; otherwise it stays in the Notes list (start
  page, workspace home, palette `Notes: open …`). Open notes are restored with the editor session,
  the start-page tab included (`START_PAGE_KEY` in `store/editorSession.ts`); pinning is the
  tab pin. "Save as" writes a file: inside the workspace it replaces the note. The notes'
  modules are a lazy chunk (`LAZY_VIEW_MODULES`): only `documents.ts` and the French texts are
  at start-up.
- **"Open in Baku"** in the file manager (`baku_core::shell_integration`, Settings › General):
  Windows, three verbs under `HKCU\Software\Classes` (`*`, `Directory`, `Directory\Background`;
  on Windows 11 under "Show more options"), removed by the NSIS uninstaller
  (`src-tauri/windows/hooks.nsh`, not on an update; the MSI leaves them); Linux, a Dolphin service
  menu, a Nautilus script and a Nemo action under `$XDG_DATA_HOME` (the AppImage's path when run
  from one); macOS, not offered. The launch goes through the existing paths
  (`store/launchPaths.ts`, single instance).

## Seasons and holidays

![The "Seasons" light theme in spring: petals over the editor, a flower crown on the logo](screenshots/seasons-spring-light.png)

The "Seasons" themes (`seasonal-dark`, `seasonal-light`) follow the calendar, as Google's doodles:
Christmas, New Year, Easter, otherwise the astronomical season. The logic and the drawings are the
kit's `@bestiaire/seasons` (taken from Datanuki's festive theme and made dynamic); Baku keeps its
settings, texts and colours.

- **Occasion**: `occasionFor(shown, date, { hemisphere, calendar })` (`lib/seasons.ts`) on the
  date of `useToday()` (`hooks/useSeason.ts`: one module clock for every component, through
  `useSyncExternalStore`, which moves at midnight and when the window shows again). Settings:
  `seasonShown` (`auto` or an occasion), `seasonHemisphere` (south: seasons inverted, holidays
  unchanged), `seasonCalendar` (orthodox: Julian Easter, Christmas on 7 January).
- **Palettes**: `seasonalPalette(theme, occasion)` turns `seasonal-dark` into
  `seasonal-dark-christmas`, …: one `[data-palette]` block per kind and occasion in
  `themes.css`, over a base block for `seasonal-dark-*` / `seasonal-light-*`; every variant is in
  the theme tests (variables, AA contrasts). The palette id changes with the occasion, so Monaco
  and the terminals, which follow the palette id, take the new colours. High contrast wins.
- **Sky** (`components/seasons/SeasonalLayer.tsx`): `<SeasonalSky>` (canvas at 30 fps, paused when
  the window is hidden, `pointer-events: none`) only with a "Seasons" theme, the `seasonalSky`
  setting and animations on (`skyState`, shown in the settings when the sky stays still). The
  Konami code makes it burst (toast); with the automatic occasion, a greeting toast once a day on
  the holidays and the first day of each season (`baku.seasons.greeted`).
- **Logo** (`SeasonalLogo`, title bar and start page): the occasion's accessory over the logo,
  whatever the theme (`seasonalLogo`); five clicks take it off or put it back for the session
  (`store/seasons.ts`).
- **Colours**: `--season-*` in `themes.css` (accessory tones in `:root`, particles, ridge, passers
  and glow per palette), never in the components.

## Provenance

Code taken from other apps of the suite (copied with a provenance header until it moves to the
shared packages).

| Module                                                                                                                                           | From                                                                                                                          | Differences                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts/check-bundle.mjs`, `vite.config.ts` chunking, ESLint and Prettier configuration                                                         | Gitsune `ae9906a`                                                                                                             | English messages, Tauri import restricted to `backend/tauri.ts`                                                                                                                                                                                        |
| Backend contract pattern (`src/lib/backend/`)                                                                                                    | Gitsune `ae9906a`                                                                                                             | —                                                                                                                                                                                                                                                      |
| i18n engine `src/i18n/engine.ts` (`createI18n`, typed keys, plurals)                                                                             | Inkoi `d5ddf2a` (`src/bestiaire/i18n/`)                                                                                       | English comments; in `src/i18n/` until the shared packages exist                                                                                                                                                                                       |
| `src/i18n/{index,languages,errors}.ts`, `i18n.test.ts`                                                                                           | Gitsune `ae9906a`, Inkoi `d5ddf2a`                                                                                            | Built on `createI18n`; language in the settings store; `describeError(error, t)` with a short variant without subject (`errors.bare`)                                                                                                                  |
| `src/store/settings.ts`                                                                                                                          | Gitsune `ae9906a`, Makeneko `08ae795`                                                                                         | Appearance, general and editor fields only (hidden symbols and indentation, #63); `textScale`, `strongFocus` from Makeneko; IDE row heights; key `baku.settings`                                                                                       |
| `src/styles/themes.css`, `src/lib/themes.ts`, `themeName.ts`, `themes.test.ts`                                                                   | Gitsune `ae9906a`, Makeneko `08ae795` (Visual Studio palettes)                                                                | Baku lavender palettes; `--syn-*` extended to TextMate scopes and `--editor-*` chrome in every palette; no `--source-*`; tests of every variable and of the editor contrasts                                                                           |
| `src/hooks/useTheme.ts`                                                                                                                          | Gitsune `ae9906a`, Makeneko `08ae795`                                                                                         | `data-focus`, `data-density`, text size through `backend.setZoom`                                                                                                                                                                                      |
| `src/styles/app.css` (base rules)                                                                                                                | Gitsune `ae9906a`, Makeneko `08ae795`                                                                                         | Generic rules only; stronger focus and forced colours from Makeneko                                                                                                                                                                                    |
| `src/lib/docking.ts`, `docking.test.ts`                                                                                                          | Makeneko `08ae795`, Loginu `d1cbe0a`                                                                                          | Generic over the panel ids (`Docking<P>`, app ids in `lib/panels.ts`); `balanced` / `groupShare` from Makeneko; `closeGroup`, `togglePanel`, `panelShown` and `hidden` fixes from Loginu; no legacy formats; auto-hide (#68): Baku’s own               |
| `src/store/layout.ts`, `layout.test.ts`                                                                                                          | Makeneko `08ae795`, Loginu `d1cbe0a`                                                                                          | `createLayoutStore` factory; docking and zone sizes only (Loginu's minimums, no fixed maximum); key `baku.layout` v2 (auto-hide, #68); `mergeLayout` instead of the legacy migrations                                                                  |
| `src/store/drag.ts`, `src/components/DragGhost.tsx`                                                                                              | Makeneko `08ae795`, Loginu `d1cbe0a`                                                                                          | Makeneko's version (accepts, preview, auto-scroll, hold) with the `panel` and explorer `files` kinds; surfaces without `accepts` take everything; `pointercancel`; CSS fade instead of `motion`                                                        |
| `src/components/dock/` (`Dock`, `PanelsMenu`, `panels`), `src/styles/dock.css`                                                                   | Loginu `d1cbe0a`, Makeneko `08ae795`                                                                                          | Centre slot; mounted panes (Makeneko); keyboard tabs, tab menu (Shift+F10) and handles; local `DockMenu` until the UI kit's menu; forced colours; `AutoHide`, `DockParts` (#68)                                                                        |
| `src/components/Select.tsx`, `src/lib/listbox.ts` (+ test)                                                                                       | Gitsune `ae9906a` (identical in Makeneko `08ae795`, Loginu `d1cbe0a`, Inkoi `d5ddf2a`)                                        | English comments                                                                                                                                                                                                                                       |
| `src/components/Menu.tsx`, `src/lib/contextMenu.ts`                                                                                              | Inkoi `d5ddf2a` (`src/bestiaire/`), Gitsune `ae9906a`                                                                         | Keyboard opening and focus return from Inkoi; Gitsune class names; named shortcuts shown for the system; `tip` of an entry (focusable when disabled); `openMenuFrom` can give the focus back elsewhere; `openMenuAbove` (status bar items, #63)        |
| `src/lib/tabGroups.ts` (colours), `src/components/editor/TabGroups.tsx` (group bubble), tab group styles of `src/styles/editor.css`              | Gitsune `261099d` (`src/store/tabGroups.ts`, `TabStrip.tsx`, `app.css`)                                                       | Groups by document path, shown clustered over the store's order; automatic groups (project, extension, folder) with a colour by key; colours as a radio group navigated with the arrows; focus given back to the tab                                   |
| `src/components/Modal.tsx`, `src/hooks/useModalSize.ts` (+ test)                                                                                 | Inkoi `d5ddf2a`, Loginu `d1cbe0a`, Gitsune `ae9906a`                                                                          | Focus trap from Inkoi; icon, `modal-body`, maximise and remembered size (`baku.modal.<key>`); translated labels; `aria-labelledby`                                                                                                                     |
| `src/lib/confirm.ts` (+ test), `src/components/ConfirmHost.tsx`                                                                                  | Inkoi `d5ddf2a`                                                                                                               | Default cancel label translated                                                                                                                                                                                                                        |
| `src/components/TooltipLayer.tsx`                                                                                                                | Loginu `d1cbe0a`                                                                                                              | Escape hides the tooltip; kept in the window horizontally                                                                                                                                                                                              |
| `src/components/logs/useLogRows.ts`                                                                                                              | Loginu `6e6cf01` (`src/hooks/useRows.ts`)                                                                                     | English comments; documents of `baku_core::logs` (string id, `logRows`); an imperative `invalidate(from)` instead of `dataVersion` / `invalidFrom`; cache cleared for another document                                                                 |
| `crates/baku-core/src/logs_view.rs` (views of several sources)                                                                                   | Loginu `6e6cf01` (`crates/loginu-core/src/view.rs`: sources, offsets, trace)                                                  | One `LogDocument` per source and an incremental merge by key instead of one view over all; Baku's rows, filters and facets; trace spans and logs as in `View::trace`                                                                                   |
| `crates/baku-core/src/logs_dotnet.rs`                                                                                                            | Loginu `6e6cf01` (`src-tauri/src/profiler.rs`)                                                                                | English, Baku's errors, the companion also found in an installed Loginu, process trees of `process::lifetime`, no one-shot commands (`env`, `ef6`, `sql`)                                                                                              |
| `src/lib/logs/trace.ts`, `trace.test.ts`, `src/components/logs/LogTrace.tsx`                                                                     | Loginu `6e6cf01` (`src/lib/trace.ts`, `src/components/panels/TracePanel.tsx`)                                                 | English; a pane of the log view; Baku's types and engine calls; `--ft-*` operation colours; keyboard focus shows the details card; close button                                                                                                        |
| `src/components/logs/LogSourcesPane.tsx`                                                                                                         | Loginu `6e6cf01` (`src/components/panels/SourcesPanel.tsx`, `StreamList.tsx`)                                                 | One pane of the view; offsets in minutes only; no colour per source; Baku's engine calls                                                                                                                                                               |
| `src/components/settings/LogSettings.tsx`                                                                                                        | Loginu `6e6cf01` (`src/components/settings/NetworkTab.tsx`)                                                                   | English; Baku's settings rows; failures coded by the engine; no server mode; the companion's path                                                                                                                                                      |
| `src/components/logs/CompanionDialog.tsx`                                                                                                        | Loginu `6e6cf01` (`src/components/dotnet/DotnetDialog.tsx`, `panels/ProfilerMenu.tsx`)                                        | One dialog for the profiler and the SQL capture; Baku's engine; no one-shot commands                                                                                                                                                                   |
| `src/store/toasts.ts`, `src/store/notifications.ts`, `src/lib/notifications.ts` (+ tests), `src/components/Toasts.tsx`, `NotificationCenter.tsx` | Gitsune `ae9906a`                                                                                                             | Generic (`source` instead of a repository, no Git progress events, no logs folder); relative times with `Intl`; no OS notifications; #68: `notify.event`, actions, level filters, read marks                                                           |
| `src/components/Splitter.tsx`                                                                                                                    | Gitsune `ae9906a`, Makeneko `08ae795`                                                                                         | Size and bounds passed as props (no layout store)                                                                                                                                                                                                      |
| `src/components/ColumnResizer.tsx`                                                                                                               | Makeneko `08ae795`, Loginu `d1cbe0a` (fit to content)                                                                         | Width and saving passed as props; handle on the left or right edge; double click fits the content; keyboard ← → and Enter; `pointercancel`                                                                                                             |
| `src/components/ui.tsx` (`Switch`, `Segmented`, `Setting`, `Field`, `Spinner`, `Empty`, `Kbd`, `Keys`)                                           | Gitsune `ae9906a`, Makeneko `08ae795` (`Keys`)                                                                                | Generic controls only; `Segmented` as a radio group                                                                                                                                                                                                    |
| `src/lib/shortcuts.ts` (+ test)                                                                                                                  | Makeneko `08ae795`                                                                                                            | Baku shortcuts; overrides for presets (#28); physical key `code`; chords                                                                                                                                                                               |
| `src/components/CommandPalette.tsx`, `src/lib/commands.ts` (`fuzzyScore`, + test)                                                                | Gitsune `ae9906a`                                                                                                             | Generic command registry instead of built-in Git actions; accents and camelCase humps in the scoring                                                                                                                                                   |
| `src/styles/kit.css`                                                                                                                             | Gitsune `ae9906a`, Loginu `d1cbe0a`, Inkoi `d5ddf2a`                                                                          | Theme variables only (`--scrim` added to the families for backdrops)                                                                                                                                                                                   |
| `src/help/{types,index}.ts`, `help.test.ts`, `src/components/help/{HelpDialog,Inline,ReleaseNotes}.tsx`, `helpText.ts`, `src/styles/help.css`    | Gitsune `ae9906a`                                                                                                             | Baku topics (content in `src/help/{fr,en,sr}.ts`); texts of the dialog in the `help` locale zone; shortcut table with `<Keys>`; dialog and texts loaded with `React.lazy`; forced colours                                                              |
| `src/lib/releaseNotes.ts` (+ test), `src/store/onboarding.ts`, `src/store/help.ts`                                                               | Gitsune `ae9906a`                                                                                                             | English `CHANGELOG.md` is the original, translations in `src/help/changelog/{fr,sr}.md`; sections mapped by emoji to translated headings; key `baku.onboarding`; `loaded` flag for the lazy dialog                                                     |
| `src-tauri/src/updater.rs` (+ tests), `update_*` commands                                                                                        | Gitsune `ae9906a`                                                                                                             | App id `baku`, `BAKU_UPDATE_PUBKEY`; HTTP client without total timeout; progress through a Tauri channel; codes `network`, `timeout`, `update-*`                                                                                                       |
| `src/store/updates.ts`, `src/components/updates/` (`UpdateBadge`, `UpdateDialog`, `UpdateSettings`), `src/styles/updates.css`                    | Gitsune `ae9906a`                                                                                                             | Badge in the title bar (starts the checks, hosts the lazy window); window state in the store; plain-text notes; key `baku.updates`                                                                                                                     |
| `scripts/publication.mjs`, `scripts/lib/publication.mjs` (+ test)                                                                                | Gitsune `ae9906a` (shared by the six apps of the suite)                                                                       | **Unchanged**, French comments included: the one exception to the English rule (identical in all apps); settings in package.json                                                                                                                       |
| `docs/SIGNATURE.md`                                                                                                                              | Gitsune `ae9906a`                                                                                                             | English; local publication instead of the release workflow; `.sig` not listed by the website yet                                                                                                                                                       |
| `scripts/dotnet-build.mjs`, resources entry `resources/dotnet/` of `tauri.conf.json`                                                             | Loginu `d1cbe0a` (`scripts/dotnet-bundle.mjs`)                                                                                | English; publishes the workspace host (`--no-self-contained`, no PDB); `npm run dotnet:build`                                                                                                                                                          |
| `crates/baku-core/src/watch.rs` (+ tests), `src-tauri/src/watch.rs`                                                                              | Gitsune `ae9906a` (`src-tauri/src/watch.rs`)                                                                                  | No Git state, `.git` never watched; `.gitignore` through the `ignore` crate instead of libgit2; Baku exclusions (`node_modules`, `bin`, `obj`, `.vs`); changed directories reported; rescan = everything; keyed by main tab; generic core + Tauri glue |
| `crates/baku-core/src/git/mod.rs` (`open`, `info`), `status.rs`                                                                                  | Gitsune `38b947e` (`gitsune-core`: `repo.rs` `open` / `workdir`, `diff.rs` `status_options` / `collect_entries`)              | English; Baku's errors; paths relative to the workspace root (`prefix` pathspec); one state per path; untracked folders never expanded; literal pathspecs for a batch; 50 000 entries at most; no ownership repair, no gap cache                       |
| `crates/baku-core/src/git/blame.rs`                                                                                                              | Gitsune `38b947e` (`gitsune-core/src/blame.rs`: `blame`)                                                                      | The editor's text instead of the working tree file, HEAD only, no line text returned, commits summarised for the annotation                                                                                                                            |
| `crates/baku-core/src/git/history.rs`                                                                                                            | Gitsune `261099d` (`gitsune-core/src/blame.rs`: `file_history`, `renamed_from`; `explorer.rs`: `file_at`)                     | A plain walk of HEAD by date (no ordered cache), one page with a limit, paths relative to the workspace root                                                                                                                                           |
| `crates/baku-core/src/git/branches.rs`                                                                                                           | Gitsune `261099d` (`gitsune-core/src/ops.rs`: `checkout_ref`, `checkout_branch`, `checkout_strict`, `local_changes`)          | No hooks, no wait for `index.lock`, no tag or detached commit, branches listed by last commit                                                                                                                                                          |
| `src/components/diagrams/DiagramView.tsx` (pan, wheel, zoom, fit)                                                                                | Makeneko `08ae795` (`src/components/diagram/DiagramView.tsx`)                                                                 | A laid-out graph instead of a project's steps; only what is in view drawn; minimap; keyboard between the nodes; clickable edges; highlight. The layout (`lib/diagram/layout.ts`) is not taken: a flowchart by blocks, dagre instead                    |
| `src/components/ai/AiSettings.tsx`, `AiProviderMark.tsx`, `aiLogos.ts`, `src/assets/ai/`                                                         | Gitsune `d1e8270` (`components/dialogs/AiSettings.tsx`, `AiProviderMark.tsx`, `aiLogos.ts`)                                   | English; the kit's catalogue and contract (`@bestiaire/ai`, `backend.ai`); prices by `formatPrice`; workstation policy shown; redaction and context switches; no MCP servers                                                                           |
| `src/store/ai.ts`                                                                                                                                | Gitsune `d1e8270` (`store/assist.ts`, its status part)                                                                        | English; policy read from the engine; settings in `store/aiSettings.ts`; `missingFor` instead of `ready`                                                                                                                                               |
| `src/i18n/locales/*/aiErrors.ts`                                                                                                                 | Gitsune `d1e8270` (`errors.ts`, AI codes)                                                                                     | English and Serbian adapted to Baku; the kit's codes (`AI_ERROR_CODES`)                                                                                                                                                                                |
| `src/components/seasons/SeasonalLayer.tsx`, `SeasonalLogo.tsx`                                                                                   | Datanuki `6a39788` (`components/Snowfall.tsx`, `FestiveLogo.tsx`; logic and drawings moved to the kit's `@bestiaire/seasons`) | English; the occasion of the day instead of the holiday palettes; one accessory per occasion; greeting once a day; no window icon                                                                                                                      |
