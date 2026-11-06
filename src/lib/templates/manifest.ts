// Manifest of a pattern template (issue #55): `template.json` next to the template's files, in
// `src/templates/patterns/` (built-in), `.baku/templates/` (workspace), the user's templates
// folder, or a plugin folder (`contributes.templates`). Format: docs/templates.md. Validation is
// strict: a mistake is reported with the field, never ignored. Pure, tested.
import { testCondition } from './engine';

/** A text of the manifest: one for every language, or one per language (`en` the fallback). */
export type ManifestText = string | { en: string; fr?: string; sr?: string };

export const CATEGORIES = ['creational', 'structural', 'behavioural', 'architecture'] as const;
export type Category = (typeof CATEGORIES)[number];

export type TemplateLanguage = 'csharp' | 'typescript';

export type ParameterType = 'identifier' | 'text' | 'list' | 'boolean' | 'choice';

export interface TemplateParameter {
  id: string;
  type: ParameterType;
  title: ManifestText;
  description?: ManifestText;
  /** Identifier or text: a string; list: strings; boolean: a boolean; choice: an option value. */
  default?: string | boolean | string[];
  options?: { value: string; title: ManifestText }[];
  /** Number of items of a list. */
  min?: number;
  max?: number;
  /** Shown (and used) only when this condition holds. */
  when?: string;
}

export interface TemplateFile {
  /** Path of the generated file, relative to the folder of creation; placeholders allowed. */
  path: string;
  /** File of the template folder holding its text. */
  template: string;
  when?: string;
  /** One file per item of this list parameter; the item is `item` (and `this`). */
  each?: string;
  /**
   * C# file written as it is: no namespace added around it (the default wraps the body of a
   * `.cs` file in the namespace of its folder).
   */
  raw?: boolean;
}

/**
 * What a pattern is for (issue #97): shown in the **Guide** tab of the dialog, searched, and
 * given to the pattern advisor (the AI, or the local suggestions when AI is off).
 */
export interface TemplateGuide {
  /** The problem the pattern solves, in one or two sentences. */
  intent: ManifestText;
  /** Situations it fits (two to four). */
  useWhen: ManifestText[];
  /** Situations where it is the wrong tool (one to three). */
  avoidWhen: ManifestText[];
  /** A concrete scenario, in the vocabulary of an application. */
  example: ManifestText;
  /** Mistakes people make with it. */
  pitfalls?: ManifestText[];
  /** Ids of templates often used with it, or instead of it. */
  related?: string[];
}

export interface TemplateManifest {
  /** Format of the manifest (1). */
  format: 1;
  /** Unique, `language.name` by convention (`csharp.strategy`); a later source overrides it. */
  id: string;
  language: TemplateLanguage;
  /** `angular`: only in an Angular workspace (an `angular.json` above the folder). */
  framework?: 'angular';
  category: Category;
  title: ManifestText;
  description: ManifestText;
  /** Extra words for the search of the dialog. */
  keywords?: string;
  /** When to use the pattern, and when not (the Guide tab). */
  guide?: TemplateGuide;
  /** Mermaid diagram of the structure (`classDiagram`…), placeholders allowed. */
  diagram?: string;
  /** Suggested sub-folder for the files ('' or absent: the folder of creation). */
  folder?: string;
  /** Spaces per level in the template files (4 for C#, 2 for TypeScript by default). */
  indent?: number;
  /** Minimum versions: C# language version, Angular major version. */
  requires?: { csharp?: number; angular?: number };
  parameters: TemplateParameter[];
  files: TemplateFile[];
  /** Lines added to the dependency injection setup (`{{services}}` is its receiver). */
  registration?: { lines: string[]; usings?: string[]; when?: string };
  /** NuGet or npm packages the generated code needs (shown in the dialog). */
  packages?: { id: string; version?: string; when?: string }[];
}

/** Names the engine gives every template; parameters cannot take them. */
export const CONTEXT_NAMES = [
  'namespace',
  'fileScoped',
  'nullable',
  'records',
  'langVersion',
  'framework',
  'services',
  'angular',
  'angularVersion',
  'standalone',
  'standaloneProperty',
  'signals',
  'inject',
  'functionalInterceptors',
  'componentSuffix',
  'componentType',
  'serviceSuffix',
  'serviceType',
  'interceptorSuffix',
  'prefix',
  'style',
  'item',
  'this',
] as const;

/** A mistake of a manifest: the field (`parameters.name.default`) and what is wrong. */
export class ManifestError extends Error {
  constructor(
    readonly field: string,
    readonly problem: string,
  ) {
    super(`${field}: ${problem}`);
    this.name = 'ManifestError';
  }
}

const isText = (value: unknown): value is ManifestText =>
  (typeof value === 'string' && !!value.trim()) ||
  (!!value &&
    typeof value === 'object' &&
    typeof (value as { en?: unknown }).en === 'string' &&
    Object.entries(value).every(
      ([k, v]) => ['en', 'fr', 'sr'].includes(k) && typeof v === 'string',
    ));

