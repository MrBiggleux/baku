// Review of an edit proposed by the AI chat (issue #58): Monaco's diff editor (lib/ai/editorPort.ts,
// loaded on first use), the files of the proposal, and its hunks, each ticked or not: the file
// is then applied with the ticked hunks only (one undo step in its editor), or every file at once
// through the multi-file preview of rename (#41, #50).
import { Check, FileDiff, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { changeCounts } from '../../lib/ai/edits';
import { editorPort, type DiffView } from '../../lib/ai/editorPort';
import { displayPath } from '../../lib/locations';
import { isHighContrast } from '../../lib/themes';
import { useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { useAiChat, useAiReview } from '../../store/aiChat';
import { useSettings } from '../../store/settings';
import { Modal } from '../Modal';
import { Segmented, Spinner } from '../ui';

export default function AiDiffDialog() {
  const t = useT();
  const review = useAiReview((s) => s.review);
  const item = useAiChat((s) =>
    review
      ? s.tabs[review.tabId]?.conversation.items.find((i) => i.id === review.itemId)
      : undefined,
  );
  const proposal = item?.kind === 'proposal' ? item : null;
  const file = proposal?.files.find((f) => f.path === review?.path) ?? proposal?.files[0];
  const close = () => useAiReview.setState({ review: null });
  const [inline, setInline] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<DiffView | null>(null);
  const [ready, setReady] = useState(false);
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const fontSize = useSettings((s) => s.codeSize);
  const open = !!review && !!file;

  // React tip: Monaco's diff editor is created once the window's DOM exists, and disposed by
  // the cleanup function when the window closes or the layout changes.
  useEffect(() => {
    if (!open || !host.current) return;
    let live = true;
    const container = host.current;
    void editorPort().then((port) => {
      if (!live || !port || !file) return;
      port.applyTheme(kind, isHighContrast(palette));
      view.current = port.createDiff(
        container,
        { original: file.original, modified: file.modified, path: file.path },
        { fontSize, inline },
      );
      setReady(true);
    });
    return () => {
      live = false;
      view.current?.dispose();
      view.current = null;
      setReady(false);
    };
    // The texts follow in the next effect; only opening and the layout create the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline, kind, palette, fontSize]);

  // Another file of the proposal (ticking a hunk changes nothing in the diff itself).
  const shown = file && { path: file.path, original: file.original, modified: file.modified };
  useEffect(() => {
    if (ready && shown) view.current?.update(shown.original, shown.modified, shown.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, shown?.path, shown?.original, shown?.modified]);

  if (!review || !proposal || !file) return null;
  const chat = useAiChat.getState();
  const { tabId, itemId } = review;
  const toggle = (index: number) =>
    chat.setAccepted(
      tabId,
      itemId,
      file.path,
      file.accepted.includes(index)
        ? file.accepted.filter((i) => i !== index)
        : [...file.accepted, index].sort((a, b) => a - b),
    );
  const pending = proposal.files.filter((f) => !f.applied && f.accepted.length);

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('ai.edit.reviewTitle')}
      icon={<FileDiff size={18} />}
      width={1100}
      resizable="ai-diff"
      className="ai-diff-dialog"
      footer={
        <>
          <Segmented
            value={inline ? 'inline' : 'side'}
            onChange={(v) => setInline(v === 'inline')}
            aria-label={t('ai.edit.layout')}
            options={[
              { value: 'side', label: t('ai.edit.sideBySide') },
              { value: 'inline', label: t('ai.edit.inline') },
            ]}
          />
          <span className="grow" />
          {file.applied && !file.undone ? (
            <button
              type="button"
              className="btn"
              onClick={() => void chat.undo(tabId, itemId, [file.path])}
            >
              <Undo2 size={14} /> {t('ai.edit.undo')}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={!!file.applied || !file.accepted.length}
              onClick={() => void chat.apply(tabId, itemId, [file.path])}
            >
              <Check size={14} /> {t('ai.edit.applyThis')}
            </button>
          )}
          {pending.length > 1 && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                close();
                void chat.apply(tabId, itemId);
              }}
            >
              <Check size={14} /> {t('ai.edit.applyAll', { count: pending.length })}
            </button>
          )}
        </>
      }
    >
      <div className="ai-diff-layout">
        <nav className="ai-diff-files" aria-label={t('ai.edit.filesTitle')}>
          {proposal.files.map((f) => {
            const counts = changeCounts(f);
            return (
              <button
                key={f.path}
                type="button"
                className={`ai-diff-file${f.path === file.path ? ' active' : ''}`}
                aria-current={f.path === file.path ? 'true' : undefined}
                onClick={() => useAiReview.setState({ review: { ...review, path: f.path } })}
              >
                <span className="ellipsis">{displayPath(f.path)}</span>
                <span className="ai-counts">
                  <span className="ai-added">+{counts.added}</span>{' '}
                  <span className="ai-removed">−{counts.removed}</span>
                </span>
                {f.applied && !f.undone && <Check size={12} aria-label={t('ai.edit.applied')} />}
              </button>
            );
          })}
          <div className="ai-hunks" role="group" aria-label={t('ai.edit.hunksTitle')}>
            <div className="ai-hunks-title">{t('ai.edit.hunksTitle')}</div>
            {file.hunks.map((hunk, index) => (
              <label key={index} className="ai-hunk">
                <input
                  type="checkbox"
                  checked={file.accepted.includes(index)}
                  disabled={!!file.applied}
                  onChange={() => toggle(index)}
                />
                <button
                  type="button"
                  className="ai-hunk-link"
                  onClick={() => view.current?.reveal(hunk.newStart + 1)}
                >
                  {t('ai.edit.hunk', { line: hunk.oldStart + 1 })}
                  <span className="ai-counts">
                    <span className="ai-added">+{hunk.newCount}</span>{' '}
                    <span className="ai-removed">−{hunk.oldCount}</span>
                  </span>
                </button>
              </label>
            ))}
          </div>
        </nav>
        <div className="ai-diff-host" ref={host}>
          {!ready && (
            <span className="ai-diff-loading">
              <Spinner />
            </span>
          )}
        </div>
      </div>
    </Modal>
  );
}
