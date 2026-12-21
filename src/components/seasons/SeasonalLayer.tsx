// Seasons and holidays (@bestiaire/seasons, Datanuki's holiday theme made dynamic): the sky of
// the "Seasons" themes and the wishes of the day. Mounted once by `App`.
// From Datanuki 6a39788 `src/components/Snowfall.tsx` (`Festive`); differences: the occasion of
// the day instead of the holiday palettes, the sky and the Konami code in the kit, no window
// icon (the accessory stays on the logo of the title bar and of the start page).
import { useEffect } from 'react';
import { dayKey, greetingOn, SeasonalSky, type Occasion } from '@bestiaire/seasons';
import { useOccasion, useToday } from '../../hooks/useSeason';
import { useSkyState, useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { isSeasonal } from '../../lib/themes';
import { useSettings } from '../../store/settings';
import { useToasts } from '../../store/toasts';

/** Key of the wishes already shown (the day, `YYYY-MM-DD`). */
const GREETED_KEY = 'baku.seasons.greeted';

/**
 * Sky of the "Seasons" themes when the animations allow it (`useSkyState`), and the wishes of
 * the day (Christmas, New Year, Easter, first day of a season) once a day, with these themes
 * and the occasion taken from the date.
 */
export function SeasonalLayer() {
  const t = useT();
  const occasion = useOccasion();
  const palette = useThemePalette(useThemeKind());
  const sky = useSkyState() === 'on';
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const today = useToday();
  const seasonal = isSeasonal(palette);

  useEffect(() => {
    if (!seasonal || shown !== 'auto') return;
    const greeting = greetingOn(today, { hemisphere, calendar });
    if (!greeting || localStorage.getItem(GREETED_KEY) === dayKey(today)) return;
    localStorage.setItem(GREETED_KEY, dayKey(today));
    // Out of the notification centre: wishes, not an event to find again.
    useToasts.getState().push(
      {
        kind: 'info',
        title: t(`seasons.greeting.${greeting}`),
        detail: t(`seasons.greeting.${greeting}Detail`),
      },
      7000,
    );
  }, [seasonal, shown, today, hemisphere, calendar, t]);

  const onBurst = (burst: Occasion) =>
    useToasts.getState().push({ kind: 'success', title: t(`seasons.burst.${burst}`) }, 3000);

  // React tip: `key` recreates the sky when the occasion changes (a fresh canvas, no snow left
  // over on the petals).
  return sky ? (
    <SeasonalSky key={occasion} occasion={occasion} palette={palette} onBurst={onBurst} />
  ) : null;
}
