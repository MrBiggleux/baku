// Compare tool: Monaco's diff editor with both sides editable (paste, type, load a file), side
// by side or inline, whitespace ignored or not; opened from the explorer ("Compare with
// selected") or the editor ("Compare with clipboard").
import { ArrowLeftRight, FolderOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { loadEditorMessages } from '../../editor/nls';
import { useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { editorPort, setEditorPortLoader, type DiffView } from '../../lib/ai/editorPort';
import { backend } from '../../lib/backend';
import { isHighContrast } from '../../lib/themes';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Segmented, Spinner, Switch } from '../ui';
import { CopyButton, Status } from './parts';
import { useToolInput } from './toolInput';

// The editor's chunk, loaded on demand (the toolbox may open before any file is).
setEditorPortLoader(async () => {
  await loadEditorMessages(useSettings.getState().language);
  await import('../editor/EditorArea');
});

interface Side {
  text: string;
  name: string;
}

const dirOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');
const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

export function CompareTool() {
  const t = useT();
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const fontSize = useSettings((s) => s.codeSize);
  const [left, setLeft] = useState<Side>({ text: '', name: '' });
  const [right, setRight] = useState<Side>({ text: '', name: '' });
  const [inline, setInline] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [changes, setChanges] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  // Bumped when the sides are replaced from outside (input, file, swap): the editor shows them.
  const [version, setVersion] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<DiffView | null>(null);

  useToolInput('compare', (given) => {
    if (given.left) setLeft(given.left);
    if (given.right) setRight(given.right);
    setVersion((v) => v + 1);
  });

  // Current texts, edits included (the editor is the source while it is shown).
  const current = () => {
    const texts = view.current?.texts();
    return texts
      ? { left: { ...left, text: texts.original }, right: { ...right, text: texts.modified } }
      : { left, right };
  };

  useEffect(() => {
    if (!host.current) return;
    let live = true;
    const container = host.current;
    const { left: l, right: r } = current();
    void editorPort().then((port) => {
      if (!live || !port) return;
      port.applyTheme(kind, isHighContrast(palette));
      const diff = port.createDiff(
        container,
        { original: l.text, modified: r.text, path: l.name || r.name || 'compare.txt' },
        { fontSize, inline, ignoreWhitespace, editable: true },
      );
      diff.onUpdate(() => live && setChanges(diff.changes()));
      view.current = diff;
      setReady(true);
    });
    return () => {
      live = false;
      if (view.current) {
        // Keep what was typed for the next layout.
        const texts = view.current.texts();
        setLeft((s) => ({ ...s, text: texts.original }));
        setRight((s) => ({ ...s, text: texts.modified }));
      }
      view.current?.dispose();
      view.current = null;
      setReady(false);
    };
    // The texts follow in the next effect; the layout, the options and the theme create it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inline, ignoreWhitespace, kind, palette, fontSize]);

  useEffect(() => {
    if (ready && version)
      view.current?.update(left.text, right.text, left.name || right.name || 'compare.txt');
    // Only a replacement from outside is pushed to the editor (typing stays in it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, version]);

  const load = async (side: 'left' | 'right') => {
    const root =
      useWorkspace.getState().tabs.find((tab) => tab.id === useWorkspace.getState().activeId)
        ?.workspace?.root ?? '';
    const picked = await backend.pickFiles(root, 'any');
    const file = picked?.[0];
    if (!file) return;
    try {
      const { text } = await backend.readFile(dirOf(file), nameOf(file));
      const now = current();
      const loaded = { text, name: nameOf(file) };
      setLeft(side === 'left' ? loaded : now.left);
      setRight(side === 'right' ? loaded : now.right);
      setVersion((v) => v + 1);
    } catch (error) {
      notify.error(t('devtools.compare.loadFailed', { name: nameOf(file) }), error);
    }
  };

  const swap = () => {
    const now = current();
    setLeft(now.right);
    setRight(now.left);
    setVersion((v) => v + 1);
  };

  const sideHead = (side: 'left' | 'right', value: Side) => (
    <div className="dt-compare-side">
      <span className="field-label">
        {side === 'left' ? t('devtools.compare.original') : t('devtools.compare.modified')}
      </span>
      {value.name && <span className="dt-compare-name mono">{value.name}</span>}
      <span className="grow" />
      <button type="button" className="btn ghost small" onClick={() => void load(side)}>
        <FolderOpen size={13} aria-hidden />
        {t('devtools.compare.load')}
      </button>
      <CopyButton
        text={side === 'left' ? left.text : right.text}
        label={t('devtools.copyNamed', {
          name: side === 'left' ? t('devtools.compare.original') : t('devtools.compare.modified'),
        })}
      />
    </div>
  );

  return (
    <div className="dt-tool">
      <div className="dt-controls">
        <Segmented<'side' | 'inline'>
          aria-label={t('devtools.compare.layout')}
          value={inline ? 'inline' : 'side'}
          onChange={(v) => setInline(v === 'inline')}
          options={[
            { value: 'side', label: t('devtools.compare.sideBySide') },
            { value: 'inline', label: t('devtools.compare.inline') },
          ]}
        />
        <label className="dt-check">
          <Switch on={ignoreWhitespace} onChange={setIgnoreWhitespace} />
          {t('devtools.compare.ignoreWhitespace')}
        </label>
        <button type="button" className="btn small" onClick={swap}>
          <ArrowLeftRight size={13} aria-hidden />
          {t('devtools.compare.swap')}
        </button>
      </div>
      <div className="dt-compare-heads">
        {sideHead('left', left)}
        {sideHead('right', right)}
      </div>
      <div className="dt-diff" ref={host}>
        {!ready && (
          <div className="dt-diff-loading">
            <Spinner />
          </div>
        )}
      </div>
      <Status ok={changes === 0 ? true : null}>
        {changes === null
          ? t('devtools.compare.hint')
          : changes === 0
            ? t('devtools.compare.identical')
            : t('devtools.compare.changes', { count: changes })}
      </Status>
    </div>
  );
}
