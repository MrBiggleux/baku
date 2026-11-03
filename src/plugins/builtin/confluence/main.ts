// Built-in plugin `baku.confluence` (issue #56, first built as an integration in #49): the Pages
// view (a search of titles and text, with the excerpts of Confluence Cloud, or the favourite
// pages), and the body of a page read in Markdown (read-only, ADR 0006). Everything goes
// through the private `confluence` service of the core (the kit's connector: `search`,
// `favourites`, `page_body`, with the sites of the `sites` setting and their tokens in the
// plugin's keychain). The AI panel gets pages as context (`aiContext`, issue #64: search, body,
// and a comment after confirmation). Bundled by `npm run plugins:build`.
import { definePlugin } from '@baku/plugin-api';
import type {
  AiContextItem,
  Baku,
  ItemDetail,
  ViewData,
  ViewItem,
  ViewQuery,
} from '@baku/plugin-api';
import type {
  ConfluenceComment,
  ConfluencePage,
  ConfluencePageBody,
  ConfluencePageList,
  ConfluencePageSearch,
  JiraTestResult,
} from '@bestiaire/connectors';
import { ago, escapeMarkdown, isoSeconds, listSetting, service } from '../shared';

/** Item of the Pages view: the title, then the space and the excerpt of the search. */
export function pageItem(page: ConfluencePage, language: string): ViewItem {
  const modified = isoSeconds(page.modified);
  const excerpt = page.excerpt?.replace(/\s+/g, ' ').trim();
  return {
    id: page.id,
    label: page.title,
    description: [
      page.space?.name ?? page.space?.key,
      excerpt || page.author,
      modified === null ? '' : ago(modified, language),
    ]
      .filter(Boolean)
      .join(' · '),
    tooltip: excerpt || page.title,
    icon: page.kind === 'blogpost' ? 'comment' : 'file',
    url: page.url,
    detail: true,
  };
}

/** The body of a page, under its title and a read-only note. */
export function bodyMarkdown(body: ConfluencePageBody, readOnly: string): string {
  return `[${escapeMarkdown(body.title)}](${body.url}) · _${readOnly}_\n\n${body.markdown}`;
}

/** A page offered to the AI panel: its id carries its site (`<site>/<page>`). */
export function contextItem(page: ConfluencePage): AiContextItem {
  const excerpt = page.excerpt?.replace(/\s+/g, ' ').trim();
  return {
    id: `${page.siteId}/${page.id}`,
    title: page.title,
    description: [page.space?.name ?? page.space?.key, excerpt].filter(Boolean).join(' · '),
    icon: page.kind === 'blogpost' ? 'comment' : 'file',
    url: page.url,
  };
}

/** `<site>/<page>` → its parts (a bare page id: the first site). */
export function splitItem(item: string): { siteId?: string; id: string } {
  const at = item.lastIndexOf('/');
  return at < 0 ? { id: item } : { siteId: item.slice(0, at) || undefined, id: item.slice(at + 1) };
}

interface Site {
  id: string;
  name?: string;
  baseUrl?: string;
}

export function activate(baku: Baku) {
  const { t } = baku.l10n;
  const confluence = service(baku, 'confluence');
  const sites = () => listSetting<Site>(baku, 'sites').filter((s) => s.baseUrl);
  const urls = new Map<string, string>();
  baku.settings.onChange(() => baku.views.refresh('pages'));

  async function pagesView(query: ViewQuery): Promise<ViewData> {
    const configured = sites();
    if (!configured.length) return { kind: 'tree', items: [], message: t('noSite') };
    const mode = query.choices.mode ?? 'search';
    const siteId = query.choices.site || undefined;
    const choices = [
      {
        id: 'mode',
        title: t('mode'),
        value: mode,
        options: [
          { value: 'search', title: t('modes.search') },
          { value: 'favourites', title: t('modes.favourites') },
        ],
      },
    ];
    if (configured.length > 1)
      choices.push({
        id: 'site',
        title: t('site'),
        value: query.choices.site ?? configured[0].id,
        options: configured.map((s) => ({ value: s.id, title: s.name || s.baseUrl || s.id })),
      });
    const found =
      mode === 'favourites'
        ? await confluence<ConfluencePageList>('favourites', { siteId, limit: 50 })
        : await confluence<ConfluencePageSearch>('search', {
            query: query.search.trim(),
            siteId,
            limit: 50,
          });
    for (const page of found.pages) urls.set(page.id, page.url);
    return {
      kind: 'tree',
      items: found.pages.map((page) => pageItem(page, baku.l10n.language)),
      toolbar: {
        choices,
        search: mode === 'search' ? { placeholder: t('searchHint') } : undefined,
      },
      message: found.truncated ? t('truncated') : found.pages.length ? undefined : t('none'),
    };
  }

  async function detail(id: string): Promise<ItemDetail> {
    const body = await confluence<ConfluencePageBody>('page_body', { id });
    urls.set(id, body.url);
    return {
      markdown: bodyMarkdown(body, t('readOnly')),
      actions: [{ id: 'open', title: t('openInConfluence'), icon: 'link' }],
    };
  }

  baku.views.register('pages', {
    data: (_parent, _token, query) => pagesView(query),
    detail: (id) => detail(id),
    async action(id, action) {
      const url = urls.get(id);
      if (action === 'open' && url) await baku.window.openUrl(url);
    },
  });

  // Pages for the AI panel (API 1.2, issue #64): a search (recent pages when empty, a page by
  // its address), the body of the picked page in Markdown, and a comment on it (a spec
  // coverage review), each through the `confluence` service.
  baku.aiContext.register('pages', {
    async search(query) {
      const configured = sites();
      if (!configured.length) return [];
      const text = query.trim();
      if (/^https?:\/\//.test(text)) {
        const page = await confluence<ConfluencePage>('resolve', { reference: text }).catch(
          () => null,
        );
        return page ? [contextItem(page)] : [];
      }
      const found = await confluence<ConfluencePageSearch>('search', { query: text, limit: 25 });
      return found.pages.map(contextItem);
    },
    async fetch(item) {
      const { siteId, id } = splitItem(item);
      const body = await confluence<ConfluencePageBody>('page_body', { id, siteId });
      urls.set(id, body.url);
      return { title: body.title, markdown: body.markdown, url: body.url };
    },
    async comment(item, markdown) {
      const { siteId, id } = splitItem(item);
      const done = await confluence<ConfluenceComment>('comment', { id, siteId, body: markdown });
      return { url: done.url };
    },
  });

  baku.commands.register('test', async () => {
    const result = await confluence<JiraTestResult>('test');
    await baku.window.showMessage(
      'success',
      t('reachable', { server: result.serverTitle ?? '' }),
      result.user ? t('signedInAs', { user: result.user }) : undefined,
    );
  });
}

export default definePlugin({ activate });