const ID = /^[a-z][\w-]*(\.[\w-]+)*$/i;
const PARAMETER_ID = /^[a-z]\w*$/i;

function only(object: Record<string, unknown>, field: string, keys: string[]) {
  for (const key of Object.keys(object))
    if (!keys.includes(key))
      throw new ManifestError(`${field}${field ? '.' : ''}${key}`, 'unknown field');
}

function checkCondition(source: unknown, field: string, names: Record<string, unknown>) {
  if (source === undefined) return;
  if (typeof source !== 'string') throw new ManifestError(field, 'a condition text is expected');
  try {
    testCondition(source, names as never);
  } catch (error) {
    throw new ManifestError(field, error instanceof Error ? error.message : String(error));
  }
}

const isTexts = (value: unknown, min: number) =>
  Array.isArray(value) && value.length >= min && value.every(isText);

/** Checks the `guide` of a manifest (related ids are checked against the catalogue later). */
function checkGuide(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new ManifestError('guide', 'an object is expected');
  const g = raw as Record<string, unknown>;
  only(g, 'guide', ['intent', 'useWhen', 'avoidWhen', 'example', 'pitfalls', 'related']);
  for (const key of ['intent', 'example'])
    if (!isText(g[key])) throw new ManifestError(`guide.${key}`, 'a text is expected');
  for (const key of ['useWhen', 'avoidWhen'])
    if (!isTexts(g[key], 1)) throw new ManifestError(`guide.${key}`, 'a list of texts is expected');
  if (g.pitfalls !== undefined && !isTexts(g.pitfalls, 0))
    throw new ManifestError('guide.pitfalls', 'a list of texts is expected');
  if (
    g.related !== undefined &&
    !(Array.isArray(g.related) && g.related.every((id) => typeof id === 'string' && ID.test(id)))
  )
    throw new ManifestError('guide.related', 'a list of template ids is expected');
}

/** A safe relative path: no `..`, no absolute path, `/` separators. */
const safePath = (path: string) =>
  !!path && !path.startsWith('/') && !/^[a-z]:/i.test(path) && !path.split(/[\\/]/).includes('..');

/**
 * Checks a parsed `template.json` against the files of its folder (`files`: names relative to
 * the folder). Throws a `ManifestError` on the first mistake; returns the typed manifest.
 */
