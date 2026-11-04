import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  followMove,
  leave,
  MAX_PLACES,
  step,
  type Place,
} from './navigationHistory';

const at = (path: string, line: number): Place => ({ path, line, column: 1 });

describe('navigation history', () => {
  it('goes back and forward across files', () => {
    let h = leave(EMPTY_HISTORY, at('A.cs', 10));
    h = leave(h, at('B.cs', 40));
    // Now in C.cs: back to B, back to A, forward to B, forward to C.
    const back1 = step(h, at('C.cs', 5), -1)!;
    expect(back1.target).toEqual(at('B.cs', 40));
    const back2 = step(back1.history, back1.target, -1)!;
    expect(back2.target).toEqual(at('A.cs', 10));
    expect(step(back2.history, back2.target, -1)).toBeNull();
    const forward1 = step(back2.history, back2.target, 1)!;
    expect(forward1.target).toEqual(at('B.cs', 40));
    const forward2 = step(forward1.history, forward1.target, 1)!;
    expect(forward2.target).toEqual(at('C.cs', 5));
    expect(step(forward2.history, forward2.target, 1)).toBeNull();
  });

  it('merges near places and drops the forward places on a new jump', () => {
    let h = leave(EMPTY_HISTORY, at('A.cs', 10));
    h = leave(h, at('A.cs', 14));
    expect(h.back).toEqual([at('A.cs', 14)]);
    const back = step(h, at('B.cs', 1), -1)!;
    expect(back.history.forward).toEqual([at('B.cs', 1)]);
    expect(leave(back.history, at('A.cs', 100)).forward).toEqual([]);
  });

  it('skips the place the cursor is already at', () => {
    const h = leave(leave(EMPTY_HISTORY, at('A.cs', 10)), at('B.cs', 3));
    expect(step(h, at('B.cs', 5), -1)?.target).toEqual(at('A.cs', 10));
  });

  it('keeps a bounded history', () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < MAX_PLACES + 10; i++) h = leave(h, at(`F${i}.cs`, 1));
    expect(h.back).toHaveLength(MAX_PLACES);
    expect(h.back[0].path).toBe('F10.cs');
  });

  it('follows a renamed file or folder', () => {
    const h = leave(leave(EMPTY_HISTORY, at('src/A.cs', 1)), at('src/sub/B.cs', 1));
    expect(followMove(h, 'src/sub', 'lib').back.map((p) => p.path)).toEqual([
      'src/A.cs',
      'lib/B.cs',
    ]);
  });
});
