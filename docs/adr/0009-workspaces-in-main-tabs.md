# 0009. Workspaces in main tabs

- Status: **accepted** (2026-11-02, requested by the author)
- Specification: §3 (changed: was "Multiple windows / workspaces: v2")

## Context

Rider on macOS opens each solution in a tab of the main window. The author works on several
solutions at once (API, front-end, shared libraries) and wants the same in Baku.

## Decision

- The title bar holds **main tabs**, one per opened workspace. Opening a folder, a solution or
  a project opens it in a **new tab**; if it is already open, its tab is brought to the front.
  The **+** button (and `Ctrl+T`) opens a new tab on the start page.
- Each tab owns its workspace state: explorer, open editors, search, tasks, terminals, build
  output, and its own language servers and .NET workspace host.
- The dock **layout** (where panels are) is shared by all tabs, like the window itself; what a
  panel shows belongs to the tab.
- Tabs are reordered by dragging (pointer events), closed with the middle button or
  `Ctrl+F4`, cycled with `Ctrl+Tab` / `Ctrl+Shift+Tab`; the open tabs are restored at start-up.
- Resources: language servers and the sidecar of a tab are started lazily (first use in that
  tab) and stopped when the tab closes. Background tabs keep their servers; an idle timeout
  may stop them later if memory requires it (measured, ADR 0008).
- A setting (**Settings › General › Workspace tabs**, on by default) switches main tabs off:
  opening a workspace then replaces the one of the current tab, as a single window, and the
  other tabs are closed (requested by the author, 2026-11-02).
- Multiple windows stay in v2; a main tab is the unit that a future "detach into a window"
  will move.

## Consequences

- Workspace state in the UI is keyed by tab id from the start (no global "current
  workspace" in feature stores).
- Gitsune's tab strip (repositories in tabs, groups) is the visual reference.
