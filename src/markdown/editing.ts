// Editing helpers of Markdown documents (issue #74): list continuation on Enter, table
// formatting, link completion contexts, names of pasted images, and the links of a document
// (for the broken links diagnostics). Pure and tested; the editor (src/editor/markdown.ts)
// applies them.
import { resolvePath } from './links';
import { Slugger } from './slug';

/* ── Lists ───────────────────────────────────────────────────────────────── */

/** What Enter does at the end of a list item or a quote line. */
export type Continuation =
  /** Inserts a line break and this prefix (`- `, `3. `, `- [ ] `, `> `). */
  | { kind: 'insert'; text: string }
  /** The item was empty: its marker is removed (the list ends), from this column (1-based). */
  | { kind: 'end'; from: number };

const ITEM = /^(\s*)([-*+]|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/;
const QUOTE = /^(\s*(?:>\s?)+)/;

/**
 * Enter at `column` (1-based) of `line`: continues a list item or a quote when the cursor is
 * after its marker; `null`: an ordinary Enter.
 */
export function continueList(line: string, column: number): Continuation | null {
  const item = ITEM.exec(line);
  if (item) {
    const marker = item[0];
    if (column - 1 < marker.length) return null;
    if (!line.slice(marker.length).trim()) return { kind: 'end', from: item[1].length + 1 };
    const bullet = item[3] ? `${Number(item[3]) + 1}${item[4]}` : item[2];
    const space = item[5].length > 4 ? ' ' : item[5];
    return { kind: 'insert', text: `${item[1]}${bullet}${space}${item[6] ? '[ ] ' : ''}` };
  }
  const quote = QUOTE.exec(line);
  if (quote) {
    if (column - 1 < quote[0].length) return null;
    if (!line.slice(quote[0].length).trim()) return { kind: 'end', from: 1 };
    return { kind: 'insert', text: quote[0].endsWith(' ') ? quote[0] : `${quote[0]} ` };
  }
  return null;
}

/* ── Tables ──────────────────────────────────────────────────────────────── */

const DELIMITER = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** Cells of a table row (`\|` kept inside a cell, outer pipes optional). */
export function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  let code = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && text[i + 1] === '|') {
      cell += '\\|';
      i++;
    } else if (c === '`') {
      code = !code;
      cell += c;
    } else if (c === '|' && !code) {
      cells.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/** First and last lines (0-based) of the table around `line`, `null` outside a table. */
export function findTable(lines: readonly string[], line: number): [number, number] | null {
  if (!lines[line]?.includes('|')) return null;
  let start = line;
  let end = line;
  while (start > 0 && lines[start - 1].includes('|') && lines[start - 1].trim()) start--;
  while (end < lines.length - 1 && lines[end + 1].includes('|') && lines[end + 1].trim()) end++;
  // A table has a header and a delimiter row (`| --- | :-: |`).
  const delimiter = lines.slice(start, end + 1).findIndex((l) => DELIMITER.test(l));
  if (delimiter !== 1) return null;
  return [start, end];
}

/** Display width of a cell: wide characters (CJK, emoji) count twice. */
function width(text: string): number {
  let total = 0;
  for (const char of text)
    total += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u.test(char) ? 2 : 1;
  return total;
}

/** A table's lines aligned: every column as wide as its widest cell, alignments kept. */
export function formatTable(rows: readonly string[]): string[] {
  const indent = /^\s*/.exec(rows[0])?.[0] ?? '';
  const cells = rows.map(splitRow);
  const columns = Math.max(...cells.map((r) => r.length));
  const aligns = cells[1].map((c) => {
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    return left && right ? 'center' : right ? 'right' : left ? 'left' : 'none';
  });
  const widths = Array.from({ length: columns }, (_, i) =>
    Math.max(3, ...cells.filter((_, r) => r !== 1).map((row) => width(row[i] ?? ''))),
  );
  const pad = (text: string, i: number) => {
    const space = widths[i] - width(text);
    if (aligns[i] === 'right') return ' '.repeat(space) + text;
    if (aligns[i] === 'center') {
      const before = Math.floor(space / 2);
      return ' '.repeat(before) + text + ' '.repeat(space - before);
    }
    return text + ' '.repeat(space);
  };
  return cells.map((row, r) => {
    const parts = widths.map((w, i) => {
      if (r !== 1) return pad(row[i] ?? '', i);
      const align = aligns[i] ?? 'none';
      const dashes = '-'.repeat(w - (align === 'center' ? 2 : align === 'none' ? 0 : 1));
      return align === 'center'
        ? `:${dashes}:`
        : align === 'left'
          ? `:${dashes}`
          : align === 'right'
            ? `${dashes}:`
            : dashes;
    });
    return `${indent}| ${parts.join(' | ')} |`;
  });
}

/* ── Links ───────────────────────────────────────────────────────────────── */

/** What is typed in a link's target, before the cursor (completion). */
export type LinkContext =
  | { kind: 'path'; typed: string }
  /** `#anchor` of the document itself (`file` null) or of another file. */
  | { kind: 'anchor'; file: string | null; typed: string };

/** The link target being typed at the end of `before` (`[text](docs/ar`), `null` outside one. */
export function linkContext(before: string): LinkContext | null {
  const m =
    /!?\[[^\]]*\]\(\s*<?([^)\s>]*)$/.exec(before) ?? /^\s*\[[^\]]+\]:\s*(\S*)$/.exec(before);
  if (!m) return null;
  const target = m[1];
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  const hash = target.indexOf('#');
  if (hash < 0) return { kind: 'path', typed: target };
  return {
    kind: 'anchor',
    file: hash ? target.slice(0, hash) : null,
    typed: target.slice(hash + 1),
  };
}

