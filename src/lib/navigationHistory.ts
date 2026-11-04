// Navigation history across files (issue #41): the places left by a jump (go to definition, a
// search result, the Error List, go to file or symbol, a file opened from the explorer, a jump
// of more than a few lines in a file), to go back and forward through them as in VS Code,
// Rider or Visual Studio. Pure, tested (navigationHistory.test.ts); the store is
// store/navigationHistory.ts.

/** A place in a document of a main tab (1-based line and column, as Monaco). */
export interface Place {
  path: string;
  line: number;
  column: number;
}

export interface History {
  /** Places to go back to, the latest last. */
  back: readonly Place[];
  /** Places to go forward to, after going back, the next one last. */
  forward: readonly Place[];
}

export const EMPTY_HISTORY: History = { back: [], forward: [] };

/** Places kept in each direction. */
export const MAX_PLACES = 50;

/** A jump shorter than this, in lines, is not a navigation (VS Code's rule too). */
export const NEAR_LINES = 10;

/** Two places close enough to be one entry of the history. */
export const near = (a: Place, b: Place) =>
  a.path === b.path && Math.abs(a.line - b.line) < NEAR_LINES;

/**
 * A navigation leaves `from`: it becomes the latest place to go back to (replacing the latest
 * one when they are near), and the places to go forward to are dropped.
 */
export function leave(history: History, from: Place): History {
  const back = [...history.back];
  if (back.length && near(back[back.length - 1], from)) back.pop();
  back.push(from);
  return { back: back.slice(-MAX_PLACES), forward: [] };
}

/**
 * One step back (or forward, `direction` 1) from `current` (the cursor, `null` when no
 * document is shown): the place to go to and the new history, `null` when there is none. A
 * place near `current` is skipped (it is where the cursor already is).
 */
export function step(
  history: History,
  current: Place | null,
  direction: -1 | 1,
): { target: Place; history: History } | null {
  const from = [...(direction < 0 ? history.back : history.forward)];
  const to = [...(direction < 0 ? history.forward : history.back)];
  let target = from.pop();
  while (target && current && near(target, current)) target = from.pop();
  if (!target) return null;
  if (current && !(to.length && near(to[to.length - 1], current))) to.push(current);
  const next = { from: from, to: to.slice(-MAX_PLACES) };
  return {
    target,
    history:
      direction < 0 ? { back: next.from, forward: next.to } : { back: next.to, forward: next.from },
  };
}

/** The history after a file or folder was renamed or moved (`from` → `to`). */
export function followMove(history: History, from: string, to: string): History {
  const moved = (place: Place): Place =>
    place.path === from
      ? { ...place, path: to }
      : place.path.startsWith(`${from}/`)
        ? { ...place, path: to + place.path.slice(from.length) }
        : place;
  return { back: history.back.map(moved), forward: history.forward.map(moved) };
}
