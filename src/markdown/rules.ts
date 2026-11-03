// Baku's own markdown-it rules shared by the preview (render.ts) and the Markdown of plugins
// (src/plugins/ui/markdownHtml.ts, issue #56): GitHub alerts (`> [!NOTE]`) and task lists. Their
// tokens are Baku's (`OWN`): trusted HTML, never the author's raw HTML.
import type { StateCore } from 'markdown-it';

/** Kinds of GitHub alerts, in GitHub's order. */
export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Token produced by Baku's rules: trusted HTML (not the author's raw HTML). */
export const OWN = { baku: true };

/** `> [!NOTE]` as the first line of a quote: a coloured alert with its title. */
export function alerts(state: StateCore) {
  const tokens = state.tokens;
  const titles = (state.env as { alertTitles?: Record<AlertKind, string> }).alertTitles;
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
export function taskLists(state: StateCore) {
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
