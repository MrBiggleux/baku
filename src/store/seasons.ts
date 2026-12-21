// Surprises of the seasons for the session (nothing is saved): the accessory of the logo put on
// or taken off by five close clicks (@bestiaire/seasons `logoClick`).
import { logoClick } from '@bestiaire/seasons';
import { create } from 'zustand';

interface SeasonsState {
  /** Accessory chosen by clicks on the logo; `null`: the "Seasonal logo" setting decides. */
  accessory: boolean | null;
  /** Times of the last clicks on the logo (`performance.now()`). */
  clicks: number[];
  /**
   * A click on the logo, which wears the accessory or not (`shown`); the fifth close one puts it
   * on or takes it off. True when it has just been put on.
   */
  clickLogo: (now: number, shown: boolean) => boolean;
}

export const useSeasons = create<SeasonsState>()((set, get) => ({
  accessory: null,
  clicks: [],
  clickLogo: (now, shown) => {
    const { clicks, toggle } = logoClick(get().clicks, now);
    set(toggle ? { clicks, accessory: !shown } : { clicks });
    return toggle && !shown;
  },
}));
