// "Seasons and holidays" in Settings › Appearance (@bestiaire/seasons): occasion shown, hemisphere,
// holiday calendar, animated sky of the "Seasons" themes, accessory of the logo.
import type { Occasion } from '@bestiaire/seasons';
import {
  CalendarClock,
  Egg,
  Flower2,
  Leaf,
  PartyPopper,
  Snowflake,
  Sun,
  TreePine,
  type LucideIcon,
} from 'lucide-react';
import { useToday } from '../../hooks/useSeason';
import { useSkyState } from '../../hooks/useTheme';
import { occasionFor, type SkyState } from '../../lib/seasons';
import { useT, type MessageKey } from '../../i18n';
import { useSettings, type SeasonShown } from '../../store/settings';
import { Select, type SelectItem } from '../Select';
import { Segmented, Setting, Switch } from '../ui';

const ICONS: Record<Occasion, LucideIcon> = {
  christmas: TreePine,
  newYear: PartyPopper,
  easter: Egg,
  winter: Snowflake,
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
};

/** Why the sky does not move (`useSkyState`); `off`: the switch says it already. */
const SKY_STATES: Record<Exclude<SkyState, 'off'>, MessageKey> = {
  on: 'seasons.settings.skyOn',
  theme: 'seasons.settings.skyTheme',
  animations: 'seasons.settings.skyAnimations',
  system: 'seasons.settings.skySystem',
};

export function SeasonsSettings() {
  const t = useT();
  // React tip: narrow selectors, one per field: this section renders again only when one of
  // them changes, not on every change of the settings.
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const sky = useSettings((s) => s.seasonalSky);
  const logo = useSettings((s) => s.seasonalLogo);
  const set = useSettings((s) => s.set);
  const today = useToday();
  const skyState = useSkyState();
  // Occasion of the date, named in the "Automatic" option whatever is chosen.
  const dated = occasionFor('auto', today, { hemisphere, calendar });

  const option = (occasion: Occasion): SelectItem<SeasonShown> => {
    const OccasionIcon = ICONS[occasion];
    return {
      value: occasion,
      label: t(`seasons.occasions.${occasion}`),
      icon: <OccasionIcon size={14} />,
    };
  };
  const options: SelectItem<SeasonShown>[] = [
    {
      value: 'auto',
      label: t('seasons.settings.auto', { occasion: t(`seasons.occasions.${dated}`) }),
      icon: <CalendarClock size={14} />,
    },
    '-',
    option('christmas'),
    option('newYear'),
    option('easter'),
    '-',
    option('winter'),
    option('spring'),
    option('summer'),
    option('autumn'),
  ];
  const skyDesc = t('seasons.settings.skyDesc');

  return (
    <>
      <h3>{t('seasons.settings.title')}</h3>
      <Setting title={t('seasons.settings.shown')} desc={t('seasons.settings.shownDesc')}>
        <Select<SeasonShown>
          className="settings-select"
          // The automatic option names the occasion: as wide as the shell's ("Automatic (…)").
          style={{ minWidth: 220 }}
          aria-label={t('seasons.settings.shown')}
          value={shown}
          onChange={(seasonShown) => set({ seasonShown })}
          options={options}
        />
      </Setting>
      <Setting title={t('seasons.settings.hemisphere')} desc={t('seasons.settings.hemisphereDesc')}>
        <Segmented
          aria-label={t('seasons.settings.hemisphere')}
          value={hemisphere}
          onChange={(seasonHemisphere) => set({ seasonHemisphere })}
          options={[
            { value: 'north', label: t('seasons.settings.north') },
            { value: 'south', label: t('seasons.settings.south') },
          ]}
        />
      </Setting>
      <Setting title={t('seasons.settings.calendar')} desc={t('seasons.settings.calendarDesc')}>
        <Segmented
          aria-label={t('seasons.settings.calendar')}
          value={calendar}
          onChange={(seasonCalendar) => set({ seasonCalendar })}
          options={[
            { value: 'western', label: t('seasons.settings.western') },
            { value: 'orthodox', label: t('seasons.settings.orthodox') },
          ]}
        />
      </Setting>
      <Setting
        title={t('seasons.settings.sky')}
        desc={skyState === 'off' ? skyDesc : `${skyDesc}. ${t(SKY_STATES[skyState])}`}
      >
        <Switch
          label={t('seasons.settings.sky')}
          on={sky}
          onChange={(seasonalSky) => set({ seasonalSky })}
        />
      </Setting>
      <Setting title={t('seasons.settings.logo')} desc={t('seasons.settings.logoDesc')}>
        <Switch
          label={t('seasons.settings.logo')}
          on={logo}
          onChange={(seasonalLogo) => set({ seasonalLogo })}
        />
      </Setting>
    </>
  );
}
