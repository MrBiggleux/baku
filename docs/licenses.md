# Third-party licences

Every component Baku bundles, downloads or launches is listed here **before** it is used.
Rule (specification §9): only licences that allow free redistribution and use outside
Microsoft and JetBrains products. Re-check the licence of the exact pinned version on every
upgrade.

Status legend: ✅ allowed · ⚠️ allowed with conditions · ⛔ excluded · 🔎 to verify.

## Bundled in the installer

| Component                                                                                         | Use                                                   | Licence           | Status | Notes                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tauri 2                                                                                           | Shell                                                 | MIT / Apache-2.0  | ✅     |                                                                                                                                                                                              |
| React 19                                                                                          | UI                                                    | MIT               | ✅     |                                                                                                                                                                                              |
| Monaco Editor                                                                                     | Editor (ADR 0001)                                     | MIT               | ✅     |                                                                                                                                                                                              |
| vscode-textmate, vscode-oniguruma                                                                 | Lexical highlighting (ADR 0002)                       | MIT               | ✅     | Oniguruma itself: BSD-2-Clause                                                                                                                                                               |
| TextMate grammars                                                                                 | Highlighting                                          | per grammar       | 🔎     | Take them from MIT repositories (VS Code built-ins, dotnet/razor, vscode-csharp); record each one below                                                                                      |
| Material Icon Theme 5.40.0 (150 SVG subset, `npm run icons`)                                      | File-type icons                                       | MIT               | ✅     | Licence in `public/file-icons/LICENSE`; attribution in About                                                                                                                                 |
| xterm.js                                                                                          | Terminal                                              | MIT               | ✅     |                                                                                                                                                                                              |
| portable-pty (wezterm)                                                                            | PTY                                                   | MIT               | ✅     |                                                                                                                                                                                              |
| roxmltree                                                                                         | `.slnx` and project files in the core                 | MIT / Apache-2.0  | ✅     |                                                                                                                                                                                              |
| grep, ignore, globset (ripgrep crates)                                                            | Search                                                | MIT / Unlicense   | ✅     |                                                                                                                                                                                              |
| markdown-it or micromark + GFM                                                                    | Markdown preview                                      | MIT               | ✅     |                                                                                                                                                                                              |
| Mermaid                                                                                           | Diagrams                                              | MIT               | ✅     |                                                                                                                                                                                              |
| Microsoft.VisualStudio.SolutionPersistence                                                        | sln / slnx in the sidecar                             | MIT               | ✅     |                                                                                                                                                                                              |
| Microsoft.Build.Locator                                                                           | MSBuild from the installed SDK                        | MIT               | ✅     | MSBuild itself is not redistributed                                                                                                                                                          |
| ------------------------------------------                                                        | -------------------------------------                 | ----------------  | ------ | -------------------------------------------------------------------------------------------------------                                                                                      |
| Material Icon Theme (SVG subset)                                                                  | File-type icons                                       | MIT               | ✅     | Attribution in About and here                                                                                                                                                                |
| reqwest (rustls)                                                                                  | Updates: manifest and download                        | MIT / Apache-2.0  | ✅     | rustls: Apache-2.0 / ISC / MIT                                                                                                                                                               |
| semver, sha2, base64                                                                              | Updates: versions, SHA-256 digest                     | MIT / Apache-2.0  | ✅     |                                                                                                                                                                                              |
| minisign-verify                                                                                   | Updates: installer signature                          | MIT               | ✅     |                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------        | -------------------------------------                 | ----------------  | ------ | -------------------------------------------------------------------------------------------------------                                                                                      |
| xterm.js: `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `@xterm/addon-web-links` 0.12.0        | Terminal                                              | MIT               | ✅     | Loaded with the first terminal (lazy chunk)                                                                                                                                                  |
| portable-pty 0.9.0 (wezterm)                                                                      | PTY (ConPTY on Windows)                               | MIT               | ✅     | With its MIT dependencies (filedescriptor, serial2, shell-words…)                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | -------------------------------------                 | ----------------  | ------ | -----------------------------------------------------------------------------------------------------------------------------                                                                |
| grep-matcher 0.1.9, grep-regex 0.1.14, grep-searcher 0.1.17, ignore 0.4, globset (ripgrep crates) | Find in files, explorer                               | MIT / Unlicense   | ✅     | Transitive: encoding_rs (MIT or Apache-2.0, and BSD-3-Clause for the WHATWG data), encoding_rs_io, memmap2 (MIT / Apache-2.0)                                                                |
| ------------------------------------------------------------                                      | -------------------------------------                 | ----------------- | ------ | ------------------------------------------------------------------------------------------------                                                                                             |
| Monaco Editor 0.57.0                                                                              | Editor (ADR 0001)                                     | MIT               | ✅     | Its dependencies marked 14.0.0 (MIT) and DOMPurify 3.4.15 (Apache-2.0 or MPL-2.0, Apache chosen)                                                                                             |
| vscode-textmate 9.3.2, vscode-oniguruma 2.0.1                                                     | Lexical highlighting (ADR 0002)                       | MIT               | ✅     | Oniguruma itself (in the WASM): BSD-2-Clause                                                                                                                                                 |
| tm-grammars 1.32.22 (Shiki's grammar collection)                                                  | TextMate grammars                                     | MIT + per grammar | ✅     | Only the grammars listed in [TextMate grammars](#textmate-grammars) are bundled                                                                                                              |
| notify 8.2.1                                                                                      | File watcher of the workspaces (live sync, #14 / #16) | CC0-1.0           | ✅     | Transitive: notify-types 2.2.0 (MIT / Apache-2.0), inotify 0.11 and inotify-sys 0.1 (ISC), kqueue (MIT), objc2-core-services (Zlib / Apache-2.0 / MIT), walkdir (Unlicense / MIT), mio (MIT) |

## TextMate grammars

Bundled from `tm-grammars` 1.32.22 (each one a lazy chunk, `src/editor/grammars.ts`); the
licence of each grammar comes from the package metadata and its `NOTICE`, checked by
`src/editor/editor.test.ts` (a grammar under another licence fails the test). Embedded
languages that are not listed (Java in XML, the many languages of Markdown code blocks) are
simply not highlighted: no other grammar is shipped.

| Grammars (tm-grammars name)                                                                                                                                         | Source                                            | Licence                                                                                                                                       | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| csharp, typescript, tsx, javascript, jsx, html, html-derivative, css, scss, less, json, jsonc, xml, markdown, sql, powershell, shellscript, docker, ini, angular-ts | microsoft/vscode built-in extensions              | MIT                                                                                                                                           | ✅     |
| razor (`.cshtml`, `.razor`)                                                                                                                                         | dotnet/razor                                      | MIT                                                                                                                                           | ✅     |
| angular-html (`*.component.html`)                                                                                                                                   | onivim/vscode-exthost (VS Code's html-derivative) | MIT                                                                                                                                           | ✅     |
| angular-expression, angular-template, angular-template-blocks, angular-let-declaration, angular-inline-template, angular-inline-style                               | angular/vscode-ng-language-service                | MIT                                                                                                                                           | ✅     |
| http (`.http`, `.rest`)                                                                                                                                             | Huachao/vscode-restclient                         | MIT                                                                                                                                           | ✅     |
| yaml, toml                                                                                                                                                          | textmate/yaml.tmbundle, textmate/toml.tmbundle    | TextMate bundle licence: "Permission to copy, use, modify, sell and distribute this software is granted", no warranty (README of each bundle) | ✅     |

Not available in tm-grammars and not shipped yet: a dedicated grammar for MSBuild files
(`.csproj`, `.props`, `.targets` and `.resx` use XML).

| ------------------------------------------------------------ | ------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Microsoft.VisualStudio.SolutionPersistence 1.0.52 | sln / slnx in the sidecar | MIT | ✅ | NuGet; in `dotnet/Directory.Packages.props` |

| Microsoft.Build.Locator 1.11.2 | MSBuild from the installed SDK | MIT | ✅  | MSBuild itself is not redistributed |
| ------------------------------ | ------------------------------ | --- | --- | ----------------------------------- |

## Build and tests only (never shipped)

| -------------------------------------------------- | ------------------------------------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------- |
| Microsoft.Build, Microsoft.Build.Framework 17.8.43 | Compile-time reference of the sidecar | MIT | ✅ | `ExcludeAssets="runtime"`: the SDK's own MSBuild is loaded at run time, never copied next to the host |
| xunit 2.9.3, xunit.runner.visualstudio 3.1.5 | Tests of the sidecar | Apache-2.0 | ✅ | |
| Microsoft.NET.Test.Sdk 18.0.1 | Tests of the sidecar | MIT | ✅ | |

The sidecar's JSON-RPC layer is hand-written (no StreamJsonRpc, Newtonsoft.Json or MessagePack).

## Downloaded on first use (ADR 0003)

| ---------------------------------------------------------------------- | ----------------------------- | --------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| Roslyn Language Server (`Microsoft.CodeAnalysis.LanguageServer.<rid>`) | C# | MIT (nuget.org 5.0.0-1.25277.114) | 🔎 | Current builds come from the public `vs-impl` Azure DevOps feed: check the licence of each pinned version |
| typescript-language-server | TS / JS | MIT | ✅ | Runs on the system Node.js |
| TypeScript (tsserver) | TS / JS | Apache-2.0 | ✅ | Prefer the workspace's own `node_modules/typescript` |
| vscode-langservers-extracted | HTML / CSS / JSON | MIT | ✅ | |
| @angular/language-server | Angular templates (v1.x) | MIT | ✅ | |
| netcoredbg | .NET debugging (v1) | MIT | ✅ | 3.2.0 ships linux-amd64, linux-arm64, osx-arm64, win64 |
| vscode-js-debug (`js-debug-dap`) | Node / browser debugging (v1) | MIT | ✅ | |
| dotnet-counters, dotnet-trace, dotnet-gcdump | Profiling (v1.x / v2) | MIT | ✅ | |

## Used if installed, never redistributed

| Component                                                      | Use                       | Status | Notes                                                                 |
| -------------------------------------------------------------- | ------------------------- | ------ | --------------------------------------------------------------------- |
| .NET SDK / MSBuild                                             | Build, Roslyn LS, sidecar | ✅     |                                                                       |
| Node.js, npm, pnpm, yarn                                       | Tasks, language servers   | ✅     |                                                                       |
| Visual Studio Build Tools (MSBuild for .NET Framework)         | Legacy builds             | ⚠️     | Launched, never bundled; the user's own Visual Studio licence applies |
| Shells (cmd, PowerShell, pwsh, Git Bash, WSL, bash, zsh, fish) | Terminal                  | ✅     |                                                                       |

## Excluded

| Component                                              | Reason                               |
| ------------------------------------------------------ | ------------------------------------ |
| vsdbg (Microsoft .NET debugger)                        | Licensed only for Microsoft products |
| C# Dev Kit                                             | Proprietary                          |
| JetBrains dotTrace / dotMemory, Visual Studio profiler | Proprietary                          |
