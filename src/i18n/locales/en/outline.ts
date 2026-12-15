import type { Messages } from '../../index';

export const outline: Messages['outline'] = {
  tree: 'Symbols of {name}',
  filter: 'Filter the symbols',
  filterPlaceholder: 'Filter…',
  sort: 'Order of the symbols',
  sorts: {
    position: 'By position',
    name: 'By name',
    kind: 'By kind',
  },
  follow: 'Follow the cursor',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  count: { one: '{count} symbol', other: '{count} symbols' },
  sources: {
    lsp: 'language server',
    markdown: 'headings',
    json: 'JSON structure',
    xml: 'XML structure',
    text: 'titles of the text',
  },
  truncated: 'Very large file: only part of its structure is shown.',
  noDocument: 'No document open',
  noDocumentHint:
    'The outline shows the symbols of the active document: classes and members (C#, TypeScript, Angular), Markdown headings, JSON keys, XML elements and the titles of a text or a note.',
  waiting: 'No symbols yet for {name}',
  waitingHint:
    'The symbols come from the language server (at start-up, once it has read the project), from the headings of a Markdown document, from the structure of a JSON or XML file, or from the titles of a text or a note.',
  empty: 'No symbols in {name}',
  emptyText: 'No titles in {name}',
  emptyTextHint:
    'Titles are: Markdown # lines or lines underlined with === or ---, and, after a blank line, [section] lines, numbered lines (1. or 2.1), lines in capitals, or short lines ending with “:”.',
  noMatch: 'No symbol matches “{filter}”',
};
