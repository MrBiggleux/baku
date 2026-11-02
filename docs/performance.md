# Performance

Targets: [specification §11](specification.md#11-non-functional-requirements); measurement
method: [ADR 0008](adr/0008-performance-in-ci.md).

## Benchmarks of §11 (issue #29)

One command per side, the same ones locally and in CI (ADR 0008):

```bash
cargo run --release -p baku-core --example bench            # engine, table
cargo run --release -p baku-core --example bench -- --json  # engine, JSON
npm run build && node scripts/bench.mjs                     # UI → bench-results.json
npm run build && node scripts/bench.mjs --engine            # UI + engine → bench-results.json
node scripts/bench-compare.mjs                              # against docs/bench-baseline.json
node scripts/bench-compare.mjs --update                     # results become the baseline
```

**Engine** (`examples/bench.rs`): generated in a temporary folder, each case run several times
on warm file caches, median kept. The fast stage of the explorer (open the `.sln`, read and
parse every project) for 100 and 1 000 SDK-style projects; listing the 100 project folders of
that solution and a flat folder of 5 000 files; find in files on a tree of 20 000 C#-like files
(common literal, rare literal, regex, no match with ignored files included). The `perf` and
`search` examples below stay for one-off runs on a real solution or repository.

**UI** (`scripts/bench.mjs`, Playwright, headless Chromium): the production build served by
`vite preview`, demo mode, 1440 × 900, a fresh browser profile for each start-up measure (5
runs, median). An end time is the frame produced after the element appears (animation frame,
then a message), measured in the page from the event's timestamp.

| Metric                            | What is measured                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `startup_first_paint_ms`          | navigation start → first contentful paint                                                                |
| `startup_start_page_ms`           | navigation start → start page painted (the interactive shell: Monaco is never on this path)              |
| `editor_first_open_ms`            | double click on the first C# file → highlighted viewport (Monaco, the grammar and Oniguruma loaded then) |
| `editor_huge_open_ms`             | the same for the 50 000-line file (Monaco already loaded)                                                |
| `keystroke_*`, `typing_*`         | 200 keys typed at line 25 000 of the 50 000-line file (the measure of `bench-editor.mjs`, below)         |
| `explorer_100_projects_ms`        | click on the recent entry of a generated 100-project solution → its project rows painted                 |
| `scroll_frame_*`, `scroll_slow_*` | 80 mouse wheel moves of 240 px in the 50 000-line file: animation frame intervals, share above 25 ms     |

The generated solution is a path of the demo engine, `/demo/generated/Generated100.sln`
(`src/lib/backend/demoGenerated.ts`, any count up to 5 000), put in the recents of the fresh
profile by the script. The simulated language servers of the demo run on the page's thread, so
they leave files above 1 MB alone (`demoLsp.ts`): a real server works in its own process.

**Comparison** (`scripts/bench-compare.mjs`, logic tested in `scripts/lib/benchCompare.mjs`):
every metric is "lower is better"; one more than 20 % above the baseline fails, unless the
difference stays within its noise: by default 1 ms for the engine, 5 ms for the UI, 5 points for a
percentage, 2 for a count, or the `noise` of the baseline for the jittery ones (keystroke p95,
long tasks, opening times, the searches that read every file). The targets of §11 are printed,
never failing: the CI runs headless Chromium on Linux, the targets are checked by hand on
Windows (WebView2) before each release.

**CI** (`.github/workflows/perf.yml`, Linux only): on `main` after a merge touching the UI or the
core, on a PR labelled `ci:perf` (drafts ignored) and on demand. The results are uploaded as an
artifact (`bench-results-<sha>`, 90 days: the trend) and the comparison goes to the job summary.
The baseline was taken on the development VM: a GitHub runner is another machine, so after the
first runs on `main` replace it with a runner's artifact (`node scripts/bench-compare.mjs
bench-results.json --update`, then commit `docs/bench-baseline.json`).

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz, shared), headless Chromium 153, production
build (`docs/bench-baseline.json`):

| Metric                                          | Value           | Target (§11)                    |
| ----------------------------------------------- | --------------- | ------------------------------- |
| First contentful paint                          | 72 ms           |                                 |
| Cold start → start page painted                 | 236 ms          | < 1 s                           |
| First file opened → highlighted (Monaco loaded) | 585 ms          | (start-up + this: 0.82 s < 1 s) |
| 50 000-line file opened                         | 1.28 s          |                                 |
| Keystroke-to-paint p50 / p95                    | 20 / 104 ms     | < 16 ms                         |
| Frame work per key p95                          | 19 ms           | < 16 ms                         |
| Long tasks while typing 200 keys                | 22 (≈ 100 ms)   |                                 |
| Explorer of a 100-project solution              | 84 ms (42 rows) | < 2 s                           |
| Scrolling the 50 000-line file: frame p50 / p95 | 16.7 / 16.8 ms  | 60 fps                          |
| Engine: 100 / 1 000 projects (fast stage)       | 0.5 / 5.8 ms    | < 2 s (with the UI)             |
| Engine: list 100 project folders / 5 000 files  | 3.7 / 8.7 ms    |                                 |
| Engine: search 20 000 files (common / rare)     | 17 / 56 ms      |                                 |
| Engine: regex / no match, ignored included      | 33 / 53 ms      |                                 |

Findings:

- Start-up, the explorer and scrolling are far within their budgets; the first file costs
  0.6 s because Monaco (3.6 MB), the grammar and Oniguruma load then, on purpose.
- Typing in the 50 000-line file is the one target missed here: p50 is one display refresh,
  but the TextMate background tokenisation after each edit (Oniguruma in WebAssembly, on the
  main thread) makes long tasks of about 100 ms, so p95 is 104 ms. The morning measure of the
  editor spike (below) had none; the profile now shows the tokeniser alone. To look at:
  tokenising in a worker, or a time budget per idle slice (issue #13 notes).
- Measuring this found two stalls of the demo's simulated C# server on the 50 000-line file
  (a position search from the start of the text for each symbol: 20 s per change; completion
  scanning the whole text before the cursor: 100 ms per key). Both are fixed; they were demo
  code only.

## Engine benchmarks

```bash
cargo run --release -p baku-core --example perf            # generated solution, 100 projects
cargo run --release -p baku-core --example perf -- 1000    # 1 000 projects
cargo run --release -p baku-core --example perf -- path/to/App.sln
```

| Date       | Machine        | Case                          | Open solution | Read projects | Total   |
| ---------- | -------------- | ----------------------------- | ------------- | ------------- | ------- |
| 2026-11-02 | Linux cloud VM | generated, 100 SDK projects   | 0.08 ms       | 0.6 ms        | 0.7 ms  |
| 2026-11-02 | Linux cloud VM | generated, 1 000 SDK projects | 1.3 ms        | 9.9 ms        | 11.2 ms |

The fast stage of the explorer is far below the 2 s budget for a 100-project solution; the
budget is left to the UI (tree rendering) and to the cold start of the window.

## Find in files

```bash
cargo run --release -p baku-core --example search               # generated, 20 000 files
cargo run --release -p baku-core --example search -- 50000      # generated, 50 000 files
cargo run --release -p baku-core --example search -- path/to/repo
```

Generated tree: 20 000 C#-like files of ~60 lines (~1.2 M lines) and 2 000 `.gitignore`d files
in `bin/`. Limit of 20 000 matches (`DEFAULT_MAX_RESULTS`), batches every 50 ms; the first
file is sent at once. Second run of each search (file cache warm), 4 vCPU Linux cloud VM,
2026-11-02:

| Search                              | Files searched | Matches        | Total | First batch |
| ----------------------------------- | -------------- | -------------- | ----- | ----------- |
| literal, common (`Order`)           | 2 003          | 20 000 (limit) | 21 ms | 2 ms        |
| literal, rare (`Service1234`)       | 20 001         | 11             | 85 ms | 51 ms       |
| whole word, case sensitive (`Task`) | 4 002          | 20 000 (limit) | 36 ms | 8 ms        |
| regex (`Get\w+Async`)               | 4 002          | 20 000 (limit) | 36 ms | 9 ms        |
| no match, ignored files included    | 22 001         | 0              | 81 ms | –           |

A full pass over the 20 000 files takes under 100 ms; a common term stops at the limit in a
few tens of milliseconds. The UI debounces typing (300 ms) and cancels the previous search
on each change, so a search never waits for the one before it.

## Editor (spike #13, ADR 0001)

Keystroke-to-paint in Monaco with TextMate highlighting, on a generated 50 000-line C# file
(`src/Generated/Huge.cs` of the demo engine, about 2 MB, under the 5 MB large-file threshold
so that it is highlighted). The script opens the file, goes to line 25 000 and types 200
characters, 40 ms apart.

```bash
npm run build && node scripts/bench-editor.mjs --preview   # production build
node scripts/bench-editor.mjs                              # Vite dev server
# Also part of scripts/bench.mjs (shared measure: scripts/lib/bench.mjs).
BENCH_CPU=4 node scripts/bench-editor.mjs --preview        # CPU slowed down 4×
```

- **Keystroke-to-paint**: from the `keydown` timestamp to the frame produced (animation frame,
  then a message). It includes the wait for the next display refresh (0–16.7 ms at 60 Hz), so
  a perfectly idle editor measures about 8–17 ms.
- **Frame work**: the part spent producing that frame (Monaco's rendering, style, layout,
  paint): the budget that must stay well under 16 ms.

| Date       | Machine                             | Browser                                    | Build       | CPU | Open file | Keystroke-to-paint p50 / p95 / max | Frame work p50 / p95 | Long tasks |
| ---------- | ----------------------------------- | ------------------------------------------ | ----------- | --- | --------- | ---------------------------------- | -------------------- | ---------- |
| 2026-11-02 | Linux cloud VM, 4 vCPU Xeon 2.1 GHz | Headless Chromium 153 (Playwright), no GPU | production  | ×1  | 1.06 s    | 18.0 / 25.9 / 48 ms                | 4.7 / 7.1 ms         | 0          |
| 2026-11-02 | same (second and third runs)        | same                                       | production  | ×1  | 1.09 s    | 18.7–19.0 / 26.3–27.8 / 65 ms      | 5.0 / 6.6–6.9 ms     | 0          |
| 2026-11-02 | same                                | same                                       | development | ×1  | 1.4–2.3 s | 20.4 / 29.9 / 87 ms                | 5.6 / 11.9 ms        | 0–1        |
| 2026-11-02 | same, CPU slowed down 4× (DevTools) | same                                       | production  | ×4  | 3.1 s     | 46.8 / 204 / 477 ms                | 16.8 / 153 ms        | 13         |

Findings:

- On this machine the frame work stays far below a frame (p95 7 ms): Monaco with a TextMate
  tokens provider keeps up with typing in a 50 000-line file. The end-to-end p50 of 18 ms is
  essentially one refresh interval of headless Chromium.
- With the CPU slowed down 4× (a low-end laptop), typing queues up behind long tasks: the
  background tokenisation of the rest of the file after an edit and Monaco's rendering share
  the main thread. To look at before M1 ends: tokenising in a worker (vscode-textmate runs in
  workers) or a time budget per idle slice, and a lighter minimap.
- **Not yet measured where it matters**: these numbers are Chromium on Linux, not WebView2
  (Windows), WKWebView (macOS) or WebKitGTK (Linux), which ADR 0001 requires. The same script
  runs against the desktop app once a WebDriver session is wired (`tauri-driver` on Windows
  and Linux); WKWebView needs a manual Safari Web Inspector timeline.

Bundle (production build): Monaco (core, the chosen editor features, marked, DOMPurify) and
vscode-textmate in one lazy chunk `monaco-*.js` of 3.45 MB (870 kB gzip) plus 152 kB of CSS
and the 153 kB codicon font; the editor worker 304 kB; Oniguruma WASM 473 kB; the editor area
25 kB; each grammar its own chunk (C# 91 kB, TypeScript 181 kB, JSON 3 kB…). None of them is
loaded at start-up (checked by `scripts/check-bundle.mjs`).

## Markdown preview (issue #18)

```bash
npm run build && node scripts/bench-markdown.mjs --preview   # production build
node scripts/bench-markdown.mjs                              # Vite dev server
```

The generated `docs/generated/Large.md` of the demo (5 000 lines, 1 580 top-level blocks:
headings, paragraphs, task lists, tables, C# code blocks, alerts) opened side by side, then
typed into at line 2 500: a burst of keys, then keys 250 ms apart. A rendering is
`markdown:render` (markdown-it parse, render per block, sanitising and patch of the changed
blocks), done 150 ms after the last key, never on the keystroke itself.

| Date       | Machine                                               | Build      | First rendering | Rendering while typing (p50, range) | Long tasks while typing |
| ---------- | ----------------------------------------------------- | ---------- | --------------- | ----------------------------------- | ----------------------- |
| 2026-11-02 | Linux cloud VM, 4 vCPU, shared (load 2–4.5), Chromium | production | 190–370 ms      | 30 ms (22–98 ms)                    | 50–100 ms, one per stop |
| 2026-11-02 | same                                                  | dev        | 122 ms          | 24 ms (23–27 ms)                    | 51 ms                   |

- In Node, markdown-it alone takes 25 ms to parse these 5 000 lines and 33 ms to parse and
  render them: the parse is most of a rendering; the patch only rebuilds the changed block
  (one sanitising call, highlighting and diagrams kept). The rest of a long task is the style
  and layout of the 1 580-block page.
- Typing stays at the editor's latency (the preview only restarts a 150 ms timer); a rendering
  lands once per pause. The demo README renders in 9 ms (first) and 2–3 ms after.
- Tried and dropped: `content-visibility: auto` on the blocks; it saves layout while typing but
  the scroll synchronisation then forces the layout of the whole page (1.1–1.4 s opening).
- Bundle: the preview chunk `MarkdownPreview-*.js` is 160 kB (65 kB gzip: markdown-it, its
  plugins, emoji table, preview code), loaded with the first Markdown document. Mermaid is
  loaded with the first diagram only: its core (19 chunks, 570 kB) and one chunk per kind of
  diagram (flowchart, sequence… ). Its ELK layout (elkjs, 1.6 MB, EPL-2.0) is not shipped
  (`src/markdown/elkStub.ts`). `scripts/check-bundle.mjs` checks that neither the start-up
  nor the editor area loads them.

## MSBuild evaluation through the .NET workspace host

```bash
npm run dotnet:build                                        # the host, once
cargo run --release -p baku-core --example dotnet_perf               # 20 and 100 projects
cargo run --release -p baku-core --example dotnet_perf -- 20 100 500
```

Generated solutions: SDK-style projects with central package management,
`Directory.Build.props`, a chain of project references, one project in four multi-targeted,
five source files each. “Cold” is the first batch of a freshly started host (JIT, SDK
resolution), “warm” the same batch again; the UI sends a first batch of 8 projects, then batches of 32.

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz), .NET SDK 8.0.133 (MSBuild 17.8), best of
two runs; the very first run after boot (cold disk and JIT caches) took 3.7 s for the
100-project batch.

| Projects | Host start + `initialize` | One batch (cold host) | Same batch (warm host) | Batches 8 + 32 (UI) | Disk cache (all hits) |
| -------- | ------------------------- | --------------------- | ---------------------- | ------------------- | --------------------- |
| 20       | 0.19 s                    | 0.59 s                | 0.42 s                 | 0.38 s              | 1 ms                  |
| 100      | 0.25 s                    | 1.86 s                | 1.59 s                 | 1.54 s              | 4 ms                  |
| 500      | 0.20 s                    | 6.95 s                | 4.33 s                 | 3.51 s              | 17 ms                 |

Even these minimal projects (no restore, so no `nuget.g.props` imports, no analyzers) take
the whole 2 s budget at 100 projects, and 3.7 s on a cold machine; real solutions import much
more. This confirms the spec review (§1.2): MSBuild evaluation **cannot** be on the 2 s path of
the explorer. The explorer shows the Rust stage first (0.7 ms for 100 projects, above),
evaluates after start-up, fills the tree batch by batch (a first batch of 8, then 32: each
request re-parses the SDK's imports in its own `ProjectCollection`, so very small batches cost
more in total), and serves later openings from the disk cache (4 ms for 100 projects).

## C# language server (Roslyn LS, issue #26)

```bash
# Roslyn LS unpacked somewhere (or BAKU_TOOLS_DIR=<app data>/tools), a .NET 10 runtime:
BAKU_ROSLYN_DLL=<dir>/Microsoft.CodeAnalysis.LanguageServer.dll \
  cargo test -p baku-core --test roslyn -- --nocapture
```

The integration test opens a temporary solution (one SDK-style console project, `net8.0`)
through the LSP manager as Baku does: start and `initialize`, `solution/open`, wait for
`workspace/projectInitializationComplete`, completion after `Console.` (implicit global
usings), definition and hover of a local method, an error typed through an incremental change
until its diagnostic is pulled.

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz), `roslyn-language-server` 5.13.0-1.26514.10 on
the .NET 10.0.14 runtime, projects evaluated with the .NET SDK 8.0.133; three runs (the first
one after unpacking had cold disk caches):

| Step                                                          | Time        |
| ------------------------------------------------------------- | ----------- |
| Process start + `initialize` answered                         | 1.10–1.12 s |
| Solution loaded (`projectInitializationComplete`), from start | 3.63–3.86 s |
| First completion after the load (JIT of the providers)        | 0.98–1.23 s |
| Diagnostic of a typed error (300 ms pause included)           | 1.61–1.81 s |
| `shutdown` + `exit`                                           | 0.76–0.92 s |

With the completion warm-up (a diagnostic pull awaited before the first completion of a
document, `lsp/roslyn.rs`) and `<ImplicitUsings>` on, 2026-11-02, same VM, Roslyn LS on the
.NET 10.0.14 runtime: solution loaded after 3.23–4.13 s, first completion 2.84–3.17 s after the
load, `WriteLine` in its first answer (the warm-up builds the full compilation that the
completion would otherwise freeze as partial: without it, `null` for the whole 60 s of the
test), diagnostic of a typed error 0.75–0.85 s after the change.

After the first load the server restores the project itself (`Restore` progress, about 1 s
here) and loads it again: `projectInitializationComplete` comes a second time, and Baku pulls
the diagnostics of the open documents again. Installing the pinned package from its nupkg
(66 MB, SHA-256, unpacking 125 files / 154 MB) takes about 5 s in a debug build.

## TypeScript / JavaScript server (typescript-language-server, issue #27)

```bash
# Downloads the pinned tools into the folder first (registry.npmjs.org, SHA-256 checked);
# needs Node.js 22.22.2 or newer:
BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
  cargo test -p baku-core --test typescript -- --nocapture
```

The integration test (`crates/baku-core/tests/typescript.rs`) opens a temporary project with a
`tsconfig.json` through the LSP manager: completion after `[].` (and its resolution), definition
of a function of another file, hover, semantic tokens, a type error typed through an
incremental change until its diagnostic is published, an auto-import (`additionalTextEdits` of a
resolved item), then the server of an attached folder with its own `tsconfig.json` (key
`typescript@ui`, paths relative to the folder).

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz), typescript-language-server 6.0.2 with
TypeScript 6.0.3 on Node.js 22.23.4, debug build; three runs:

| Step                                                             | Time          |
| ---------------------------------------------------------------- | ------------- |
| Download + check + unpack: server (0.5 MB) / TypeScript (4.5 MB) | 0.19 / 0.52 s |
| Process start + `initialize` answered                            | 0.12–0.13 s   |
| First completion after `[].` (loads the project)                 | 0.81–0.90 s   |
| Next completion                                                  | 6–7 ms        |
| Definition in another file                                       | 9–10 ms       |
| Diagnostic of a typed error (published by the server)            | 0.38–0.39 s   |
| Server of an attached folder: start + tokens + definition        | 0.65–0.74 s   |
| `shutdown` + `exit`                                              | 0.02 s        |

Ten times faster to start than Roslyn: nothing to evaluate, `tsserver` loads the project of the
first file it is asked about. A definition asked before anything else on a new server answers
`[]` (the project is not loaded yet); the editor asks for the symbols and the colours first.
