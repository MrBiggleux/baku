// Built-in plugin `baku.confluence` (issue #56, first built as an integration in #49): the Pages
// view (a search of titles and text, with the excerpts of Confluence Cloud, the favourite pages,
// the pages viewed lately and the page tree of a space, issue #74), and the body of a page read
// in Markdown (read-only, ADR 0006). Links to the pages of the configured sites are hovered and
// opened in the view (`editorPatterns`); "Open the spec of the branch's issue" finds the pages
// that name its Jira key. The spaces of `.baku/integrations.json` come first. Everything goes
// through the private `confluence` service of the core (the kit's connector, with the sites of
// the `sites` setting and their tokens in the plugin's keychain). The AI panel gets pages as
// context (`aiContext`, issue #64: search, body, and a comment after confirmation). Bundled by
// `npm run plugins:build`.
import { definePlugin } from '@baku/plugin-api';
import type {
  AiContextItem,
  Baku,
  ItemDetail,
  ViewChoice,
  ViewData,
  ViewItem,
  ViewQuery,
} from '@baku/plugin-api';
import { branchJiraKey } from '@bestiaire/connectors';
import type {
  ConfluenceComment,
  ConfluencePage,
  ConfluencePageBody,
  ConfluencePageList,
  ConfluencePageSearch,
  ConfluencePageTree,
  ConfluenceSpace,
  JiraTestResult,
} from '@bestiaire/connectors';
import {
  ago,
  boundSite,
  createLookup,
  escapeMarkdown,
  isoSeconds,
  listSetting,
  readBinding,
  service,
} from '../shared';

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

/** A page of the tree: its children asked when it is expanded (issue #74). */
export function treeItem(
  page: ConfluencePage & { hasChildren: boolean },
  language: string,
): ViewItem {
  const modified = isoSeconds(page.modified);
  return {
    ...pageItem(page, language),
    description: [page.author, modified === null ? '' : ago(modified, language)]
      .filter(Boolean)
      .join(' · '),
    children: page.hasChildren ? true : undefined,
  };
}

/** The body of a page, under its title and a read-only note. */
export function bodyMarkdown(body: ConfluencePageBody, readOnly: string): string {
  return `[${escapeMarkdown(body.title)}](${body.url}) · _${readOnly}_\n\n${body.markdown}`;
}

