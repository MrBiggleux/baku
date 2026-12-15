// Comparison documents of the editor area: two documents of a main tab shown in Monaco's diff
// editor, as a tab of a group (so a comparison sits beside other files). Their paths are virtual
// (`compare:` prefix, like `wf3:` and `ef:`): the editor shows the comparison for them, never a
// text model of their own. A side is any document path of the tab: a location of the workspace,
// a path outside it, a note (`note:<id>`), or a text copied from the clipboard (`clipboard:<id>`,
// kept in memory only: such a comparison is not restored with the session). Pure, tested; small:
// the editor session reads it at start-up.

export const COMPARE_PREFIX = 'compare:';
export const CLIPBOARD_PREFIX = 'clipboard:';

/** The two sides of a comparison: `left` is the original, `right` the modified one. */
export interface CompareSides {
  left: string;
  right: string;
}

export const isCompare = (path: string) => path.startsWith(COMPARE_PREFIX);

/** `compare:<left>|<right>`, each side URI-encoded (a `|` in a path stays unambiguous). */
export const comparePath = (left: string, right: string) =>
  `${COMPARE_PREFIX}${encodeURIComponent(left)}|${encodeURIComponent(right)}`;

export function parseCompare(path: string): CompareSides | null {
  if (!isCompare(path)) return null;
  const parts = path.slice(COMPARE_PREFIX.length).split('|');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    return { left: decodeURIComponent(parts[0]), right: decodeURIComponent(parts[1]) };
  } catch {
    return null;
  }
}

/** The same comparison, sides swapped. */
export function swappedCompare(path: string): string | null {
  const sides = parseCompare(path);
  return sides && comparePath(sides.right, sides.left);
}

/** Whether a comparison shows a document (one of its sides). */
export function comparesDocument(path: string, document: string): boolean {
  const sides = parseCompare(path);
  return !!sides && (sides.left === document || sides.right === document);
}

export const isClipboardSide = (side: string) => side.startsWith(CLIPBOARD_PREFIX);

/** Texts copied from the clipboard, by id (this window only). */
const clips = new Map<string, string>();
let clipSeq = 0;

/** Keeps a copied text and returns the side that shows it. */
export function clipboardSide(text: string): string {
  const id = `${Date.now().toString(36)}-${++clipSeq}`;
  clips.set(id, text);
  return `${CLIPBOARD_PREFIX}${id}`;
}

/** Text of a clipboard side (`undefined`: unknown, e.g. after a restart). */
export const clipboardText = (side: string) => clips.get(side.slice(CLIPBOARD_PREFIX.length));

/** Last segment of a path (`/` or `\` separators). */
const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

/** Parent folders of a path, nearest first. */
const parents = (path: string) => path.split(/[\\/]/).slice(0, -1).reverse();

/**
 * Short names of the two sides: their file names, with as many parent folders as needed to tell
 * them apart (`old/appsettings.json`, `new/appsettings.json`). `nameOf` names the sides that are
 * not files (notes, clipboard).
 */
export function sideNames(
  sides: CompareSides,
  nameOf: (side: string) => string | null,
): [string, string] {
  const own = [nameOf(sides.left), nameOf(sides.right)];
  const files = [sides.left, sides.right];
  let names = files.map((f, i) => own[i] ?? baseName(f));
  if (own[0] === null && own[1] === null && names[0] === names[1] && sides.left !== sides.right) {
    const folders = files.map(parents);
    const depth = Math.max(folders[0].length, folders[1].length);
    for (let n = 1; n <= depth; n++) {
      names = files.map((f, i) => [...folders[i].slice(0, n).reverse(), baseName(f)].join('/'));
      if (names[0] !== names[1]) break;
    }
  }
  return [names[0], names[1]];
}

/**
 * `[folder, name]` of a side outside the workspace (an absolute path, `/…`, `C:\…` or `C:/…`),
 * to read it against its own folder (the engine reads nothing outside a root); `null` for a
 * location of the workspace.
 */
export function outsideFile(side: string): [string, string] | null {
  if (!/^(\/|[a-z]:[\\/]|\\\\)/i.test(side)) return null;
  const at = Math.max(side.lastIndexOf('/'), side.lastIndexOf('\\'));
  const folder = side.slice(0, at) || side.slice(0, 1);
  return [/^[a-z]:$/i.test(folder) ? `${folder}\\` : folder, side.slice(at + 1)];
}
