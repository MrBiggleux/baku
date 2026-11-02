# Third-party licences

Every component Baku bundles, downloads or launches is listed here **before** it is used.
Rule (specification §9): only licences that allow free redistribution and use outside
Microsoft and JetBrains products. Re-check the licence of the exact pinned version on every
upgrade.

Status legend: ✅ allowed · ⚠️ allowed with conditions · ⛔ excluded · 🔎 to verify.

## Bundled in the installer

| Component                                                    | Use                                   | Licence           | Status | Notes                                                                                            |
| ------------------------------------------------------------ | ------------------------------------- | ----------------- | ------ | ------------------------------------------------------------------------------------------------ |
| Tauri 2                                                      | Shell                                 | MIT / Apache-2.0  | ✅     |                                                                                                  |
| React 19                                                     | UI                                    | MIT               | ✅     |                                                                                                  |
| Monaco Editor 0.57.0                                         | Editor (ADR 0001)                     | MIT               | ✅     | Its dependencies marked 14.0.0 (MIT) and DOMPurify 3.4.15 (Apache-2.0 or MPL-2.0, Apache chosen) |
| vscode-textmate 9.3.2, vscode-oniguruma 2.0.1                | Lexical highlighting (ADR 0002)       | MIT               | ✅     | Oniguruma itself (in the WASM): BSD-2-Clause                                                     |
| tm-grammars 1.32.22 (Shiki's grammar collection)             | TextMate grammars                     | MIT + per grammar | ✅     | Only the grammars listed in [TextMate grammars](#textmate-grammars) are bundled                  |
| Material Icon Theme 5.40.0 (150 SVG subset, `npm run icons`) | File-type icons                       | MIT               | ✅     | Licence in `public/file-icons/LICENSE`; attribution in About                                     |
| xterm.js                                                     | Terminal                              | MIT               | ✅     |                                                                                                  |
| portable-pty (wezterm)                                       | PTY                                   | MIT               | ✅     |                                                                                                  |
| roxmltree                                                    | `.slnx` and project files in the core | MIT / Apache-2.0  | ✅     |                                                                                                  |
| grep, ignore, globset (ripgrep crates)                       | Search                                | MIT / Unlicense   | ✅     |                                                                                                  |
| markdown-it or micromark + GFM                               | Markdown preview                      | MIT               | ✅     |                                                                                                  |
| Mermaid                                                      | Diagrams                              | MIT               | ✅     |                                                                                                  |
| Microsoft.VisualStudio.SolutionPersistence                   | sln / slnx in the sidecar             | MIT               | ✅     |                                                                                                  |
| Microsoft.Build.Locator                                      | MSBuild from the installed SDK        | MIT               | ✅     | MSBuild itself is not redistributed                                                              |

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

## Downloaded on first use (ADR 0003)

| Component                                                              | Use                           | Licence                           | Status | Notes                                                                                                     |
| ---------------------------------------------------------------------- | ----------------------------- | --------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| Roslyn Language Server (`Microsoft.CodeAnalysis.LanguageServer.<rid>`) | C#                            | MIT (nuget.org 5.0.0-1.25277.114) | 🔎     | Current builds come from the public `vs-impl` Azure DevOps feed: check the licence of each pinned version |
| typescript-language-server                                             | TS / JS                       | MIT                               | ✅     | Runs on the system Node.js                                                                                |
| TypeScript (tsserver)                                                  | TS / JS                       | Apache-2.0                        | ✅     | Prefer the workspace's own `node_modules/typescript`                                                      |
| vscode-langservers-extracted                                           | HTML / CSS / JSON             | MIT                               | ✅     |                                                                                                           |
| @angular/language-server                                               | Angular templates (v1.x)      | MIT                               | ✅     |                                                                                                           |
| netcoredbg                                                             | .NET debugging (v1)           | MIT                               | ✅     | 3.2.0 ships linux-amd64, linux-arm64, osx-arm64, win64                                                    |
| vscode-js-debug (`js-debug-dap`)                                       | Node / browser debugging (v1) | MIT                               | ✅     |                                                                                                           |
| dotnet-counters, dotnet-trace, dotnet-gcdump                           | Profiling (v1.x / v2)         | MIT                               | ✅     |                                                                                                           |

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
