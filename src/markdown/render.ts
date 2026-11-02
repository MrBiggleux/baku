// Markdown → HTML for the native preview (issue #18), with markdown-it (MIT) and its footnote and
// emoji plugins (MIT), and Baku's own small rules: GitHub alerts (`> [!NOTE]`), task lists,
// heading anchors as GitHub makes them, and the source line of every block (`data-line`, for
// the scroll synchronisation). No DOM here: pure and tested; the HTML is sanitised by the
// preview (dom.ts) before it reaches the page.
//
// The document is rendered as a list of top-level blocks, each with a key (its HTML without
// the line numbers): the preview only rebuilds the blocks whose key changed, so typing in a
// paragraph leaves the diagrams and the highlighted code blocks around it alone.
import MarkdownItCallable, { type MarkdownIt, type StateCore, type Token } from 'markdown-it';
import { full as emoji } from 'markdown-it-emoji';
import footnote from 'markdown-it-footnote';
import { Slugger } from './slug';

/** Kinds of GitHub alerts, in GitHub's order. */
export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

/** A heading of the document (Outline panel, anchors). */
export interface Heading {
  /** 1 to 6. */
  level: number;
  text: string;
  /** First source line, 0-based. */
  line: number;
  /** Anchor, as GitHub makes it (`getting-started`). */
  anchor: string;
}

/** A top-level block of the rendered document. */
export interface MarkdownBlock {
  /** Its HTML without the line numbers: equal keys, same rendering. */
  key: string;
  html: string;
  /** First source line, 0-based. */
  line: number;
  /** Contains raw HTML of the author (sanitised on its own, see dom.ts). */
  raw: boolean;
}

export interface RenderedMarkdown {
  blocks: MarkdownBlock[];
  headings: Heading[];
}

// A type, not an interface: assignable to markdown-it's `Env` (an index signature).
type Env = {
  headings: Heading[];
  alertTitles?: Record<AlertKind, string>;
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Token produced by Baku's rules: trusted HTML (not the author's raw HTML). */
const OWN = { baku: true };

/** `> [!NOTE]` as the first line of a quote: a coloured alert with its title. */
function alerts(state: StateCore) {
  const tokens = state.tokens;
  const titles = (state.env as Env).alertTitles;
  for (let i = 0; i < tokens.length - 2; i++) {
    if (tokens[i].type !== 'blockquote_open' || tokens[i + 1].type !== 'paragraph_open') continue;
    const inline = tokens[i + 2];
    const match = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i.exec(inline.content);
    if (!match || !inline.children) continue;
    const kind = match[1].toLowerCase() as AlertKind;
    tokens[i].attrJoin('class', `markdown-alert markdown-alert-${kind}`);
    // Removes the marker from the inline tokens (`[!NOTE]`, then its line break).
    let remaining = match[1].length + 3;
    const children = inline.children;
    while (remaining > 0 && children[0]?.type === 'text') {
      const text = children[0];
      if (text.content.length <= remaining) {
        remaining -= text.content.length;
        children.shift();
      } else {
        text.content = text.content.slice(remaining);
        remaining = 0;
      }
    }
    while (children[0]?.type === 'text' && !children[0].content.trim()) children.shift();
    if (children[0]?.type === 'softbreak' || children[0]?.type === 'hardbreak') children.shift();
    inline.content = inline.content.slice(match[0].length);
    const title = new state.Token('html_block', '', 0);
    title.content = `<p class="markdown-alert-title">${escapeHtml(titles?.[kind] ?? match[1])}</p>\n`;
    title.meta = OWN;
    title.level = tokens[i].level + 1;
    // A marker alone in its paragraph: the paragraph goes.
    if (children.length) tokens.splice(i + 1, 0, title);
    else tokens.splice(i + 1, 3, title);
  }
}

/** `- [ ] task` and `- [x] done`: a disabled check box, as on GitHub. */
function taskLists(state: StateCore) {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (
      inline.type !== 'inline' ||
      tokens[i - 1].type !== 'paragraph_open' ||
      tokens[i - 2].type !== 'list_item_open'
    )
      continue;
    const first = inline.children?.[0];
    const match = first?.type === 'text' ? /^\[([ xX])\][ \t]/.exec(first.content) : null;
    if (!first || !match) continue;
    first.content = first.content.slice(match[0].length);
    const box = new state.Token('html_inline', '', 0);
    box.content = `<input type="checkbox" class="task-list-item-checkbox" disabled${match[1] === ' ' ? '' : ' checked'}> `;
    box.meta = OWN;
    inline.children!.unshift(box);
    const item = tokens[i - 2];
    item.attrJoin('class', 'task-list-item');
    for (let j = i - 3; j >= 0; j--) {
      const list = tokens[j];
      if (list.level === item.level - 1 && list.nesting === 1 && list.type.endsWith('list_open')) {
        if (!String(list.attrGet('class') ?? '').includes('contains-task-list'))
          list.attrJoin('class', 'contains-task-list');
        break;
      }
    }
  }
}

