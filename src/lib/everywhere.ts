// Search everywhere (issue #50): what each tab shows, in which order. Pure, tested
// (everywhere.test.ts); the sources (file index, language servers, commands, text search) are
// asked by components/search/everywhereSources.ts.
import { matchPositions, type SymbolEntry } from './quickOpen';
import type { FileMatches } from './types';
import type { EverywhereTab, RecentItem } from '../store/searchEverywhere';

/** LSP `SymbolKind`s of the Types tab: class (records too), enum, interface, struct. */
const TYPE_KINDS: ReadonlySet<number> = new Set([5, 10, 11, 23]);
export const isType = (symbol: Pick<SymbolEntry, 'kind'>) => TYPE_KINDS.has(symbol.kind);

/** A row of a result list, before its icon and action are added. */
export interface Candidate {
  kind: RecentItem['kind'];
  key: string;
  label: string;
  labelMatches?: readonly number[];
  hint?: string;
  hintMatches?: readonly number[];
}

/** A section of the All tab: its tab, and the rows it shows at most. */
export const ALL_SECTIONS: { tab: Exclude<EverywhereTab, 'all' | 'text'>; limit: number }[] = [
  { tab: 'types', limit: 5 },
  { tab: 'files', limit: 8 },
  { tab: 'symbols', limit: 6 },
  { tab: 'actions', limit: 5 },
  { tab: 'settings', limit: 4 },
];

const recentKey = (item: { kind: string; key: string }) => `${item.kind}\n${item.key}`;

/**
 * `items` with the recently chosen ones first, most recent first; the others keep their order
 * (the rank of their source).
 */
export function recentFirst<T extends Candidate>(
  items: readonly T[],
  recent: readonly RecentItem[],
) {
  const order = new Map(recent.map((r, i) => [recentKey(r), i]));
  return items
    .map((item, index) => ({ item, index, at: order.get(recentKey(item)) ?? Infinity }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map((e) => e.item);
}

/** Recent items of the kinds shown by a tab that match the query (all of them without one). */
export function recentMatches(
  recent: readonly RecentItem[],
  query: string,
  kinds: ReadonlySet<RecentItem['kind']>,
): (RecentItem & { labelMatches: number[] })[] {
  const out: (RecentItem & { labelMatches: number[] })[] = [];
  for (const item of recent) {
    if (!kinds.has(item.kind)) continue;
    const matches = matchPositions(query, item.label);
    if (matches) out.push({ ...item, labelMatches: matches });
  }
  return out;
}

/** Kinds of items each tab shows. */
export const TAB_KINDS: Record<EverywhereTab, ReadonlySet<RecentItem['kind']>> = {
  all: new Set(['file', 'symbol', 'action', 'setting']),
  files: new Set(['file']),
  types: new Set(['symbol']),
  symbols: new Set(['symbol']),
  actions: new Set(['action']),
  text: new Set(['text']),
  settings: new Set(['setting']),
};

/** One line found by the text search. */
export interface TextRow {
  path: string;
  line: number;
  column: number;
  /** Preview of the line, the match at `start` (`length` characters). */
  text: string;
  start: number;
  length: number;
}

/** The lines of the text search, file after file, `limit` at most. */
export function textRows(files: readonly FileMatches[], limit: number): TextRow[] {
  const out: TextRow[] = [];
  for (const file of files)
    for (const m of file.matches) {
      if (out.length >= limit) return out;
      out.push({
        path: file.path,
        line: m.line,
        column: m.column,
        text: m.text,
        start: m.start,
        length: m.length,
      });
    }
  return out;
}

/** Symbols of several servers merged, in their order, the same symbol once. */
export function mergeSymbols(lists: readonly (readonly SymbolEntry[])[]): SymbolEntry[] {
  const seen = new Set<string>();
  const out: SymbolEntry[] = [];
  for (const list of lists)
    for (const s of list) {
      const key = `${s.path}:${s.line}:${s.column}:${s.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
    }
  return out;
}
