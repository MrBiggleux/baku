// The timing of `useNow` (no DOM in the tests: the hook itself is checked in the demo).
import { describe, expect, it } from 'vitest';
import { refreshDelay } from './useNow';

describe('refreshDelay', () => {
  it('waits until the "ago" text changes', () => {
    // 2.3 s old: the next second.
    expect(refreshDelay(2_300)).toBe(720);
    // 1 min 30 s old: the next minute.
    expect(refreshDelay(90_000)).toBe(30_020);
    // 2 h 1 min old: the next hour.
    expect(refreshDelay(2 * 3_600_000 + 60_000)).toBe(3_540_020);
    // Days old: once an hour at most.
    expect(refreshDelay(3 * 86_400_000)).toBe(3_600_000);
    // A clock set back (a start "in the future"): every second.
    expect(refreshDelay(-500)).toBe(1_020);
  });
});
