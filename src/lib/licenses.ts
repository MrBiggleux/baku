// "Licences and components" (Settings › About): the components of docs/licenses.md (the
// reference list, each one recorded before use) parsed from its Markdown tables, and the
// third-party libraries of the build (thirdParty.generated.json, `npm run licenses`). Pure,
// tested in licenses.test.ts.

export interface ComponentRow {
  name: string;
  use: string;
  license: string;
  /** ✅ allowed, ⚠️ with conditions, 🔎 to verify (excluded ones are not listed). */
  status: string;
  notes: string;
}

export interface ComponentSection {
  title: string;
  rows: ComponentRow[];
}

/** Sections that are not part of Baku as shipped or run (plans, exclusions, build tools). */
const SKIPPED = /^(planned|excluded|build and tests only)/i;

/** Markdown of a cell as plain text: code, bold and links unwrapped, `\|` restored. */
export function plainCell(cell: string): string {
  return cell
    .replace(/\\\|/g, '|')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .trim();
}

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(plainCell);

/** The tables of docs/licenses.md, by section (`##` and `###`), shipped components only. */
export function parseLicensesDoc(markdown: string): ComponentSection[] {
  const sections: ComponentSection[] = [];
  let current: ComponentSection | null = null;
  let header: string[] | null = null;
  let skip = false;
  for (const line of markdown.split('\n')) {
    const heading = /^#{2,3}\s+(.*)$/.exec(line);
    if (heading) {
      skip = SKIPPED.test(heading[1]);
      current = skip ? null : { title: plainCell(heading[1]), rows: [] };
      if (current) sections.push(current);
      header = null;
      continue;
    }
    if (!current || !line.trim().startsWith('|')) {
      if (!line.trim().startsWith('|')) header = null;
      continue;
    }
    const cells = cellsOf(line);
    if (!header) {
      header = cells.map((c) => c.toLowerCase());
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    const column = (test: RegExp) => header!.findIndex((h) => test.test(h));
    const at = (index: number) => (index >= 0 ? (cells[index] ?? '') : '');
    const status = at(column(/^status$/));
    if (status.includes('⛔')) continue;
    current.rows.push({
      name: cells[0] ?? '',
      use: at(column(/^use|^for$|^purpose/)),
      // "Used if installed" has no licence column: its notes start with it ("MIT. …").
      license:
        at(column(/licen[cs]e/)) ||
        (/^((?:MIT|Apache-2\.0|BSD[\w-]*|ISC|MPL-2\.0|Artistic-2\.0)[^.]*)\./.exec(
          at(column(/^notes?$/)),
        )?.[1] ??
          ''),
      status,
      notes: at(column(/^notes?$/)),
    });
  }
  return sections.filter((s) => s.rows.length > 0);
}

export interface Library {
  name: string;
  version: string;
  license: string;
  url?: string;
}

/** `MIT/Apache-2.0` and `Apache-2.0 OR MIT` read alike: the SPDX identifiers, sorted. */
export function licenseFamily(license: string): string {
  const ids = license
    .replace(/[()]/g, '')
    .split(/\s+(?:OR|AND)\s+|\//)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(ids)].sort().join(' / ') || license;
}

/** Licences of a list, the most frequent first. */
export function licenseCounts(libraries: readonly Library[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const lib of libraries) {
    const family = licenseFamily(lib.license);
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Libraries matching a query (name or licence) and, if given, one licence family. */
export function filterLibraries(
  libraries: readonly Library[],
  query: string,
  family: string | null,
): Library[] {
  const q = query.trim().toLowerCase();
  return libraries.filter(
    (lib) =>
      (!family || licenseFamily(lib.license) === family) &&
      (!q || lib.name.toLowerCase().includes(q) || lib.license.toLowerCase().includes(q)),
  );
}
