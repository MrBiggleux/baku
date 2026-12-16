// Comparison tab of the editor area (`compare:` documents, lib/compare/documents.ts): a bar with
// both sides (their state: open and editable, or read from the disk; unsaved), the number of
// differences and their navigation, the layout and its options; then Monaco's diff editor
// (src/editor/compare.ts). Shown by EditorArea.tsx in place of the text editor.
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  FoldVertical,
  Pilcrow,
  PencilLine,
  Lock,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createCompareView, type CompareState, type CompareView } from '../../editor';
import { describeError } from '../../i18n/errors';
import { useT } from '../../i18n';
import { isClipboardSide, parseCompare } from '../../lib/compare/documents';
import { useCompareView } from '../../store/compareView';
import { useEditors } from '../../store/editors';
import { Segmented } from '../ui';
import {
  canOpenSides,
  compareNames,
  compareViewKey,
  compareViews,
  openSidesBySide,
  sideLabel,
  swapCompare,
} from './compareActions';
import '../../styles/compare.css';

interface Props {
  tabId: string;
  root: string;
  groupId: string;
  path: string;
  fontFamily: string;
  fontSize: number;
  animations: boolean;
}

const EMPTY: CompareState = { left: null, right: null, changes: null };

export function CompareDocument({
  tabId,
  root,
  groupId,
  path,
  fontFamily,
  fontSize,
  animations,
}: Props) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<CompareView | null>(null);
  const [state, setState] = useState<CompareState>(EMPTY);
  const inline = useCompareView((s) => s.inline);
  const ignoreWhitespace = useCompareView((s) => s.ignoreWhitespace);
  const collapse = useCompareView((s) => s.collapse);
  const sides = parseCompare(path);
  const names = compareNames(path);
  // Unsaved edits of each side (an open document), for the bar.
  const dirty = useEditors((s) => {
    const docs = s.tabs[tabId]?.docs;
    const of = (p?: string) => !!p && !!docs?.find((d) => d.path === p)?.dirty;
    return `${of(sides?.left) ? 1 : 0}${of(sides?.right) ? 1 : 0}`;
  });

  // React tip: the view is created once per comparison (`key={path}` in EditorArea), in an
  // effect since it needs the DOM element; options and sides follow in the effects below.
  useEffect(() => {
    if (!host.current) return;
    const options = useCompareView.getState();
    const created = createCompareView(host.current, tabId, root, {
      inline: options.inline,
      ignoreWhitespace: options.ignoreWhitespace,
      collapse: options.collapse,
      fontFamily,
      fontSize,
      animations,
    });
    created.onState(setState);
    view.current = created;
    const key = compareViewKey(tabId, groupId);
    compareViews.set(key, { path, view: created });
    return () => {
      if (compareViews.get(key)?.view === created) compareViews.delete(key);
      created.dispose();
      view.current = null;
    };
    // Created once; options are applied by the next effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, root, groupId, path]);

  useEffect(() => {
    view.current?.setOptions({
      inline,
      ignoreWhitespace,
      collapse,
      fontFamily,
      fontSize,
      animations,
    });
  }, [inline, ignoreWhitespace, collapse, fontFamily, fontSize, animations]);

  useEffect(() => {
    if (sides) view.current?.show(sides.left, sides.right);
    // The sides are the path's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  if (!sides || !names) return null;
  const set = useCompareView.getState().set;
  const { changes } = state;
  const count =
    changes === null
      ? t('compare.computing')
      : changes === 0
        ? t('compare.identical')
        : t('compare.changes', { count: changes });

  const side = (which: 'left' | 'right', index: 0 | 1) => {
    const info = state[which];
    const name = names[index];
    const unsaved = dirty[index] === '1';
    const clipboard = isClipboardSide(sides[which]);
    const tip = clipboard
      ? t('compare.clipboard')
      : info?.live
        ? t('compare.live', { name: sideLabel(sides[which]) })
        : t('compare.readOnly', { name: sideLabel(sides[which]) });
    return (
      <span className={`compare-side ${which}`} data-tip={`${t(`compare.${which}`)} · ${tip}`}>
        <span className="compare-side-label faint">{t(`compare.${which}`)}</span>
        {info &&
          !clipboard &&
          (info.live && !info.readOnly ? (
            <PencilLine size={12} className="compare-side-state live" aria-hidden />
          ) : (
            <Lock size={12} className="compare-side-state" aria-hidden />
          ))}
        <span className="compare-side-name mono">{name}</span>
        {unsaved && <span className="compare-side-dirty">{t('compare.unsaved')}</span>}
      </span>
    );
  };

  const errors = (['left', 'right'] as const).flatMap((which, i) => {
    const error = state[which]?.error;
    return error ? [{ name: names[i], reason: describeError(error, t) }] : [];
  });

  return (
    <div className="compare-doc">
      <div className="compare-bar" role="toolbar" aria-label={t('compare.toolbar')}>
        <div className="compare-sides">
          {side('left', 0)}
          <button
            type="button"
            className="icon-btn small"
            aria-label={t('compare.swap')}
            data-tip={t('compare.swap')}
            onClick={() => swapCompare(tabId, path)}
          >
            <ArrowLeftRight size={14} />
          </button>
          {side('right', 1)}
        </div>
        <span className="compare-count" role="status" aria-live="polite">
          {count}
        </span>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('compare.previous')}
          data-tip={t('compare.previous')}
          disabled={!changes}
          onClick={() => view.current?.previous()}
        >
          <ArrowUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('compare.next')}
          data-tip={t('compare.next')}
          disabled={!changes}
          onClick={() => view.current?.next()}
        >
          <ArrowDown size={14} />
        </button>
        <span className="compare-separator" aria-hidden />
        <Segmented<'side' | 'inline'>
          aria-label={t('compare.layout')}
          value={inline ? 'inline' : 'side'}
          onChange={(v) => set({ inline: v === 'inline' })}
          options={[
            { value: 'side', label: t('compare.sideBySide') },
            { value: 'inline', label: t('compare.inline') },
          ]}
        />
        <button
          type="button"
          className={`icon-btn small${ignoreWhitespace ? ' active' : ''}`}
          aria-pressed={ignoreWhitespace}
          aria-label={t('compare.ignoreWhitespace')}
          data-tip={t('compare.ignoreWhitespace')}
          onClick={() => set({ ignoreWhitespace: !ignoreWhitespace })}
        >
          <Pilcrow size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn small${collapse ? ' active' : ''}`}
          aria-pressed={collapse}
          aria-label={t('compare.collapse')}
          data-tip={t('compare.collapse')}
          onClick={() => set({ collapse: !collapse })}
        >
          <FoldVertical size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('compare.openBoth')}
          data-tip={t('compare.openBoth')}
          disabled={!canOpenSides(path)}
          onClick={() => openSidesBySide(tabId, groupId, path)}
        >
          <Columns2 size={14} />
        </button>
      </div>
      {errors.map((e) => (
        <p key={e.name} className="editor-banner" role="alert">
          {t('compare.readFailed', e)}
        </p>
      ))}
      <div ref={host} className="compare-host" />
    </div>
  );
}
