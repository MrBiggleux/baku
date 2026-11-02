# 0001. Editor component: Monaco

- Status: **accepted** (2026-11-02)
- Specification: §4, open decision 1

## Context

Baku needs tabs, split views, multi-cursor, column selection, folding, minimap, sticky scroll,
semantic tokens, inline diagnostics, a find widget and a diff editor (PR review, AI edits).
Gitsune uses CodeMirror 6 for small editing tasks.

## Decision

**Monaco** (MIT), lazy-loaded after the shell is interactive, behind a thin `Editor` facade in
`src/editor/` so the rest of the UI never imports Monaco directly. Language features are wired
by Baku's own LSP bridge (Rust core ↔ Monaco providers), not by `monaco-languageclient`, to
keep the language server processes in the Rust core.

A two-day spike validates keystroke-to-paint < 16 ms on a 50 000-line C# file in WebView2,
WKWebView and WebKitGTK before M1 starts; the result is recorded in `docs/performance.md`.

## Consequences

- Most editor features come for free; Bestiaire themes map onto Monaco token rules.
- Monaco's own UI (find widget, hovers, menus) is restyled with theme variables.
- CodeMirror stays in Gitsune; the two apps do not share an editor component.
