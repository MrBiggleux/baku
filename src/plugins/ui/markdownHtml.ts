// HTML of a plugin's Markdown: markdown-it without raw HTML (escaped) and without images, so
// that a plugin cannot inject markup, styles, scripts or remote loads (ui/Markdown.tsx).
import MarkdownItCallable from 'markdown-it';

let parser: ReturnType<typeof MarkdownItCallable> | undefined;
const md = () => {
  if (!parser) {
    parser = MarkdownItCallable({ html: false, linkify: false, breaks: false });
    parser.disable('image');
  }
  return parser;
};

/** HTML of a plugin's Markdown (pure, tested). */
export const pluginMarkdownHtml = (text: string) => md().render(text);
