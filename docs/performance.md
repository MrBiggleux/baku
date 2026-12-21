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

**Runs**: locally (`npm run build && node scripts/bench.mjs`, then `node
scripts/bench-compare.mjs` against `docs/bench-baseline.json`); there is no CI run (counted Actions minutes, only the release workflow is kept).
After a change of machine, update the baseline (`node scripts/bench-compare.mjs
bench-results.json --update`, then commit `docs/bench-baseline.json`).

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz, shared), headless Chromium 153, production
build (`docs/bench-baseline.json`), after issue #41 (TextMate in a worker; before it in
brackets):

| Metric                                          | Value                   | Target (§11)                    |
| ----------------------------------------------- | ----------------------- | ------------------------------- |
| First contentful paint                          | 76 ms                   |                                 |
| Cold start → start page painted                 | 232 ms                  | < 1 s                           |
| First file opened → highlighted (Monaco loaded) | 611 ms (585)            | (start-up + this: 0.84 s < 1 s) |
| 50 000-line file opened                         | 1.25 s (1.28)           |                                 |
| Keystroke-to-paint p50 / p95                    | 16.6 / 26 ms (20 / 104) | ≤ 2 frames (≤ 33 ms p95) ✅     |
| Frame work per key p95                          | 5.7 ms (19)             | < 16 ms ✅                      |
| Long tasks while typing 200 keys                | 0 (22, ≈ 100 ms each)   |                                 |
| Explorer of a 100-project solution              | 76 ms (42 rows)         | < 2 s                           |
| Scrolling the 50 000-line file: frame p50 / p95 | 16.7 / 16.7 ms          | 60 fps                          |
| Engine: 100 / 1 000 projects (fast stage)       | 0.5 / 5.8 ms            | < 2 s (with the UI)             |
| Engine: list 100 project folders / 5 000 files  | 3.7 / 8.7 ms            |                                 |
| Engine: search 20 000 files (common / rare)     | 17 / 56 ms              |                                 |
| Engine: regex / no match, ignored included      | 33 / 53 ms              |                                 |

Findings:

- Start-up, the explorer and scrolling are far within their budgets; the first file costs
  0.6 s because Monaco (3.6 MB) loads then, on purpose, and the TextMate worker (started with
  the editor chunk) loads Oniguruma and the grammar meanwhile.
- Typing in the 50 000-line file (issue #41): see "TextMate in a worker" below. No long task
  is left; p50 is one display refresh and p95 1.5 of them.
- Measuring this found two stalls of the demo's simulated C# server on the 50 000-line file
  (a position search from the start of the text for each symbol: 20 s per change; completion
  scanning the whole text before the cursor: 100 ms per key). Both are fixed; they were demo
  code only.

### TextMate in a worker (issue #41)

The 100 ms long tasks while typing had two causes, found with a CPU profile of the typing
(Chrome DevTools protocol, `Profiler`):

1. **TextMate on the UI thread.** Monaco's background tokenizer ran vscode-textmate in idle
   slices, and forced the tokenisation of every line up to the cursor when it needed a token
   type at once (auto-closing pairs, indentation). Tokenising is now done by
   `src/editor/tokenizer/textmate.worker.ts`: the grammars and the Oniguruma WASM load there
   only (`scripts/check-bundle.mjs` checks that no chunk of the page contains vscode-textmate).
   `src/editor/textmate.ts` gives Monaco a tokenization support with its own background
   tokenizer (`createBackgroundTokenizer`, as VS Code's `TextMateWorkerTokenizerController`):
   the text, then each change, go to the worker, which keeps the lines and their end states
   (`tokenizer/session.ts`), tokenises the visible lines first (provisional tokens from a
   guessed state while the first pass is above them), then the stale lines in order, stops at
   the first line that ends in its previous state, works in 6 ms slices and takes newer edits
   between two slices (stale work is never finished: a later edit marks its lines stale
   again). Its answers carry the version of the text: tokens computed before a later edit
   are moved to their new lines or dropped (`mapLine`). On the UI thread every line ends in
   one shared state, so Monaco never re-tokenises the lines after an edit itself; when it
   asks for the tokens of an edited line at once, it gets the ones it shows (shifted by the
   edit), never a computation. A worker answer costs 0.1–0.3 ms on the UI thread.
2. **Bracket pair colourisation re-parsing the whole file.** Monaco reports each change of the
   semantic tokens as a token change of every line, and its bracket pair tree re-parses the
   brackets of the lines whose tokens changed: about 90 ms for this file, several times a
   second while typing (the request for semantic tokens follows every pause). Semantic tokens
   never change whether a bracket is in a string or a comment: `src/editor/bracketPairs.ts`
   keeps those changes from the bracket pairs. This one was not TextMate at all, and real
   language servers send semantic tokens on every file.

What remains on the UI thread for a key (CPU profile of 96 keys, after the first pass of the
worker): Monaco's handling of the key and the edit (about 1.5 ms: cursor, edit, view events),
the frame (rendering of the changed line, decorations, the incremental bracket pair parse,
the minimap: 3–6 ms, `keystroke_frame_work_p95_ms`), and the worker's answer for the edited
line (0.1–0.3 ms). While the worker's first pass over the file is still running (about 3.5 s
for these 50 000 lines: vscode-textmate tokenises about 13 000 lines a second here, in Node
too), its answers also cost the bracket pair parse of the lines they colour, a few ms per
frame.

**The former < 16 ms end-to-end target was below what this measure can show** (target redefined on 2026-11-02, specification §11 and ADR 0008 amendment). The keystroke-to-paint
measure ends with the frame produced after the key; the same measure on a bare `<div>` of
headless Chromium (nothing to render) gives p50 1.6 ms but p95 16.3 ms, since some keys wait
for the next display refresh. Monaco's frame always waits for a refresh (p50 16.6 ms), so its
p95 is 1.5 refresh intervals. Lower would need frames not aligned on the display, which is
the browser's choice; the frame work itself (p95 5.7 ms) is a third of the budget. The target
is kept as the reference for the desktop WebViews, checked by hand before each release.

## Go to file (issue #41)

`baku_core::file_index` keeps the files of each root (the main root of a workspace, each
attached folder) not ignored by `.gitignore` nor by the watcher's exclusions. The index is
walked in the background when the watcher of the root starts (the first walk publishes its
files every 2 000, so a query during it already finds some, and the palette asks again while
`indexing` is true), then follows the watcher's batches without walking again (a new folder is
walked, a deleted one removed with its files, "everything changed" walks again). A query scores
every file with `baku_core::fuzzy` (a dynamic programme per path, after a quick refusal of the
paths that lack a letter) on all the cores, and returns the 50 best. Engine benchmark
(`examples/bench.rs`, the 20 000-file tree of find in files), 2026-11-02, 4 vCPU:

