// Notes of the editor area (a scratchpad, as Notepad++'s "new 1"): untitled texts kept by Baku
// in its application data (`baku_core::notes`), written shortly after each change and never in
// a workspace until "Save as". Their paths are virtual (`note:<id>`): the editor reads and
// writes them through `backend.notes`, they can be opened in any main tab (the start page
// included), and they come back with the open editors of the session.

export const NOTE_PREFIX = 'note:';

export const isNote = (path: string) => path.startsWith(NOTE_PREFIX);

/** `note:<id>` → `<id>` (`null`: not a note). */
export const noteId = (path: string): string | null =>
  isNote(path) ? path.slice(NOTE_PREFIX.length) || null : null;

export const notePath = (id: string) => `${NOTE_PREFIX}${id}`;

let sequence = 0;

/** A new id: a file name for the engine (letters, digits and `-` only), unique and sortable. */
export function newNoteId(now = Date.now()): string {
  sequence = (sequence + 1) % 1296;
  return `n-${now.toString(36)}-${sequence.toString(36).padStart(2, '0')}`;
}

/** The smallest number not used yet ("Note 1", "Note 2"… as Notepad++'s "new 1"). */
export function nextNoteNumber(used: Iterable<number>): number {
  const taken = new Set(used);
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}

/** Extension proposed by "Save as" for a note in a language (`txt` when unknown). */
export function noteExtension(language: string): string {
  return NOTE_EXTENSIONS[language] ?? 'txt';
}

const NOTE_EXTENSIONS: Record<string, string> = {
  json: 'json',
  jsonc: 'json',
  xml: 'xml',
  html: 'html',
  yaml: 'yaml',
  markdown: 'md',
  sql: 'sql',
  csharp: 'cs',
  typescript: 'ts',
  javascript: 'js',
  css: 'css',
  shellscript: 'sh',
  powershell: 'ps1',
  ini: 'ini',
  toml: 'toml',
  http: 'http',
};
