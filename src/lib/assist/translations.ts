// Translation keys of Angular and AngularJS projects (ngx-translate, Transloco,
// angular-translate): the keys the templates and scripts use (`'HOME.TITLE' | translate`,
// `translate="HOME.TITLE"`, `translate.instant('…')`, `$translate('…')`), and the JSON files
// they come from (`assets/i18n/fr.json`…), one per language, nested objects joined with dots.
// Completion segment by segment, the value in each language, the files where a key is
// missing. Keys are case-sensitive, as these libraries read them. Pure, tested.
import { jsonKeys } from '../config/keys';
import { scriptLiterals } from '../regex/locate';

export interface TranslationUse {
  /** The literal, quotes included, and its content. */
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  key: string;
}

const MARKUP = new Set(['html', 'angular-html']);
const SCRIPT = new Set(['typescript', 'angular-ts', 'javascript', 'typescriptreact']);
export const TRANSLATION_LANGUAGES = [...MARKUP, ...SCRIPT];

const SCRIPT_CALL =
  /(?:\b(?:translate\w*|transloco\w*|i18n\w*|\$translate)\s*\.\s*(?:instant|get|stream|translate|selectTranslate|selectTranslation)|\$translate|\$filter\(\s*['"]translate['"]\s*\))\s*\(\s*$/i;

/** The translation keys a template or a script reads (literals only). */
export function findTranslationUses(text: string, language: string): TranslationUse[] {
  const out: TranslationUse[] = [];
  const push = (start: number, contentStart: number, contentEnd: number) =>
    out.push({
      start,
      end: contentEnd + 1,
      contentStart,
      contentEnd,
      key: text.slice(contentStart, contentEnd),
    });
  if (MARKUP.has(language)) {
    // `'KEY' | translate`, `"KEY" | transloco`.
    for (const m of text.matchAll(/(['"])([^'"\n{}]*)\1\s*\|\s*(?:translate|transloco)\b/g))
      push(m.index!, m.index! + 1, m.index! + 1 + m[2].length);
    // AngularJS `translate="KEY"`, ngx-translate `[translate]="'KEY'"`.
    for (const m of text.matchAll(
      /(\[translate\]\s*=\s*"'|\btranslate\s*=\s*")([^"'{}\n]*)['"]/g,
    )) {
      const contentStart = m.index! + m[1].length;
      push(contentStart - 1, contentStart, contentStart + m[2].length);
    }
    // In a script of the page (AngularJS controllers inline).
  }
  if (SCRIPT.has(language))
    for (const lit of scriptLiterals(text)) {
      if (lit.interpolated || lit.encoding === 'js-regex') continue;
      if (SCRIPT_CALL.test(text.slice(Math.max(0, lit.start - 120), lit.start)))
        push(lit.start, lit.contentStart, lit.contentEnd);
    }
  return out.sort((a, b) => a.start - b.start);
}

/* The files. */

/** Folders of a project (relative to its root) where translation files usually are. */
export const TRANSLATION_DIRS = [
  'src/assets/i18n',
  'src/assets/locale',
  'src/assets/locales',
  'src/assets/lang',
  'public/i18n',
  'public/assets/i18n',
  'public/locales',
  'src/i18n',
  'src/locale',
  'src/locales',
  'src/app/i18n',
  'assets/i18n',
  'app/i18n',
  'app/locales',
  'app/lang',
  'i18n',
  'locales',
  'lang',
  'languages',
  'translations',
];

/** The language of a translation file name (`fr.json`, `en-US.json`, `locale-fr.json`). */
export function translationLanguageOf(name: string): string | null {
  const m =
    /^(?:locale[-_]|lang[-_]|messages[-_.])?([a-z]{2,3}(?:[-_][A-Za-z]{2,4})?)\.json$/i.exec(name);
  return m ? m[1].replace('_', '-') : null;
}

export interface TranslationFile {
  path: string;
  name: string;
  language: string;
  text: string;
}

export interface TranslationKey {
  key: string;
  isSection: boolean;
  places: { file: TranslationFile; offset: number; value: string | null }[];
}

export interface TranslationIndex {
  files: TranslationFile[];
  keys: Map<string, TranslationKey>;
}

export function indexTranslations(files: readonly TranslationFile[]): TranslationIndex {
  const sorted = [...files].sort((a, b) => a.language.localeCompare(b.language));
  const keys = new Map<string, TranslationKey>();
  for (const file of sorted)
    for (const k of jsonKeys(file.text)) {
      if (k.kind === 'array') continue;
      const key = k.key.replace(/:/g, '.');
      let entry = keys.get(key);
      if (!entry) keys.set(key, (entry = { key, isSection: false, places: [] }));
      if (k.kind === 'section') entry.isSection = true;
      entry.places.push({ file, offset: k.offset, value: k.value });
    }
  return { files: sorted, keys };
}

/** The files that lack a key (a leaf in at least one other file). */
export function missingIn(index: TranslationIndex, key: string): TranslationFile[] {
  const entry = index.keys.get(key);
  if (!entry) return index.files;
  return index.files.filter((f) => !entry.places.some((p) => p.file === f));
}

export interface TranslationCompletion {
  label: string;
  key: string;
  isSection: boolean;
  children: number;
  /** The value in the first file (by language order), for a leaf. */
  value: string | null;
  /** Offset in the typed text where the replaced segment starts. */
  from: number;
}

/** The keys at the level being typed (`HOME.TI` → the keys of `HOME`). */
export function translationCompletions(
  index: TranslationIndex,
  typed: string,
  preferred?: string,
): TranslationCompletion[] {
  const dot = typed.lastIndexOf('.');
  const parent = dot < 0 ? '' : typed.slice(0, dot);
  const depth = parent ? parent.split('.').length : 0;
  const out: TranslationCompletion[] = [];
  for (const [key, entry] of index.keys) {
    const parts = key.split('.');
    if (parts.length !== depth + 1 || (parent && !key.startsWith(`${parent}.`))) continue;
    const children = [...index.keys.keys()].filter(
      (k) => k.startsWith(`${key}.`) && k.split('.').length === depth + 2,
    ).length;
    const place =
      entry.places.find((p) => preferred && p.file.language.startsWith(preferred)) ??
      entry.places[0];
    out.push({
      label: parts[parts.length - 1],
      key,
      isSection: entry.isSection,
      children,
      value: entry.isSection ? null : (place?.value ?? null),
      from: dot + 1,
    });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}
