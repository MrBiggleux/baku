// View of a spec coverage review (issue #64): the requirements in a table, filtered by status
// and sorted, and for the selected one the spec's text side by side with its evidence (each
// `file:line` opens the editor, with the lines shown); export as Markdown, copy as a table, and
// "Post as a comment" on a Confluence page or a Jira issue of the review, after confirmation,
// through the plugin's write services. The honest limits are always shown.
import {
  ClipboardCheck,
  Copy,
  FileDown,
  FileText,
  Info,
  MessageSquarePlus,
  TriangleAlert,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useT, type Translate } from '../../i18n';
import { askConfirm } from '../../lib/confirm';
import { openMenuBelow } from '../../lib/contextMenu';
import { copyText } from '../../lib/fileActions';
import { backend } from '../../lib/backend';
import { displayPath, onDisk } from '../../lib/locations';
import { openLocation } from '../../lib/navigation';
import {
  MAX_REQUIREMENTS,
  VERDICTS,
  commentMarkdown,
  countVerdicts,
  reviewMarkdown,
  reviewRows,
  reviewTable,
  specExcerpt,
  type Evidence,
  type Requirement,
  type ReviewLabels,
  type ReviewSort,
  type SpecReview,
  type Verdict,
} from '../../lib/ai/specReview';
import { commentAiContext } from '../../plugins/aiContext';
import { useAiChat, useAiDialogs } from '../../store/aiChat';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { ChatMarkdown } from './ChatMarkdown';

/** Labels of the exports, in the UI language. */
function reviewLabels(review: SpecReview, t: Translate): ReviewLabels {
  const counts = countVerdicts(review);
  const scope = review.scope;
  return {
    title: t('ai.review.title'),
    requirement: t('ai.review.requirement'),
    status: t('ai.review.status'),
    evidence: t('ai.review.evidence'),
    suggestion: t('ai.review.suggestion'),
    statuses: Object.fromEntries(VERDICTS.map((v) => [v, t(`ai.review.statuses.${v}`)])) as Record<
      Verdict,
      string
    >,
    scope:
      scope.kind === 'diff'
        ? t('ai.review.scopeText.diff', { base: scope.base, count: scope.files.length })
        : scope.kind === 'folder'
          ? t('ai.review.scopeText.folder', { path: scope.path })
          : t('ai.review.scopeText.solution'),
    sources: t('ai.review.sources', {
      list: review.documents
        .map((d) => (d.url ? `[${d.title}](${d.url})` : d.title) + ` (${d.source})`)
        .join(', '),
    }),
    summary: t('ai.review.summary', { ...counts, total: review.requirements.length }),
    limits: t('ai.review.limits'),
    notReviewed: t('ai.review.statuses.unclear'),
  };
}