export function validateManifest(json: unknown, files: readonly string[]): TemplateManifest {
  if (!json || typeof json !== 'object' || Array.isArray(json))
    throw new ManifestError('', 'an object is expected');
  const m = json as Record<string, unknown>;
  only(m, '', [
    '$schema',
    'format',
    'id',
    'language',
    'framework',
    'category',
    'title',
    'description',
    'keywords',
    'guide',
    'diagram',
    'folder',
    'indent',
    'requires',
    'parameters',
    'files',
    'registration',
    'packages',
  ]);
  if (m.format !== 1) throw new ManifestError('format', 'only format 1 is known');
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new ManifestError('id', 'invalid id');
  if (m.language !== 'csharp' && m.language !== 'typescript')
    throw new ManifestError('language', '"csharp" or "typescript" expected');
  if (m.framework !== undefined && m.framework !== 'angular')
    throw new ManifestError('framework', 'only "angular" is known');
  if (!CATEGORIES.includes(m.category as Category))
    throw new ManifestError('category', `one of ${CATEGORIES.join(', ')} expected`);
  for (const key of ['title', 'description'])
    if (!isText(m[key])) throw new ManifestError(key, 'a text is expected');
  for (const key of ['keywords', 'diagram', 'folder'])
    if (m[key] !== undefined && typeof m[key] !== 'string')
      throw new ManifestError(key, 'a text is expected');
  if (m.guide !== undefined) checkGuide(m.guide);
  if (m.indent !== undefined && !(Number.isInteger(m.indent) && (m.indent as number) > 0))
    throw new ManifestError('indent', 'a positive number is expected');
  if (m.requires !== undefined) {
    if (!m.requires || typeof m.requires !== 'object')
      throw new ManifestError('requires', 'an object is expected');
    only(m.requires as Record<string, unknown>, 'requires', ['csharp', 'angular']);
    for (const [key, value] of Object.entries(m.requires))
      if (typeof value !== 'number')
        throw new ManifestError(`requires.${key}`, 'a number is expected');
  }

  // Names a condition may use: the context and the parameters (filled with neutral values).
  const names: Record<string, unknown> = Object.fromEntries(CONTEXT_NAMES.map((n) => [n, '']));
  if (!Array.isArray(m.parameters)) throw new ManifestError('parameters', 'a list is expected');
  const ids = new Set<string>();
  for (const [index, raw] of m.parameters.entries()) {
    const field = `parameters.${(raw as { id?: string })?.id ?? index}`;
    if (!raw || typeof raw !== 'object') throw new ManifestError(field, 'an object is expected');
    const p = raw as Record<string, unknown>;
    only(p, field, [
      'id',
      'type',
      'title',
      'description',
      'default',
      'options',
      'min',
      'max',
      'when',
    ]);
    if (typeof p.id !== 'string' || !PARAMETER_ID.test(p.id))
      throw new ManifestError(`${field}.id`, 'invalid id');
    if (ids.has(p.id)) throw new ManifestError(`${field}.id`, 'duplicate id');
    if ((CONTEXT_NAMES as readonly string[]).includes(p.id))
      throw new ManifestError(`${field}.id`, 'reserved name');
    ids.add(p.id);
    if (!['identifier', 'text', 'list', 'boolean', 'choice'].includes(p.type as string))
      throw new ManifestError(`${field}.type`, 'unknown type');
    if (!isText(p.title)) throw new ManifestError(`${field}.title`, 'a text is expected');
    if (p.description !== undefined && !isText(p.description))
      throw new ManifestError(`${field}.description`, 'a text is expected');
    const value = p.default;
    const typeOk =
      value === undefined ||
      (p.type === 'boolean'
        ? typeof value === 'boolean'
        : p.type === 'list'
          ? Array.isArray(value) && value.every((v) => typeof v === 'string')
          : typeof value === 'string');
    if (!typeOk) throw new ManifestError(`${field}.default`, `does not fit the type ${p.type}`);
    if (p.type === 'choice') {
      const options = p.options;
      if (!Array.isArray(options) || !options.length)
        throw new ManifestError(`${field}.options`, 'a choice needs options');
      for (const option of options as Record<string, unknown>[]) {
        if (typeof option?.value !== 'string' || !isText(option.title))
          throw new ManifestError(`${field}.options`, 'each option needs a value and a title');
      }
      if (value !== undefined && !options.some((o: { value: string }) => o.value === value))
        throw new ManifestError(`${field}.default`, 'not one of the options');
    } else if (p.options !== undefined)
      throw new ManifestError(`${field}.options`, 'only for a choice');
    names[p.id] = p.type === 'list' ? [] : '';
  }
  for (const raw of m.parameters as Record<string, unknown>[])
    checkCondition(raw.when, `parameters.${raw.id as string}.when`, names);

  if (!Array.isArray(m.files) || !m.files.length)
    throw new ManifestError('files', 'a list is expected');
  for (const [index, raw] of m.files.entries()) {
    const field = `files.${index}`;
    if (!raw || typeof raw !== 'object') throw new ManifestError(field, 'an object is expected');
    const f = raw as Record<string, unknown>;
    only(f, field, ['path', 'template', 'when', 'each', 'raw']);
    if (typeof f.path !== 'string' || !safePath(f.path))
      throw new ManifestError(`${field}.path`, 'a relative path is expected');
    if (typeof f.template !== 'string' || !safePath(f.template))
      throw new ManifestError(`${field}.template`, 'a relative path is expected');
    if (!files.includes(f.template))
      throw new ManifestError(`${field}.template`, `file "${f.template}" not found`);
    checkCondition(f.when, `${field}.when`, names);
    if (f.each !== undefined) {
      const list = (m.parameters as { id: string; type: string }[]).find((p) => p.id === f.each);
      if (list?.type !== 'list')
        throw new ManifestError(`${field}.each`, 'a list parameter is expected');
    }
    if (f.raw !== undefined && typeof f.raw !== 'boolean')
      throw new ManifestError(`${field}.raw`, 'a boolean is expected');
  }
  if (m.registration !== undefined) {
    const r = m.registration as Record<string, unknown>;
    if (!r || typeof r !== 'object')
      throw new ManifestError('registration', 'an object is expected');
    only(r, 'registration', ['lines', 'usings', 'when']);
    if (!Array.isArray(r.lines) || !r.lines.every((l) => typeof l === 'string'))
      throw new ManifestError('registration.lines', 'a list of lines is expected');
    if (
      r.usings !== undefined &&
      !(Array.isArray(r.usings) && r.usings.every((u) => typeof u === 'string'))
    )
      throw new ManifestError('registration.usings', 'a list of namespaces is expected');
    checkCondition(r.when, 'registration.when', names);
  }
  if (m.packages !== undefined) {
    if (!Array.isArray(m.packages)) throw new ManifestError('packages', 'a list is expected');
    for (const [index, raw] of m.packages.entries()) {
      const p = raw as Record<string, unknown>;
      if (typeof p?.id !== 'string')
        throw new ManifestError(`packages.${index}.id`, 'a text is expected');
      only(p, `packages.${index}`, ['id', 'version', 'when']);
      checkCondition(p.when, `packages.${index}.when`, names);
    }
  }
  return m as unknown as TemplateManifest;
}

/** Every text of a guide in a language, one per line (search, local suggestions). */
export function guideText(guide: TemplateGuide | undefined, language: string): string {
  if (!guide) return '';
  return [guide.intent, ...guide.useWhen, guide.example]
    .map((text) => textIn(text, language))
    .join('\n');
}

/** The text of a manifest in a language (English, then any, as fallbacks). */
export function textIn(text: ManifestText | undefined, language: string): string {
  if (text === undefined) return '';
  if (typeof text === 'string') return text;
  return text[language as 'en'] ?? text.en;
}
