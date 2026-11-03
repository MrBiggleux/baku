// Generic views of the integrations (issue #49): lists and details drawn from data
// (lib/connectors/views.ts), a read-only Markdown view on the renderer of the preview, and the
// state of an integration turned off. The panels only map their items to these shapes: the
// built-in plugins of ADR 0010 will send the same data.
import { ExternalLink, Power } from 'lucide-react';
import {
  memo,
  useEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { IntegrationId } from '../../lib/connectors/types';
import type { Badge, DetailView, ListItem } from '../../lib/connectors/views';
import type { AlertKind } from '../../markdown/render';
import { useSettingsDialog } from '../../store/settingsDialog';
import { Empty, Spinner } from '../ui';
import '../../styles/markdown.css';
import '../../styles/connectors.css';

export function BadgeView({ badge }: { badge: Badge }) {
  return (
    <span className={`cx-badge tone-${badge.tone}`} aria-label={badge.label}>
      {badge.text}
    </span>
  );
}

interface RowProps {
  item: ListItem;
  selected: boolean;
  onSelect: (id: string) => void;
}

// React tip: `memo` with stable props (the item object kept by the store, a stable `onSelect`):
// a row re-renders only when its item or its selection changes.
const Row = memo(function Row({ item, selected, onSelect }: RowProps) {
  return (
    <div
      role="option"
      id={`cx-${item.id}`}
      aria-selected={selected}
      className={`cx-row${selected ? ' selected' : ''}`}
      onClick={() => onSelect(item.id)}
    >
      <div className="cx-row-line">
        {item.ref && <span className="cx-ref">{item.ref}</span>}
        <span className="cx-title ellipsis">{item.title}</span>
        {item.meta && <span className="cx-meta">{item.meta}</span>}
      </div>
      {(item.subtitle || item.badges.length > 0) && (
        <div className="cx-row-line">
          {item.badges.map((b) => (
            <BadgeView key={b.text} badge={b} />
          ))}
          {item.subtitle && <span className="cx-sub ellipsis">{item.subtitle}</span>}
        </div>
      )}
    </div>
  );
});

/**
 * Selectable list (`listbox`): ↑/↓, Home/End move the selection, Enter opens it (`onOpen`).
 * Lists of the integrations are short (a page of results, 200 at most): not virtualised.
 */
export function ItemList({
  items,
  selected,
  onSelect,
  onOpen,
  label,
}: {
  items: readonly ListItem[];
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen?: (id: string) => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected)
      ref.current
        ?.querySelector(`[id="cx-${CSS.escape(selected)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const onKeyDown = (e: KeyboardEvent) => {
    const index = items.findIndex((i) => i.id === selected);
    const go = (i: number) => {
      e.preventDefault();
      const item = items[Math.max(0, Math.min(items.length - 1, i))];
      if (item) onSelect(item.id);
    };
    if (e.key === 'ArrowDown') go(index + 1);
    else if (e.key === 'ArrowUp') go(index < 0 ? 0 : index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Enter' && selected && onOpen) {
      e.preventDefault();
      onOpen(selected);
    }
  };
  return (
    <div
      ref={ref}
      className="cx-list"
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={selected ? `cx-${selected}` : undefined}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <Row key={item.id} item={item} selected={item.id === selected} onSelect={onSelect} />
      ))}
    </div>
  );
}

/** Opens a link of a rendered text in the system browser (never inside Baku's window). */
function openLink(e: MouseEvent) {
  const anchor = (e.target as HTMLElement).closest('a');
  if (!anchor) return;
  e.preventDefault();
  const href = anchor.getAttribute('href') ?? '';
  if (/^https?:\/\//.test(href)) void backend.openUrl(href);
}

/**
 * The renderer of the Markdown preview (markdown-it, and DOMPurify shared with Monaco), loaded
 * with its chunk on the first text shown: never in a chunk that start-up or the editor area
 * loads (scripts/check-bundle.mjs).
 */
const renderer = () => import('../editor/MarkdownPreview');

/** Read-only Markdown, rendered and sanitised as the preview of the editor (markdown/). */
export function MarkdownView({ markdown }: { markdown: string }) {
  const t = useT();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    const titles = Object.fromEntries(
      (['note', 'tip', 'important', 'warning', 'caution'] as AlertKind[]).map((k) => [
        k,
        t(`connectors.alerts.${k}`),
      ]),
    ) as Record<AlertKind, string>;
    void renderer().then(({ renderMarkdownInto }) => {
      if (live && body.current) renderMarkdownInto(body.current, markdown, titles);
    });
    return () => {
      live = false;
    };
  }, [markdown, t]);
  return <div ref={body} className="md-body cx-markdown" onClick={openLink} />;
}

/** Detail of an item: title, badges, fields, Markdown sections; `actions` and `footer` around. */
export function DetailPanel({
  detail,
  actions,
  footer,
}: {
  detail: DetailView;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <article className="cx-detail" aria-label={detail.title}>
      <header className="cx-detail-head">
        <h3>
          {detail.ref && <span className="cx-ref">{detail.ref}</span>} {detail.title}
        </h3>
        <div className="cx-row-line">
          {detail.badges.map((b) => (
            <BadgeView key={b.text} badge={b} />
          ))}
          <span className="grow" />
          {detail.url && (
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('connectors.openInBrowser')}
              data-tip={t('connectors.openInBrowser')}
              onClick={() => void backend.openUrl(detail.url!)}
            >
              <ExternalLink size={14} />
            </button>
          )}
        </div>
        {actions && <div className="cx-actions">{actions}</div>}
      </header>
      {detail.fields.length > 0 && (
        <dl className="cx-fields">
          {detail.fields.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {detail.sections.map((s) => (
        <section key={s.id} className="cx-section">
          {s.title && <h4>{s.title}</h4>}
          {s.caption && <p className="cx-caption">{s.caption}</p>}
          <MarkdownView markdown={s.markdown} />
        </section>
      ))}
      {footer}
    </article>
  );
}

/** Loading, error, or the content. */
export function Status({ loading, error }: { loading?: boolean; error?: unknown }) {
  const t = useT();
  if (error != null)
    return (
      <p className="output-notice error cx-notice" role="alert">
        {describeError(error, t)}
      </p>
    );
  if (loading)
    return (
      <p className="cx-notice">
        <Spinner />
      </p>
    );
  return null;
}

/** Panel of an integration turned off: what it does, and the way to turn it on. */
export function TurnedOff({ id, icon }: { id: IntegrationId; icon: ReactNode }) {
  const t = useT();
  return (
    <Empty icon={icon} title={t(`connectors.${id}.off`)}>
      <p className="faint">{t(`connectors.${id}.about`)}</p>
      <button
        type="button"
        className="btn small"
        onClick={() => useSettingsDialog.getState().show('integrations')}
      >
        <Power size={14} />
        {t('connectors.turnOn')}
      </button>
    </Empty>
  );
}
