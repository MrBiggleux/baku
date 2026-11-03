// File paths in the integrated terminal's output (issue #73): `src/app.ts:12:5`,
// `Program.cs(12,5)` (MSBuild, tsc), `in /w/Api/OrdersController.cs:line 42` (.NET stack
// traces), `./README.md`. They become links that open the file in the editor, at the line and
// column, relative to the terminal's folder. Pure functions, tested in terminalLinks.test.ts.

/** A path found in a line of the terminal (`start` / `end`: indexes in the line, end excluded). */
export interface FileLink {
  start: number;
  end: number;
  path: string;
  line?: number;
  column?: number;
}

// A path: an optional root (`C:\`, `/`, `./`, `../`), folders, then a file with an extension;
// then an optional location `:12:5`, `(12,5)` or `:line 12`. Not inside a word or a URL.
const PATH =
  /(?<![\w/\\.:@-])((?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|[\\/])?(?:[\w@.+-]+[\\/])*[\w@+-][\w@.+-]*\.[A-Za-z][A-Za-z0-9]{0,9})(?::(\d+)(?::(\d+))?|\((\d+)(?:,\s*(\d+))?\)|:line (\d+))?/g;

/** File paths of a line: with a location, or with a folder (a bare `name.ext` is too common). */
export function findFileLinks(text: string): FileLink[] {
  const links: FileLink[] = [];
  for (const match of text.matchAll(PATH)) {
    const [whole, path, line1, column1, line2, column2, line3] = match;
    const line = Number(line1 ?? line2 ?? line3) || undefined;
    const column = Number(column1 ?? column2) || undefined;
    if (!line && !/[\\/]/.test(path)) continue;
    // A version or a host name (`v1.2.3`, `example.com`) without a folder and a location.
    if (!line && /^\d/.test(path)) continue;
    const start = match.index;
    links.push({
      start,
      end: start + whole.length,
      path,
      ...(line ? { line } : {}),
      ...(column ? { column } : {}),
    });
  }
  return links;
}
