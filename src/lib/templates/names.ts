// Name forms of the pattern templates (issue #55): the filters of the placeholders
// (`{{name | camel}}`…) and the checks of the typed names. Pure, tested.

/** Words of a name typed as `OrderList`, `orderList`, `order-list`, `order_list` or `order list`. */
export function words(text: string): string[] {
  return text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** `OrderList` (an acronym stays as typed: `HttpClient`, `IOStream`). */
export const pascal = (text: string) => words(text).map(capital).join('');
/** `orderList`. */
export function camel(text: string): string {
  const name = pascal(text);
  // A leading acronym goes down as a whole: `HTTPClient` → `httpClient`.
  const head = /^\p{Lu}+(?=\p{Lu}\p{Ll})|^\p{Lu}+$|^\p{Lu}/u.exec(name)?.[0] ?? '';
  return head.toLowerCase() + name.slice(head.length);
}
/** `order-list`. */
export const kebab = (text: string) =>
  words(text)
    .map((w) => w.toLowerCase())
    .join('-');
/** `order_list`. */
export const snake = (text: string) =>
  words(text)
    .map((w) => w.toLowerCase())
    .join('_');

/** English plural of the last word of a name (`Category` → `Categories`), for collections. */
export function plural(text: string): string {
  if (/[^aeiou]y$/i.test(text)) return `${text.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(text)) return `${text}es`;
  return `${text}s`;
}

const CSHARP_KEYWORDS = new Set(
  (
    'abstract as base bool break byte case catch char checked class const continue decimal default ' +
    'delegate do double else enum event explicit extern false finally fixed float for foreach goto ' +
    'if implicit in int interface internal is lock long namespace new null object operator out ' +
    'override params private protected public readonly ref return sbyte sealed short sizeof ' +
    'stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ' +
    'ushort using virtual void volatile while'
  ).split(' '),
);

/** A keyword of C# (as a parameter name it needs a `@`). */
export const csharpKeyword = (word: string) => CSHARP_KEYWORDS.has(word);

/** Keywords of C# and TypeScript that cannot name a type. */
const RESERVED = new Set([
  ...CSHARP_KEYWORDS,
  ...(
    'export import function let var yield await delete instanceof extends super with any number ' +
    'boolean symbol never unknown'
  ).split(' '),
]);

/** Why a typed identifier cannot name a type (`null`: it can). */
export function identifierProblem(text: string): 'empty' | 'invalid' | 'reserved' | null {
  if (!text.trim()) return 'empty';
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(text.trim())) return 'invalid';
  if (RESERVED.has(text.trim())) return 'reserved';
  return null;
}

/** Items of a list typed as `Card, PayPal; Invoice` (commas, semicolons or new lines). */
export const listItems = (text: string) =>
  text
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
