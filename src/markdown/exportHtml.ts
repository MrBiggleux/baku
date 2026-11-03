// "Markdown: export to HTML" (issue #74): the document rendered as the preview renders it
// (same parser, same sanitising), in one self-contained file: the workspace's images embedded,
// code blocks and Mermaid sources as text, a small stylesheet that follows the reader's light or
// dark mode with the system colours (no colour of Baku's themes). Loaded on first use.
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import { patchBlocks } from './dom';
import { imageMime } from './enhance';
import { imageSource } from './links';
import { renderMarkdown, type AlertKind } from './render';

/** The stylesheet of an exported document: layout only, system colours (CSS Color 4). */
export const EXPORT_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; background: Canvas; color: CanvasText; font: 16px/1.6 system-ui, sans-serif; }
main { max-width: 52rem; margin: 0 auto; padding: 2rem 1.5rem 4rem; }
a { color: LinkText; }
h1, h2 { border-bottom: 1px solid color-mix(in srgb, CanvasText 15%, transparent); padding-bottom: .3em; }
code, pre { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9em; }
:not(pre) > code { background: color-mix(in srgb, CanvasText 8%, transparent); padding: .1em .35em; border-radius: 4px; }
pre { background: color-mix(in srgb, CanvasText 6%, transparent); padding: 1em; border-radius: 6px; overflow: auto; }
blockquote { margin: 0; padding: 0 1em; border-left: 4px solid color-mix(in srgb, CanvasText 20%, transparent); color: color-mix(in srgb, CanvasText 75%, transparent); }
table { border-collapse: collapse; display: block; overflow: auto; }
th, td { border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); padding: .35em .8em; }
img { max-width: 100%; }
.markdown-alert { border-left: 4px solid color-mix(in srgb, LinkText 60%, transparent); padding: .5em 1em; margin: 1em 0; }
.markdown-alert-title { font-weight: 600; margin: 0; }
.task-list-item { list-style: none; }
`.trim();

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface ExportOptions {
  title: string;
  language: string;
  alertTitles?: Record<AlertKind, string>;
  /** A workspace image as a `data:` address, `null` when it cannot be read. */
  image(path: string): Promise<string | null>;
}

/** The whole HTML document of a Markdown text written at `docPath`. */
export async function markdownToHtml(
  text: string,
  docPath: string,
  options: ExportOptions,
): Promise<string> {
  const root = document.createElement('div');
  patchBlocks(root, renderMarkdown(text, options.alertTitles).blocks);
  for (const img of root.querySelectorAll<HTMLImageElement>('img[data-md-src]')) {
    const source = imageSource(docPath, img.dataset.mdSrc ?? '');
    delete img.dataset.mdSrc;
    const src =
      source.kind === 'url'
        ? source.url
        : source.kind === 'file'
          ? await options.image(source.path)
          : null;
    if (src) img.setAttribute('src', src);
  }
  for (const el of root.querySelectorAll('[data-line]')) el.removeAttribute('data-line');
  const body = [...root.children].map((block) => block.innerHTML).join('\n');
  return `<!doctype html>
<html lang="${escapeHtml(options.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Baku">
<title>${escapeHtml(options.title)}</title>
<style>
${EXPORT_CSS}
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

/** Exports a document of the workspace: asks where to save `<name>.html`. */
export async function exportMarkdownHtml(
  root: string,
  docPath: string,
  text: string,
  language: string,
  alertTitles?: Record<AlertKind, string>,
): Promise<boolean> {
  const name = docPath.split('/').pop() ?? 'document.md';
  const title = /^#\s+(.+)$/m.exec(text)?.[1].trim() || name.replace(/\.[^.]+$/, '');
  const html = await markdownToHtml(text, docPath, {
    title,
    language,
    alertTitles,
    async image(path) {
      const mime = imageMime(path);
      if (!mime) return null;
      return backend
        .readBase64(...onDisk(root, path))
        .then((data) => `data:${mime};base64,${data}`)
        .catch(() => null);
    },
  });
  return backend.saveText(name.replace(/\.[^.]+$/, '') + '.html', html);
}
