// Seasons and holidays (@bestiaire/seasons): the rules of Baku, pure and tested (seasons.test.ts):
// occasion shown, and whether the sky of the "Seasons" themes moves.
import { occasionOn, type CalendarOptions, type Occasion } from '@bestiaire/seasons';
import { isSeasonal } from './themes';

/** Occasion shown: the chosen one, or the one of the date. */
export function occasionFor(
  shown: 'auto' | Occasion,
  date: Date,
  options: CalendarOptions,
): Occasion {
  return shown === 'auto' ? occasionOn(date, options) : shown;
}

/**
 * Sky of the "Seasons" themes (`<SeasonalSky>`): shown (`on`), or why it is not, as the
 * "Animated sky" setting says. From Datanuki 6a39788 `useSnowState`, without the lite display.
 */
export type SkyState = 'on' | 'off' | 'theme' | 'animations' | 'system';

export function skyState(input: {
  setting: boolean;
  palette: string;
  animations: boolean;
  reducedMotion: boolean;
}): SkyState {
  if (!input.setting) return 'off';
  if (!isSeasonal(input.palette)) return 'theme';
  if (!input.animations) return 'animations';
  if (input.reducedMotion) return 'system';
  return 'on';
}
