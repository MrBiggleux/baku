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
const i18n = createI18n({
  reference: ref,
  languages: [
    { code: 'fr', name: 'Français', locale: 'fr-FR', flag: Flag, messages: ref },
    { code: 'en', name: 'English', locale: 'en-GB', flag: Flag, messages: en },
  ],
  getLanguage: () => current,
  useLanguage: () => current,
});

describe('i18n engine', () => {
  it('variables, plurals and fallback on the reference', () => {
    expect(i18n.translate('fr', 'hello', { name: 'Léa' })).toBe('Bonjour Léa');
    expect(i18n.translate('en', 'files', { count: 2 })).toBe('2 files');
    // Unknown language: the first one of the list.
    expect(i18n.translate('de', 'files', { count: 1 })).toBe('1 fichier');
    current = 'en';
    expect(i18n.t('hello', { name: 'Ann' })).toBe('Hello Ann');
    expect(i18n.currentLocale()).toBe('en-GB');
    current = 'fr';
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
