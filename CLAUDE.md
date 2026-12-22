# Baku — notes for agents

Free, fast, local-first IDE for .NET and web development: Tauri 2 + React 19 / TypeScript
(Vite) + Rust core, plus a .NET sidecar for the solution model. Member of the **Bestiaire**
suite; Gitsune is the reference for common conventions. Specification:
[docs/specification.md](docs/specification.md), review and decisions:
[docs/spec-review.md](docs/spec-review.md), [docs/adr/](docs/adr/README.md).

## Languages

- **Everything in the repository is in English** (code, comments, commits, issues, PRs, README,
  docs), except translated resources: UI texts in English (typed reference: `locales/en` defines
  the keys, French and Serbian must provide them all), French and Serbian (Latin) under
  `src/i18n/locales/`, help under `src/help/`, release notes translated in
  `src/help/changelog/` (English is CHANGELOG.md, written by release-please; on the release PR,
  `npm run changelog:translations -- --write` adds the skeletons to translate).
- The author learns React: a few "React tip: …" comments are welcome.

## Code organisation

- **Core**: `crates/baku-core` (no Tauri, testable and benchmarkable alone). Tauri commands:
  `src-tauri/src/`. Errors are structured `{ code, subject?, detail? }` (`baku_core::Error`),
  translated by the UI.
- **UI**: `src/` (zustand, @tanstack/react-virtual, motion, lucide-react). Contract UI ↔ engine:
  `src/lib/backend/index.ts` + `src/lib/types.ts`; keep `tauri.ts`, `demo.ts` and the Rust
  commands (`src-tauri/src/commands.rs`, `generate_handler!`) aligned. Rust types are
  serialised in camelCase (enums in kebab-case). No `invoke` outside `backend/tauri.ts` (ESLint).
- `npm run dev` runs the UI in a browser with the demo engine (simulated workspaces): use it
  for development and screenshots. `npm run build` also checks the split
  (`scripts/check-bundle.mjs`): the engines, loaded by `await import`, must only depend on
  types and on modules excluded from the "app" chunk (`vite.config.ts`).
- Shared Bestiaire packages (connectors, log engine) come from the `bestiaire` repository as a
  git submodule `vendor/bestiaire` (ADR 0004; `git submodule update --init` after a clone). Fix
  them there, never in a copy or in the submodule, then bump it (`build(kit): …`). Rust: `path`
  dependencies, the kit excluded from the Cargo workspace; TypeScript: alias `@bestiaire/*`.
  The kit is public: clones and CI read it without a token ("Bestiaire kit" in
  `docs/ARCHITECTURE.md`).
- Tasks and builds: processes in `baku_core::process` (output decoded by `bestiaire-logparse`,
  kill tree), output channels per main tab (`store/output.ts`); a new kind of run goes through
  `useOutput.getState().run`.
- Code taken from another app of the suite carries a provenance header
  ("From Gitsune `<commit>`; differences: …"); the provenance table is in `docs/ARCHITECTURE.md`.

## Rules

- **Colours**: never hard-coded in a component; palettes are CSS variables in
  `src/styles/themes.css` (list in `src/lib/themes.ts`), syntax colours `--syn-*`.
- **Lists**: always `Select` / `Combobox`, never native `<select>` / `<datalist>` (ESLint).
- **Accessibility**: keyboard-only operation, visible focus, "reduce motion" respected, high
  contrast themes, WCAG 2.2 AA.
- **Secrets**: tokens only in the OS keychain (`keyring`), never in a file, never sent to the UI.
- **Licences**: every bundled or downloaded component is listed in
  [docs/licenses.md](docs/licenses.md) before use; nothing restricted to Microsoft or
  JetBrains products (vsdbg, C# Dev Kit excluded). Baku is MIT (ADR 0024): nothing under
  GPL, AGPL or EPL is linked, bundled or copied, only started as a separate process. The code
  Baku writes in the user's projects is covered by `EXCEPTIONS.md` (no notice, no attribution): a
  new kind of generated code must fit it.
- **Help**: a new visible feature updates its F1 help topic in the three languages.
- **Screenshots**: every finished visible feature gets a screenshot (`docs/screenshots/`, demo mode).

## Performance

Targets in specification §11 and ADR 0008. Heavy work off the UI thread and cancellable; long
lists virtualised; rows in `memo` with stable props; narrow zustand selectors; heavy views
loaded with `React.lazy`; Monaco, the sidecar and language servers are never on the start-up path.

## Checks

```bash
npm run format:check && npm run lint && npm run typecheck && npm test
```

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

Under Linux, `src-tauri` needs `dist/` (`mkdir -p dist && touch dist/index.html`) and the
WebKitGTK development packages.

## GitHub and CI

- Issues and epics on GitHub (no Project board). PR titles and commits in Conventional Commits.
- **Public repository**, maintained by its author alone (CONTRIBUTING.md): nothing private in a
  file, a commit message, an issue or an Actions log (secret, internal host name, personal path,
  name of a real solution); fixtures and screenshots use fictitious names (Contoso, Acme).
- **CI** (`ci.yml`): every PR that is not a draft runs the checks above on Linux, the core's tests
  on Windows and macOS, and the .NET tests; nothing on `main`. Still verify locally before a push,
  group commits in one push, never push an empty commit.
- **Releases** (`release.yml`): release-please on `main`; merging its PR compiles, signs and
  publishes the installers (`docs/SIGNATURE.md`). Secrets live in the `release` environment, never
  in a step that runs the code of the dependencies. Actions are pinned by SHA.
- Installers: Windows, Linux and macOS Apple Silicon only; never macOS Intel nor universal.
