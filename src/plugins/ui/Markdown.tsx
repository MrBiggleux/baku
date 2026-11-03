// Markdown given by a plugin (rule help, details of a view, comments), rendered by Baku with
// markdown-it **without raw HTML** (escaped) and without images (no remote loads): a plugin
// cannot inject markup, styles or scripts into the window. Links open in the browser (http and
// https only; markdown-it already refuses `javascript:` and the like).
import { memo, useMemo, type MouseEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openLocation } from '../../lib/navigation';
import { pluginMarkdownHtml } from './markdownHtml';

export const PluginMarkdown = memo(function PluginMarkdown({
  text,
  tabId,
}: {
  text: string;
  /** For `baku:` links to a place of the workspace (`baku:src/A.cs#L12`). */
  tabId?: string;
}) {
  const t = useT();
  const html = useMemo(
    () =>
      pluginMarkdownHtml(text, {
        note: t('editor.markdown.alerts.note'),
        tip: t('editor.markdown.alerts.tip'),
        important: t('editor.markdown.alerts.important'),
        warning: t('editor.markdown.alerts.warning'),
        caution: t('editor.markdown.alerts.caution'),
      }),
    [text, t],
  );
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const link = (e.target as HTMLElement).closest('a');
    const href = link?.getAttribute('href');
    if (!href) return;
    e.preventDefault();
    if (/^https?:\/\//.test(href)) void backend.openUrl(href);
    else if (href.startsWith('baku:') && tabId) {
      const [path, line] = href.slice(5).split('#L');
      openLocation(tabId, path, Number(line) || 1, 1);
    }
  };
  return (
    // The HTML comes from markdown-it with raw HTML disabled: only Markdown's own elements.
    <div
      className="plugin-markdown md-preview"
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