| Case                                            | Median |
| ----------------------------------------------- | ------ |
| Index the 20 000 files (`.gitignore`d skipped)  | 42 ms  |
| Query of one letter (`s`, every path matches)   | 4.9 ms |
| Query of a word (`service123`)                  | 2.9 ms |
| Query of a path and a word (`mod004/feat1 svc`) | 2.4 ms |

A query costs less than a frame on the engine side; the UI asks once per key (no debounce),
drops late answers, and keeps the previous rows until the new ones arrive.

### Search everywhere (issue #50)

The popup asks the same index at each key, so its first rows (files) come in the time of a query
above plus a Tauri call; the language servers are asked 150 ms after the last key and each
server's symbols are shown as it answers, the text search 250 ms after it. In the demo engine
(`npm run screenshots -- search-everywhere` prints it), the files of `order` were shown 1–2 ms
after the last key (`data-files-ms` of the popup). Real `workspace/symbol` (integration tests
below): Roslyn 84–94 ms for its first query after the load, 3 ms then; typescript-language-server
answers from its loaded project in a few ms.

## Git state (issue #75)

```bash
cargo run --release -p baku-core --example vcs -- path/to/repo [path/of/a/file]
```

Nothing runs at start-up: the Git state of a tab starts on idle once its workspace is loaded,
and a folder outside a repository costs one walk up its parents (`info`, 0.0 ms) and nothing
more (no watcher, no status). In a repository, the whole status is read once, then only the
paths of each batch of the file watcher (150 ms of gathering, the whole status beyond 400
paths); a commit or a checkout made elsewhere (Git directory watcher) reads it whole again. The
repositories stay open in the engine (`git::with_repo`), so libgit2 reads a large index only
when it changed. dotnet/runtime (shallow clone, 58 724 tracked files), Linux cloud VM, 4 vCPU,
2026-11-03:

| Case                                          | Best of runs |
| --------------------------------------------- | ------------ |
| `info` (branch, ahead / behind)               | 0.3 ms       |
| Whole status, first run (parallel, 4 threads) | 582 ms       |
| Whole status                                  | 489 ms       |
| Status of a batch of 50 paths                 | 13.7 ms      |
| Status of one path (a save)                   | 2.0 ms       |
| Lines of a file against HEAD (gutter)         | 0.6 ms       |
| Blame of a file (one commit of history)       | 0.8 ms       |
| `info` outside a repository                   | 0.0 ms       |

Before the repositories were kept open, every batch, gutter and blame call paid about 65 ms to
read the 58 724-entry index. The blame of a file with a long history costs more (libgit2 walks
it): it runs only for the blame view, or per version of a document when the current-line
annotation is on (off by default). The gutter asks once the typing pauses for 400 ms; the
explorer decorations are rebuilt once per batch and read in O(depth) by each visible row.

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

## Structured logs (issue #57)

```bash
cargo run --release -p baku-core --example logs                    # 1 000 000 JSON events
cargo run --release -p baku-core --example logs -- 1000000 --serilog
cargo run --release -p baku-core --example logs -- path/to/app.log
npm run build && node scripts/bench-logs.mjs --preview             # UI, 1 000 000 rows
```

**Engine** (`examples/logs.rs`, `baku_core::logs`): a generated file of 1 000 000 events,
in the console JSON format of ASP.NET Core (every event with its `State` and two scopes:
`TraceId`, `RequestId`; an exception every 500 events; 535 MB) and in Serilog's console format
(`[HH:mm:ss INF] Source: message`, multi-line exceptions; 1 006 000 lines, 147 MB). Best of
three runs per filter, 4 vCPU Linux cloud VM, 2026-11-03:

