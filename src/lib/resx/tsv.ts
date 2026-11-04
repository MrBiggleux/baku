// Tab-separated values as Excel and Google Sheets copy and paste them (issue #62): a field with
// a tab, a line break or a quote is quoted, its quotes doubled. Tested (resx.test.ts).

const needsQuotes = /[\t\r\n"]/;

/** Rows to TSV, lines ended by `\r\n` as Excel writes them. */
export function toTsv(rows: readonly (readonly string[])[]): string {
  return rows
    .map((fields) =>
      fields.map((f) => (needsQuotes.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join('\t'),
    )
    .join('\r\n');
}

/** TSV to rows; a final empty line is ignored, multi-line quoted fields are kept. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let quoted = false;
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') quoted = false;
      else field += c;
      i++;
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      i++;
    } else if (c === '\t') {
      row.push(field);
      field = '';
      i++;
    } else if (c === '\r' || c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += c;
      i++;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Multi-line values keep `\n` only (Excel writes `\n` inside a quoted field).
  return rows.map((r) => r.map((f) => f.replace(/\r\n/g, '\n')));
}