/** Relative link from the document `from` to the workspace file `to` (`/` separators). */
export function relativeLink(from: string, to: string): string {
  const source = from.split('/').slice(0, -1);
  const target = to.split('/');
  let common = 0;
  while (common < source.length && common < target.length - 1 && source[common] === target[common])
    common++;
  const up = source.length - common;
  const path = [...Array<string>(up).fill('..'), ...target.slice(common)].join('/');
  return /[\s()<>]/.test(path) ? `<${path}>` : path;
}

/** Path of an image pasted in `docPath`: `assets/<document>-<date>.<ext>` next to it. */
export function pastedImagePath(docPath: string, extension: string, now = new Date()): string {
  const parts = docPath.split('/');
  const name = (parts.pop() ?? 'image').replace(/\.[^.]+$/, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'image';
  return [...parts, 'assets', `${slug}-${stamp}.${extension}`].join('/');
}

/**
 * Anchors of the headings of a document (ATX `## Title` and setext), as GitHub makes them,
 * without the Markdown parser: the editor's completion and diagnostics stay off the preview's
 * chunk (markdown-it).
 */
export function headingAnchors(text: string): string[] {
  const slugger = new Slugger();
  const anchors: string[] = [];
  const plain = (title: string) =>
    title
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/[`*_~]/g, '')
      .trim();
  let fence: string | null = null;
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null;
      return;
    }
    if (open) {
      fence = open[1];
      return;
    }
    const atx = /^ {0,3}#{1,6}(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(line);
    if (atx) {
      const title = plain(atx[1] ?? '');
      if (title) anchors.push(slugger.slug(title));
      return;
    }
    const next = lines[i + 1];
    const setext = next !== undefined && /^ {0,3}(=+|-+)\s*$/.test(next);
    if (line.trim() && setext && !/^\s*([-*+>]|#)/.test(line) && !/^ {0,3}(=+|-+)\s*$/.test(line))
      anchors.push(slugger.slug(plain(line)));
  });
  return anchors;
}

/** A link or an image of a document, and where its target is. */
export interface DocLink {
  /** 1-based line, columns of the target (1-based, end exclusive). */
  line: number;
  start: number;
  end: number;
  target: string;
  image: boolean;
}

/**
 * Links, images and reference definitions of a document, outside code (fenced blocks, indented
 * code after a blank line, inline code). Web and mail addresses included; the caller filters.
 */
export function documentLinks(text: string): DocLink[] {
  const found: DocLink[] = [];
  let fence: string | null = null;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const open = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length) fence = null;
      return;
    }
    if (open) {
      fence = open[1];
      return;
    }
    // Inline code spans hidden (same length, so that columns stay right).
    const line = raw.replace(/(`+)[^`]*?\1/g, (m) => ' '.repeat(m.length));
    for (const m of line.matchAll(
      /(!?)\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+["'(][^)]*)?\)/g,
    )) {
      const raw = m[2];
      const target = raw.startsWith('<') ? raw.slice(1, -1) : raw;
      const start =
        m.index + m[0].indexOf(raw, m[0].indexOf('](')) + 1 + (raw.startsWith('<') ? 1 : 0);
      found.push({ line: i + 1, start, end: start + target.length, target, image: m[1] === '!' });
    }
    const definition = /^\s{0,3}\[(?!\^)[^\]]+\]:\s*(<[^>]*>|\S+)/.exec(line);
    if (definition) {
      const raw = definition[1];
      const target = raw.startsWith('<') ? raw.slice(1, -1) : raw;
      const start = definition[0].lastIndexOf(raw) + 1 + (raw.startsWith('<') ? 1 : 0);
      found.push({ line: i + 1, start, end: start + target.length, target, image: false });
    }
  });
  return found;
}

/** A broken link of a document (diagnostics). */
export interface BrokenLink extends DocLink {
  reason: 'file' | 'anchor';
  /** Workspace path of the file, or the anchor not found. */
  subject: string;
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * Broken links of the document `docPath`: files of the workspace that do not exist, anchors no
 * heading has (in the document, or in another Markdown file). `exists` and `anchorsOf` read the
 * workspace (anchors `null`: not a Markdown file, not checked).
 */
export async function brokenLinks(
  links: readonly DocLink[],
  docPath: string,
  ownAnchors: ReadonlySet<string>,
  exists: (path: string) => Promise<boolean>,
  anchorsOf: (path: string) => Promise<ReadonlySet<string> | null>,
): Promise<BrokenLink[]> {
  const broken: BrokenLink[] = [];
  for (const link of links) {
    const value = link.target.trim();
    if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) continue;
    const hash = value.indexOf('#');
    const file = (hash < 0 ? value : value.slice(0, hash)).replace(/\?.*$/, '');
    const anchor = hash < 0 ? '' : decode(value.slice(hash + 1));
    if (!file) {
      if (anchor && !ownAnchors.has(anchor.toLowerCase()))
        broken.push({ ...link, reason: 'anchor', subject: anchor });
      continue;
    }
    const path = resolvePath(docPath, decode(file));
    if (!path) continue;
    if (!(await exists(path))) {
      broken.push({ ...link, reason: 'file', subject: path });
      continue;
    }
    if (anchor && !link.image) {
      const anchors = await anchorsOf(path);
      if (anchors && !anchors.has(anchor.toLowerCase()))
        broken.push({ ...link, reason: 'anchor', subject: anchor });
    }
  }
  return broken;
}