| Case                                               | JSON console (535 MB) | Serilog console (147 MB) |
| -------------------------------------------------- | --------------------- | ------------------------ |
| open: read, detect, decode, facts                  | 4.5 s                 | 1.5 s                    |
| level: errors (2 000 kept)                         | 3.0 ms                | 2.0 ms                   |
| level: warnings and errors (22 000 kept)           | 3.0 ms                | 2.1 ms                   |
| category prefix (333 333 kept)                     | 4.8 ms                | 3.0 ms                   |
| text, common (76 769 kept)                         | 96 ms                 | 68 ms                    |
| text, rare (2 000 kept)                            | 71 ms                 | 45 ms                    |
| text, no match                                     | 56 ms                 | 48 ms                    |
| only this request (8 kept)                         | 1.4 ms                | 1.3 ms                   |
| no filter                                          | 4.2 ms                | 3.8 ms                   |
| rows: one block of 200 (scrolling)                 | 0.2 ms                | 0.1 ms                   |
| stream: a batch of 2 000 lines (an Output channel) | 10.5 ms               | 3.4 ms                   |

Level, category and request filters read the facts computed once per event (level, interned
category and correlation id) and stay under 5 ms on a million events; the text filter runs the
kit's `CompiledQuery` over every event and its values, in parallel, under 100 ms. The UI types
the text filters with a 200 ms pause and a newer query cancels an older one. Opening is
dominated by the decoding of the kit (JSON parsing of every line); it runs off the UI thread and
the table appears when the document is read. Memory: the decoder keeps the text of every event
and its column spans, plus 12 bytes of facts and 4 bytes of filtered view per event; peak
resident memory of the example (one document of the file, plus its text read again for the
stream case): 1.55 GB for the JSON file, 0.8 GB for the Serilog file, so a document costs about
1.7 times its file for long JSON lines and about 3.5 times for short text lines (allocations
per event in the decoder).

**UI** (`scripts/bench-logs.mjs`, Playwright, headless Chromium, production build, demo mode,
1440 × 900): the demo's `logs/generated/perf-1m.log`, 1 000 000 events made on demand by the
demo engine, in the log viewer. The table is virtualised (`@tanstack/react-virtual`, 22 px rows:
a 22 000 024 px scroll height, under the 33 554 432 px layout limit of Chromium and WebKit, so
about 1.5 million rows at most in one view) and reads its rows by blocks of 200.

| Measure (2026-11-03, 4 vCPU Linux cloud VM)                | Result                                |
| ---------------------------------------------------------- | ------------------------------------- |
| wheel scrolling (120 steps of 600 px, 16 ms apart), frames | p50 16.7 ms, p95 16.8 ms, max 16.8 ms |
| long tasks while scrolling                                 | 0                                     |
| End key → last rows drawn                                  | 27–30 ms                              |
| jump to the middle (scroll bar) → rows drawn               | 23–28 ms                              |
| open (double click → last rows drawn), demo engine         | 1.8–2.2 s                             |

The open time of the demo is its own engine (it filters the generated events in the page); the
application's is the engine row above.

## Live refresh of the logs (issue #60)

```bash
BAKU_LIVE_SECONDS=10 cargo test -p baku-core --test logs_live -- --nocapture
npx vitest run src/lib/logs/live.test.ts --reporter=verbose
```

**Engine** (`tests/logs_live.rs`): for 10 s, 10 000 lines per second appended to a followed
CLEF file, 10 000 to a network stream (`bestiaire_logingest::stream`) and 10 000 sent to an
Output channel's document in batches of 100 (every 10 ms); the file and the stream are merged in
one view, followed by its thread (a poll every 250 ms, `TAIL_EVERY`). Debug build (the shared
target of the repository), 4 vCPU Linux cloud VM, 2026-11-03:

| Measure                                              | Result                        |
| ---------------------------------------------------- | ----------------------------- |
| merged view (file + stream, 200 002 events): updates | 26 in 10 s, 7 692 events each |
| longest time between two updates                     | 560 ms                        |
| last write → view complete                           | 137 ms                        |
| last block of 200 rows after an update               | 2.0 ms                        |
| a channel batch of 100 lines (p95)                   | 11.4 ms                       |

Every line arrives; the updates are batched (one per poll, never one per line) and each only
asks the UI to read again the rows from the first merged position that changed (`from`): new
events of a source are merged from the key of its last unchanged event (binary searches, a heap
over the sources), not over the whole view.

**UI** (`src/lib/logs/live.test.ts`, simulated timers): an Output channel writing 10 000 lines
per second for 10 s (a batch of 500 lines every 50 ms, as the process events), sent by
`LineBatcher` (one request in flight, the lines that arrive meanwhile leave together) to an
engine answering in 5 ms or 120 ms per request (plus 1 µs per line); the updates go through
`frameBatcher` (one render per animation frame).

| Engine latency | Requests | Renders | Lines lost |
| -------------- | -------- | ------- | ---------- |
| 5 ms           | 200      | 200     | 0          |
| 120 ms         | 84       | 84      | 0          |

