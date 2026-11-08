// The current time for a text that says how long ago something happened ("2 minutes ago"),
// updated exactly when that text changes: each second in the first minute, then at each new
// minute, then at each new hour (lib/profiler.ts `startedText` counts in whole units).
//
// React tip: the timer lives in an effect and is cleared in its cleanup (the `return`), so it
// stops with the component and restarts when `since` changes. Only the component that calls
// the hook re-renders on each tick: keep it small (a `<span>`), not the whole panel.
import { useEffect, useState } from 'react';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Past the boundary, so that the floor of the new age is the next unit. */
const MARGIN = 20;

/** Milliseconds until a "how long ago" of `age` ms changes. */
export function refreshDelay(age: number): number {
  const until = (unit: number) => unit - (Math.max(age, 0) % unit) + MARGIN;
  if (age < MINUTE) return until(SECOND);
  if (age < HOUR) return until(MINUTE);
  if (age < DAY) return until(HOUR);
  return Math.min(until(DAY), HOUR);
}

/**
 * The current time, ticking as often as the age of `since` (ms since the epoch) needs. Its
 * first value is the time of the first render: give the component a `key` per `since` so that
 * another moment starts from a fresh clock.
 */
export function useNow(since: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(tick, refreshDelay(Date.now() - since));
    };
    const tick = () => {
      // A hidden window does not redraw: it catches up when it comes back.
      if (!document.hidden) setNow(Date.now());
      schedule();
    };
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [since]);
  return now;
}
