import { describe, expect, it } from 'vitest';
import {
  findTranslationUses,
  indexTranslations,
  missingIn,
  translationCompletions,
  translationLanguageOf,
} from './translations';

describe('translation keys', () => {
  it('finds the keys of templates and scripts', () => {
    const html = `<h1>{{ 'HOME.TITLE' | translate }}</h1>
<p translate="HOME.INTRO"></p>
<button [title]="'ACTIONS.SAVE' | translate:{ n: 2 }" [translate]="'ACTIONS.OK'"></button>
<span>{{ "plain" }}</span>`;
    expect(findTranslationUses(html, 'angular-html').map((u) => u.key)).toEqual([
      'HOME.TITLE',
      'HOME.INTRO',
      'ACTIONS.SAVE',
      'ACTIONS.OK',
    ]);
    const use = findTranslationUses(html, 'angular-html')[0];
    expect(html.slice(use.contentStart, use.contentEnd)).toBe('HOME.TITLE');
    const ts = `this.title = this.translate.instant('HOME.TITLE');
$translate('ERRORS.NOT_FOUND').then(show);
const x = foo('NOT.A.KEY');`;
    expect(findTranslationUses(ts, 'typescript').map((u) => u.key)).toEqual([
      'HOME.TITLE',
      'ERRORS.NOT_FOUND',
    ]);
  });

  it('indexes the files and completes level by level', () => {
    const fr = {
      path: 'src/assets/i18n/fr.json',
      name: 'fr.json',
      language: 'fr',
      text: '{"HOME":{"TITLE":"Accueil","INTRO":"Bienvenue"},"OK":"D’accord"}',
    };
    const en = {
      path: 'src/assets/i18n/en.json',
      name: 'en.json',
      language: 'en',
      text: '{"HOME":{"TITLE":"Home"},"OK":"OK"}',
    };
    const index = indexTranslations([fr, en]);
    expect(index.files.map((f) => f.language)).toEqual(['en', 'fr']);
    expect(index.keys.get('HOME.TITLE')?.places.map((p) => p.value)).toEqual(['Home', 'Accueil']);
    expect(missingIn(index, 'HOME.INTRO').map((f) => f.name)).toEqual(['en.json']);
    expect(translationCompletions(index, '').map((c) => [c.label, c.isSection])).toEqual([
      ['HOME', true],
      ['OK', false],
    ]);
    expect(translationCompletions(index, 'HOME.T', 'fr')).toMatchObject([
      { label: 'INTRO', from: 5, value: 'Bienvenue' },
      { label: 'TITLE', value: 'Accueil' },
    ]);
    expect(translationLanguageOf('en-US.json')).toBe('en-US');
    expect(translationLanguageOf('locale-fr.json')).toBe('fr');
    expect(translationLanguageOf('package.json')).toBeNull();
  });
});
