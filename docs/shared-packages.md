# Shared Bestiaire packages — inventory and extraction plan

Baku must start on stable shared packages instead of new copies. This document records what
exists today in the suite (inventory of 2026-11-02) and the proposed extraction, which is
done as a **prior migration** with its own issues in each repository concerned.

Today the suite shares code **by copy** ("repris de … : corriger ensemble"). Inkoi's ADR 0001
chose autonomous `bestiaire-*` modules ready to be extracted, and a shared repository later.
Connectors and the log engine are the first candidates for that shared repository.

## 1. Connectors

### 1.1 What exists

| Connector  | Inkoi (`crates/notylus-connectors`)                                                                                                                                                                                                                                                                                                                                                                    | Gitsune                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Jira       | **Read-only, broad**: issues (batched `key in (…)` with retry dropping missing keys), JQL search (Cloud `/rest/api/3/search/jql` + `nextPageToken`, DC `/rest/api/2/search` + `startAt`), saved filters, boards, mentions (ADF), refs / keys from URLs. Auth: anonymous, Basic (Cloud email + API token / DC user + password), Bearer (DC PAT); several sites. 23 tests, 15 against a local HTTP mock. | **Not merged**: branch `claude/jolly-turing-klsrc2` (`src-tauri/src/jira.rs`, "repris d'Inkoi"): a subset (batched issues, "my open issues", connection test) with **coded errors**, an **explicit deployment choice** (Cloud / Server) instead of guessing from the host, URL normalisation, status category for colours. On `main`, Jira is only a link rule (`src/lib/links.ts`).                         |
| Confluence | Favourite / watched pages through CQL (Cloud and DC), pages by id, changes, watch / unwatch. **Metadata only**: no page body, no storage format ↔ Markdown conversion. Shares `Deployment` / `JiraAuth` with Jira. 15 tests.                                                                                                                                                                           | —                                                                                                                                                                                                                                                                                                                                                                                                            |
| Webhooks   | `post` only, SSRF guard (`notylus-net`), 15 s timeout, no signing, no retry. 2 tests.                                                                                                                                                                                                                                                                                                                  | —                                                                                                                                                                                                                                                                                                                                                                                                            |
| GitHub     | **None** (planned: Inkoi ROADMAP C3, ADR 0001 `bestiaire-github`).                                                                                                                                                                                                                                                                                                                                     | **Rich** (`src-tauri/src/providers/github*.rs`): GitHub Enterprise Server, scope diagnosis, repositories, PRs with reviews and checks (GraphQL), issues (GraphQL reads, REST writes), Projects v2, PR review (files, viewed state, comments, submit / reply / resolve), org PRs, Copilot agent tasks. **PAT only** (no device flow), no retry / rate-limit handling, JSON-parsing tests only (no HTTP mock). |

Neither implementation handles **429 / Retry-After**, OAuth 3LO, Jira writes (transition,
comment, assign, worklog) or Confluence page bodies.

### 1.2 Deviation from the specification

- The spec says Gitsune has a less advanced Jira connector and Inkoi an early GitHub connector.
  In fact Gitsune's Jira connector is an unmerged port **of Inkoi's**, and the only GitHub
  connector of the suite is **Gitsune's**.
- Consequence: the shared Jira / Confluence / Webhooks crates start from **Inkoi**, plus
  Gitsune's coded errors, explicit deployment and URL normalisation; the shared GitHub crate
  starts from **Gitsune's providers**, plus OAuth device flow, retry and rate limits, and HTTP
  mock tests in Inkoi's style.

### 1.3 Proposed packages

| Package                       | Content                                                                                                                                                                                 | From                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `bestiaire-net` (Rust)        | One `reqwest` 0.13 client builder (rustls, user agent from `AppIdentity`, timeouts), SSRF guard (opt-out for DC on the local network), retry with backoff + `Retry-After`, coded errors | `notylus-net`, Gitsune `providers/mod.rs`                        |
| `bestiaire-secrets` (Rust)    | `SecretStore`, keyring with cache, memory store                                                                                                                                         | Inkoi (already generic)                                          |
| `bestiaire-connectors` (Rust) | `Connector` trait, manifest, registry; modules `atlassian` (shared site / auth / deployment), `jira`, `confluence`, `webhook`, `github`                                                 | Inkoi + Gitsune                                                  |
| `@bestiaire/connectors` (TS)  | Types of the Rust contract, key / reference parsing (`PROJ-123`, `#42`, Confluence URLs), hover card data model; no app-specific UI                                                     | Inkoi `src/lib/{jira,confluence}.ts`, Gitsune `src/lib/links.ts` |

Prerequisites in the source repositories (one issue each):

- Inkoi: move `notion/` and `google_calendar/` out of the connectors crate (Notion depends on
  `notylus-core`); replace French error strings with codes; remove the hard-coded
  `if id == "confluence"` token borrowing (`src-tauri/src/commands.rs`).
- Gitsune: move providers off `gitsune_core::Error` / `Account` coupling onto the shared error
  and auth types; upgrade `reqwest` 0.12 → 0.13 (Tauri already pulls 0.13); decide the fate of
  the unmerged Jira branch.
- Both: align the Linux `keyring` features (`linux-native-sync-persistent` + `crypto-rust`).

## 2. Log engine (Loginu, formerly Loggy)

### 2.1 What exists

- `crates/loginu-core` (~12k lines) has no Tauri / tokio / HTTP dependency. Parsing is
  incremental (`Source::feed`, private), but every `Source` is tied to a path; process output
  can only be fed through a global static registry (`stream.rs`, `STREAMS`).
