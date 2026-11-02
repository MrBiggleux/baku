# Third-party licences

Every component Baku bundles, downloads or launches is listed here **before** it is used.
Rule (specification §9): only licences that allow free redistribution and use outside
Microsoft and JetBrains products. Re-check the licence of the exact pinned version on every
upgrade.

Status legend: ✅ allowed · ⚠️ allowed with conditions · ⛔ excluded · 🔎 to verify.

## Bundled in the installer

| Component                                                                                  | Use                                   | Licence          | Status | Notes                                                                                                   |
| ------------------------------------------------------------------------------------------ | ------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Tauri 2                                                                                    | Shell                                 | MIT / Apache-2.0 | ✅     |                                                                                                         |
| React 19                                                                                   | UI                                    | MIT              | ✅     |                                                                                                         |
| Monaco Editor                                                                              | Editor (ADR 0001)                     | MIT              | ✅     |                                                                                                         |
| vscode-textmate, vscode-oniguruma                                                          | Lexical highlighting (ADR 0002)       | MIT              | ✅     | Oniguruma itself: BSD-2-Clause                                                                          |
| TextMate grammars                                                                          | Highlighting                          | per grammar      | 🔎     | Take them from MIT repositories (VS Code built-ins, dotnet/razor, vscode-csharp); record each one below |
| Material Icon Theme 5.40.0 (150 SVG subset, `npm run icons`)                               | File-type icons                       | MIT              | ✅     | Licence in `public/file-icons/LICENSE`; attribution in About                                            |
| xterm.js                                                                                   | Terminal                              | MIT              | ✅     |                                                                                                         |
| portable-pty (wezterm)                                                                     | PTY                                   | MIT              | ✅     |                                                                                                         |
| roxmltree                                                                                  | `.slnx` and project files in the core | MIT / Apache-2.0 | ✅     |                                                                                                         |
| grep, ignore, globset (ripgrep crates)                                                     | Search                                | MIT / Unlicense  | ✅     |                                                                                                         |
| markdown-it or micromark + GFM                                                             | Markdown preview                      | MIT              | ✅     |                                                                                                         |
| Mermaid                                                                                    | Diagrams                              | MIT              | ✅     |                                                                                                         |
| Microsoft.VisualStudio.SolutionPersistence                                                 | sln / slnx in the sidecar             | MIT              | ✅     |                                                                                                         |
| Microsoft.Build.Locator                                                                    | MSBuild from the installed SDK        | MIT              | ✅     | MSBuild itself is not redistributed                                                                     |
| Component                                                                                  | Use                                   | Licence          | Status | Notes                                                                                                   |
| ------------------------------------------                                                 | ------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Tauri 2                                                                                    | Shell                                 | MIT / Apache-2.0 | ✅     |                                                                                                         |
| React 19                                                                                   | UI                                    | MIT              | ✅     |                                                                                                         |
| Monaco Editor                                                                              | Editor (ADR 0001)                     | MIT              | ✅     |                                                                                                         |
| vscode-textmate, vscode-oniguruma                                                          | Lexical highlighting (ADR 0002)       | MIT              | ✅     | Oniguruma itself: BSD-2-Clause                                                                          |
| TextMate grammars                                                                          | Highlighting                          | per grammar      | 🔎     | Take them from MIT repositories (VS Code built-ins, dotnet/razor, vscode-csharp); record each one below |
| Material Icon Theme (SVG subset)                                                           | File-type icons                       | MIT              | ✅     | Attribution in About and here                                                                           |
| xterm.js                                                                                   | Terminal                              | MIT              | ✅     |                                                                                                         |
| portable-pty (wezterm)                                                                     | PTY                                   | MIT              | ✅     |                                                                                                         |
| roxmltree                                                                                  | `.slnx` and project files in the core | MIT / Apache-2.0 | ✅     |                                                                                                         |
| grep, ignore, globset (ripgrep crates)                                                     | Search                                | MIT / Unlicense  | ✅     |                                                                                                         |
| markdown-it or micromark + GFM                                                             | Markdown preview                      | MIT              | ✅     |                                                                                                         |
| Mermaid                                                                                    | Diagrams                              | MIT              | ✅     |                                                                                                         |
| Microsoft.VisualStudio.SolutionPersistence                                                 | sln / slnx in the sidecar             | MIT              | ✅     |                                                                                                         |
| Microsoft.Build.Locator                                                                    | MSBuild from the installed SDK        | MIT              | ✅     | MSBuild itself is not redistributed                                                                     |
| reqwest (rustls)                                                                           | Updates: manifest and download        | MIT / Apache-2.0 | ✅     | rustls: Apache-2.0 / ISC / MIT                                                                          |
| semver, sha2, base64                                                                       | Updates: versions, SHA-256 digest     | MIT / Apache-2.0 | ✅     |                                                                                                         |
| minisign-verify                                                                            | Updates: installer signature          | MIT              | ✅     |                                                                                                         |
| Component                                                                                  | Use                                   | Licence          | Status | Notes                                                                                                   |
| ------------------------------------------------------------------------------------------ | ------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Tauri 2                                                                                    | Shell                                 | MIT / Apache-2.0 | ✅     |                                                                                                         |
| React 19                                                                                   | UI                                    | MIT              | ✅     |                                                                                                         |
| Monaco Editor                                                                              | Editor (ADR 0001)                     | MIT              | ✅     |                                                                                                         |
| vscode-textmate, vscode-oniguruma                                                          | Lexical highlighting (ADR 0002)       | MIT              | ✅     | Oniguruma itself: BSD-2-Clause                                                                          |
| TextMate grammars                                                                          | Highlighting                          | per grammar      | 🔎     | Take them from MIT repositories (VS Code built-ins, dotnet/razor, vscode-csharp); record each one below |
| Material Icon Theme 5.40.0 (150 SVG subset, `npm run icons`)                               | File-type icons                       | MIT              | ✅     | Licence in `public/file-icons/LICENSE`; attribution in About                                            |
| xterm.js: `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `@xterm/addon-web-links` 0.12.0 | Terminal                              | MIT              | ✅     | Loaded with the first terminal (lazy chunk)                                                             |
| portable-pty 0.9.0 (wezterm)                                                               | PTY (ConPTY on Windows)               | MIT              | ✅     | With its MIT dependencies (filedescriptor, serial2, shell-words…)                                       |
| roxmltree                                                                                  | `.slnx` and project files in the core | MIT / Apache-2.0 | ✅     |                                                                                                         |
| grep, ignore, globset (ripgrep crates)                                                     | Search                                | MIT / Unlicense  | ✅     |                                                                                                         |
| markdown-it or micromark + GFM                                                             | Markdown preview                      | MIT              | ✅     |                                                                                                         |
| Mermaid                                                                                    | Diagrams                              | MIT              | ✅     |                                                                                                         |
| Microsoft.VisualStudio.SolutionPersistence                                                 | sln / slnx in the sidecar             | MIT              | ✅     |                                                                                                         |
| Microsoft.Build.Locator                                                                    | MSBuild from the installed SDK        | MIT              | ✅     | MSBuild itself is not redistributed                                                                     |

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