/** Hover of a link to a page in the editor. */
export function pageHover(page: ConfluencePage): string {
  const facts = [page.space?.name ?? page.space?.key, page.author].filter(Boolean).join(' · ');
  const excerpt = page.excerpt?.replace(/\s+/g, ' ').trim();
  return [
    `**[${escapeMarkdown(page.title)}](${page.url})**`,
    facts,
    excerpt && escapeMarkdown(excerpt),
  ]
    .filter(Boolean)
    .join('\n\n');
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

/** Spaces of the tree's choice: the bound ones first (issue #74), then the others by name. */
export function spaceOptions(
  spaces: readonly ConfluenceSpace[],
  bound: readonly string[],
): { value: string; title: string }[] {
  const byKey = new Map(spaces.map((s) => [s.key.toLowerCase(), s]));
  const first = bound.map((key) => {
    const space = byKey.get(key.toLowerCase());
    return { value: space?.key ?? key, title: space ? `${space.name} (${space.key})` : key };
  });
  const taken = new Set(first.map((o) => o.value.toLowerCase()));
  return [
    ...first,
    ...spaces
      .filter((s) => !taken.has(s.key.toLowerCase()))
      .map((s) => ({ value: s.key, title: `${s.name} (${s.key})` })),
  ];
}

interface Site {
  id: string;
  name?: string;
  baseUrl?: string;
}

/** Whether an address is on one of the configured sites (no request for any other link). */
export function onSite(url: string, sites: readonly Site[]): boolean {
  try {
    const target = new URL(url);
    return sites.some((s) => {
      if (!s.baseUrl) return false;
      const base = new URL(/^https?:\/\//.test(s.baseUrl) ? s.baseUrl : `https://${s.baseUrl}`);
      return base.host.toLowerCase() === target.host.toLowerCase();
    });
  } catch {
    return false;
  }
}

export function activate(baku: Baku) {
  const { t } = baku.l10n;
  const language = baku.l10n.language;
  const confluence = service(baku, 'confluence');
  const sites = () => listSetting<Site>(baku, 'sites').filter((s) => s.baseUrl);
  const urls = new Map<string, string>();
  let spaces: ConfluenceSpace[] | null = null;
  /** The site bound by `.baku/integrations.json`, else the view's choice (else the first). */
  let boundSiteId: string | undefined;
  baku.settings.onChange(() => {
    spaces = null;
    links.clear();
    baku.views.refresh('pages');
  });

  /** Pages of the editor's links, resolved once each (the kit reads the address). */
  const links = createLookup<ConfluencePage & { link: string }>(
    async (addresses) => {
      const found = await Promise.all(
        addresses.map((link) =>
          confluence<ConfluencePage>('resolve', { reference: link })
            .then((page) => ({ ...page, link }))
            .catch(() => null),
        ),
      );
      return found.filter((page) => page !== null);
    },
    (page) => page.link,
  );

  async function pagesView(parent: string | undefined, query: ViewQuery): Promise<ViewData> {
    const configured = sites();
    if (!configured.length) return { kind: 'tree', items: [], message: t('noSite') };
    const binding = (await readBinding(baku)).confluence;
    boundSiteId = boundSite(configured, binding.site);
    const siteId = query.choices.site || boundSiteId;
    const mode = query.choices.mode ?? 'search';
    // Children of a page of the tree, when it is expanded.
    if (parent) {
      const tree = await confluence<ConfluencePageTree>('page_tree', { parentId: parent, siteId });
      for (const page of tree.pages) urls.set(page.id, page.url);
      return {
        kind: 'tree',
        items: tree.pages.map((page) => treeItem(page, language)),
        message: tree.truncated ? t('truncated') : undefined,
      };
    }
    const choices: ViewChoice[] = [
      {
        id: 'mode',
        title: t('mode'),
        value: mode,
        options: [
          { value: 'search', title: t('modes.search') },
          { value: 'tree', title: t('modes.tree') },
          { value: 'recent', title: t('modes.recent') },
          { value: 'favourites', title: t('modes.favourites') },
        ],
      },
    ];
    if (configured.length > 1)
      choices.push({
        id: 'site',
        title: t('site'),
        value: query.choices.site ?? boundSiteId ?? configured[0].id,
        options: configured.map((s) => ({ value: s.id, title: s.name || s.baseUrl || s.id })),
      });
    if (mode === 'tree') {
      spaces ??= await confluence<ConfluenceSpace[]>('spaces', { siteId }).catch(() => []);
      const options = spaceOptions(spaces, binding.spaces);
      const space = query.choices.space || options[0]?.value;
      if (options.length) choices.push({ id: 'space', title: t('space'), value: space, options });
      if (!space) return { kind: 'tree', items: [], toolbar: { choices }, message: t('noSpace') };
      const tree = await confluence<ConfluencePageTree>('page_tree', { space, siteId });
      for (const page of tree.pages) urls.set(page.id, page.url);
      return {
        kind: 'tree',
        items: tree.pages.map((page) => treeItem(page, language)),
        toolbar: { choices },
        message: tree.truncated ? t('truncated') : tree.pages.length ? undefined : t('none'),
      };
    }
    if (mode === 'search' && binding.spaces.length)
      choices.push({
        id: 'space',
        title: t('space'),
        value: query.choices.space ?? binding.spaces[0],
        options: [
          { value: '', title: t('allSpaces') },
          ...binding.spaces.map((s) => ({ value: s, title: s })),
        ],
      });
    const found =
      mode === 'favourites' || mode === 'recent'
        ? await confluence<ConfluencePageList>(mode, { siteId, limit: 50 })
        : await confluence<ConfluencePageSearch>('search', {
            query: query.search.trim(),
            space: (query.choices.space ?? binding.spaces[0]) || undefined,
            siteId,
            limit: 50,
          });
    for (const page of found.pages) urls.set(page.id, page.url);
    return {
      kind: 'tree',
      items: found.pages.map((page) => pageItem(page, language)),
      toolbar: {
        choices,
        search: mode === 'search' ? { placeholder: t('searchHint') } : undefined,
      },
      message: found.truncated ? t('truncated') : found.pages.length ? undefined : t('none'),
    };
  }

  async function detail(id: string): Promise<ItemDetail> {
    const body = await confluence<ConfluencePageBody>('page_body', { id, siteId: boundSiteId });
    urls.set(id, body.url);
    return {
      markdown: bodyMarkdown(body, t('readOnly')),
      actions: [{ id: 'open', title: t('openInConfluence'), icon: 'link' }],
    };
  }

  baku.views.register('pages', {
    data: (parent, _token, query) => pagesView(parent, query),
    detail: (id) => detail(id),
    async action(id, action) {
      const url = urls.get(id);
      if (action === 'open' && url) await baku.window.openUrl(url);
    },
  });

  // Links to the pages of the configured sites in the editor, the Output and the preview
  // (issue #74): only those that resolve are links; their hover is a card, a click shows the
  // page in the Pages view.
  baku.editor.onVerify('pageLink', async (matches) => {
    const configured = sites();
    const ours = matches.filter((m) => onSite(m, configured));
    if (!ours.length) return [];
    const found = await links(ours);
    return ours.filter((m) => found.get(m));
  });
  baku.editor.onHover('pageLink', async (match) => {
    if (!onSite(match, sites())) return null;
    const page = (await links([match])).get(match);
    return page ? pageHover(page) : null;
  });
  baku.editor.onLink('pageLink', async (match) => {
    const page = (await links([match])).get(match);
    return page ? { command: 'openPage', args: page.id } : { url: match };
  });
  baku.commands.register('openPage', async (args) => {
    if (typeof args === 'string' && args) return baku.views.reveal('pages', args);
    const typed = await baku.window.input({
      title: t('openPageTitle'),
      placeholder: 'https://acme.atlassian.net/wiki/spaces/ENG/pages/123',
    });
    if (!typed?.trim()) return;
    const page = await confluence<ConfluencePage>('resolve', { reference: typed.trim() });
    urls.set(page.id, page.url);
    baku.views.reveal('pages', page.id);
  });

  /**
   * "Open the spec of the branch's issue" (issue #74): the pages that name the Jira key of the
   * branch, in the bound spaces first; one page opens in the Pages view, several are offered.
   */
  baku.commands.register('openSpec', async () => {
    if (!sites().length) return baku.window.showMessage('info', t('noSite'));
    const workspace = await baku.workspace.current().catch(() => null);
    const key = branchJiraKey(workspace?.repository?.branch ?? null);
    const typed =
      key ??
      (await baku.window.input({
        title: t('specTitle'),
        prompt: t('specKey'),
        placeholder: 'SHOP-142',
      }));
    const issue = typed?.trim().toUpperCase();
    if (!issue) return;
    const binding = (await readBinding(baku)).confluence;
    boundSiteId = boundSite(sites(), binding.site);
    const search = (space?: string) =>
      confluence<ConfluencePageSearch>('search', {
        query: issue,
        space,
        siteId: boundSiteId,
        limit: 25,
      });
    let pages: ConfluencePage[] = [];
    for (const space of binding.spaces) {
      pages.push(...(await search(space)).pages);
    }
    if (!pages.length) pages = (await search()).pages;
    // Pages whose title names the key first: the spec itself, before the pages that cite it.
    const named = (page: ConfluencePage) => page.title.toUpperCase().includes(issue);
    pages.sort((a, b) => Number(named(b)) - Number(named(a)));
    for (const page of pages) urls.set(page.id, page.url);
    if (!pages.length) return baku.window.showMessage('info', t('noSpec', { key: issue }));
    const chosen =
      pages.length === 1
        ? pages[0].id
        : await baku.window.pick(
            pages.map((page) => ({
              id: page.id,
              label: page.title,
              description: page.space?.name ?? page.space?.key,
            })),
            { title: t('specPick', { key: issue }) },
          );
    if (chosen) baku.views.reveal('pages', chosen);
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
