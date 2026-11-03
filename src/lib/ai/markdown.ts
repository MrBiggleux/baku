// The Markdown of the AI answers (issue #58), read into blocks and inline runs that the panel
// draws as React elements: no HTML is ever produced from the model's text (nothing to sanitise),
// and a reply still streaming (a code block not closed yet) reads well. Covers what a model
// writes in a chat: paragraphs, headings, lists, fenced code, quotes, `code`, **bold**, *italic*
// and links. Pure, tested in markdown.test.ts.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'em'; text: string }
  | { kind: 'link'; text: string; url: string };

export type Block =
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'quote'; inline: Inline[] }
  | { kind: 'code'; language: string; code: string };

const INLINE =
  /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![\w])_([^_\s][^_]*)_(?![\w])|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Inline runs of a line of text. */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: 'code', text: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined)
      out.push({ kind: 'strong', text: m[2] ?? m[3] });
    else if (m[4] !== undefined || m[5] !== undefined) out.push({ kind: 'em', text: m[4] ?? m[5] });
    else out.push({ kind: 'link', text: m[6], url: m[7] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

const LIST = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;

/** Blocks of a Markdown text (an unclosed code fence runs to the end). */
export function blocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) out.push({ kind: 'paragraph', inline: inline(paragraph.join(' ')) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*(`{3,}|~{3,})\s*([\w#+.-]*)/.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      out.push({ kind: 'code', language: fence[2], code: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      out.push({ kind: 'heading', level: heading[1].length, inline: inline(heading[2]) });
      continue;
    }
    const item = LIST.exec(line);
    if (item) {
      flush();
      const ordered = item[2] !== undefined;
      const previous = out[out.length - 1];
      const list =
        previous?.kind === 'list' && previous.ordered === ordered && i > 0 && lines[i - 1].trim()
          ? previous
          : null;
      if (list) list.items.push(inline(item[3]));
      else out.push({ kind: 'list', ordered, items: [inline(item[3])] });
      continue;
    }
    if (line.startsWith('>')) {
      flush();
      out.push({ kind: 'quote', inline: inline(line.replace(/^>\s?/, '')) });
      continue;
    }
    // A line continuing a list item.
    const previous = out[out.length - 1];
    if (
      !paragraph.length &&
      previous?.kind === 'list' &&
      /^\s+\S/.test(line) &&
      lines[i - 1].trim()
    ) {
      previous.items[previous.items.length - 1].push(
        { kind: 'text', text: ' ' },
        ...inline(line.trim()),
      );
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return out;
}
