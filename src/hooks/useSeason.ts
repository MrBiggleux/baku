// The occasion of the day (@bestiaire/seasons: Christmas, New Year, Easter, otherwise the
// season) for the "Seasons" themes, the logo and its sky, from the settings and the date.
import { useSyncExternalStore } from 'react';
import { dayKey, msUntilTomorrow, type Occasion } from '@bestiaire/seasons';
import { occasionFor } from '../lib/seasons';
import { useSettings } from '../store/settings';
import { useSeasons } from '../store/seasons';

/** The day, kept until local midnight: the occasion can only change then. */
let today = new Date();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** A new day (midnight passed, or the computer woke up): every subscriber renders again. */
function check() {
  const now = new Date();
  if (dayKey(now) !== dayKey(today)) {
    today = now;
    for (const listener of listeners) listener();
  }
  clearTimeout(timer);
  // A second past midnight, so that the new date is the next day.
  timer = setTimeout(check, msUntilTomorrow(now) + 1000);
}
const onVisibility = () => {
  if (!document.hidden) check();
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    check();
    document.addEventListener('visibilitychange', onVisibility);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

/**
 * Today (local date), updated at midnight. React tip: `useSyncExternalStore` reads a source
 * outside React (here a clock shared by every component, one timer for all) and renders the
 * subscribers again when its snapshot changes; the snapshot is the same object all day long.
 */
export const useToday = () => useSyncExternalStore(subscribe, () => today);

/** Occasion shown by the "Seasons" themes and the logo. */
export function useOccasion(): Occasion {
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const date = useToday();
  return occasionFor(shown, date, { hemisphere, calendar });
}

/**
 * Does the logo wear the accessory of the occasion? The one chosen by clicks on the logo this
 * session, otherwise the "Seasonal logo" setting.
 */
export function useLogoAccessory(): boolean {
  const setting = useSettings((s) => s.seasonalLogo);
  const chosen = useSeasons((s) => s.accessory);
  return chosen ?? setting;
}
