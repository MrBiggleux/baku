// Rename symbol (issue #41): the new name, then a preview of the language server's edits, file
// by file (each can be left out), then applied by the editor (src/editor/rename.ts): undoable
// in the open documents, written to the disk for the others. Opened by F2 (Shift+F6 in Rider,
// Ctrl+R Ctrl+R in Visual Studio); loaded on the first rename (App.tsx). A code action over
// several files (issue #50) opens it on the preview directly (`RenameRequest.preview`).
import { ChevronDown, ChevronRight, PencilLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { useThemeKind } from '../../hooks/useTheme';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import type { LineChange } from '../../lib/rename';
import { keptEdits, occurrenceKey } from '../../lib/replace';
import { useRename, type RenameFile, type RenameRequest } from '../../store/rename';
import { errorText, notify } from '../../store/toasts';
import { Modal } from '../Modal';
import { Spinner } from '../ui';
import '../../styles/editor.css';

const FORM_ID = 'rename-form';
/** Changed lines shown at once per file; the rest on demand (a rename of a common name). */
const LINES_SHOWN = 50;

type Phase =
  | { step: 'name' }
  | { step: 'loading' }
  | { step: 'preview'; files: RenameFile[]; outside: number }
  | { step: 'applying'; files: RenameFile[]; outside: number };

export default function RenameDialog() {
  const t = useT();
  const request = useRename((s) => s.request);
  const serial = useRename((s) => s.serial);
  return (
    <Modal
      open={!!request}
      onClose={useRename.getState().close}
      title={request?.preview?.title ?? t('editor.rename.title')}
      icon={<PencilLine size={16} />}
      width={680}
      resizable="rename"
    >
      {/* React tip: a key per request resets the form's state for each rename. */}
      {request && <RenameForm key={serial} request={request} />}
    </Modal>
  );
}

/** `after` cut around what differs from `before` (common start and end kept plain). */
function changedPart(before: string, after: string) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  return {
    head: after.slice(0, start),
    removed: before.slice(start, before.length - end),
    added: after.slice(start, after.length - end),
    tail: after.slice(after.length - end),
  };
}

function ChangeLine({
  change,
  kept,
  onToggle,
  disabled,
}: {
  change: LineChange;
  /** One occurrence of a replace (issue #71): its own checkbox. */
  kept?: boolean;
  onToggle?: () => void;
  disabled?: boolean;
}) {
  const t = useT();
  const { head, removed, added, tail } = changedPart(change.before, change.after);
  return (
    <li className={`rename-line${kept === false ? ' excluded' : ''}`}>
      {onToggle && (
        <input
          type="checkbox"
          className="rename-occurrence"
          checked={kept}
          disabled={disabled}
          aria-label={t('editor.rename.occurrence', { line: change.line })}
          onChange={onToggle}
        />
      )}
      <span className="rename-line-number">{change.line}</span>
      <code className="rename-line-text">
        {head.trimStart()}
        {removed && <del>{removed}</del>}
        {added && <ins>{added}</ins>}
        {tail}
      </code>
    </li>
  );
}

