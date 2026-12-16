# 0005. GitHub features: Baku and Gitsune

- Status: **accepted** (2026-11-02)
- Specification: §10b, open decision 5

## Proposal

| Feature                                                       | Baku              | Gitsune |
| ------------------------------------------------------------- | ----------------- | ------- |
| Issues: list, view, comment, create                           | ✅                | ✅      |
| PR list, status, CI checks                                    | ✅                | ✅      |
| PR review comments shown inline in the editor, reply, resolve | ✅                | ✅      |
| Actions runs and logs (log engine)                            | ✅                | —       |
| Graph, rich diff, merge / rebase / conflicts                  | "Open in Gitsune" | ✅      |
| PR merge, full review with viewed files                       | "Open in Gitsune" | ✅      |

Both use the shared `bestiaire-connectors` GitHub module; Baku adds no second connector.

## Amendment (2026-12-16): Git around the editor

Baku keeps the Git features an editor needs while reading or changing a file; the repository's
management stays in Gitsune.

| Feature                                                                    | Baku              | Gitsune |
| -------------------------------------------------------------------------- | ----------------- | ------- |
| Changed lines in the gutter, revert a hunk, blame of the open text         | ✅                | ✅      |
| History of one file (renames followed), compare two revisions or with HEAD | ✅                | ✅      |
| Switch branch (safe checkout, refused over local changes)                  | ✅                | ✅      |
| Commits, staging, stash, clone, fetch / pull / push, remotes               | "Open in Gitsune" | ✅      |
| Branch creation, deletion, merge, rebase, conflicts, repository graph      | "Open in Gitsune" | ✅      |

- The whole Git integration can be turned off (Settings › Git): no engine call, no watcher, no
  decoration, no Git command or menu.
- A workspace (solution or folder) outside any repository costs one walk up its parents looking
  for `.git`, then nothing: the Git commands and menus are hidden, the status bar shows no
  branch.
- The engine stays local (libgit2 without network feature): nothing in Baku talks to a remote.
