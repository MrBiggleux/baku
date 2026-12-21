// From Gitsune ae9906a `src/i18n/languages.ts`; differences: English comments, `LanguageInfo`
// and `systemLanguage` come from the suite engine (`engine.ts`, from Inkoi).
import { FR, GB, RS } from 'country-flag-icons/react/3x2';
import { systemLanguage as pickSystemLanguage, type LanguageInfo } from './engine';
import type { Messages } from './index';

/**
 * Languages of the UI (the same as the whole Bestiaire suite). Each one is loaded on first use
 * (`loadLanguage`, before the first render): about 290 KB of texts each, only those of the
 * language in use parsed. English is the reference: its type defines the keys, and it is the
 * first (the language of an unknown code).
 */
export const LANGUAGES = [
  {
    code: 'en',
    name: 'English',
    locale: 'en-GB',
    flag: GB,
    load: () => import('./locales/en').then((m) => m.en),
  },
  {
    code: 'fr',
    name: 'Français',
    locale: 'fr-FR',
    flag: FR,
    load: () => import('./locales/fr').then((m) => m.fr),
  },
  {
    code: 'sr',
    name: 'Srpski',
    locale: 'sr-Latn-RS',
    flag: RS,
    load: () => import('./locales/sr').then((m) => m.sr),
  },
] as const satisfies readonly LanguageInfo<Messages>[];

export type Language = (typeof LANGUAGES)[number]['code'];

/** System language if it is available, otherwise English (Gitsune's rule). */
export const systemLanguage = (): Language =>
  pickSystemLanguage(
    LANGUAGES.map((l) => l.code),
    'en',
  );