function RenameForm({ request }: { request: RenameRequest }) {
  const t = useT();
  const light = useThemeKind() === 'light';
  const [name, setName] = useState(request.placeholder);
  const [phase, setPhase] = useState<Phase>(
    request.preview ? { step: 'preview', ...request.preview } : { step: 'name' },
  );
  const [error, setError] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  // Occurrences left out (`occurrenceKey`), for files with `occurrences` (replace in files).
  const [excludedEdits, setExcludedEdits] = useState<ReadonlySet<string>>(new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const applyRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  // The focus follows the step: the name field, then the Apply button (Enter applies).
  useEffect(() => {
    if (phase.step === 'preview') applyRef.current?.focus();
    else if (phase.step === 'name') nameRef.current?.focus();
  }, [phase.step]);
  const valid = !!name.trim() && name.trim() !== request.placeholder;

  const kept = useMemo(
    () =>
      phase.step === 'preview' || phase.step === 'applying'
        ? phase.files
            .filter((f) => !excluded.has(f.path))
            .map((f) => (f.occurrences ? keptEdits(f, excludedEdits) : f))
            .filter((f) => f.edits.length > 0)
        : [],
    [phase, excluded, excludedEdits],
  );
  const changes = kept.reduce((n, f) => n + f.edits.length, 0);

  const preview = async () => {
    setError(null);
    setPhase({ step: 'loading' });
    try {
      const result = await request.edits(name.trim());
      if (!result.files.length) {
        setError(t('editor.rename.errors.nothing'));
        setPhase({ step: 'name' });
        return;
      }
      setExcluded(new Set());
      // A long list starts folded: the files first.
      const lines = result.files.reduce((n, f) => n + f.changes.length, 0);
      setCollapsed(new Set(lines > 200 ? result.files.map((f) => f.path) : []));
      setPhase({ step: 'preview', ...result });
    } catch (reason) {
      setError(
        typeof reason === 'string'
          ? t(reason === 'changed' ? 'editor.rename.errors.changed' : 'editor.rename.errors.failed')
          : errorText(reason),
      );
      setPhase({ step: 'name' });
    }
  };

  const apply = async () => {
    if (phase.step !== 'preview' || !kept.length) return;
    setPhase({ ...phase, step: 'applying' });
    const failed = await request.apply(kept);
    useRename.getState().close();
    if (failed.length)
      notify.error(t('editor.rename.failedFiles', { count: failed.length }), failed.join('\n'));
    else if (request.preview?.onApplied) request.preview.onApplied(summary(changes, kept.length));
    else if (request.preview) notify.success(request.preview.title, summary(changes, kept.length));
    else
      notify.success(t('editor.rename.done', { name: name.trim() }), summary(changes, kept.length));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (phase.step === 'name' && valid) void preview();
    else if (phase.step === 'preview') void apply();
  };

  const summary = (count: number, files: number) =>
    `${t('editor.rename.changes', { count })} ${t('editor.rename.inFiles', { count: files })}`;

  const toggle = (set: ReadonlySet<string>, path: string) => {
    const next = new Set(set);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    return next;
  };

  return (
    <form id={FORM_ID} className="rename-form" onSubmit={submit}>
      {/* A code action has no name to ask for: its preview only. */}
      {!request.preview && (
        <label className="field">
          <span className="field-label">
            {t('editor.rename.newName', { name: request.placeholder })}
          </span>
          <input
            ref={nameRef}
            className="input mono"
            data-autofocus
            value={name}
            spellCheck={false}
            disabled={phase.step !== 'name'}
            aria-invalid={!!error}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      {error && (
        <p className="rename-error" role="alert">
          {error}
        </p>
      )}
      {phase.step === 'loading' && (
        <p className="rename-status faint" role="status">
          <Spinner /> {t('editor.rename.loading')}
        </p>
      )}
      {(phase.step === 'preview' || phase.step === 'applying') && (
        <>
          <p className="rename-status" role="status">
            {summary(changes, kept.length)}
            {phase.outside > 0 && (
              <span className="faint">
                {' '}
                · {t('editor.rename.outside', { count: phase.outside })}
              </span>
            )}
          </p>
          <ul className="rename-files" aria-label={t('editor.rename.files')}>
            {phase.files.map((file) => {
              const folded = collapsed.has(file.path);
              const all = expanded.has(file.path);
              const lines = all ? file.changes : file.changes.slice(0, LINES_SHOWN);
              const name = file.path.slice(file.path.lastIndexOf('/') + 1);
              return (
                <li key={file.path} className="rename-file">
                  <div className="rename-file-row">
                    <button
                      type="button"
                      className="icon-btn small"
                      aria-expanded={!folded}
                      aria-label={t(folded ? 'editor.rename.expand' : 'editor.rename.collapse')}
                      onClick={() => setCollapsed((c) => toggle(c, file.path))}
                    >
                      {folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <label className="rename-file-label">
                      <input
                        type="checkbox"
                        checked={!excluded.has(file.path)}
                        disabled={phase.step === 'applying'}
                        onChange={() => setExcluded((x) => toggle(x, file.path))}
                      />
                      <img src={fileIconUrl(fileIconName(name, false), light)} alt="" width={16} />
                      <span className="ellipsis">{file.path}</span>
                    </label>
                    <span className="rename-file-count faint">
                      {t('editor.rename.changes', { count: file.edits.length })}
                      {!file.open && ` · ${t('editor.rename.onDisk')}`}
                    </span>
                  </div>
                  {!folded && (
                    <ul className="rename-lines">
                      {lines.map((change, index) =>
                        file.occurrences ? (
                          <ChangeLine
                            key={index}
                            change={change}
                            kept={!excludedEdits.has(occurrenceKey(file.path, index))}
                            disabled={phase.step === 'applying' || excluded.has(file.path)}
                            onToggle={() =>
                              setExcludedEdits((x) => toggle(x, occurrenceKey(file.path, index)))
                            }
                          />
                        ) : (
                          <ChangeLine key={change.line} change={change} />
                        ),
                      )}
                      {lines.length < file.changes.length && (
                        <li>
                          <button
                            type="button"
                            className="btn ghost small"
                            onClick={() => setExpanded((x) => toggle(x, file.path))}
                          >
                            {t('editor.rename.more', { count: file.changes.length - lines.length })}
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="rename-actions">
        {phase.step === 'preview' && !request.preview && (
          <button type="button" className="btn ghost" onClick={() => setPhase({ step: 'name' })}>
            {t('editor.rename.back')}
          </button>
        )}
        <button type="button" className="btn ghost" onClick={useRename.getState().close}>
          {t('common.cancel')}
        </button>
        {phase.step === 'name' || phase.step === 'loading' ? (
          <button
            type="submit"
            className="btn primary"
            disabled={!valid || phase.step === 'loading'}
          >
            {t('editor.rename.preview')}
          </button>
        ) : (
          <button
            ref={applyRef}
            type="submit"
            className="btn primary"
            disabled={!kept.length || phase.step === 'applying'}
          >
            {phase.step === 'applying' ? <Spinner /> : null}
            {t('editor.rename.apply', { count: kept.length })}
          </button>
        )}
      </div>
    </form>
  );
}
