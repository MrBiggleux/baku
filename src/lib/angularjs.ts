// AngularJS (1.x) navigation, which VS Code dropped: the registrations of the workspace
// (`.controller('Name'`, `.component('name'`, `.directive`, `.service`, `.factory`, `.filter`…)
// found by a search, then "Go to definition" from a template (`ng-controller="ReportsCtrl as
// vm"`, `<report-list>`, an attribute directive, `| myFilter`) or from code (`templateUrl:
// 'x.html'`, `controller: 'ReportsCtrl'`, an injected service). Pure and tested
// (angularjs.test.ts); the editor side: editor/angularjs.ts.

export type AngularKind =
  | 'controller'
  | 'component'
  | 'directive'
  | 'service'
  | 'factory'
  | 'filter'
  | 'provider'
  | 'constant'
  | 'value';

export interface AngularSymbol {
  kind: AngularKind;
  /** As registered (`reportList`, `ReportsCtrl`). */
  name: string;
  path: string;
  /** 1-based. */
  line: number;
  column: number;
}

/** The search finding the registrations (a regular expression of the engine). */
export const REGISTRATION_QUERY = String.raw`\.(controller|component|directive|service|factory|filter|provider|constant|value)\(\s*['"][\w.$-]+['"]`;

const REGISTRATION =
  /\.(controller|component|directive|service|factory|filter|provider|constant|value)\(\s*(['"])([\w.$-]+)\2/g;

/** The registrations in a line of code (a search match's line). */
export function registrationsIn(text: string, path: string, line: number): AngularSymbol[] {
  const out: AngularSymbol[] = [];
  for (const m of text.matchAll(REGISTRATION))
    out.push({
      kind: m[1] as AngularKind,
      name: m[3],
      path,
      line,
      column: (m.index ?? 0) + m[0].indexOf(m[3]) + 1,
    });
  return out;
}

/** `report-list` → `reportList`, `data-report-list` / `x-report-list` too. */
export const camelOf = (kebab: string) =>
  kebab.replace(/^(data|x)-/, '').replace(/[-_:]+(\w)/g, (_, c: string) => c.toUpperCase());

/** What the position designates. */
export type AngularTarget =
  { kind: 'symbol'; names: string[]; kinds: AngularKind[] } | { kind: 'template'; url: string };

const wordAt = (text: string, offset: number, chars = /[\w$.-]/) => {
  let start = offset;
  let end = offset;
  while (start > 0 && chars.test(text[start - 1])) start--;
  while (end < text.length && chars.test(text[end])) end++;
  return { word: text.slice(start, end), start, end };
};

/** The AngularJS name at an offset of an HTML template. */
export function templateTarget(text: string, offset: number): AngularTarget | null {
  // Inside an attribute value: `ng-controller="ReportsCtrl as vm"`, `ng-include="'x.html'"`.
  const before = text.slice(0, offset);
  const attribute = /([\w:-]+)\s*=\s*(?:"[^"]*|'[^']*)$/.exec(before);
  if (attribute) {
    const [, name] = attribute;
    const { word } = wordAt(text, offset, /[\w$./-]/);
    if (name === 'ng-controller' || name === 'data-ng-controller')
      return { kind: 'symbol', names: [word.split('.')[0]], kinds: ['controller'] };
    if ((name === 'ng-include' || name === 'data-ng-include') && /\.html?$/i.test(word))
      return { kind: 'template', url: word };
    // `| currency` in an expression: a filter.
    const pipe = /\|\s*([\w$]*)$/.exec(before);
    if (pipe)
      return { kind: 'symbol', names: [wordAt(text, offset, /[\w$]/).word], kinds: ['filter'] };
  }
  // `{{ total | money }}`: a filter.
  const mustache = before.lastIndexOf('{{') > before.lastIndexOf('}}');
  if (mustache && /\|\s*[\w$]*$/.test(before))
    return { kind: 'symbol', names: [wordAt(text, offset, /[\w$]/).word], kinds: ['filter'] };
  // A tag or an attribute name: a component or a directive.
  const { word, start } = wordAt(text, offset, /[\w:-]/);
  if (!word) return null;
  const isTag = text[start - 1] === '<' || text.slice(start - 2, start) === '</';
  const isAttribute =
    /\s$/.test(text.slice(Math.max(0, start - 1), start)) && /<[\w-]+[^>]*$/.test(before);
  if (isTag || isAttribute) {
    if (!word.includes('-') && isTag) return null;
    return {
      kind: 'symbol',
      names: [camelOf(word)],
      kinds: isTag ? ['component', 'directive'] : ['directive', 'component'],
    };
  }
  return null;
}

/** The AngularJS name at an offset of a script (`templateUrl`, `controller`, an injected service). */
export function scriptTarget(text: string, offset: number): AngularTarget | null {
  const line = text.slice(
    text.lastIndexOf('\n', offset - 1) + 1,
    text.indexOf('\n', offset) < 0 ? text.length : text.indexOf('\n', offset),
  );
  const column = offset - (text.lastIndexOf('\n', offset - 1) + 1);
  const property = /(templateUrl|controller|component)\s*:\s*(['"])([^'"]+)\2/g;
  for (const m of line.matchAll(property)) {
    const start = (m.index ?? 0) + m[0].indexOf(m[3]);
    if (column < start || column > start + m[3].length) continue;
    if (m[1] === 'templateUrl') return { kind: 'template', url: m[3] };
    return {
      kind: 'symbol',
      names: [m[3].split(/\s+as\s+/)[0]],
      kinds: m[1] === 'controller' ? ['controller'] : ['component'],
    };
  }
  const { word } = wordAt(text, offset, /[\w$]/);
  if (!word) return null;
  return {
    kind: 'symbol',
    names: [word],
    kinds: ['service', 'factory', 'provider', 'constant', 'value', 'controller', 'filter'],
  };
}

/** The registrations a target designates, the preferred kind first. */
export function resolveSymbol(
  index: readonly AngularSymbol[],
  target: Extract<AngularTarget, { kind: 'symbol' }>,
): AngularSymbol[] {
  return target.kinds.flatMap((kind) =>
    index.filter((s) => s.kind === kind && target.names.includes(s.name)),
  );
}

/**
 * The places a template URL may name, most likely first: relative to the script, then to the
 * site root (its leading `/` or `~/` removed), as a file name to look for at last.
 */
export function templateCandidates(url: string, from: string): string[] {
  const clean = url.replace(/^~?\//, '').split(/[?#]/)[0];
  const folder = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  const join = (base: string, rel: string) => {
    const parts = base ? base.split('/') : [];
    for (const part of rel.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  };
  return [...new Set([join(folder, clean), clean])];
}
