// HTML of a plugin's Markdown: markdown-it without raw HTML (escaped) and without images, so
// that a plugin cannot inject markup, styles, scripts or remote loads (ui/Markdown.tsx); with
// the GitHub alerts (`> [!NOTE]`) and task lists of the preview (issue #56: Jira descriptions,
// Confluence pages), whose HTML is Baku's own.
import MarkdownItCallable from 'markdown-it';
import { alerts, taskLists, type AlertKind } from '../../markdown/rules';

let parser: ReturnType<typeof MarkdownItCallable> | undefined;
const md = () => {
  if (!parser) {
    parser = MarkdownItCallable({ html: false, linkify: false, breaks: false });
    parser.disable('image');
    parser.core.ruler.push('baku_alerts', alerts);
    parser.core.ruler.push('baku_tasks', taskLists);
  }
  return parser;
};

/** HTML of a plugin's Markdown (pure, tested); `alertTitles`: titles of the alerts, translated. */
export const pluginMarkdownHtml = (text: string, alertTitles?: Record<AlertKind, string>) =>
  md().render(text, { alertTitles });