With a slow engine the requests grow instead of queueing: never one request or one render per
line. The selection, the expanded events and, without "follow", the row at the top of the
screen stay on their event (`locateLog`) when events arrive before them; the raw Output keeps
its top line when the oldest lines are dropped (50 000 kept: `<LogLines>` of the kit, by
identity), and the debug console its own (5 000 kept, by line id).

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
| 2026-11-02 | same, TextMate in a worker (#41)    | same                                       | production  | ×1  | 1.14 s    | 16.1 / 25.4 / 70 ms                | 3.5 / 5.4 ms         | 1          |

Findings:

- On this machine the frame work stays far below a frame (p95 7 ms): Monaco with a TextMate
  tokens provider keeps up with typing in a 50 000-line file. The end-to-end p50 of 18 ms is
  essentially one refresh interval of headless Chromium.
- With the CPU slowed down 4× (a low-end laptop), typing queued up behind long tasks: the
  background tokenisation of the rest of the file after an edit and Monaco's rendering shared
  the main thread. Issue #41 moved tokenising to a worker and removed the bracket pair
  re-parses (above, "TextMate in a worker").
- **Not yet measured where it matters**: these numbers are Chromium on Linux, not WebView2
  (Windows), WKWebView (macOS) or WebKitGTK (Linux), which ADR 0001 requires. The same script
  runs against the desktop app once a WebDriver session is wired (`tauri-driver` on Windows
  and Linux); WKWebView needs a manual Safari Web Inspector timeline.

Bundle (production build): Monaco (core, the chosen editor features, marked, DOMPurify) in
one lazy chunk `monaco-*.js` of 3.56 MB (900 kB gzip) plus 167 kB of CSS and the 153 kB codicon
font; the editor worker 304 kB; the TextMate worker 91 kB (27 kB gzip: vscode-textmate,
Oniguruma's loader), the Oniguruma WASM 473 kB and each grammar its own chunk of the worker
(C# 91 kB, TypeScript 181 kB, JSON 3 kB…); the editor area 42 kB. None of them is loaded at
start-up (checked by `scripts/check-bundle.mjs`).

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

**Code actions and formatting** (issue #50, same test, same document): a missing `using`
(CS0246) offers `using System.Text;` without its edit, `codeAction/resolve` gives it; the
refactorings of `Answer()` include nested ones (`roslyn.client.nestedCodeAction`), a variant is
resolved by itself; a `using` made unnecessary offers "Fix All" for the document, the project or
the solution (`codeAction/resolveFixAll`). 2026-11-03, same VM, three runs:

| Step                                                    | Time       |
| ------------------------------------------------------- | ---------- |
| `textDocument/codeAction` (quick fixes of a diagnostic) | 492–628 ms |
| `codeAction/resolve` (the `using` edit)                 | 102–114 ms |
| `textDocument/formatting` (one line out of shape)       | 10–11 ms   |
| First `workspace/symbol` after the load                 | 84–94 ms   |

### Decompiled sources and SourceLink (issue #78)

```bash
# The same Roslyn LS and .NET 10 runtime, network for the NuGet restore and the download:
BAKU_TOOLS_DIR=<tools> DOTNET_ROOT=<dotnet with SDK 8+ and runtime 10> \
  cargo test -p baku-core --test roslyn_decompiled -- --ignored --nocapture
```

A console project (`net8.0`) referencing Ardalis.GuardClauses 5.0.0 (its PDB beside the
assembly has SourceLink): go to definition of `Console.WriteLine` and of `Guard`, both
decompiled by Roslyn into its `MetadataAsSource` folder; the decompiled `Console.cs` opened like
the editor opens it (hover, symbols, references, definition of `TextWriter` inside it); the
package's PDB read by the workspace host (`pdb/sources`) and `Guard.cs` downloaded from
raw.githubusercontent.com; decompiled sources then turned off (`workspace/didChangeConfiguration`):
the metadata view. 2026-11-03, same VM, Roslyn LS 5.13.0-1.26514.10 on .NET 10.0.14, SDK 8.0.133,
three runs (the request alone):

| Step                                                                           | Time        |
| ------------------------------------------------------------------------------ | ----------- |
| First go to definition into an assembly (`Console.WriteLine`, decompiler JIT)  | 1.98–2.22 s |
| Next one, a NuGet type (`Guard`)                                               | 48–62 ms    |
| Definition of another type from the decompiled document (`TextWriter`)         | 546–722 ms  |
| Metadata view after turning decompiled sources off (`Console`)                 | 463–552 ms  |
| `didOpen` of the decompiled document + first hover in it                       | 141–156 ms  |
| Document symbols of the decompiled `Console.cs` (about 800 lines)              | 25–35 ms    |
| References of `WriteLine` from the decompiled document (workspace searched)    | 1.46–1.60 s |
| `pdb/sources` of the workspace host (Ardalis.GuardClauses.pdb)                 | 26–44 ms    |
| SourceLink download of `Guard.cs` (raw.githubusercontent.com, through a proxy) | 439–488 ms  |

The first decompilation pays for the decompiler's JIT and the type system of the reference
assemblies; the editor shows the decompiled tab as soon as the answer comes. Reopening a cached
SourceLink file makes no request.

### .NET Framework solutions

`crates/baku-core/tests/netfx_large.rs` (ignored by default) on a solution of
`scripts/netfx-large-solution.py`: 120 legacy projects (Visual Studio 2017 format, v4.6 and v4.8,
two project references each), 4,800 C# files, 12 NUnit 3 test projects with `packages.config`.
Release build, Linux container, .NET 10 SDK, Roslyn LS 5.13.0-1.26514.10:

| Step                                                                |            Time |
| ------------------------------------------------------------------- | --------------: |
| Compile check plan (every project file read)                        |            6 ms |
| Diagnostic of Settings › Prerequisites                              |          < 1 ms |
| Files of the language service written                               |          < 1 ms |
| Downloads, first time only (two reference assembly packages, NUnit) |          17.3 s |
| Downloads checked again (nothing missing)                           |          < 1 ms |
| Test discovery, first / cached                                      |    10 ms / 6 ms |
| Up-to-date stamp of every project                                   |           13 ms |
| Workspace host: every project evaluated (explorer), cold / warm     | 787 ms / 622 ms |
| Roslyn LS: projects loaded (`projectInitializationComplete`)        |          22.0 s |
| Roslyn LS: first diagnostics of a document                          |          24.9 s |

Baku's own work stays in milliseconds; the load is Roslyn's design-time builds (about 180 ms per
legacy project through its .NET SDK build host), which the editor does not wait for: the documents
open at once, their diagnostics come when their project is loaded. Without the reference
assemblies the same load reports `CS0518` everywhere. Before a build, T4 reads only the project
files that changed since the previous build (one `files_modified` for all).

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

## Angular server (@angular/language-server, issue #51)

```bash
# Downloads the pinned tools into the folder first (registry.npmjs.org, SHA-256 checked), then
# makes an app with the Angular CLI (npx, hand-written if unavailable) and installs its runtime
# packages; needs Node.js 22.22.3 or newer:
BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
  cargo test -p baku-core --test angular -- --ignored --nocapture
```

The integration test (`crates/baku-core/tests/angular.rs`) runs `ng new --minimal` (22.2.4),
adds a component with an external template, and drives the server through the LSP manager:
completion of the component's members in the template, the published diagnostic of an unknown
property (`ngtsc` 2339), definition of a property from the template, hover, nothing from the
Angular server outside the decorator of a `.ts` file (`angularOnly`), references and rename of
a property covering both files, completion in the CLI's inline template; then, with the
workspace's own `@angular/language-service` installed, a restart on the workspace's pair.

2026-11-03, Linux cloud VM (4 vCPU Xeon 2.1 GHz), @angular/language-server 22.2.4 with Baku's
@angular/language-service 22.2.4 and TypeScript 6.0.3 on Node.js 22.23.4, debug build; three
runs:

| Step                                                                    | Time          |
| ----------------------------------------------------------------------- | ------------- |
| Download + check + unpack: server (2.1 MB) / language service (3 MB)    | 0.45 / 0.36 s |
| `ng new --minimal` + `npm install` of the runtime packages (warm cache) | 4.6–6.7 s     |
| Process start + `initialize` answered                                   | 0.52–0.57 s   |
| First completion in a template (loads and compiles the project)         | 1.24–1.91 s   |
| Next completion                                                         | 38–68 ms      |
| Diagnostic of the template, after opening it                            | 1.41–1.91 s   |
| Definition of a component property from the template                    | 5 ms          |
| Completion in an inline template                                        | 95–174 ms     |
| Workspace's language service: restart + first completion                | 2.02–2.19 s   |
| `shutdown` + `exit`                                                     | 0.04–0.06 s   |

Slower to start than TypeScript's server: it loads TypeScript and the Angular compiler, and its
first request compiles the project's templates. It is started by the first template or
component of an Angular project only.

**Code actions and formatting** (issue #50, second test of `typescript.rs`): the import of a
function of another file as a quick fix (its edit given with the action, plus a command), a
constant extracted by `_typescript.applyRefactoring` (its edit comes back through
`workspace/applyEdit` during the command, then `_typescript.rename`), the imports organised, the
document formatted. 2026-11-03, same VM, two runs: quick fixes of a diagnostic 411–545 ms (the
first request of the project), the extraction command with its edit 8–16 ms, formatting 26–47 ms.

## .NET debugger (netcoredbg over DAP, issue #42)

```bash
# Downloads the pinned netcoredbg into the folder first (SHA-256 checked), builds a temporary
# console project with the .NET SDK, then debugs it:
BAKU_TOOLS_DIR=/tmp/baku-tools cargo test -p baku-core --test netcoredbg -- --ignored --nocapture
```

The integration test (`crates/baku-core/tests/netcoredbg.rs`) starts a session through the
manager as Baku does (`initialize`, `launch` of the `.dll` with `dotnet`, breakpoints and
exception filters, `configurationDone`), stops at a line breakpoint, reads the stack, the scopes,
two levels of variables and an evaluation, steps over, continues through a hit count and a
logpoint done by Baku (netcoredbg 3.2 has neither), and runs the program to its exit code; its
stdout and stderr come back decoded by the log engine. A second test stops a session at a
breakpoint (the program and the adapter end).

2026-11-02, Linux cloud VM (4 vCPU Xeon 2.1 GHz), netcoredbg 3.2.0-1092, program on the .NET
8.0.33 runtime, .NET SDK 8.0.133, debug build; three runs:

| Step                                                                    | Time        |
| ----------------------------------------------------------------------- | ----------- |
| Download + check + unpack of netcoredbg (3.5 MB, first run only)        | 1.12 s      |
| `dotnet build` of the console project (incremental build servers warm)  | 2.05–2.25 s |
| Session start: process, `initialize` → `launch` answered                | 0.07–0.08 s |
| First breakpoint hit, from the start of the session                     | 0.17 s      |
| `stackTrace` + `scopes` + variables (2 levels) + first `evaluate`       | 224–321 ms  |
| Step over                                                               | 25–30 ms    |
| Continue through 2 silent stops (hit count) and 2 logpoints to the next | 31 ms       |
| Whole session, start to exit                                            | 0.51–0.61 s |
| Stop of a session paused at a breakpoint (`disconnect`, process tree)   | 16–18 ms    |

The first evaluation costs most (about 200 ms: netcoredbg compiles expressions with Roslyn's
scripting API, warmed on first use); the next ones and the variables answer in a few
milliseconds. Hit counts and logpoints done by Baku cost one `stackTrace` (and one `evaluate`
per `{expression}`) at each pass: about 8 ms per stop here, invisible for a breakpoint in a
loop of a few hundred passes, noticeable beyond (a condition, evaluated by netcoredbg itself,
is cheaper).

## JavaScript debugger (vscode-js-debug over DAP, issue #43)

```bash
# Downloads the pinned js-debug into the folder first (SHA-256 checked), compiles a small
# TypeScript program with source maps (repository's node_modules), then debugs it on Node.js
# and, as a page, in Chrome (headless; CHROME_PATH or the Chrome Baku finds):
BAKU_TOOLS_DIR=/tmp/baku-tools cargo test -p baku-core --test js_debug -- --ignored --nocapture --test-threads 1
```

The Node test (`crates/baku-core/tests/js_debug.rs`) starts a session through the manager as
Baku does: js-debug's server on a free loopback port, `launch` of the compiled script, then the
child session js-debug asks for (`startDebugging`: a second connection) stops at a breakpoint set
on the **`.ts`** file; its stack frame comes back in the `.ts` file at the breakpoint's line
(source maps), the scopes, variables and an evaluation are read, and the program runs to its end
(its output back through the log engine, the sessions ended). The browser test opens the same
program as a page in headless Chrome and stops at the same TypeScript breakpoint, then stops the
session (browser closed, server stopped). Neither runs in CI (ignored: network, Node.js,
Chrome).

2026-11-03, Linux cloud VM (4 vCPU Xeon 2.1 GHz), js-debug 1.140.0, Node.js 22.23.4, Chrome for
Testing 153; two runs:

| Step                                                                                | Time        |
| ----------------------------------------------------------------------------------- | ----------- |
| Download + check + unpack of js-debug (1.2 MB, first run only)                      | 0.64 s      |
| Node: server started, `initialize` → `launch` answered                              | 0.23–0.37 s |
| Node: breakpoint in the `.ts` file hit (child session), from the start              | 0.54–0.94 s |
| Node: `stackTrace` + `scopes` + variables + `evaluate`                              | 142–177 ms  |
| Node: continue → end of the program and of both sessions                            | 0.06–0.08 s |
| Chrome: server started, browser launched, `launch` answered                         | 0.66–1.02 s |
| Chrome: breakpoint in the `.ts` file hit (page loaded after 500 ms), from the start | 1.29–1.65 s |
| Chrome: stop (pages, browser and server ended)                                      | 146–149 ms  |

Each session the UI starts costs one Node.js process (js-debug's server) plus the program or the
browser; the child sessions are connections to the same server.

### Debugging a Vitest run (issue #47)

```bash
# Same js-debug; makes a temporary package (`npm install vitest@3`, network) with one
# `.test.ts` file, then debugs the run the engine builds for "Debug":
BAKU_TOOLS_DIR=/tmp/baku-tools cargo test -p baku-core --test js_debug -- --ignored --nocapture debugs_a_vitest_test
```

The runner's command (`node_modules/.bin/vitest run … --no-file-parallelism --testTimeout=0
--hookTimeout=0`, JSON reporter) is a `pwa-node` launch with the runner as its runtime; js-debug
attaches to `vitest` and to its fork worker (two child sessions), and the worker stops at a
breakpoint set on the **`.test.ts`** file (Vite's inline source maps). The test holds the stop
5.5 s, past Vitest's default 5 s timeout, evaluates a local, continues: the run ends, its output
came through the root session, the JSON report says "passed". js-debug sends no `exited` event
for a Node launch: the run ends without an exit code (the report decides). A second run is
cancelled while paused: the session stops and no process of the package is left.

2026-11-03, same VM, js-debug 1.140.0, Node.js 22.23.4, Vitest 3.2; four runs:

| Step                                                           | Time        |
| -------------------------------------------------------------- | ----------- |
| Server started, `initialize` → `launch` answered               | 0.21–0.26 s |
| Breakpoint in the `.test.ts` file hit (worker), from the start | 1.56–1.73 s |
| Continue → end of the run (report written, sessions ended)     | 0.39–0.48 s |
| Cancel while paused (sessions, runner and worker stopped)      | 41–63 ms    |

A normal (not debugged) run of the same package takes about 0.8 s (issue #45): the debugger
adds about 0.8 s before the first test, mostly js-debug attaching to the two processes.

### Angular's test builders (issue #48)

```bash
# Network (Angular CLI, npm install), Node.js, Chrome for Karma, js-debug for the debug parts:
CHROME_PATH=/path/to/chrome BAKU_TOOLS_DIR=/tmp/baku-tools \
  cargo test -p baku-core --test angular_tests -- --ignored --nocapture --test-threads 1
```

`crates/baku-core/tests/angular_tests.rs` makes the apps with `ng new --defaults` (`--minimal`
has no test runner), installs them, adds a spec with a failing test, then runs everything
through the engine's commands. Vitest: Angular 22.2 (`@angular/build:unit-test`, Vitest 5);
Karma: Angular 20.3 (`@angular/build:karma`, Karma 6.4) in the Playwright Chromium 153.

2026-11-03, same VM, js-debug 1.140.0, Node.js 22.23.4, fresh apps; one run each (the runs
while developing were within 0.5 s of these):

| Step                                                                         | Time            |
| ---------------------------------------------------------------------------- | --------------- |
| `ng new` (Angular 22 / 20, without installing)                               | 6.4 s / 1.5 s   |
| `npm install` (Angular 22 / 20)                                              | 14.4 s / 22.3 s |
| Discovery (the builder read in `angular.json`, 2 spec files)                 | 4–5 ms          |
| `ng test` (Vitest under the builder), 4 tests, JSON report                   | 4.6–5.0 s       |
| `ng test` of one test (`--include`, `--filter`)                              | 3.3–3.6 s       |
| Debugged `ng test`: breakpoint in the `.spec.ts` file hit, from the start    | 5.6–6.3 s       |
| Debugged `ng test` to its end (stop held 5.5 s)                              | 11.2–11.9 s     |
| `ng test` (Karma, headless Chrome), 4 tests                                  | 4.3–4.7 s       |
| Debugged Karma: `server started at` printed (`--no-browsers`)                | 2.9–3.0 s       |
| Debugged Karma: Chrome launched by js-debug → breakpoint in the spec hit     | 1.6–1.8 s       |
| Debugged Karma to its end (stop held 35 s, past the 30 s inactivity timeout) | 40.0 s          |

Most of a run is the builder's bundle (about 2 s) and Vitest's or Karma's start; the debugger
adds about 1.5 s for Vitest (js-debug attaching to `ng` and to Vitest's worker). On an Angular
19 app (`@angular-devkit/build-angular:karma`, webpack), Karma's start takes 12 s (webpack
build), the breakpoint is hit 2.7 s after Chrome's launch.

## Diagrams (issue #54)

```bash
# typescript-language-server with the pinned TypeScript (see above); with
# BAKU_RECORD_DIAGRAMS=<file>, the answers become the fixture of the UI tests:
BAKU_TOOLS_DIR=/tmp/baku-tools BAKU_TOOLS_DOWNLOAD=1 \
  cargo test -p baku-core --test diagrams_typescript -- --nocapture
```

The integration test (`crates/baku-core/tests/diagrams_typescript.rs`) asks what the class and
usage diagrams ask on a temporary project of two files (an interface, an abstract class, two
subclasses; two functions): the server declares `callHierarchyProvider` and no
`typeHierarchyProvider`, document symbols, `implementation` of a base class (itself first, then
its subclasses), `definition` of each name of the base lists, `prepareCallHierarchy`, incoming
and outgoing calls (items sent back with the engine's `path`), references.

2026-11-03, same VM, typescript-language-server 6.0.2 with TypeScript 6.0.3, Node.js 22.23.4,
debug build; three runs:

| Request                                         | Time        |
| ----------------------------------------------- | ----------- |
| `documentSymbol`, first request (loads project) | 0.87–2.18 s |
| `implementation` of a class                     | 17–62 ms    |
| `definition` of a base name                     | 2–22 ms     |
| `prepareCallHierarchy`                          | 1–50 ms     |
| `callHierarchy/incomingCalls` / `outgoingCalls` | 3–36 ms     |
| `references` of an interface method (two files) | 71–116 ms   |

Roslyn LS was not measured (no .NET 10 runtime on the VM): the C# side is tested with the demo
server, which answers in Roslyn's shapes.

Layout (dagre 3.1.1 in Node.js 22, as in the worker; synthetic trees, nodes 180 × 44), three
runs each:

| Graph                               | Time       |
| ----------------------------------- | ---------- |
| 50 nodes in 5 groups                | 75–134 ms  |
| 220 nodes in 10 groups (fold limit) | 376–425 ms |
| 220 nodes, no group                 | 89–108 ms  |
| 600 nodes, no group                 | 203–408 ms |
| 1 000 nodes, no group               | 381–474 ms |

Compound layouts (groups) cost about four times as much: above 220 nodes the biggest groups are
folded (one node each, unfolded on demand) and the drawing only renders what is in view. The
layout runs in the worker: the window stays responsive meanwhile, a newer layout stops the older.

## Audit of 2026-11-07

Same VM and method as the baseline above (`scripts/bench.mjs`, demo mode, median of 5 starts).
Between 2026-11-02 and 2026-11-07 many features landed (scratches, Aspire, previews, npm, Rust
and C/C++, T4…); the audit measured what they cost and fixed the regressions.

| Metric                          | Baseline 11-02 | Before the audit | After the audit |
| ------------------------------- | -------------- | ---------------- | --------------- |
| First contentful paint          | 76 ms          | 84 ms            | 56 ms           |
| Cold start → start page painted | 232 ms         | 453 ms           | 357 ms          |
| First file opened (Monaco)      | 611 ms         | 717 ms           | 580 ms          |
| 50 000-line file opened         | 1.25 s         | 1.24 s           | 1.13 s          |
| Keystroke-to-paint p95          | 26 ms          | 27.7 ms          | 25.5 ms         |
| Frame work per key p95          | 5.7 ms         | 7.8 ms           | 6.5 ms          |
| Explorer of 100 projects        | 76 ms          | 125 ms           | 84 ms           |
| JavaScript loaded at start-up   | —              | 2.21 MB          | 1.53 MB         |

**Found and fixed**

1. **Lazy libraries in the start-up chunk.** The "app" code-splitting group takes the
   dependencies of the modules it captures (rolldown's default): the terminal's sessions, the
   Markdown renderer and Mermaid's theme, shared by two lazy views each, dragged xterm.js,
   markdown-it, d3, dagre-d3-es and lodash-es into start-up (≈ 370 KB). They are now out of the
   group (`LAZY_LIBRARY_USERS` in `vite.config.ts`).
2. **Two unused UI languages parsed at start-up** (≈ 300 KB). French, the reference, stays
   bundled; English and Serbian are loaded by `loadLanguage` before the first render and when
   the user picks another (`i18n/languages.ts`, `engine.ts`). Since December 2026 French is
   loaded the same way (≈ 240 KB, start-up 1.71 → 1.47 MB): only its type is the reference, the
   engine falls back on the last texts loaded, and `extendLanguage` adds the French texts of the
   editor and of the .NET Framework diagnostic when those lazy parts load. The reference became
   English later the same month (`locales/en` defines the keys): the split moved with it, so
   English, the fallback language, is the one whose editor and diagnostic texts load lazily.
3. **Monaco pulled into start-up** by the T4 store importing an editor module: the store now
   reports the errors through `lib/t4Errors.ts`, which the editor reads.
4. **A budget**: `scripts/check-bundle.mjs` fails the build when start-up loads more than
   1.7 MB of JavaScript, so that such a regression cannot pass unnoticed again.
5. **clangd**: precompiled headers back on disk (its default) and `--malloc-trim` on Linux, for a
   smaller resident memory.

**Where the remaining start-up time goes** (CPU profile of a cold start): about 110 ms of
JavaScript in all (parsing and compiling included), the rest is the chain of chunk loads (entry →
app → engine → language). The demo engine (`demo*.js`, ≈ 600 KB of simulated workspaces) is on
that chain in the benchmark only: the desktop app loads `tauri.ts` instead, so the real start-up
is shorter than the measure.

**Recommendations, by expected gain**

| #   | What                                                                                                                                                                                                           | Gain                                  | Effort |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------ |
| 1   | Stop the language servers of background tabs after a few idle minutes (Roslyn LS often holds 0.5–1.5 GB, rust-analyzer and clangd hundreds of MB), restarted on the next request; a setting with the delay     | Memory: by far the largest            | Medium |
| 2   | Measure the desktop app itself before each release (WebView2 on Windows: private bytes of Baku and its children, start-up to start page), as ADR 0008 plans, with a script reading the process tree            | Visibility                            | Small  |
| 3   | Engine benchmark in release on every perf run (`cargo run --release --example bench`): not re-run in this audit (disk space of the VM), the engine's hot paths did not change                                  | Regression safety                     | Small  |
| 4   | Lazy-load the views of the start page's side features (recents with Git status, updates) after the first paint (`requestIdleCallback`)                                                                         | 20–40 ms at start-up                  | Small  |
| 5   | `motion`: `LazyMotion` with `domMax` (layout animations are used: `layoutId`, `layout`) and `m.*` components                                                                                                   | ≈ 30 KB of start-up JavaScript        | Small  |
| 6   | Help texts (≈ 680 KB of source in three languages, already lazy with the help window): one chunk per language, as the UI texts                                                                                 | Help window opens faster, less memory | Small  |
| 7   | Rust side: `cargo bloat` on the release binary to find the largest dependencies; `panic = "abort"` would shrink it, once checked that no thread relies on unwinding (`catch_unwind`, poisoned locks recovered) | Binary size                           | Medium |
