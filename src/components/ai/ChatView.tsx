// The conversation of the AI chat (issue #58): messages, tool cards (with the confirmation of a
// build or a test run), proposed edits (review, apply per file or all, undo), the commit message
// handed to Gitsune, spec coverage reviews (issue #64: progress, counts, the review view), errors. Items are `memo` rows with stable props: a streamed word only
// re-renders the answer being written.
import {
  Bot,
  Check,
  ClipboardCheck,
  CircleAlert,
  ClipboardCopy,
  Copy,
  FileDiff,
  FilePlus2,
  Hammer,
  Loader2,
  Search,
  SquareCheck,
  Undo2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { describeError, useT, type Translate } from '../../i18n';
import type { ChatAction, ChatItem } from '../../lib/ai/chat';
import { changeCounts } from '../../lib/ai/edits';
import { countVerdicts, VERDICTS } from '../../lib/ai/specReview';
import type { ToolSummary } from '../../lib/ai/tools';
import { displayPath } from '../../lib/locations';
import { openLocation } from '../../lib/navigation';
import { reviewFile, runAction, useAiChat, useAiDialogs } from '../../store/aiChat';
import { notify } from '../../store/toasts';
import { ChatMarkdown } from './ChatMarkdown';
import { SendToGitsune } from '../git/SendToGitsune';
import { chipText } from './chipText';

const ACTIONS: ChatAction[] = ['explain', 'fix', 'tests', 'commit'];

export function ChatView({ tabId }: { tabId: string }) {
  const t = useT();
  const items = useAiChat((s) => s.tabs[tabId]?.conversation.items);
  const busy = useAiChat((s) => !!s.tabs[tabId]?.busy);
  const end = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Follows the answer while it is written, unless the user scrolled up to read.
  const stick = useRef(true);
  useEffect(() => {
    if (stick.current) end.current?.scrollIntoView({ block: 'end' });
  }, [items]);

  if (!items?.length)
    return (
      <div className="ai-welcome">
        <Bot size={28} aria-hidden />
        <p>{t('ai.panel.welcome')}</p>
        <div className="ai-actions" role="group" aria-label={t('ai.actions.title')}>
          {ACTIONS.map((action) => (
            <button
              key={action}
              type="button"
              className="btn small"
              disabled={busy}
              data-tip={t(`ai.actions.${action}.tip`)}
              onClick={() => void runAction(tabId, action)}
            >
              {t(`ai.actions.${action}.label`)}
            </button>
          ))}
        </div>
        <p className="faint ai-privacy">{t('ai.panel.privacy')}</p>
      </div>
    );

  return (
    <div
      ref={list}
      className="ai-messages"
      role="log"
      aria-live="polite"
      aria-label={t('ai.panel.conversation')}
      aria-busy={busy}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {items.map((item) => (
        <Item key={item.id} tabId={tabId} item={item} />
      ))}
      <div ref={end} />
    </div>
  );
}

const Item = memo(function Item({ tabId, item }: { tabId: string; item: ChatItem }) {
  const t = useT();
  switch (item.kind) {
    case 'user':
      return (
        <div className="ai-message user">
          <User size={14} className="ai-avatar" aria-label={t('ai.panel.you')} />
          <div className="ai-bubble">
            <div className="ai-user-text">{item.text}</div>
            {!!item.chips.length && (
              <div className="ai-sent-chips" aria-label={t('ai.context.sent')}>
                {item.chips.map((c, i) => (
                  <span key={i} className="ai-sent-chip">
                    {chipText(c, t)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    case 'assistant':
      return (
        <div className="ai-message assistant">
          <Bot size={14} className="ai-avatar" aria-label={t('ai.panel.assistant')} />
          <div className="ai-bubble">
            <ChatMarkdown text={item.text} />
            {item.streaming && <span className="ai-caret" aria-hidden />}
            {item.stop === 'max-tokens' && <p className="faint">{t('ai.panel.cut')}</p>}
            {item.stop === 'cancelled' && <p className="faint">{t('ai.panel.stopped')}</p>}
          </div>
        </div>
      );
    case 'tool':
      return <ToolCard item={item} />;
    case 'proposal':
      return <ProposalCard tabId={tabId} item={item} />;
    case 'commit':
      return <CommitCard tabId={tabId} text={item.text} />;
    case 'review':
      return <ReviewCard tabId={tabId} item={item} />;
    case 'error':
      return (
        <div className="ai-error-card" role="alert">
          <CircleAlert size={14} /> {describeError(item.error, t)}
        </div>
      );
  }
});

const TOOL_ICONS: Record<string, ReactNode> = {
  read_file: <FileDiff size={13} />,
  find_files: <Search size={13} />,
  search: <Search size={13} />,
  run_build: <Hammer size={13} />,
  run_tests: <SquareCheck size={13} />,
  propose_edit: <FilePlus2 size={13} />,
};

/** What a tool was asked (a path, a query), for its card. */
function argumentText(args: unknown): string {
  const a = (args ?? {}) as Record<string, unknown>;
  if (typeof a.path === 'string') return a.line ? `${a.path}:${a.line}` : a.path;
  if (typeof a.query === 'string') return `“${a.query}”`;
  return '';
}

function summaryText(summary: ToolSummary, t: Translate): string {
  switch (summary.kind) {
    case 'lines':
      return t('ai.tools.summary.lines', { count: summary.count });
    case 'files':
      return t('ai.tools.summary.files', { count: summary.count });
    case 'matches':
      return t('ai.tools.summary.matches', { count: summary.count });
    case 'places':
      return t('ai.tools.summary.places', { count: summary.count });
    case 'diagnostics':
      return t('ai.tools.summary.diagnostics', { count: summary.count });
    case 'proposal':
      return t('ai.tools.summary.proposal', { count: summary.count });
    case 'declined':
      return t('ai.tools.summary.declined');
    case 'done':
    case 'failed':
      return summary.text;
  }
}

const ToolCard = memo(function ToolCard({ item }: { item: ChatItem & { kind: 'tool' } }) {
  const t = useT();
  const name = item.name as 'read_file';
  const label =
    t(`ai.tools.names.${name}`) === `ai.tools.names.${name}`
      ? item.name
      : t(`ai.tools.names.${name}`);
  return (
    <div className={`ai-tool ${item.status}`}>
      <div className="ai-tool-head">
        <span className="ai-tool-icon">{TOOL_ICONS[item.name] ?? <Wrench size={13} />}</span>
        <span className="ai-tool-name">{label}</span>
        <span className="ai-tool-args ellipsis mono">{argumentText(item.arguments)}</span>
        <span className="grow" />
        {(item.status === 'preparing' || item.status === 'running') && (
          <Loader2 size={13} className="spin" aria-label={t(`ai.tools.status.${item.status}`)} />
        )}
        {item.status === 'done' && <Check size={13} aria-label={t('ai.tools.status.done')} />}
        {item.status === 'failed' && (
          <CircleAlert size={13} aria-label={t('ai.tools.status.failed')} />
        )}
        {item.status === 'declined' && <X size={13} aria-label={t('ai.tools.status.declined')} />}
      </div>
      {item.summary && item.status !== 'confirm' && (
        <div className="ai-tool-summary faint">{summaryText(item.summary, t)}</div>
      )}
      {item.status === 'confirm' && (
        <div className="ai-confirm" role="group" aria-label={t('ai.tools.confirmTitle')}>
          <p>{t(`ai.tools.confirm.${item.name === 'run_tests' ? 'tests' : 'build'}`)}</p>
          <div className="ai-row">
            <button
              type="button"
              className="btn small primary"
              autoFocus
              onClick={() => useAiChat.getState().confirm(item.id, true)}
            >
              {t('ai.tools.allow')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => useAiChat.getState().confirm(item.id, false)}
            >
              {t('ai.tools.decline')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

const ProposalCard = memo(function ProposalCard({
  tabId,
  item,
}: {
  tabId: string;
  item: ChatItem & { kind: 'proposal' };
}) {
  const t = useT();
  const pending = item.files.filter((f) => !f.applied && f.accepted.length);
  const undoable = item.files.filter((f) => f.applied && !f.undone);
  const chat = useAiChat.getState();
  return (
    <div className="ai-proposal">
      <div className="ai-proposal-head">
        <FileDiff size={14} aria-hidden />
        <strong>{t('ai.edit.title')}</strong>
        <span className="faint">{t('ai.edit.files', { count: item.files.length })}</span>
      </div>
      {item.explanation && <ChatMarkdown text={item.explanation} />}
      <ul className="ai-proposal-files">
        {item.files.map((file) => {
          const { added, removed } = changeCounts(file);
          const state = file.undone
            ? t('ai.edit.undone')
            : file.applied
              ? t('ai.edit.applied')
              : file.accepted.length < file.hunks.length
                ? t('ai.edit.someHunks', { count: file.accepted.length, total: file.hunks.length })
                : '';
          return (
            <li key={file.path} className="ai-proposal-file">
              <button
                type="button"
                className="ai-file-link ellipsis"
                data-tip={t('ai.edit.review')}
                onClick={() => reviewFile(tabId, item.id, file.path)}
              >
                {file.created && <span className="ai-new">{t('ai.edit.new')}</span>}
                {displayPath(file.path)}
              </button>
              <span className="ai-counts" aria-label={t('ai.edit.counts', { added, removed })}>
                <span className="ai-added">+{added}</span>{' '}
                <span className="ai-removed">−{removed}</span>
              </span>
              {state && <span className="faint">{state}</span>}
              <span className="grow" />
              {!file.applied && (
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label={t('ai.edit.applyFile', { path: file.path })}
                  data-tip={t('ai.edit.applyFileTip')}
                  disabled={!file.accepted.length}
                  onClick={() => void chat.apply(tabId, item.id, [file.path])}
                >
                  <Check size={13} />
                </button>
              )}
              {file.applied && !file.undone && (
                <>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('ai.edit.open', { path: file.path })}
                    data-tip={t('ai.edit.openTip')}
                    onClick={() =>
                      openLocation(
                        tabId,
                        file.path,
                        (file.hunks[file.accepted[0]]?.newStart ?? 0) + 1,
                        1,
                      )
                    }
                  >
                    <FileDiff size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('ai.edit.undoFile', { path: file.path })}
                    data-tip={t('ai.edit.undoTip')}
                    onClick={() => void chat.undo(tabId, item.id, [file.path])}
                  >
                    <Undo2 size={13} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="ai-row">
        <button
          type="button"
          className="btn small"
          onClick={() => reviewFile(tabId, item.id, item.files[0].path)}
        >
          <FileDiff size={13} /> {t('ai.edit.reviewAll')}
        </button>
        {pending.length > 0 && (
          <button
            type="button"
            className="btn small primary"
            onClick={() => void chat.apply(tabId, item.id)}
          >
            <Check size={13} />{' '}
            {pending.length > 1
              ? t('ai.edit.applyAll', { count: pending.length })
              : t('ai.edit.apply')}
          </button>
        )}
        {undoable.length > 0 && (
          <button
            type="button"
            className="btn small"
            onClick={() => void chat.undo(tabId, item.id)}
          >
            <Undo2 size={13} /> {t('ai.edit.undo')}
          </button>
        )}
      </div>
    </div>
  );
});

/** A spec coverage review: its progress while it runs, then its counts and its view. */
function ReviewCard({
  tabId,
  item,
}: {
  tabId: string;
  item: Extract<ChatItem, { kind: 'review' }>;
}) {
  const t = useT();
  const { review, progress } = item;
  const counts = countVerdicts(review);
  const running = review.status === 'running';
  const phase = progress?.phase ?? 'scope';
  return (
    <div className="ai-review-card" aria-busy={running}>
      <div className="ai-proposal-head">
        <ClipboardCheck size={14} aria-hidden />
        <strong>{t('ai.review.title')}</strong>
        {running && <Loader2 size={13} className="spin" aria-hidden />}
      </div>
      <div className="faint ellipsis">
        {review.documents.map((d) => `${d.source}: ${d.title}`).join(' · ')}
      </div>
      {running && progress && (
        <div className="ai-review-progress" role="status">
          <span>
            {t(`ai.review.phases.${phase}`, { done: progress.done, total: progress.total })}
          </span>
          {progress.total > 0 && (
            <div
              className="toast-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
            >
              <div style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </div>
      )}
      {review.requirements.length > 0 && (
        <div className="ai-review-counts">
          {VERDICTS.map((status) => (
            <span key={status} className={`ai-verdict ${status}`}>
              {t(`ai.review.statuses.${status}`)} {counts[status]}
            </span>
          ))}
        </div>
      )}
      {review.status === 'cancelled' && <p className="faint">{t('ai.review.stopped')}</p>}
      {review.status === 'failed' && (
        <p className="ai-error-card" role="alert">
          <CircleAlert size={14} /> {t('ai.review.failed')}: {describeError(review.error, t)}
        </p>
      )}
      <div className="ai-row">
        <button
          type="button"
          className="btn small primary"
          disabled={!review.requirements.length}
          onClick={() => useAiDialogs.setState({ view: { tabId, itemId: item.id } })}
        >
          <ClipboardCheck size={13} /> {t('ai.review.open')}
        </button>
        <span className="faint">{t('ai.review.limits')}</span>
      </div>
    </div>
  );
}

/**
 * The commit message, handed to Gitsune: sent to its commit box when it is installed (issue #75),
 * else copied, then pasted there.
 */
function CommitCard({ tabId, text }: { tabId: string; text: string }) {
  const t = useT();
  const copy = () => {
    void navigator.clipboard.writeText(text).then(
      () => notify.success(t('ai.commit.copied'), t('ai.commit.copiedHint')),
      (error) => notify.error(t('ai.commit.copyFailed'), error),
    );
  };
  return (
    <div className="ai-commit">
      <div className="ai-proposal-head">
        <ClipboardCopy size={14} aria-hidden />
        <strong>{t('ai.commit.title')}</strong>
      </div>
      <pre className="ai-commit-text">{text}</pre>
      <div className="ai-row">
        <SendToGitsune tabId={tabId} message={text} />
        <button type="button" className="btn small primary" onClick={copy}>
          <Copy size={13} /> {t('ai.commit.copy')}
        </button>
        <span className="faint">{t('ai.commit.hint')}</span>
      </div>
    </div>
  );
}