export default function SpecReviewView() {
  const t = useT();
  const view = useAiDialogs((s) => s.view);
  const item = useAiChat((s) =>
    view ? s.tabs[view.tabId]?.conversation.items.find((i) => i.id === view.itemId) : undefined,
  );
  const review = item?.kind === 'review' ? item.review : null;
  const [filter, setFilter] = useState<Set<Verdict>>(new Set());
  const [sort, setSort] = useState<ReviewSort>('number');
  const [selected, setSelected] = useState<string | null>(null);
  const close = () => useAiDialogs.setState({ view: null });

  const rows = useMemo(
    () => (review ? reviewRows(review, filter, sort) : []),
    [review, filter, sort],
  );
  const current = rows.find((r) => r.id === selected) ?? rows[0];
  const counts = review ? countVerdicts(review) : null;

  if (!view || !review || !counts) return null;
  const tabId = view.tabId;
  const labels = reviewLabels(review, t);
  const commentable = review.documents.filter((d) => d.comment);

  const toggle = (status: Verdict) =>
    setFilter((now) => {
      const next = new Set(now);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  const move = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !rows.length) return;
    e.preventDefault();
    const at = Math.max(
      0,
      rows.findIndex((r) => r.id === current?.id),
    );
    const next = rows[(at + step + rows.length) % rows.length];
    setSelected(next.id);
    document.getElementById(`ai-review-row-${next.id}`)?.focus();
  };
  const exportMarkdown = async () => {
    try {
      if (await backend.saveText(t('ai.review.fileName'), reviewMarkdown(review, labels)))
        notify.success(t('ai.review.exported'));
    } catch (e) {
      notify.error(t('ai.review.exported'), e);
    }
  };
  const post = (button: HTMLElement, keyboard: boolean) =>
    openMenuBelow(
      button,
      commentable.map((doc) => ({
        label: `${doc.source}: ${doc.title}`,
        onClick: async () => {
          const target = doc.comment!;
          const ok = await askConfirm({
            title: t('ai.review.postTitle'),
            message: t('ai.review.postMessage', { title: doc.title, source: doc.source }),
            confirmLabel: t('ai.review.postConfirm'),
          });
          if (!ok) return;
          try {
            const done = await commentAiContext(
              target.pluginId,
              target.provider,
              target.item,
              commentMarkdown(review, labels),
            );
            notify.success(t('ai.review.posted'), done?.url ?? undefined);
          } catch (e) {
            notify.error(t('ai.review.postFailed'), e);
          }
        },
      })),
      keyboard,
    );

  return (
    <Modal
      open
      onClose={close}
      title={t('ai.review.title')}
      icon={<ClipboardCheck size={18} />}
      width={1180}
      resizable="ai-spec-review"
      className="ai-review-dialog"
      footer={
        <>
          <span className="faint ellipsis">{labels.scope}</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => void exportMarkdown()}>
            <FileDown size={14} /> {t('ai.review.exportMarkdown')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => copyText(reviewTable(review, labels), t('ai.review.copied'))}
          >
            <Copy size={14} /> {t('ai.review.copyTable')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!commentable.length || review.status === 'running'}
            data-tip={commentable.length ? undefined : t('ai.review.postNone')}
            onClick={(e) => post(e.currentTarget, e.detail === 0)}
          >
            <MessageSquarePlus size={14} /> {t('ai.review.post')}
          </button>
        </>
      }
    >
      <p className="ai-review-limits" role="note">
        <Info size={14} aria-hidden /> {t('ai.review.limits')}
      </p>
      <div className="ai-review-bar">
        <div className="ai-review-filters" role="group" aria-label={t('ai.review.filters')}>
          {VERDICTS.map((status) => (
            <button
              key={status}
              type="button"
              className={`ai-verdict-filter ${status}`}
              aria-pressed={filter.has(status)}
              onClick={() => toggle(status)}
            >
              {t(`ai.review.statuses.${status}`)} <strong>{counts[status]}</strong>
            </button>
          ))}
        </div>
        <span className="grow" />
        <Select
          value={sort}
          onChange={setSort}
          className="ai-review-sort"
          aria-label={t('ai.review.sort')}
          options={[
            { value: 'number', label: t('ai.review.sorts.number') },
            { value: 'status', label: t('ai.review.sorts.status') },
          ]}
        />
      </div>
      {!!review.beyondBudget && (
        <p className="faint">
          <TriangleAlert size={12} aria-hidden />{' '}
          {t('ai.review.beyond', { count: review.beyondBudget })}
        </p>
      )}
      <div className="ai-review-layout">
        <div className="ai-review-table-wrap">
          <table className="ai-review-table">
            <caption className="sr-only">{t('ai.review.requirements')}</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">{t('ai.review.requirement')}</th>
                <th scope="col">{t('ai.review.status')}</th>
                <th scope="col">{t('ai.review.evidence')}</th>
              </tr>
            </thead>
            <tbody onKeyDown={move}>
              {rows.map((r) => (
                <Row
                  key={r.id}
                  requirement={r}
                  review={review}
                  active={r.id === current?.id}
                  onSelect={setSelected}
                />
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="faint ai-review-empty">{t('ai.review.empty')}</p>}
        </div>
        {current && <Detail tabId={tabId} review={review} requirement={current} onOpen={close} />}
      </div>
    </Modal>
  );
}

/** A row of the table (React tip: `memo` with stable props: only the changed rows render). */
const Row = memo(function Row({
  requirement,
  review,
  active,
  onSelect,
}: {
  requirement: Requirement;
  review: SpecReview;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const verdict = review.verdicts[requirement.id];
  return (
    <tr
      id={`ai-review-row-${requirement.id}`}
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      className={active ? 'active' : ''}
      onClick={() => onSelect(requirement.id)}
      onFocus={() => onSelect(requirement.id)}
    >
      <td className="mono">{requirement.id}</td>
      <td>
        <span className="ai-review-text">{requirement.text}</span>
      </td>
      <td>
        {verdict ? (
          <span className={`ai-verdict ${verdict.status}`}>
            {t(`ai.review.statuses.${verdict.status}`)}
          </span>
        ) : (
          <span className="faint">…</span>
        )}
      </td>
      <td className="mono faint">
        {verdict?.evidence
          .map((e) => `${displayPath(e.path).split('/').pop()}:${e.line}`)
          .join(', ')}
      </td>
    </tr>
  );
});

/** The requirement's spec text, its verdict, and its evidence with the lines it cites. */
function Detail({
  tabId,
  review,
  requirement,
  onOpen,
}: {
  tabId: string;
  review: SpecReview;
  requirement: Requirement;
  onOpen: () => void;
}) {
  const t = useT();
  const verdict = review.verdicts[requirement.id];
  const doc = review.documents[requirement.doc];
  const excerpt = doc ? specExcerpt(doc.markdown, requirement.quote) : null;
  return (
    <section className="ai-review-detail" aria-label={requirement.id}>
      <header>
        <strong>{requirement.id}</strong> · {t(`ai.review.kinds.${requirement.kind}`)}
        {requirement.section && <span className="faint"> · {requirement.section}</span>}
        {verdict && (
          <span className={`ai-verdict ${verdict.status}`}>
            {t(`ai.review.statuses.${verdict.status}`)}
          </span>
        )}
      </header>
      <p>{requirement.text}</p>
      <div className="ai-review-sides">
        <div className="ai-review-spec">
          <h4>
            <FileText size={12} aria-hidden /> {t('ai.review.spec')}
            {doc && <span className="faint"> · {doc.title}</span>}
          </h4>
          {excerpt ? (
            <ChatMarkdown text={excerpt} />
          ) : (
            <>
              <p className="faint">{t('ai.review.quoteNotFound')}</p>
              <blockquote>{requirement.quote}</blockquote>
            </>
          )}
          {review.unquoted?.includes(requirement.id) && (
            <p className="faint">
              <TriangleAlert size={12} aria-hidden /> {t('ai.review.unquoted')}
            </p>
          )}
        </div>
        <div className="ai-review-evidence">
          <h4>{t('ai.review.evidence')}</h4>
          {verdict?.skipped && (
            <p className="faint">
              {t(`ai.review.skipped.${verdict.skipped}`, { max: MAX_REQUIREMENTS })}
            </p>
          )}
          {verdict?.explanation && <ChatMarkdown text={verdict.explanation} />}
          {verdict && !verdict.evidence.length && !verdict.skipped && (
            <p className="faint">{t('ai.review.noEvidence')}</p>
          )}
          {verdict?.evidence.map((e, i) => (
            <EvidenceLines key={i} tabId={tabId} evidence={e} onOpen={onOpen} />
          ))}
          {verdict?.suggestion && (
            <div className="ai-review-suggestion">
              <strong>{t('ai.review.suggestion')}</strong>
              <ChatMarkdown text={verdict.suggestion} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** A `file:line` place: a button that opens the editor there, and the lines it cites. */
function EvidenceLines({
  tabId,
  evidence,
  onOpen,
}: {
  tabId: string;
  evidence: Evidence;
  onOpen: () => void;
}) {
  const t = useT();
  const [lines, setLines] = useState<string[] | null>(null);
  const root = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace?.root);
  const end = evidence.endLine ?? evidence.line;
  useEffect(() => {
    if (!root) return;
    let live = true;
    backend.readFile(...onDisk(root, evidence.path)).then(
      (file) =>
        live &&
        setLines(
          file.text.split(/\r\n|\n|\r/).slice(evidence.line - 1, Math.min(end, evidence.line + 11)),
        ),
      () => live && setLines([]),
    );
    return () => {
      live = false;
    };
  }, [root, evidence.path, evidence.line, end]);
  const place = `${displayPath(evidence.path)}:${evidence.line}${evidence.endLine ? `-${evidence.endLine}` : ''}`;
  return (
    <div className="ai-review-place">
      <button
        type="button"
        className="link-btn mono"
        aria-label={t('ai.review.openEvidence', { place })}
        onClick={() => {
          onOpen();
          openLocation(tabId, evidence.path, evidence.line, 1);
        }}
      >
        {place}
      </button>
      {evidence.note && <span className="faint"> — {evidence.note}</span>}
      {!!lines?.length && (
        <pre
          className="ai-review-code"
          aria-label={t('ai.review.lines', {
            from: evidence.line,
            to: evidence.line + lines.length - 1,
          })}
        >
          {lines.map((line, i) => (
            <span key={i}>
              <span className="ln" aria-hidden>
                {evidence.line + i}
              </span>
              {line}
              {'\n'}
            </span>
          ))}
        </pre>
      )}
    </div>
  );
}
