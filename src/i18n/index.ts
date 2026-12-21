// From Gitsune ae9906a `src/i18n/index.ts` and Inkoi d5ddf2a `src/i18n/index.ts`; differences:
// English comments, built on the suite engine (`engine.ts`, from Inkoi) with the language kept
// in the settings store (as Gitsune); English, the reference, loaded on demand like the other
// languages.
import { useSettings } from '../store/settings';
import { createI18n, type Paths, type Widen } from './engine';
import { LANGUAGES, type Language } from './languages';
import type { en } from './locales/en';

/**
 * Translations of Baku (French, English, Serbian Latin).
 *
 * - `locales/en/` is the reference: its type defines the keys (`Messages`). Every other language
 *   must provide them all, otherwise TypeScript refuses to compile. Like the others, its texts
 *   are loaded on demand (`loadLanguage`, before the first render): only its type is imported
 *   here.
 * - Texts are grouped by zone (`common`, `errors`, `settings`…), one file per zone and per
 *   language.
 * - A value is a text with `{name}` variables, or an object `{ one, few?, other }` for plurals,
 *   chosen from `count` with the rules of the language (`few`: Serbian, "3 fajla").
 * - In a component: `const t = useT()` and `useLocale()` (dates, numbers); elsewhere (stores,
 *   actions): `t(…)` and `currentLocale()`.
 *
 * Adding a language: create `locales/xx/` (same files, typed `Messages[...]`), then add it to
 * `LANGUAGES` (languages.ts).
 */
export type Messages = Widen<typeof en>;
export type MessageKey = Paths<typeof en>;
export type { Params } from './engine';
export { LANGUAGES, systemLanguage, type Language } from './languages';

export const {
  translate,
  t,
  useT,
  useLocale,
  currentLocale,
  languageInfo,
  loadLanguage,
  extendLanguage,
} = createI18n<typeof en, Language>({
  languages: LANGUAGES,
  getLanguage: () => useSettings.getState().language,
  // React tip: a narrow selector (one field): the component only re-renders when the language
  // changes, not on every other setting.
  useLanguage: () => useSettings((s) => s.language),
});

export type Translate = typeof t;

// Another language picked in the settings: its texts loaded (the components re-render then).
useSettings.subscribe((state, previous) => {
  if (state.language !== previous.language) void loadLanguage(state.language);
});

export { describeError, isEngineError, type EngineError } from './errors';
