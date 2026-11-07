// Stack trace analysis: a trace pasted from production made clickable. Its frames are found in
// the workspace even with the build machine's paths, or without any location (by type and
// method), framework frames folded; "Explain with AI" sends the trace and the frames found.
// Mounted lazily by App.tsx.
import { Bug, ChevronRight, ClipboardPaste, Loader2, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { foldStack } from '../../lib/logs/exception';
import { parseTrace } from '../../lib/stackTrace';
import { openLocation } from '../../lib/navigation';
import { useAiSettings } from '../../store/aiSettings';
import { useStackTrace } from '../../store/stackTrace';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import '../../styles/stackTrace.css';

export default function StackTraceDialog() {
  const open = useStackTrace((s) => s.open);
  if (!open) return null;
  return <Dialog />;
}

function Dialog() {
  const t = useT();
  const text = useStackTrace((s) => s.text);
  const resolved = useStackTrace((s) => s.resolved);
  const resolving = useStackTrace((s) => s.resolving);
  const aiEnabled = useAiSettings((s) => s.enabled);
  const tabId = useWorkspace((s) => s.activeId);
  const lines = useMemo(() => parseTrace(text), [text]);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
  const items = useMemo(() => foldStack(lines), [lines]);
  const store = useStackTrace.getState();
  const found = Object.values(resolved);

  const paste = async () => {
    try {
      store.setText(await navigator.clipboard.readText());
    } catch {
      // No clipboard access: the user pastes in the text box.
    }
  };
  const explain = async () => {
    const { explainStack } = await import('../ai/aiEntry');
    store.hide();
    await explainStack(tabId, text, found);
  };
  const go = (index: number) => {
    const frame = resolved[index];
    if (frame) openLocation(tabId, frame.path, frame.line, 1);
  };

  return (
    <Modal
      open
      onClose={() => store.hide()}
      title={t('stack.title')}
      icon={<Bug size={16} />}
      width={980}
      resizable="stack-trace"
      className="stack-dialog"
    >
      <div className="stack-input">
        <textarea
          className="input stack-text"
          value={text}
          spellCheck={false}
          placeholder={t('stack.placeholder')}
          aria-label={t('stack.input')}
          onChange={(e) => store.setText(e.target.value)}
          rows={text ? 5 : 10}
        />
      </div>
      {text.trim() && (
        <div className="stack-trace" role="list" aria-label={t('stack.frames')}>
          {items.map((item) => {
            if (item.kind === 'fold' && !expanded.has(item.start))
              return (
                <button
                  key={`f${item.start}`}
                  type="button"
                  className="stack-fold"
                  aria-expanded={false}
                  onClick={() => setExpanded(new Set(expanded).add(item.start))}
                >
                  <ChevronRight size={12} aria-hidden />
                  {t('logs.frames', { count: item.count })}
                </button>
              );
            const shown =
              item.kind === 'fold'
                ? lines
                    .slice(item.start, item.start + item.count)
                    .map((line, i) => ({ line, index: item.start + i }))
                : [{ line: item.line, index: item.index }];
            return shown.map(({ line, index }) => {
              const frame = resolved[index];
              const className = `stack-line${line.frame ? ' frame' : ' header'}${line.external ? ' external' : ''}${frame ? ' found' : ''}`;
              return (
                <div key={index} className={className} role="listitem">
                  {frame ? (
                    <button
                      type="button"
                      className="stack-frame-link"
                      data-tip={t('stack.open', { path: `${frame.path}:${frame.line}` })}
                      onClick={() => go(index)}
                    >
                      {line.text}
                    </button>
                  ) : (
                    <span>{line.text}</span>
                  )}
                  {frame && (
                    <span className="stack-place">
                      {frame.path.split('/').pop()}:{frame.line}
                    </span>
                  )}
                </div>
              );
            });
          })}
        </div>
      )}
      <div className="stack-footer">
        <button type="button" className="btn" onClick={() => void paste()}>
          <ClipboardPaste size={14} aria-hidden /> {t('stack.paste')}
        </button>
        <span className="faint stack-summary" role="status">
          {resolving ? (
            <>
              <Loader2 size={13} className="spin" aria-hidden /> {t('stack.resolving')}
            </>
          ) : text.trim() ? (
            t('stack.found', { count: found.length })
          ) : null}
        </span>
        <span className="grow" />
        <button type="button" className="btn" onClick={() => store.hide()}>
          {t('common.close')}
        </button>
        {aiEnabled && (
          <button
            type="button"
            className="btn primary"
            disabled={!text.trim()}
            onClick={() => void explain()}
          >
            <Sparkles size={14} aria-hidden /> {t('stack.explain')}
          </button>
        )}
      </div>
    </Modal>
  );
}
