// Logo of Baku wearing the accessory of the occasion (@bestiaire/seasons): title bar and start
// page. From Datanuki 6a39788 `src/components/FestiveLogo.tsx`; differences: one accessory per
// occasion (the kit's `<SeasonalAccessory>`) instead of the Santa hat, clicks always counted.
import { SeasonalAccessory } from '@bestiaire/seasons';
import { useLogoAccessory, useOccasion } from '../../hooks/useSeason';
import { useT } from '../../i18n';
import { useSeasons } from '../../store/seasons';
import { notify } from '../../store/toasts';

/**
 * The logo (`/baku.svg`) with the accessory of the occasion when the "Seasonal logo" setting
 * is on; five close clicks put it on or take it off for the session (a surprise, the setting
 * being the way to choose).
 */
export function SeasonalLogo(props: { className: string; size: number; alt: string }) {
  const t = useT();
  const occasion = useOccasion();
  const shown = useLogoAccessory();
  const onClick = () => {
    if (useSeasons.getState().clickLogo(performance.now(), shown))
      notify.flash(t(`seasons.logo.${occasion}`));
  };
  return (
    // A decoration of the logo, not a control: the clicks are an easter egg for the mouse.
    <span className="seasonal-logo" onClick={onClick}>
      <img
        className={props.className}
        src="/baku.svg"
        alt={props.alt}
        width={props.size}
        height={props.size}
        draggable={false}
      />
      {/* React tip: `key` recreates the accessory when the occasion changes: it drops in again. */}
      {shown && <SeasonalAccessory key={occasion} occasion={occasion} />}
    </span>
  );
}
