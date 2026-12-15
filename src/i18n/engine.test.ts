// From Inkoi d5ddf2a `src/bestiaire/i18n/i18n.test.ts`; differences: English, the engine error
// helper is tested with the app texts (i18n.test.ts).
import { describe, expect, it } from 'vitest';
import { createI18n, systemLanguage, type Widen } from './engine';

const ref = {
  hello: 'Bonjour {name}',
  files: { one: '{count} fichier', other: '{count} fichiers' },
};
const en: Widen<typeof ref> = {
  hello: 'Hello {name}',
  files: { one: '{count} file', other: '{count} files' },
};
const Flag = () => null;
let current = 'fr';
const i18n = createI18n<typeof ref, 'fr' | 'en'>({
  languages: [
    { code: 'fr', name: 'Français', locale: 'fr-FR', flag: Flag, messages: ref },
    { code: 'en', name: 'English', locale: 'en-GB', flag: Flag, messages: en },
  ],
  getLanguage: () => current,
  useLanguage: () => current,
});

describe('i18n engine', () => {
  it('variables, plurals and the first language for an unknown one', () => {
    expect(i18n.translate('fr', 'hello', { name: 'Léa' })).toBe('Bonjour Léa');
    expect(i18n.translate('en', 'files', { count: 2 })).toBe('2 files');
    // Unknown language: the first one of the list.
    expect(i18n.translate('de', 'files', { count: 1 })).toBe('1 fichier');
    current = 'en';
    expect(i18n.t('hello', { name: 'Ann' })).toBe('Hello Ann');
    expect(i18n.currentLocale()).toBe('en-GB');
    current = 'fr';
  });

  it('loads a language on demand, falls back on the last texts loaded, extends a language', async () => {
    let loads = 0;
    const lazy = createI18n<typeof ref, 'fr' | 'en'>({
      languages: [
        {
          code: 'fr',
          name: 'Français',
          locale: 'fr-FR',
          flag: Flag,
          load: async () => (loads++, { ...ref, files: { ...ref.files } }),
        },
        {
          code: 'en',
          name: 'English',
          locale: 'en-GB',
          flag: Flag,
          load: async () => (loads++, en),
        },
      ],
      getLanguage: () => 'fr',
      useLanguage: () => 'fr',
    });
    // Nothing loaded: the key itself.
    expect(lazy.translate('fr', 'hello', { name: 'Léa' })).toBe('hello');
    // A completion waits for its language…
    lazy.extendLanguage('fr', (fr) => Object.assign(fr.files, { other: '{count} documents' }));
    await lazy.loadLanguage('fr');
    expect(lazy.translate('fr', 'files', { count: 3 })).toBe('3 documents');
    // …or applies at once once it is loaded.
    lazy.extendLanguage('fr', (fr) => Object.assign(fr.files, { one: '{count} document' }));
    expect(lazy.translate('fr', 'files', { count: 1 })).toBe('1 document');
    // English not loaded yet (just picked): the French texts meanwhile.
    expect(lazy.translate('en', 'hello', { name: 'Ann' })).toBe('Bonjour Ann');
    await lazy.loadLanguage('en');
    await lazy.loadLanguage('en');
    expect(lazy.translate('en', 'hello', { name: 'Ann' })).toBe('Hello Ann');
    expect(loads).toBe(2);
  });

  it('a missing variable is kept as is', () => {
    expect(i18n.translate('en', 'hello')).toBe('Hello {name}');
    expect(i18n.translate('en', 'hello', {})).toBe('Hello {name}');
  });

  it('system language among the available ones', () => {
    const tag = (typeof navigator === 'undefined' ? '' : navigator.language).toLowerCase();
    expect(systemLanguage(['fr', 'en', 'sr'], 'en')).toBe(
      tag.startsWith('fr') ? 'fr' : tag.startsWith('sr') ? 'sr' : 'en',
    );
    expect(systemLanguage(['xx'] as const, 'xx')).toBe('xx');
  });
});
