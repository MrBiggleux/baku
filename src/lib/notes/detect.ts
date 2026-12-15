// What a note holds, from its text (a note has no name to tell it): JSON and XML first, the
// formats pasted most often, then HTML, YAML, SQL, Markdown and C#. Pure, tested; the editor
// facade applies it to a note whose language was not chosen by hand (editor/notes.ts).

/** Characters looked at: enough to decide, cheap on a large paste. */
const HEAD = 8192;

const HTML_ROOTS =
  /^<(html|head|body|div|span|p|ul|ol|li|table|section|article|nav|header|footer|main|form|a|img|script|style|h[1-6])\b/i;

const SQL_START =
  /^(select|insert\s+into|update|delete\s+from|with|create\s+(table|view|index|procedure|function|or\s+replace)|alter\s+table|drop\s+(table|view)|merge\s+into|exec|declare)\b/i;

/** Valid JSON (whole text). */
function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** JSON with comments or trailing commas (VS Code's settings, tsconfig). */
function looksLikeJsonc(text: string): boolean {
  const stripped = text
    .replace(/("(?:[^"\\\n]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? '')
    .replace(/,(\s*[}\]])/g, '$1');
  return stripped !== text && parsesAsJson(stripped);
}

function isYaml(lines: readonly string[]): boolean {
  const meaningful = lines.filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (meaningful.length < 2) return false;
  const yamlish = meaningful.filter((l) => /^\s*(- +)?[\w"'.$-][^:{}\n]*:(\s|$)|^\s*- \S/.test(l));
  return (
    yamlish.length / meaningful.length >= 0.8 &&
    meaningful.some((l) => /^\s*[\w"'.$-][^:{}\n]*:(\s|$)/.test(l))
  );
}

/** The language id of a note's text (`plaintext` when nothing stands out). */
export function detectNoteLanguage(text: string): string {
  const head = text.slice(0, HEAD);
  const trimmed = head.trimStart().replace(/^\uFEFF/, '');
  if (!trimmed) return 'plaintext';
  const first = trimmed[0];

  if (first === '{' || first === '[') {
    if (text.length <= 4 * 1024 * 1024 && parsesAsJson(text)) return 'json';
    if (text.length <= 4 * 1024 * 1024 && looksLikeJsonc(text)) return 'jsonc';
    // Being typed or cut: keys in quotes are enough.
    if (/^[[{]\s*("[^"\n]*"\s*:|\{|\[|"|-?\d|true|false|null)/.test(trimmed)) return 'json';
  }

  if (first === '<') {
    if (/^<\?xml\b/i.test(trimmed)) return 'xml';
    if (/^<!doctype\s+html/i.test(trimmed) || HTML_ROOTS.test(trimmed)) return 'html';
    if (/^<(!--|!\[CDATA\[|[A-Za-z_][\w.:-]*[\s/>])/.test(trimmed)) return 'xml';
  }

  const lines = trimmed.split(/\r?\n/, 200);
  if (/^---\s*$/.test(lines[0] ?? '') || isYaml(lines)) return 'yaml';
  if (SQL_START.test(trimmed)) return 'sql';
  if (lines.some((l) => /^(#{1,6} \S|```|~~~|\|.*\|\s*$)/.test(l))) return 'markdown';
  if (
    /^(using\s+[\w.]+;|namespace\s+[\w.]+|(public|internal)\s+(sealed\s+|static\s+)?(class|record|interface|enum)\s)/m.test(
      trimmed,
    )
  )
    return 'csharp';
  return 'plaintext';
}

/** The formats a note can be formatted and minified in (lib/notes/format.ts). */
export type NoteFormat = 'json' | 'xml';

/** The format of a language (`null`: no formatter). */
export function noteFormatOf(language: string): NoteFormat | null {
  // JSON with comments and HTML (void elements) would lose or break what they have.
  if (language === 'json') return 'json';
  if (language === 'xml') return 'xml';
  return null;
}
