// Editor area of a workspace tab (issue #17): the tab strip of the open documents and the
// Monaco editor (through the facade of src/editor/, ADR 0001). Loaded with `React.lazy` by
// WorkspaceCenter: Monaco is never on the start-up path.
import { Circle, X } from 'lucide-react';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  applyTheme,
  codeFontFamily,
  createView,
  loadDocument,
  remeasureFonts,
  saveDocument,
  type DocumentInfo,
  type EditorView,
} from '../../editor';
import { useAnimations, useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { describeError, t as translate, useT } from '../../i18n';
import { registerCommands } from '../../lib/commands';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { absolutePath, closeDocuments, fileName } from '../../lib/editorActions';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { isHighContrast } from '../../lib/themes';
import { useEditors, type EditorDoc, type EditorTabState } from '../../store/editors';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import type { WorkspaceTab } from '../../store/workspace';
import { useWorkspace } from '../../store/workspace';
import '../../styles/editor.css';
import { DiskChangeNotice } from './DiskChangeNotice';

const NO_DOCS: EditorTabState = { docs: [], active: null, focusRequest: 0 };

/** Load state of a document: loaded (its info) or failed (the engine error). */
type Loaded = { info: DocumentInfo } | { error: unknown };

export default function EditorArea({ tab }: { tab: WorkspaceTab }) {
  const t = useT();
  const tabId = tab.id;
  const root = tab.workspace?.root ?? '';
  // React tip: a narrow selector, this tab's editors only.
  const state = useEditors((s) => s.tabs[tabId]) ?? NO_DOCS;
  const active = state.active;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const focusWanted = useRef(false);

  // Theme: rebuilt from the CSS variables whenever the palette or the accent changes. Declared
  // first, so that the editor is created with it.
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const accent = useSettings((s) => s.accent);
  // React tip: `useEffect`, not `useLayoutEffect`: layout effects of children run before the
  // one of App that writes the palette on <html> (useTheme), passive effects after all of them.
  useEffect(() => {
    applyTheme(kind, isHighContrast(palette));
  }, [kind, palette, accent]);

  const codeFont = useSettings((s) => s.codeFont);
  const fontSize = useSettings((s) => s.codeSize);
  const animations = useAnimations();
  const options = useMemo(
    // `codeFont` is a dependency: `--font-code` changes with it (hooks/useTheme.ts).
    () => ({ fontFamily: codeFontFamily(), fontSize, animations, codeFont }),
    [codeFont, fontSize, animations],
  );

  // One Monaco editor for the lifetime of the area (React tip: created in an effect, because
  // it needs the DOM element; disposed by the cleanup function).
  useEffect(() => {
    if (!host.current) return;
    const created = createView(host.current, options);
    view.current = created;
    void document.fonts?.ready.then(remeasureFonts);
    return () => {
      created.dispose();
      view.current = null;
    };
    // Created once; later option changes go through `setOptions` below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    view.current?.setOptions(options);
  }, [options]);

  // Active document: loaded on demand, then shown.
  useEffect(() => {
    if (!active || !root) return;
    let current = true;
    loadDocument(tabId, root, active).then(
      (info) => {
        if (!current) return;
        setLoaded((l) => (l[active] && 'info' in l[active] ? l : { ...l, [active]: { info } }));
        view.current?.show(tabId, active);
        if (focusWanted.current) {
          focusWanted.current = false;
          view.current?.focus();
        }
      },
      (error) => {
        if (current) setLoaded((l) => ({ ...l, [active]: { error } }));
      },
    );
    return () => {
      current = false;
    };
  }, [tabId, root, active]);

  // Focus asked by the explorer (double click, Enter): given once the document is shown.
  useEffect(() => {
    if (!state.focusRequest) return;
    const shown = active && loaded[active];
    if (shown && 'info' in shown) view.current?.focus();
    else focusWanted.current = true;
    // Only on a new request, not when the load state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.focusRequest]);

  // Place asked by a search result or the error list: selected once its document is shown.
  const reveal = state.reveal;
  const shownReveal = reveal && reveal.path === active ? loaded[reveal.path] : undefined;
  const revealed = useRef(0);
  useEffect(() => {
    if (!reveal || !shownReveal || !('info' in shownReveal) || revealed.current === reveal.seq)
      return;
    revealed.current = reveal.seq;
    view.current?.reveal(reveal.line, reveal.column, reveal.length);
  }, [reveal, shownReveal]);

  // Commands of the editor (palette and shortcuts), registered while the area is mounted.
  useEffect(() => {
    const group = (tr: typeof translate) => tr('editor.group');
    const current = () => useEditors.getState().of(tabId);
    const isActiveTab = () => useWorkspace.getState().activeId === tabId;
    return registerCommands(
      {
        id: 'file.save',
        label: (tr) => tr('editor.save'),
        group,
        shortcut: 'save',
        enabled: () => isActiveTab() && current().active !== null,
        run: () => {
          const path = current().active;
          if (!path) return;
          return saveDocument(tabId, root, path).catch((error: unknown) => {
            notify.error(translate('editor.saveFailed', { name: fileName(path) }), error);
          });
        },
      },
      {
        id: 'editor.close',
        label: (tr) => tr('editor.closeEditor'),
        group,
        shortcut: 'closeTab',
        enabled: () => isActiveTab() && current().active !== null,
        run: () => {
          const path = current().active;
          if (path) void closeDocuments(tabId, [path]);
        },
      },
      {
        id: 'editor.closeAll',
        label: (tr) => tr('editor.closeAllEditors'),
        group,
        enabled: () => isActiveTab() && current().docs.length > 0,
        run: () =>
          void closeDocuments(
            tabId,
            current().docs.map((d) => d.path),
          ),
      },
    );
  }, [tabId, root]);

  const shown = active ? loaded[active] : undefined;
  const info = shown && 'info' in shown ? shown.info : undefined;
  return (
    <div className="editor-area">
      <EditorTabs tabId={tabId} root={root} docs={state.docs} active={active} />
      <div
        className="editor-body"
        role="tabpanel"
        id={`editor-panel-${tabId}`}
        aria-labelledby={active ? tabDomId(tabId, active) : undefined}
      >
        {info?.tooLarge && (
          <p className="editor-banner" role="status">
            {t('editor.largeFile', { size: (info.size / 1_048_576).toFixed(1) })}
          </p>
        )}
        {active && <DiskChangeNotice tabId={tabId} root={root} path={active} />}
        <div ref={host} className="editor-host" />
        {active && !shown && (
          <p className="editor-overlay faint" aria-live="polite">
            {t('editor.opening', { name: fileName(active) })}
          </p>
        )}
        {shown && 'error' in shown && (
          <div className="editor-overlay" role="alert">
            <p className="strong">{t('editor.openFailed', { name: fileName(active!) })}</p>
            <p className="faint">{describeError(shown.error, t)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const tabDomId = (tabId: string, path: string) =>
  `editor-tab-${tabId}-${path.replace(/[^\w-]/g, '_')}`;

interface TabsProps {
  tabId: string;
  root: string;
  docs: readonly EditorDoc[];
  active: string | null;
}

/** Tab strip of the open documents (one row, scrolls horizontally). */
function EditorTabs({ tabId, root, docs, active }: TabsProps) {
  const t = useT();
  const light = useThemeKind() === 'light';
  const strip = useRef<HTMLDivElement>(null);

  // Same file name twice (two `Program.cs`): the parent folder tells them apart, as VS Code.
  const hints = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of docs) counts.set(fileName(d.path), (counts.get(fileName(d.path)) ?? 0) + 1);
    return docs.map((d) =>
      (counts.get(fileName(d.path)) ?? 0) > 1 ? (d.path.split('/').slice(-2, -1)[0] ?? '') : '',
    );
  }, [docs]);

  // The active tab stays visible when it changes (opened from the explorer).
  useEffect(() => {
    if (!active) return;
    document.getElementById(tabDomId(tabId, active))?.scrollIntoView({ block: 'nearest' });
  }, [tabId, active]);

  return (
    <div ref={strip} className="editor-tabs" role="tablist" aria-label={t('editor.tabs')}>
      {docs.map((doc, index) => (
        <EditorTabItem
          key={doc.path}
          tabId={tabId}
          root={root}
          path={doc.path}
          hint={hints[index]}
          icon={fileIconUrl(fileIconName(fileName(doc.path), false), light)}
          active={doc.path === active}
          preview={doc.preview}
          dirty={doc.dirty}
        />
      ))}
    </div>
  );
}

/** Context menu of a document tab. */
function tabMenu(tabId: string, root: string, path: string): MenuItem[] {
  const { of, pin } = useEditors.getState();
  const docs = of(tabId).docs;
  const doc = docs.find((d) => d.path === path);
  const copy = (text: string) =>
    void navigator.clipboard
      ?.writeText(text)
      .then(() => notify.flash(translate('editor.copied')))
      .catch(() => {});
  return [
    {
      label: translate('editor.close'),
      shortcut: 'closeTab',
      onClick: () => void closeDocuments(tabId, [path]),
    },
    {
      label: translate('editor.closeOthers'),
      disabled: docs.length < 2,
      onClick: () =>
        void closeDocuments(
          tabId,
          docs.filter((d) => d.path !== path).map((d) => d.path),
        ),
    },
    {
      label: translate('editor.closeAll'),
      onClick: () =>
        void closeDocuments(
          tabId,
          docs.map((d) => d.path),
        ),
    },
    doc?.preview && { label: translate('editor.keepOpen'), onClick: () => pin(tabId, path) },
    '-',
    { label: translate('editor.copyPath'), onClick: () => copy(absolutePath(root, path)) },
    { label: translate('editor.copyRelativePath'), onClick: () => copy(path) },
  ];
}

interface ItemProps {
  tabId: string;
  root: string;
  path: string;
  hint: string;
  icon: string;
  active: boolean;
  preview: boolean;
  dirty: boolean;
}

// React tip: `memo` with primitive props only: typing in the editor re-renders no tab, and
// opening a file re-renders only the tabs whose state changed.
const EditorTabItem = memo(function EditorTabItem(props: ItemProps) {
  const { tabId, root, path, active, preview, dirty } = props;
  const t = useT();
  const name = fileName(path);
  const close = () => void closeDocuments(tabId, [path]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const tabs = [
      ...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
    ];
    const index = tabs.indexOf(e.currentTarget);
    const go = (i: number) => {
      const next = tabs[(i + tabs.length) % tabs.length];
      next?.focus();
      next?.click();
    };
    if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'ArrowLeft') go(index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(tabs.length - 1);
    else if (e.key === 'Delete') close();
    else if (isMenuKey(e)) openMenuFrom(e.currentTarget, tabMenu(tabId, root, path));
    else return;
    e.preventDefault();
  };
  const onAuxClick = (e: MouseEvent) => {
    // Middle click closes, as in browsers and IDEs.
    if (e.button === 1) {
      e.preventDefault();
      close();
    }
  };

  return (
    <div
      id={tabDomId(tabId, path)}
      role="tab"
      aria-selected={active}
      aria-controls={`editor-panel-${tabId}`}
      tabIndex={active ? 0 : -1}
      className={`editor-tab${active ? ' active' : ''}${preview ? ' preview' : ''}${dirty ? ' dirty' : ''}`}
      title={path}
      // The name, and its state for screen readers (the dot and the italics are visual only).
      aria-label={dirty ? `${name}, ${t('editor.modified')}` : name}
      data-tip={preview ? t('editor.preview') : undefined}
      onClick={() => useEditors.getState().activate(tabId, path)}
      onDoubleClick={() => useEditors.getState().pin(tabId, path)}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onAuxClick={onAuxClick}
      onContextMenu={(e) => openMenu(e, tabMenu(tabId, root, path))}
      onKeyDown={onKeyDown}
    >
      <img
        className="editor-tab-icon"
        src={props.icon}
        alt=""
        width={16}
        height={16}
        draggable={false}
      />
      <span className="editor-tab-name ellipsis">{name}</span>
      {props.hint && <span className="editor-tab-hint ellipsis">{props.hint}</span>}
      <button
        type="button"
        className="editor-tab-close"
        tabIndex={-1}
        aria-label={`${t('editor.close')} ${name}${dirty ? ` (${t('editor.modified')})` : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        {dirty && <Circle size={9} className="editor-tab-dot" fill="currentColor" aria-hidden />}
        <X size={13} className="editor-tab-x" aria-hidden />
      </button>
    </div>
  );
});
