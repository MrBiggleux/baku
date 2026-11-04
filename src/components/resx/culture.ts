// Names of the culture columns of the `.resx` editor (issue #62).
import type { Translate } from '../../i18n';

/** Name of a culture column: "Neutral" or the language in the UI's language (`fr — French`). */
export function cultureLabel(culture: string, locale: string, t: Translate): string {
  if (!culture) return t('resx.neutral');
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(culture);
    return name && name !== culture ? `${culture} — ${name}` : culture;
  } catch {
    return culture;
  }
}
