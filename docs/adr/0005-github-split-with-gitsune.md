# 0005. GitHub features: Baku and Gitsune

- Status: **accepted** (2026-11-02)
- Specification: §10b, open decision 5

## Proposal

| Feature                                                         | Baku              | Gitsune |
| --------------------------------------------------------------- | ----------------- | ------- |
| Issues: list, view, comment, create                             | ✅                | ✅      |
| PR list, status, CI checks                                      | ✅                | ✅      |
| PR review comments shown inline in the editor, reply, resolve   | ✅                | ✅      |
| Actions runs and logs (log engine)                              | ✅                | —       |
| History, graph, branches, rich diff, merge / rebase / conflicts | "Open in Gitsune" | ✅      |
| PR merge, full review with viewed files                         | "Open in Gitsune" | ✅      |

Both use the shared `bestiaire-connectors` GitHub module; Baku adds no second connector.