- Formats: Serilog, NLog, log4net, Microsoft.Extensions.Logging console (regex profiles in
  **TypeScript**, `src/lib/presets.ts`), JSON / CLEF (with `@mt` rendering), pino, GELF, Docker,
  log4j XML, W3C, syslog, logfmt, CRI, journald.
- **Missing for an IDE**: npm / Angular CLI, MSBuild / `dotnet build`, `tsc` output; ANSI colour
  rendering (ANSI is only stripped); clickable `file:line` (recognised in `src/lib/syntax.ts`
  but not clickable); folding of stack traces inside an entry.
- UI: `LogTable.tsx` is tightly coupled to Loginu's stores, docking and AI. Pure helpers are
  reusable: `lib/rules.ts`, `lib/syntax.ts`, `lib/spans.ts`, `lib/text.ts` (minus i18n).

### 2.2 Proposed packages

| Package                      | Content                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bestiaire-logparse` (Rust)  | `parser`, `formats`, `level`, `time`, `encoding`, `detect` from `loginu-core`; a public byte-oriented `LineDecoder` (`push(&[u8]) -> Vec<Entry>`, `flush()`); `detect_format_bytes`; single-entry query matching; **built-in profiles moved from `presets.ts` to Rust** (one source of truth); ANSI stripped before parsing with colour spans kept; new profiles npm / Angular CLI / MSBuild / tsc |
| `@bestiaire/log-render` (TS) | Stateless `<LogLines>` (react-virtual) with `onPathClick`, `<SyntaxText>` with settings as props, ANSI renderer, level tones and CSS on theme variables                                                                                                                                                                                                                                            |

Prerequisites in Loginu (one issue each): split `Source` into decoder + file / stream reader;
remove the global statics (`STREAMS`, `progress`); move profiles to Rust with a single level
table; extract the stateless rendering components out of `LogTable` / `SyntaxText` /
`FilterBar`. `loginu-core` then depends on `bestiaire-logparse`.

## 3. UI foundations and AI layer

Copied into Baku at the start (M0), with a provenance header, and extracted later when two
apps share the same split (Inkoi ADR 0001). Best source per foundation:

| Foundation                                   | Best source                                                                      | Notes                                                                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| AI providers                                 | Inkoi `crates/bestiaire-ai` (extracted from Gitsune `ae2c599`, no Tauri)         | Gitsune remains the reference for the UI (`AiSettings`, `AiWritePanel`, `store/assist.ts`)                   |
| Secrets                                      | Inkoi `crates/bestiaire-secrets`                                                 |                                                                                                              |
| i18n engine                                  | Inkoi `src/bestiaire/i18n/` (`createI18n`)                                       | Locales FR / EN / SR as Gitsune                                                                              |
| Themes                                       | Gitsune `themes.css` / `themes.ts` / `useTheme.ts` + WCAG test                   | Add Makeneko's VS palettes; Baku adds lavender `#9B7BEA` palettes and `--syn-*` / semantic token colours     |
| Docking                                      | Makeneko `lib/docking.ts` (latest fixes) + Loginu `PanelsMenu`, legacy migration | The two copies diverged (317-line diff): merge                                                               |
| Select / Combobox, listbox                   | Gitsune (identical in Gitsune, Makeneko, Loginu)                                 |                                                                                                              |
| Menu, Modal, confirm                         | Inkoi `src/bestiaire/` (focus trap, keyboard, `askConfirm`)                      |                                                                                                              |
| Tooltips                                     | Loginu `TooltipLayer`                                                            |                                                                                                              |
| Toasts, notification centre                  | Gitsune `store/toasts.ts` + Makeneko `lib/notify.ts`                             |                                                                                                              |
| Shortcuts                                    | Makeneko `lib/shortcuts.ts` (newest)                                             |                                                                                                              |
| Help F1, release notes, translated changelog | Gitsune `src/help/`, `lib/releaseNotes.ts`, `src/help/changelog/`                | Makeneko's `TourDialog` for the first start                                                                  |
| Command palette                              | Gitsune `CommandPalette.tsx`                                                     |                                                                                                              |
| Updater                                      | Gitsune `src-tauri/src/updater.rs` (site manifest, SHA-256, minisign)            | Site address to settle: `bestiaire-apps.runasp.net` (code) vs `mrbiggleux.github.io/bestiaire` (site README) |
| Backend contract, `check-bundle`, chunking   | Gitsune                                                                          |                                                                                                              |
| Release-please, publication                  | Gitsune (`release.yml`, `scripts/publication.mjs`)                               |                                                                                                              |
| Screenshots                                  | Makeneko `scripts/screenshots.mjs` (Playwright, demo mode, 1440 × 900)           |                                                                                                              |
| File-type icons                              | —                                                                                | Material Icon Theme subset (MIT), not Gitsune's tinted Lucide shapes                                         |

## 4. Repository layout

Decided in [ADR 0004](adr/0004-shared-packages-in-bestiaire.md): `crates/bestiaire-*` and
`packages/*` in the `bestiaire` repository, consumed as a git submodule.

## 5. Migration order

1. `bestiaire`: workspace skeleton (Cargo + packages, CI job `kit`), `bestiaire-secrets`,
   `bestiaire-net`.
2. `bestiaire-connectors` (Jira, Confluence, Webhooks from Inkoi; GitHub from Gitsune) and
   `@bestiaire/connectors`; Inkoi then Gitsune switch to them.
3. `bestiaire-logparse` and `@bestiaire/log-render` (prerequisite refactors in Loginu first);
   Loginu switches to them.
4. Baku consumes the packages from M2 (output panels) and v1 (connectors).
