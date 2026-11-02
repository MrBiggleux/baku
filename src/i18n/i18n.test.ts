// From Gitsune ae9906a `src/i18n/i18n.test.ts` and Inkoi d5ddf2a `src/i18n/i18n.test.ts`;
// differences: English, Baku texts and engine error codes.
import { afterEach, describe, expect, it } from 'vitest';
import { useSettings } from '../store/settings';
import { describeError, LANGUAGES, t, translate, type Translate } from './index';
import { fr } from './locales/fr';

/** Every key of a translation object (leaves: texts and plurals). */
function keys(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  const record = node as Record<string, unknown>;
  if ('one' in record && 'other' in record) return [prefix];
  return Object.entries(record).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

const leaf = (messages: unknown, key: string) =>
  key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], messages);
const text = (value: unknown) =>
  typeof value === 'string' ? value : (value as { other: string }).other;

/** Engine error codes (`baku_core::ErrorCode`, kebab-case). */
const ENGINE_CODES = [
  'not-found',
  'permission-denied',
  'invalid-data',
  'cancelled',
  'outside-workspace',
  'too-large',
  'io',
  'internal',
];

afterEach(() => useSettings.setState({ language: 'fr' }));

describe('i18n', () => {
  it('every language provides every key of the French reference', () => {
    const reference = keys(fr).sort();
    for (const language of LANGUAGES)
      expect(keys(language.messages).sort(), language.code).toEqual(reference);
  });

  it('every language keeps the same {name} variables', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const key of keys(fr))
      for (const language of LANGUAGES)
        expect(vars(text(leaf(language.messages, key))), `${language.code}: ${key}`).toBe(
          vars(text(leaf(fr, key))),
        );
  });

  it('plurals follow the language (few in Serbian)', () => {
    expect(translate('fr', 'common.files', { count: 1 })).toBe('1 fichier');
    expect(translate('fr', 'common.files', { count: 3 })).toBe('3 fichiers');
    expect(translate('en', 'common.files', { count: 1 })).toBe('1 file');
    expect(translate('sr', 'common.files', { count: 1 })).toBe('1 fajl');
    expect(translate('sr', 'common.files', { count: 3 })).toBe('3 fajla');
    expect(translate('sr', 'common.files', { count: 7 })).toBe('7 fajlova');
    expect(translate('sr', 'common.files', { count: 21 })).toBe('21 fajl');
  });

  it('localised numbers in variables', () => {
    expect(translate('fr', 'common.files', { count: 1200 })).toBe('1 200 fichiers');
    expect(translate('en', 'common.files', { count: 1200 })).toBe('1,200 files');
  });

  it('t() follows the language of the settings', () => {
    expect(t('common.version', { version: '0.1.0' })).toBe('Version 0.1.0');
    useSettings.setState({ language: 'sr' });
    expect(t('common.version', { version: '0.1.0' })).toBe('Verzija 0.1.0');
  });

  it('every engine error code is translated, with and without subject', () => {
    for (const language of LANGUAGES) {
      const tr: Translate = (key, params) => translate(language.code, key, params);
      for (const code of ENGINE_CODES) {
        expect(
          describeError({ code, subject: 'a.sln' }, tr),
          `${language.code}: ${code}`,
        ).toContain('a.sln');
        expect(describeError({ code }, tr), `${language.code}: ${code}`).not.toMatch(/errors\.|\{/);
      }
    }
  });

  it('engine errors: subject, short variant, detail, unknown code, JavaScript errors', () => {
    expect(describeError({ code: 'not-found', subject: 'a.sln' }, t)).toBe('Introuvable : a.sln.');
    expect(describeError({ code: 'not-found' }, t)).toBe('Fichier ou dossier introuvable.');
    expect(describeError({ code: 'io', subject: 'b.cs', detail: 'disque plein' }, t)).toBe(
      'Lecture ou écriture impossible : b.cs. (disque plein)',
    );
    expect(describeError({ code: 'oops' }, t)).toBe('Erreur inattendue (oops).');
    expect(describeError(new Error('raw'), t)).toBe('raw');
    expect(describeError('text', t)).toBe('text');
    useSettings.setState({ language: 'en' });
    expect(describeError({ code: 'permission-denied' }, t)).toBe('Access denied by the system.');
  });

  it('an unknown key does not compile', () => {
    // @ts-expect-error key missing from the French reference: refused by TypeScript.
    expect(t('settings.unknown')).toBe('settings.unknown');
  });
});
