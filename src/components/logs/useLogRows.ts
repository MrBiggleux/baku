// From Loginu 6e6cf01 `src/hooks/useRows.ts`; differences: English comments, documents of
// `baku_core::logs` (string id, `logRows`), an imperative `invalidate(from)` instead of the
// `dataVersion` / `invalidFrom` props (several updates between two renders all count), and the
// cache cleared when a document is replaced.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { backend } from '../../lib/backend';
import type { LogRow } from '../../lib/types';

const BLOCK = 200;

interface Options {
  /** Document id (`null` while it opens). */
  id: string | null;
  matched: number;
  /** New filters or everything changed: every block is loaded again. */
  generation: number;
  /** Visible positions (virtualiser), first and last. */
  start: number;
  end: number;
}

/**
 * Loads the visible rows by blocks of 200 and keeps them in a cache.
 *
 * React tip: the cache lives in a `useRef` (changing it does not render), and `useReducer` is a
 * "button" that renders again when a block arrives. While a block reloads, the old rows stay on
 * screen: no flicker.
 */
export function useLogRows({ id, matched, generation, start, end }: Options) {
  const cache = useRef(new Map<number, LogRow>());
  /** Rows loaded per block. */
  const loaded = useRef(new Map<number, number>());
  const pending = useRef(new Set<number>());
  const token = useRef(0);
  const shownId = useRef<string | null>(null);
  const [version, redraw] = useReducer((n: number) => n + 1, 0);

  // New document or new filters: the blocks are loaded again (the cache stands in for them
  // meanwhile, except for another document).
  useEffect(() => {
    token.current++;
    loaded.current.clear();
    pending.current.clear();
    if (shownId.current !== id) {
      shownId.current = id;
      cache.current.clear();
    }
  }, [id, generation]);

  useEffect(() => {
    if (!id) return;
    if (matched === 0) {
      if (cache.current.size > 0) {
        cache.current.clear();
        redraw();
      }
      return;
    }
    const current = token.current;
    const first = Math.floor(Math.max(0, start) / BLOCK);
    const last = Math.floor(Math.min(end, matched - 1) / BLOCK);
    for (let block = first; block <= last; block++) {
      const needed = Math.min(BLOCK, matched - block * BLOCK);
      if ((loaded.current.get(block) ?? -1) >= needed || pending.current.has(block)) continue;
      pending.current.add(block);
      backend
        .logRows(id, block * BLOCK, BLOCK)
        .then((rows) => {
          if (token.current !== current) return;
          rows.forEach((row, i) => cache.current.set(block * BLOCK + i, row));
          // Rows beyond the end (a shorter view than before): removed.
          if (rows.length < BLOCK)
            for (const key of cache.current.keys()) if (key >= matched) cache.current.delete(key);
          loaded.current.set(block, rows.length);
          pending.current.delete(block);
          // The render runs this effect again (through `version`): a block that grew during
          // the request is asked again.
          redraw();
        })
        .catch(() => pending.current.delete(block));
    }
  }, [id, matched, generation, start, end, version]);

  /** Rows from position `from` changed (new data): their blocks are loaded again. */
  const invalidate = useCallback((from: number) => {
    const firstBlock = Math.floor(from / BLOCK);
    for (const block of [...loaded.current.keys()])
      if (block >= firstBlock) loaded.current.delete(block);
    // A request in flight for those blocks may answer with the old rows: asked again.
    token.current++;
    pending.current.clear();
    redraw();
  }, []);

  const getRow = useCallback(
    (position: number) => (position < matched ? cache.current.get(position) : undefined),
    // `version`: a new function when rows arrived, so that memoised rows draw them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matched, version],
  );
  return { getRow, invalidate };
}