/** Plain text of an inline token (heading titles). */
const inlineText = (inline: Token) =>
  (inline.children ?? [])
    .map((child) =>
      child.type === 'text' || child.type === 'code_inline' || child.type === 'emoji'
        ? child.content
        : '',
    )
    .join('');

/** Anchor of every heading (`id`), and the list of headings in `env`. */
function headings(state: StateCore) {
  const env = state.env as Env;
  const slugger = new Slugger();
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length - 1; i++) {
    const open = tokens[i];
    if (open.type !== 'heading_open') continue;
    const text = inlineText(tokens[i + 1]).trim();
    const anchor = slugger.slug(text);
    if (anchor) open.attrSet('id', anchor);
    env.headings.push({ level: Number(open.tag.slice(1)), text, line: open.map?.[0] ?? 0, anchor });
  }
}

/** Source line of every block (`data-line`, 0-based), for the scroll synchronisation. */
function lines(state: StateCore) {
  for (const token of state.tokens)
    if (token.map && token.block && token.nesting !== -1 && token.type !== 'inline')
      token.attrSet('data-line', String(token.map[0]));
}

/** Code block: highlighted later by the preview with the editor's grammars (dom.ts). */
function codeBlock(token: Token, language: string): string {
  const line = token.attrGet('data-line');
  const at = line === null ? '' : ` data-line="${line}"`;
  if (language.toLowerCase() === 'mermaid')
    return `<div class="md-mermaid"${at}><pre class="md-mermaid-source"><code>${escapeHtml(token.content)}</code></pre></div>\n`;
  const lang = language ? ` data-lang="${escapeHtml(language)}"` : '';
  return `<pre class="md-code"${at}${lang}><code>${escapeHtml(token.content)}</code></pre>\n`;
}

function createParser(): MarkdownIt {
  const md = new MarkdownItCallable({ html: true, linkify: true });
  md.use(footnote).use(emoji);
  md.core.ruler.push('baku_alerts', alerts);
  md.core.ruler.push('baku_tasks', taskLists);
  md.core.ruler.push('baku_headings', headings);
  md.core.ruler.push('baku_lines', lines);
  md.renderer.rules.fence = (tokens, idx) =>
    codeBlock(tokens[idx], tokens[idx].info.trim().split(/\s+/)[0] ?? '');
  md.renderer.rules.code_block = (tokens, idx) => codeBlock(tokens[idx], '');
  return md;
}

let parser: MarkdownIt | undefined;
const getParser = () => (parser ??= createParser());

/** Raw HTML of the author in a block (not Baku's own tokens). */
const isRaw = (token: Token): boolean =>
  ((token.type === 'html_block' || token.type === 'html_inline') && token.meta !== OWN) ||
  (token.children?.some(isRaw) ?? false);

/** Renders a document as top-level blocks; `alertTitles`: titles of the alerts, translated. */
export function renderMarkdown(
  text: string,
  alertTitles?: Record<AlertKind, string>,
): RenderedMarkdown {
  const md = getParser();
  const env: Env = { headings: [], alertTitles };
  const tokens = md.parse(text, env);
  const blocks: MarkdownBlock[] = [];
  let line = 0;
  for (let start = 0; start < tokens.length;) {
    let end = start;
    let depth = 0;
    do depth += tokens[end++].nesting;
    while (depth > 0 && end < tokens.length);
    const slice = tokens.slice(start, end);
    line = tokens[start].map?.[0] ?? line;
    const html = md.renderer.render(slice, md.options, env);
    if (html.trim())
      blocks.push({
        key: html.replace(/ data-line="\d+"/g, ''),
        html,
        line,
        raw: slice.some(isRaw),
      });
    start = end;
  }
  return { blocks, headings: env.headings };
}

/** Headings only (no rendering): the outline of a document shown without its preview. */
export function markdownHeadings(text: string): Heading[] {
  const env: Env = { headings: [] };
  getParser().parse(text, env);
  return env.headings;
}
