// Library manager of the boards (ADR 0019, E-M3): what the panel and "Include library" compute
// without the engine. Pure functions, tested in libraries.test.ts.
import type { ArduinoLibrary } from './backend';

/** Headers a sketch includes to use a library: its own list, else `<name>.h` (spaces → `_`). */
export function headersOf(library: ArduinoLibrary): string[] {
  if (library.providesIncludes.length) return [...library.providesIncludes];
  return [`${library.name.trim().replace(/\s+/g, '_')}.h`];
}

/** A newer release can replace the installed one. */
export const isUpdatable = (library: ArduinoLibrary) =>
  !!library.installedVersion &&
  !!library.latestVersion &&
  library.installedVersion !== library.latestVersion;

/**
 * The library can be removed by the Library manager: an installed library of the user's
 * sketchbook (those of a core or of the IDE belong to them).
 */
export const isRemovable = (library: ArduinoLibrary) =>
  !!library.installedVersion && (library.location ?? 'user') === 'user';

/**
 * Label of an example of a library: its path under `examples/` (`HelloWorld`,
 * `Advanced/Plotter`), else its folder name.
 */
export function exampleLabel(path: string): string {
  const normalised = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const index = normalised.lastIndexOf('/examples/');
  return index >= 0
    ? normalised.slice(index + '/examples/'.length)
    : (normalised.split('/').pop() ?? normalised);
}

/** Name of the sketch an example copied as is would get (its last folder). */
export const exampleName = (path: string) =>
  path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? path;

const INCLUDE = /^\s*#\s*include\s*[<"]([^>"]+)[>"]/;
const DIRECTIVE = /^\s*#/;

/**
 * Lines to add to a source so that it includes `headers`, as Arduino IDE does: after the last
 * `#include` of its first lines (the preprocessor block at the top), else after the comments
 * that open the file. `line` is the 1-based line the text goes before; `null` when every header
 * is already included.
 */
export function addIncludes(
  source: string,
  headers: readonly string[],
): { line: number; text: string } | null {
  const lines = source.split(/\r?\n/);
  const present = new Set(
    lines.map((l) => INCLUDE.exec(l)?.[1]?.trim()).filter((h): h is string => !!h),
  );
  const missing = headers.filter((h, i) => !present.has(h) && headers.indexOf(h) === i);
  if (!missing.length) return null;
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  let lastInclude = -1;
  let afterComments = 0;
  let inBlock = false;
  let leading = true;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (inBlock) {
      if (trimmed.includes('*/')) {
        inBlock = false;
        if (leading) afterComments = i + 1;
      }
      continue;
    }
    if (trimmed.startsWith('/*')) {
      inBlock = !trimmed.includes('*/', 2);
      if (leading && !inBlock) afterComments = i + 1;
      continue;
    }
    if (trimmed.startsWith('//')) {
      if (leading) afterComments = i + 1;
      continue;
    }
    if (!trimmed) continue;
    leading = false;
    if (INCLUDE.test(lines[i])) lastInclude = i;
    else if (!DIRECTIVE.test(lines[i])) break;
  }
  const text = missing.map((h) => `#include <${h}>${eol}`).join('');
  if (lastInclude >= 0) return { line: lastInclude + 2, text };
  // No include yet: after the opening comments, a blank line between them and the code.
  const next = lines[afterComments] ?? '';
  return {
    line: afterComments + 1,
    text: `${afterComments > 0 ? eol : ''}${text}${next.trim() ? eol : ''}`,
  };
}

/** A text with `addIncludes`' lines inserted (for a file that no editor shows). */
export function withIncludes(source: string, headers: readonly string[]): string | null {
  const added = addIncludes(source, headers);
  if (!added) return null;
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const before = lines.slice(0, added.line - 1);
  const head = before.length ? before.join(eol) + eol : '';
  return head + added.text + lines.slice(added.line - 1).join(eol);
}
