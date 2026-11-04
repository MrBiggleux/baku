// "Go to file" and "go to symbol" of the palette (issue #41): what a query asks for, and the
// highlighting of the matched characters. Pure, tested (quickOpen.test.ts).
import { fold } from './listbox';

/**
 * What the palette searches (VS Code's prefixes): files by default, `>` commands, `@` the
 * symbols of the active file, `#` the symbols of the workspace.
 */
export type QuickKind = 'files' | 'commands' | 'symbols' | 'workspaceSymbols';

const PREFIXES: [string, QuickKind][] = [
  ['>', 'commands'],
  ['@', 'symbols'],
  ['#', 'workspaceSymbols'],
];

/** Kind of a quick open query and the text searched (prefix removed). */
export function parseQuickQuery(query: string): { kind: QuickKind; text: string } {
  for (const [prefix, kind] of PREFIXES)
    if (query.startsWith(prefix)) return { kind, text: query.slice(prefix.length).trim() };
  return { kind: 'files', text: query.trim() };
}

/** Prefix that switches the palette to a kind (`''` for files). */
export const prefixOf = (kind: QuickKind) => PREFIXES.find(([, k]) => k === kind)?.[0] ?? '';

/** A run of text, matched or not, for highlighting. */
export interface Run {
  text: string;
  match: boolean;
}

/** `text` cut into runs of matched / unmatched characters (`positions`: UTF-16 indices). */
export function highlightRuns(text: string, positions: readonly number[]): Run[] {
  const matched = new Set(positions);
  const runs: Run[] = [];
  for (let i = 0; i < text.length; i++) {
    const match = matched.has(i);
    const last = runs[runs.length - 1];
    if (last && last.match === match) last.text += text[i];
    else runs.push({ text: text[i], match });
  }
  return runs;
}

/**
 * A file match split for its row: the file name with its matched characters, and the folder
 * (`''` at the root) with its own.
 */
export function splitPathMatch(path: string, positions: readonly number[]) {
  const slash = path.lastIndexOf('/');
  const nameStart = slash + 1;
  return {
    name: path.slice(nameStart),
    nameMatches: positions.filter((p) => p >= nameStart).map((p) => p - nameStart),
    dir: slash < 0 ? '' : path.slice(0, slash),
    dirMatches: positions.filter((p) => p < slash),
  };
}

/**
 * Characters of `text` matched by the letters of `query` in order, preferring word starts
 * (after a separator or at a camel hump): the highlighting of a symbol name. `null`: no match.
 */
export function matchPositions(query: string, text: string): number[] | null {
  const q = fold(query.replace(/\s+/g, ''));
  if (!q) return [];
  // Same length as `text` so that the indices match (accents removed only when they were
  // combining characters of their own).
  const folded = fold(text);
  const t = folded.length === text.length ? folded : text.toLowerCase();
  const starts = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    const before = text[i - 1];
    if (i === 0 || /[\s/_.:<-]/.test(before) || (/[a-z]/.test(before) && /[A-Z]/.test(text[i])))
      starts.add(i);
  }
  const direct = t.indexOf(q);
  if (direct >= 0) return Array.from({ length: q.length }, (_, i) => direct + i);
  const out: number[] = [];
  let from = 0;
  for (let k = 0; k < q.length; k++) {
    // A word start further on wins over the next plain occurrence.
    let at = -1;
    for (let i = from; i < t.length; i++)
      if (t[i] === q[k] && starts.has(i)) {
        at = i;
        break;
      }
    const plain = t.indexOf(q[k], from);
    if (at < 0 || (plain >= 0 && k > 0 && plain === out[k - 1] + 1)) at = plain;
    if (at < 0) return null;
    out.push(at);
    from = at + 1;
  }
  return out;
}

/** A symbol of a file or of the workspace, from a language server. */
export interface SymbolEntry {
  name: string;
  /** LSP `SymbolKind` (1 = File … 26 = TypeParameter). */
  kind: number;
  /** Enclosing symbol (`OrdersController`), namespace or detail. */
  container: string;
  /** Location of the symbol (`@<id>/…` in an attached folder). */
  path: string;
  /** 1-based line and column (UTF-16), as Monaco counts. */
  line: number;
  column: number;
}

/** Symbols matching `query`, best first (by name), with their highlighted characters. */
export function rankSymbols(
  symbols: readonly SymbolEntry[],
  query: string,
  limit = 100,
): (SymbolEntry & { matches: number[] })[] {
  const scored = symbols
    .map((symbol, index) => {
      const matches = matchPositions(query, symbol.name);
      if (!matches) return null;
      // Contiguous and early matches first; without a query, the file's order.
      let score = 0;
      matches.forEach((p, i) => {
        score += i > 0 && p === matches[i - 1] + 1 ? 3 : 1;
      });
      score -= (matches[0] ?? 0) * 0.1;
      if (fold(symbol.name) === fold(query.trim())) score += 50;
      return { ...symbol, matches, score, index };
    })
    .filter((s): s is NonNullable<typeof s> => !!s);
  if (query.trim()) scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, limit).map(({ score: _score, index: _index, ...rest }) => rest);
}
