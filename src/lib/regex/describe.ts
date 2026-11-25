// The explanation and the faults of a regular expression in the UI language (the phrases of
// explain.ts, the codes of parse.ts), for the editor's hover and the tester.
import type { Translate } from '../../i18n';
import type { ExplainLine, Phrase } from './explain';
import type { RegexError } from './parse';

type Loose = (key: string, params?: Record<string, string | number>) => string;

/** A key that may have no text (a category without a name of its own): `null` then. */
function optional(t: Translate, key: string, params?: Record<string, string | number>) {
  const text = (t as unknown as Loose)(key, params);
  return text === key ? null : text;
}

export function describePhrase(phrase: Phrase, t: Translate): string {
  const params = { ...phrase.params };
  if ((phrase.key === 'category' || phrase.key === 'notCategory') && params.name !== undefined) {
    const label = optional(t, `regex.categories.${params.name}`);
    params.label = label ? ` (${label})` : '';
  }
  return (t as unknown as Loose)(`regex.explain.${phrase.key}`, params);
}

/** One line: what the piece matches, its members (a class), how many times. */
export function describeLine(line: ExplainLine, t: Translate): string {
  let text = describePhrase(line.phrase, t);
  if (line.items?.length)
    text += ` ${line.items.map((item) => describePhrase(item, t)).join(', ')}`;
  if (line.quantifier) {
    text += ` — ${describePhrase(line.quantifier, t)}`;
    if (line.quantifier.lazy) text += ` ${(t as unknown as Loose)('regex.explain.lazy')}`;
  }
  return text;
}

export function describeError(error: RegexError, t: Translate): string {
  return (t as unknown as Loose)(`regex.errors.${error.code}`, { detail: error.detail ?? '' });
}
