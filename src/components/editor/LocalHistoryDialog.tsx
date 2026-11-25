// Local history of a file (store/localHistory.ts): its versions, the most recent first, on the
// left; on the right, Monaco's diff editor (lib/ai/editorPort.ts) between the version chosen and
// the current text (unsaved edits included). Restore puts the version in the editor, as one
// undoable edit (the file is saved when the user saves it).
import { History, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { describeError, useLocale, useT } from '../../i18n';
import { editorPort, type DiffView } from '../../lib/ai/editorPort';
import { backend } from '../../lib/backend';
import { displayPath, onDisk } from '../../lib/locations';
import { relativeTime } from '../../lib/notifications';
import { isHighContrast } from '../../lib/themes';
import type { HistoryEntry } from '../../lib/types';
import { useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { markRestored, useLocalHistory, type HistoryTarget } from '../../store/localHistory';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Modal } from '../Modal';
import { Segmented, Spinner } from '../ui';
import '../../styles/localHistory.css';

/** The current text of the file: the editor's (unsaved edits included), else the disk's. */
async function currentText(target: HistoryTarget): Promise<string> {
  const port = await editorPort();
  const open = port?.documentText(target.tabId, target.path);
  if (open !== undefined) return open;
  return (await backend.readFile(...onDisk(target.root, target.path))).text;
}

/** One edit replacing the whole text (LSP positions). */
function replaceAll(text: string, by: string) {
  const lines = text.split('\n');
  return {
    range: {
      start: { line: 0, character: 0 },
      end: { line: lines.length - 1, character: lines[lines.length - 1].length },
    },
    newText: by,
  };
}

/** "1,2 ko", "1.2 kB": the size in the UI language's units. */
const sizeText = (bytes: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: bytes < 1024 ? 'byte' : 'kilobyte',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(bytes < 1024 ? bytes : bytes / 1024);

function Body({ target }: { target: HistoryTarget }) {
  const t = useT();
  const locale = useLocale();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [texts, setTexts] = useState<{ version: string; current: string } | null>(null);
  const [inline, setInline] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<DiffView | null>(null);
  const [ready, setReady] = useState(false);
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const fontSize = useSettings((s) => s.codeSize);
  // React tip: the time of the opening, read once (a render must not depend on the clock).
  const [now] = useState(Date.now);

  useEffect(() => {
    let alive = true;
    void backend
      .historyList(...onDisk(target.root, target.path))
      .then((list) => {
        if (!alive) return;
        setEntries(list);
        setSelected(list[0]?.id ?? null);
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [target]);

  // The version chosen and the current text, read again for each choice.
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    void Promise.all([
      backend.historyRead(...onDisk(target.root, target.path), selected),
      currentText(target),
    ])
      .then(([version, current]) => alive && setTexts({ version, current }))
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [selected, target]);

  // Monaco's diff editor, created once the container exists (again for another layout).
  useEffect(() => {
    if (!host.current || !texts) return;
    let live = true;
    const container = host.current;
    void editorPort().then((port) => {
      if (!live || !port) return;
      port.applyTheme(kind, isHighContrast(palette));
      view.current = port.createDiff(
        container,
        { original: texts.version, modified: texts.current, path: target.path },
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
    // The texts follow in the next effect; only the layout and the theme create the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!texts, inline, kind, palette, fontSize]);
  useEffect(() => {
    if (ready && texts) view.current?.update(texts.version, texts.current, target.path);
  }, [ready, texts, target.path]);

  const restore = async () => {
    if (!texts) return;
    const port = await editorPort();
    if (!port) return;
    const failed = await port.applyEdits(target.tabId, target.root, [
      { path: target.path, edits: [replaceAll(texts.current, texts.version)] },
    ]);
    if (failed.length) {
      notify.error(t('editor.history.restoreFailed'), undefined);
      return;
    }
    markRestored(target.tabId, target.path);
    notify.success(t('editor.history.restored'), t('editor.history.restoredHint'));
    useLocalHistory.getState().hide();
  };

  const same = !!texts && texts.version === texts.current;
  return (
    <>
      <div className="history-layout">
        <div className="history-list" role="listbox" aria-label={t('editor.history.versions')}>
          {entries === null && !error && <Spinner />}
          {entries?.length === 0 && (
            <p className="faint history-empty">{t('editor.history.empty')}</p>
          )}
          {entries?.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={entry.id === selected}
              className={`history-item${entry.id === selected ? ' selected' : ''}`}
              onClick={() => setSelected(entry.id)}
            >
              <span className="history-time">{relativeTime(entry.time, now, locale)}</span>
              <span className="history-meta faint">
                <span className={`history-label label-${entry.label}`}>
                  {t(`editor.history.labels.${entry.label}`)}
                </span>
                {new Date(entry.time).toLocaleString(locale, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}{' '}
                · {sizeText(entry.size, locale)}
              </span>
            </button>
          ))}
        </div>
        <div className="history-diff">
          {error != null ? (
            <p className="launch-warning" role="alert">
              {describeError(error, t)}
            </p>
          ) : same ? (
            <p className="faint history-same">{t('editor.history.same')}</p>
          ) : null}
          <div ref={host} className={`history-diff-host${same || error ? ' hidden' : ''}`} />
          <div className="history-diff-legend faint" aria-hidden>
            <span>{t('editor.history.left')}</span>
            <span>{t('editor.history.right')}</span>
          </div>
        </div>
      </div>
      <div className="history-footer">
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
        <button type="button" className="btn" onClick={() => useLocalHistory.getState().hide()}>
          {t('common.close')}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!texts || same}
          onClick={() => void restore()}
        >
          <RotateCcw size={14} aria-hidden /> {t('editor.history.restore')}
        </button>
      </div>
    </>
  );
}

export default function LocalHistoryDialog() {
  const t = useT();
  const target = useLocalHistory((s) => s.target);
  if (!target) return null;
  return (
    <Modal
      open
      onClose={() => useLocalHistory.getState().hide()}
      title={t('editor.history.title', { file: displayPath(target.path) })}
      icon={<History size={16} />}
      width={1100}
      resizable="local-history"
      className="history-dialog"
    >
      {/* React tip: `key` gives each file a fresh body (its own list and selection). */}
      <Body key={`${target.tabId}\n${target.path}`} target={target} />
    </Modal>
  );
}
