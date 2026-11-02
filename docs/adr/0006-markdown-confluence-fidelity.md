# 0006. Markdown ↔ Confluence fidelity

- Status: **accepted** (2026-11-02)
- Specification: §10b, open decision 6

## Proposal

- Lossless for what Baku produces: GFM (headings, lists, tables, task lists, links, images),
  code blocks → `code` macro with language, alerts (`> [!NOTE]`…) → info / note / warning
  panels, Mermaid → PNG attachment with the source kept in a collapsed `expand` block.
- Import: unknown Confluence macros are kept as opaque blocks and written back unchanged.
- Round trip tested on fixture pages from Confluence Cloud.
