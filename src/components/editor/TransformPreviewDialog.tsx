// Preview of a configuration transformation (XDT, lib/xdt.ts), as Visual Studio's "Preview
// Transform": Monaco's diff editor between `Web.config` and what `Web.Release.config` makes of
// it (unsaved edits of both included), and what the preview could not apply.
import { FileDiff, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { editorPort, type DiffView } from '../../lib/ai/editorPort';
import { backend } from '../../lib/backend';
import { displayPath, onDisk } from '../../lib/locations';
import { isHighContrast } from '../../lib/themes';
import { applyTransform } from '../../lib/xdt';
import { useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { useSettings } from '../../store/settings';
import { useTransformPreview, type TransformTarget } from '../../store/transformPreview';
import { Modal } from '../Modal';
import '../../styles/localHistory.css';

/** The editor's text of a file (unsaved edits), else the disk's. */
async function textOf(target: TransformTarget, path: string) {
  const port = await editorPort();
  return (
    port?.documentText(target.tabId, path) ??
    (await backend.readFile(...onDisk(target.root, path))).text
  );
}

function Body({ target }: { target: TransformTarget }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ base: string; text: string; warnings: string[] } | null>(
    null,
  );
  const [error, setError] = useState<unknown>(null);
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const fontSize = useSettings((s) => s.codeSize);

  useEffect(() => {
    let alive = true;
    void Promise.all([textOf(target, target.base), textOf(target, target.transform)])
      .then(([base, transform]) => {
        try {
          const applied = applyTransform(base, transform);
          if (alive) setResult({ base, ...applied });
        } catch (e) {
          if (alive)
            setError({ code: 'invalid-data', subject: target.transform, detail: String(e) });
        }
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [target]);

  useEffect(() => {
    if (!host.current || !result) return;
    let view: DiffView | null = null;
    let live = true;
    const container = host.current;
    void editorPort().then((port) => {
      if (!live || !port) return;
      port.applyTheme(kind, isHighContrast(palette));
      view = port.createDiff(
        container,
        { original: result.base, modified: result.text, path: target.base },
        { fontSize, inline: false },
      );
    });
    return () => {
      live = false;
      view?.dispose();
    };
  }, [result, kind, palette, fontSize, target.base]);

  return (
    <div className="transform-body">
      {error != null && (
        <p className="launch-warning" role="alert">
          {describeError(error, t)}
        </p>
      )}
      {result?.warnings.map((w, i) => (
        <p key={i} className="transform-warning">
          <TriangleAlert size={13} aria-hidden /> {w}
        </p>
      ))}
      <div className="history-diff-legend faint" aria-hidden>
        <span>{displayPath(target.base)}</span>
        <span>
          {t('editor.transform.after', {
            file: displayPath(target.transform).split('/').pop() ?? '',
          })}
        </span>
      </div>
      <div ref={host} className="transform-diff" />
    </div>
  );
}

export default function TransformPreviewDialog() {
  const t = useT();
  const target = useTransformPreview((s) => s.target);
  if (!target) return null;
  return (
    <Modal
      open
      onClose={() => useTransformPreview.getState().hide()}
      title={t('editor.transform.title', { file: displayPath(target.transform) })}
      icon={<FileDiff size={16} />}
      width={1100}
      resizable="transform-preview"
    >
      <Body key={`${target.tabId}\n${target.transform}`} target={target} />
    </Modal>
  );
}
