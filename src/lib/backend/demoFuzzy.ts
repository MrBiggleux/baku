/*
 * Demo engine: fuzzy matching of file paths for "Go to file" (issue #41), the same rules as the
 * engine's `baku_core::fuzzy` (crates/baku-core/src/fuzzy.rs, same tests): change both
 * together. Letters of the query in order; file name, segment and word starts, camel humps and
 * consecutive letters count more; several words must all match.
 * Only depends on types (ENGINE_DEPENDENCIES, vite.config.ts).
 */

export interface PathMatch {
  score: number;
  /** Matched characters of the path (UTF-16 indices), ascending. */
  positions: number[];
}

const NONE = -1e9;

const isLower = (c: string) => c !== c.toUpperCase() && c === c.toLowerCase();
const isUpper = (c: string) => c !== c.toLowerCase() && c === c.toUpperCase();
const isDigit = (c: string) => c >= '0' && c <= '9';

/** Bonus of matching the character at `j`: start of a segment, a word, a camel hump. */
function boundary(chars: string[], j: number): number {
  if (j === 0) return 8;
  const prev = chars[j - 1];
  const cur = chars[j];
  if (prev === '/' || prev === '\\') return 8;
  if ('._- '.includes(prev)) return 6;
  if (isLower(prev) && isUpper(cur)) return 6;
  if (!isDigit(prev) && isDigit(cur)) return 3;
  return 0;
}

function scoreWord(
  word: string,
  chars: string[],
  lower: string[],
  bonus: number[],
  nameStart: number,
  positions: number[],
): number | null {
  const original = [...word];
  const query = original.map((c) => c.toLowerCase());
  const m = query.length;
  const n = chars.length;
  if (m > n) return null;
  let at = 0;
  for (const q of query) {
    const found = lower.indexOf(q, at);
    if (found < 0) return null;
    at = found + 1;
  }
  const score = new Array<number>(m * n).fill(NONE);
  const from = new Array<number>(m * n).fill(-1);
  const gain = (i: number, j: number) =>
    1 +
    bonus[j] +
    (isUpper(original[i]) && chars[j] === original[i] ? 1 : 0) +
    (j >= nameStart ? 3 : 0);
  for (let j = 0; j < n; j++) if (lower[j] === query[0]) score[j] = gain(0, j);
  for (let i = 1; i < m; i++) {
    let best = NONE;
    let bestAt = -1;
    for (let j = i; j < n; j++) {
      if (j >= 2 && score[(i - 1) * n + j - 2] > best) {
        best = score[(i - 1) * n + j - 2];
        bestAt = j - 2;
      }
      if (lower[j] !== query[i]) continue;
      const here = gain(i, j);
      const consecutive = score[(i - 1) * n + j - 1];
      if (consecutive > NONE && consecutive + 5 >= best - 2) {
        score[i * n + j] = consecutive + 5 + here;
        from[i * n + j] = j - 1;
      } else if (best > NONE) {
        score[i * n + j] = best - 2 + here;
        from[i * n + j] = bestAt;
      }
    }
  }
  const row = (m - 1) * n;
  let end = -1;
  for (let j = 0; j < n; j++)
    if (score[row + j] > NONE && (end < 0 || score[row + j] > score[row + end])) end = j;
  if (end < 0) return null;
  let total = score[row + end];
  const mine: number[] = [];
  let j = end;
  for (let i = m - 1; i >= 0; i--) {
    mine.push(j);
    if (i > 0) j = from[i * n + j];
  }
  mine.reverse();
  positions.push(...mine);
  if (mine[0] >= nameStart) {
    total += 15 + (mine[0] === nameStart ? 10 : 0);
    const name = lower.slice(nameStart).join('');
    const q = query.join('');
    if (name === q || name.split('.')[0] === q) total += 50;
  }
  return total;
}

/** Score of `path` for `query` (`null`: no match); an empty query matches with 0. */
export function scorePath(query: string, path: string): PathMatch | null {
  const words = query.split(/\s+/).filter(Boolean);
  if (!words.length) return { score: 0, positions: [] };
  const chars = [...path];
  const lower = chars.map((c) => c.toLowerCase());
  const n = chars.length;
  let nameStart = 0;
  for (let i = n - 1; i >= 0; i--)
    if (chars[i] === '/' || chars[i] === '\\') {
      nameStart = i + 1;
      break;
    }
  const dot = chars.slice(nameStart).lastIndexOf('.');
  const extension = dot > 0 ? nameStart + dot + 1 : n;
  const bonus = chars.map((_, j) => (j === extension ? 1 : boundary(chars, j)));
  const positions: number[] = [];
  let score = 0;
  for (const word of words) {
    const s = scoreWord(word, chars, lower, bonus, nameStart, positions);
    if (s === null) return null;
    score += s;
  }
  score -= Math.floor(n / 12);
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  // Character indices → UTF-16 indices.
  const utf16: number[] = [];
  let unit = 0;
  const offsets = chars.map((c) => {
    const at = unit;
    unit += c.length;
    return at;
  });
  for (const p of sorted) utf16.push(offsets[p]);
  return { score, positions: utf16 };
}

/** The `limit` best paths for `query`: by score, then shorter, then by name. */
export function bestPaths(
  paths: readonly string[],
  query: string,
  limit: number,
): (PathMatch & { path: string })[] {
  return paths
    .map((path) => {
      const found = scorePath(query, path);
      return found && { path, ...found };
    })
    .filter((m): m is PathMatch & { path: string } => !!m)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.path.length - b.path.length ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    .slice(0, limit);
}
