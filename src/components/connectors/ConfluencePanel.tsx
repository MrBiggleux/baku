// Confluence panel (issue #49, ADR 0006: read-only in v1): a text search over pages and blog
// posts (recently modified ones without text), and the selected page read in Baku's Markdown
// preview when the engine gives its body (`confluenceBodies`), or opened in the browser.
import { BookOpen, ExternalLink, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { pageItem } from '../../lib/connectors/confluence';
import { useConfluence } from '../../store/confluence';
import { useConnectors, useEnabled } from '../../store/integrations';
import { Select } from '../Select';
import { NoAccount } from './JiraPanel';
import { ItemList, MarkdownView, Status, TurnedOff } from './views';

export function ConfluencePanel() {
  const enabled = useEnabled('confluence');
  if (!enabled) return <TurnedOff id="confluence" icon={<BookOpen size={28} />} />;
  return <ConfluenceView />;
}

function ConfluenceView() {
  const t = useT();
  const locale = useLocale();
  const query = useConfluence((s) => s.query);
  const pages = useConfluence((s) => s.pages);
  const loading = useConfluence((s) => s.loading);
  const error = useConfluence((s) => s.error);
  const selected = useConfluence((s) => s.selected);
  const sites = useConnectors((s) => s.configs.confluence?.sites);
  const siteId = useConfluence((s) => s.siteId);
  const store = useConfluence.getState();

  useEffect(() => {
    void useConnectors.getState().loadConfig('confluence');
    void useConnectors.getState().loadState();
    void useConfluence.getState().refresh();
  }, []);
  const items = useMemo(() => pages.map((p) => pageItem(p, locale)), [pages, locale]);
  const select = useCallback((id: string) => void useConfluence.getState().select(id), []);

  if (sites && sites.length === 0)
    return (
      <div className="cx-panel">
        <NoAccount />
      </div>
    );
  return (
    <div className="cx-panel">
      <div className="output-toolbar">
        <input
          className="input grow"
          type="search"
          aria-label={t('connectors.confluence.search')}
          placeholder={t('connectors.confluence.search')}
          value={query}
          onChange={(e) => store.setQuery(e.target.value)}
        />
        {sites && sites.length > 1 && (
          <Select<string>
            className="cx-select"
            aria-label={t('connectors.site')}
            value={siteId ?? sites[0].id}
            onChange={(id) => store.setSite(id)}
            options={sites.map((s) => ({ value: s.id, label: s.name || s.baseUrl }))}
          />
        )}
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('connectors.refresh')}
          data-tip={t('connectors.refresh')}
          onClick={() => void store.refresh()}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <Status loading={loading && !pages.length} error={error} />
      <div className="cx-split">
        <ItemList
          items={items}
          selected={selected}
          onSelect={select}
          label={t('dock.panels.confluence')}
        />
        {!loading && !error && !pages.length && (
          <p className="cx-notice faint">{t('connectors.confluence.none')}</p>
        )}
        <PageView />
      </div>
    </div>
  );
}

function PageView() {
  const t = useT();
  const selected = useConfluence((s) => s.selected);
  const page = useConfluence((s) => s.pages.find((p) => p.id === s.selected));
  const body = useConfluence((s) => s.body);
  const loading = useConfluence((s) => s.bodyLoading);
  const error = useConfluence((s) => s.bodyError);
  const bodies = useConnectors((s) => s.state?.confluenceBodies ?? false);
  if (!selected || !page) return null;
  return (
    <article className="cx-detail cx-page" aria-label={page.title}>
      <header className="cx-detail-head">
        <h3>{page.title}</h3>
        <div className="cx-row-line">
          <span className="faint ellipsis">
            {[page.space?.name ?? page.space?.key, page.author].filter(Boolean).join(' · ')}
          </span>
          <span className="cx-badge tone-neutral">{t('connectors.confluence.readOnly')}</span>
          <span className="grow" />
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('connectors.openInBrowser')}
            data-tip={t('connectors.openInBrowser')}
            onClick={() => void backend.openUrl(page.url)}
          >
            <ExternalLink size={14} />
          </button>
        </div>
      </header>
      <Status loading={loading} error={error} />
      {body !== null ? (
        <MarkdownView markdown={body} />
      ) : (
        !bodies && <p className="cx-notice faint">{t('connectors.confluence.noBody')}</p>
      )}
    </article>
  );
}
