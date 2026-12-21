// From Gitsune ae9906a `src/i18n/i18n.test.ts` and Inkoi d5ddf2a `src/i18n/i18n.test.ts`;
// differences: English, Baku texts and engine error codes.
import { afterEach, describe, expect, it } from 'vitest';
import { useSettings } from '../store/settings';
import { describeError, LANGUAGES, t, translate, type Translate } from './index';
import { BLOCKED_CATEGORIES } from '@bestiaire/connectors';
import { en } from './locales/en';
// The editor's texts, which the editor loads itself.
import './editorTexts';
import './settingsTexts';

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

// The texts of every language (the reference is bundled, the others are loaded on demand).
const ALL = await Promise.all(
  LANGUAGES.map(async (language) => ({
    code: language.code,
    messages: 'messages' in language ? language.messages : await language.load(),
  })),
);

describe('i18n', () => {
  it('every language provides every key of the English reference', () => {
    const reference = keys(en).sort();
    for (const language of ALL)
      expect(keys(language.messages).sort(), language.code).toEqual(reference);
  });

  it('every language keeps the same {name} variables', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const key of keys(en))
      for (const language of ALL)
        expect(vars(text(leaf(language.messages, key))), `${language.code}: ${key}`).toBe(
          vars(text(leaf(en, key))),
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

  it('refused addresses: each with its category, in every language', () => {
    const detail = '198.18.0.12 benchmark; 10.1.2.3 private';
    expect(describeError({ code: 'blocked', subject: 'Clarivate', detail }, t)).toBe(
      'Adresse locale ou privée refusée (Clarivate) : pour un serveur du réseau local, cochez ' +
        '« Réseau local » dans ses réglages. (adresse obtenue : 198.18.0.12 (plage de test, ' +
        'souvent utilisée par le DNS des proxys d’entreprise), 10.1.2.3 (réseau privé))',
    );
    // Old-format detail (a cause chain): shown as it is.
    expect(describeError({ code: 'blocked', subject: 'x', detail: 'dns error' }, t)).toContain(
      '(dns error)',
    );
    for (const language of LANGUAGES) {
      useSettings.setState({ language: language.code });
      for (const category of BLOCKED_CATEGORIES)
        expect(
          describeError({ code: 'blocked', subject: 'h', detail: `10.0.0.1 ${category}` }, t),
          `${language.code}: ${category}`,
        ).not.toMatch(/errors\.|\{/);
    }
  });

  it('an unknown key does not compile', () => {
    // @ts-expect-error key missing from the English reference: refused by TypeScript.
    expect(t('settings.unknown')).toBe('settings.unknown');
  });
});
