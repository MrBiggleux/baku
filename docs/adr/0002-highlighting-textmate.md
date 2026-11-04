# 0002. Lexical highlighting: TextMate grammars

- Status: **accepted** (2026-11-02)
- Specification: §4, open decision 2

## Decision

- **Lexical layer**: TextMate grammars run by `vscode-textmate` + `vscode-oniguruma` (WASM),
  tokenising in a Web Worker (issue #41: `src/editor/tokenizer/`, plugged into Monaco as its
  background tokenizer, as VS Code does; the UI thread never runs a grammar). Grammars are
  taken from MIT-licensed sources (VS Code built-ins, dotnet/razor, vscode-csharp, Angular)
  and each one is recorded in [licenses.md](../licenses.md).
- **Semantic layer**: LSP semantic tokens (Roslyn LS, tsserver) on top.
- Language detection by extension, shebang, modeline and content sniffing in `src/editor/languages/`.
- Every Bestiaire theme defines TextMate scope colours and semantic token colours through
  CSS variables (`--syn-*`, as Gitsune), converted into a Monaco theme at runtime.

## Rejected

Tree-sitter: weak grammars for Razor, Angular templates and PL/SQL, and no native Monaco
integration. It may come later in the Rust core for outline and folding.
