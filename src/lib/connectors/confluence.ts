// Confluence logic of Baku (issue #49, ADR 0006: read-only in v1), pure: list items of pages.
import type { ConfluencePage } from '@bestiaire/connectors';
import { ago, isoSeconds, type ListItem } from './views';

export function pageItem(page: ConfluencePage, locale: string): ListItem {
  const modified = isoSeconds(page.modified);
  return {
    id: page.id,
    title: page.title,
    subtitle: [page.space?.name ?? page.space?.key, page.author].filter(Boolean).join(' · '),
    badges: page.kind === 'blogpost' ? [{ text: 'blog', tone: 'accent' }] : [],
    meta: modified === null ? undefined : ago(modified, locale),
  };
}
