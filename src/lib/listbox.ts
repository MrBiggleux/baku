// From Gitsune ae9906a `src/lib/listbox.ts` (identical in Makeneko, Loginu and Inkoi);
// differences: English comments.

/**
 * Pure logic of the drop-down lists (`Select`, `Combobox` in components/Select.tsx): moving the
 * active entry with the keyboard, type-ahead search and filtering of the suggestions. No React,
 * tested alone (listbox.test.ts).
 */

/** Lower case without accents: "Développement" and "developpement" compare equal. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Index of the next (`step` = 1) or previous (`step` = -1) enabled entry from `from`, wrapping
 * around. `from` = -1 with `step` = 1 gives the first one, `from` = length with `step` = -1 the
 * last one. -1 when no entry is enabled.
 */
export function nextEnabled(enabled: readonly boolean[], from: number, step: 1 | -1): number {
  const n = enabled.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + step * k) % n) + n) % n;
    if (enabled[i]) return i;
  }
  return -1;
}

/** First (`edge` = 'first') or last enabled entry; -1 when there is none. */
export const edgeEnabled = (enabled: readonly boolean[], edge: 'first' | 'last') =>
  edge === 'first' ? nextEnabled(enabled, -1, 1) : nextEnabled(enabled, enabled.length, -1);

/**
 * Type-ahead search (like a native list): next enabled entry whose label starts with `query`,
 * from `from`. The same letter repeated ("bbb") moves from one "b" entry to the next one. -1 when
 * nothing matches.
 */
export function typeAhead(
  labels: readonly string[],
  enabled: readonly boolean[],
  from: number,
  query: string,
): number {
  const q = fold(query);
  if (!q) return -1;
  const repeated = q.length > 1 && [...q].every((c) => c === q[0]);
  const needle = repeated ? q[0] : q;
  // New letter or the same letter repeated: search after the current entry; otherwise (the word
  // grows) the current entry may still match.
  const start = repeated || q.length === 1 ? from + 1 : from;
  const n = labels.length;
  for (let k = 0; k < n; k++) {
    const i = (((start + k) % n) + n) % n;
    if (enabled[i] && fold(labels[i]).startsWith(needle)) return i;
  }
  return -1;
}

/**
 * Suggestions of a free text field: those starting with the typed text first, then those
 * containing it, in their original order, without duplicates; at most `limit`. Empty text: all.
 */
export function filterSuggestions(items: readonly string[], query: string, limit = 100): string[] {
  const q = fold(query.trim());
  const unique = [...new Set(items)];
  if (!q) return unique.slice(0, limit);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const item of unique) {
    const f = fold(item);
    if (f.startsWith(q)) starts.push(item);
    else if (f.includes(q)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, limit);
}
