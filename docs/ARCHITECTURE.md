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
crates/baku-core/    Rust engine, no Tauri: workspace, solution parsing, search, tasks
src-tauri/           Tauri commands, plugins, window
vendor/bestiaire/    shared Bestiaire packages (git submodule, ADR 0004) — to come
dotnet/              .NET workspace host (sidecar) — to come (#15)
```

## Provenance

Code taken from other apps of the suite (copied with a provenance header until it moves to the
shared packages).

| Module                                                                                   | From                                                           | Differences                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/check-bundle.mjs`, `vite.config.ts` chunking, ESLint and Prettier configuration | Gitsune `ae9906a`                                              | English messages, Tauri import restricted to `backend/tauri.ts`                                                                                                              |
| Backend contract pattern (`src/lib/backend/`)                                            | Gitsune `ae9906a`                                              | —                                                                                                                                                                            |
| i18n engine `src/i18n/engine.ts` (`createI18n`, typed keys, plurals)                     | Inkoi `d5ddf2a` (`src/bestiaire/i18n/`)                        | English comments; in `src/i18n/` until the shared packages exist                                                                                                             |
| `src/i18n/{index,languages,errors}.ts`, `i18n.test.ts`                                   | Gitsune `ae9906a`, Inkoi `d5ddf2a`                             | Built on `createI18n`; language in the settings store; `describeError(error, t)` with a short variant without subject (`errors.bare`)                                        |
| `src/store/settings.ts`                                                                  | Gitsune `ae9906a`, Makeneko `08ae795`                          | Appearance and general fields only; `textScale`, `strongFocus` from Makeneko; IDE row heights; key `baku.settings`                                                           |
| `src/styles/themes.css`, `src/lib/themes.ts`, `themeName.ts`, `themes.test.ts`           | Gitsune `ae9906a`, Makeneko `08ae795` (Visual Studio palettes) | Baku lavender palettes; `--syn-*` extended to TextMate scopes and `--editor-*` chrome in every palette; no `--source-*`; tests of every variable and of the editor contrasts |
| `src/hooks/useTheme.ts`                                                                  | Gitsune `ae9906a`, Makeneko `08ae795`                          | `data-focus`, `data-density`, text size through `backend.setZoom`                                                                                                            |
| `src/styles/app.css` (base rules)                                                        | Gitsune `ae9906a`, Makeneko `08ae795`                          | Generic rules only; stronger focus and forced colours from Makeneko                                                                                                          |
