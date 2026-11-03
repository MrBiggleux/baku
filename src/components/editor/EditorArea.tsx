// Editor area of a workspace tab (issue #17): the tab strip of the open documents and the
// Monaco editor (through the facade of src/editor/, ADR 0001). Loaded with `React.lazy` by
// WorkspaceCenter: Monaco is never on the start-up path.
import { BookOpen, Circle, Code2, Columns2, FileText, TableProperties, X } from 'lucide-react';
import {
  lazy,
  memo,
  Suspense,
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
  documentText,
  highlightCode,
  loadDocument,
  onDocumentChange,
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
import { displayPath, onDisk, relativePath } from '../../lib/locations';
import { isHighContrast } from '../../lib/themes';
import {
  getTextFormatPort,
  useEditors,
  useTextFormat,
  type EditorDoc,
  type EditorTabState,
  type TextFormatPort,
  type TextFormatStatus,
} from '../../store/editors';
import { isLogPath, useLogView, type LogFileMode } from '../../store/logView';
import { isMarkdownPath, useMarkdownView, type MarkdownMode } from '../../store/markdownView';
import {
  modeOf,
  resourceKind,
  saveResourceView,
  switchResourceMode,
  useResourceView,
} from '../../store/resourceView';
import { ResourceModes } from '../resx/ResourceModes';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import type { AttachedFolder } from '../../lib/types';
import type { WorkspaceTab } from '../../store/workspace';
import { useWorkspace } from '../../store/workspace';
import '../../styles/editor.css';
import { DiskChangeNotice } from './DiskChangeNotice';
import { Segmented } from '../ui';

// Markdown preview (issue #18): its own lazy chunk (markdown-it, styles), loaded with the first
// Markdown document; Mermaid only with the first diagram.
const MarkdownPreview = lazy(() => import('./MarkdownPreview'));
// Log viewer (issue #57): `*.log`, `*.clef` and `*.ndjson` files open in the structured log view
// (its own chunk) rather than in Monaco, which only loads them in the "Text" mode.
const LogView = lazy(() => import('../logs/LogView'));
// .NET resource editors (issue #62): `.resx` and `.settings` tables by default, the effective
// configuration of `appsettings.json` on demand (their own chunk); Monaco only in the text mode.
const ResourceView = lazy(() => import('../resx/ResourceView'));

/** The editor facade as the preview uses it (a constant: stable prop). */
const PREVIEW_ACCESS = { documentText, onDocumentChange, highlightCode };

const NO_DOCS: EditorTabState = { docs: [], active: null, focusRequest: 0 };
const NO_FOLDERS: readonly AttachedFolder[] = [];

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
  // Hidden symbols (issue #63).
  const whitespace = useSettings((s) => s.whitespace);
  const invisibleCharacters = useSettings((s) => s.invisibleCharacters);
  const indentGuides = useSettings((s) => s.indentGuides);
  const rulers = useSettings((s) => s.rulers);
  const options = useMemo(
    // `codeFont` is a dependency: `--font-code` changes with it (hooks/useTheme.ts).
    () => ({
      fontFamily: codeFontFamily(),
      fontSize,
      animations,
      codeFont,
      whitespace,
      invisibleCharacters,
      indentGuides,
      rulers,
    }),
    [codeFont, fontSize, animations, whitespace, invisibleCharacters, indentGuides, rulers],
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

  // Log file: the viewer by default (remembered per file), Monaco only in the "Text" mode.
  const logFile = !!active && isLogPath(active);
  const logKey = logFile ? absolutePath(root, active) : '';
  const logText = useLogView((s) => (logKey ? !!s.textFiles[logKey] : false));
  const logViewer = logFile && !logText;
  // .NET resource file: its view or its text (remembered per file, store/resourceView.ts).
  const resource = active ? resourceKind(active) : null;
  const resourceKey = resource ? absolutePath(root, active!) : '';
  const resourceMode = useResourceView((s) => (resourceKey ? s.modes[resourceKey] : undefined));
  const resourceViewer = !!resource && modeOf(resource, resourceMode) === 'view';
  const viewer = logViewer || resourceViewer;

  // Active document: loaded on demand, then shown.
  useEffect(() => {
    if (!active || !root || viewer) return;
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
  }, [tabId, root, active, viewer]);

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
    // A document already loaded is shown at once (the effect above shows it a microtask
    // later): the place must not go to the previous one (back / forward, issue #41).
    view.current?.show(tabId, reveal.path);
    view.current?.reveal(reveal.line, reveal.column, reveal.length);
    if (reveal.references) view.current?.findReferences();
  }, [tabId, reveal, shownReveal]);

  // Commands of the editor (palette and shortcuts), registered while the area is mounted.
  useEffect(() => {
    const group = (tr: typeof translate) => tr('editor.group');
    const current = () => useEditors.getState().of(tabId);
    const isActiveTab = () => useWorkspace.getState().activeId === tabId;
    const markdownGroup = (tr: typeof translate) => tr('editor.markdown.group');
    const markdownActive = () => {
      const path = current().active;
      return isActiveTab() && !!path && isMarkdownPath(path);
    };
    const showMode = (mode: MarkdownMode) => {
      const path = current().active;
      if (path) useMarkdownView.getState().setMode(absolutePath(root, path), mode);
    };
    // Indentation and line ends of the shown document (issue #63), through the facade's port.
    const indentGroup = (tr: typeof translate) => tr('editor.indent.group');
    const shownText = () => {
      const status = useTextFormat.getState().tabs[tabId];
      return isActiveTab() && status && status.path === current().active && !status.readOnly
        ? status
        : undefined;
    };
    const onText = (run: (port: TextFormatPort, status: TextFormatStatus) => void) => () => {
      const status = shownText();
      const port = getTextFormatPort();
      if (status && port) run(port, status);
    };
    return registerCommands(
      {
        // Rename symbol (issue #41). Its key (F2) is the editor's own binding only: the same key
        // renames a file in the explorer.
        id: 'editor.renameSymbol',
        label: (tr) => tr('editor.rename.action'),
        group,
        enabled: () => isActiveTab() && !!current().active,
        run: () => view.current?.rename(),
      },
      {
        id: 'editor.indentUsingSpaces',
        label: (tr) => tr('editor.indent.useSpaces'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.indentUsing(tabId, s.path, true, s.indentSize)),
      },
      {
        id: 'editor.indentUsingTabs',
        label: (tr) => tr('editor.indent.useTabs'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.indentUsing(tabId, s.path, false, s.tabSize)),
      },
      {
        id: 'editor.detectIndentation',
        label: (tr) => tr('editor.indent.detect'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.detectIndentation(tabId, s.path)),
      },
      {
        id: 'editor.convertIndentationToSpaces',
        label: (tr) => tr('editor.indent.toSpaces'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.convertIndentation(tabId, s.path, true)),
      },
      {
        id: 'editor.convertIndentationToTabs',
        label: (tr) => tr('editor.indent.toTabs'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: onText((port, s) => port.convertIndentation(tabId, s.path, false)),
      },
      {
        // Monaco's re-indent, from the indentation rules of the language (languageConfig.ts).
        id: 'editor.reindentSelection',
        label: (tr) => tr('editor.indent.reindentSelection'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: () => view.current?.runAction('editor.action.reindentselectedlines'),
      },
      {
        id: 'editor.reindentDocument',
        label: (tr) => tr('editor.indent.reindentDocument'),
        group: indentGroup,
        enabled: () => !!shownText(),
        run: () => view.current?.runAction('editor.action.reindentlines'),
      },
      ...(['lf', 'crlf'] as const).map((eol) => ({
        id: `editor.eol.${eol}`,
        label: (tr: typeof translate) => tr('editor.eol.change', { eol: eol.toUpperCase() }),
        group: indentGroup,
        enabled: () => {
          const status = shownText();
          return !!status && status.eol !== eol;
        },
        run: onText((port, s) => port.setEol(tabId, s.path, eol)),
      })),
      {
        id: 'markdown.showEditor',
        label: (tr) => tr('editor.markdown.showEditor'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('editor'),
      },
      {
        id: 'markdown.showSplit',
        label: (tr) => tr('editor.markdown.showSplit'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('split'),
      },
      {
        id: 'markdown.showPreview',
        label: (tr) => tr('editor.markdown.showPreview'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => showMode('preview'),
      },
      // Issue #74: tables aligned (src/editor/markdown.ts), export to one HTML file.
      {
        id: 'markdown.formatTable',
        label: (tr) => tr('editor.markdown.formatTable'),
        group: markdownGroup,
        enabled: markdownActive,
        run: () => view.current?.runAction('baku.markdown.formatTable'),
      },
      {
        id: 'markdown.exportHtml',
        label: (tr) => tr('editor.markdown.exportHtml'),
        group: markdownGroup,
        enabled: markdownActive,
        run: async () => {
          const path = current().active;
          const text = path ? documentText(tabId, path) : undefined;
          if (!path || text === undefined) return;
          try {
            const { exportMarkdownHtml } = await import('./MarkdownPreview');
            const saved = await exportMarkdownHtml(
              root,
              path,
              text,
              useSettings.getState().language,
              {
                note: translate('editor.markdown.alerts.note'),
                tip: translate('editor.markdown.alerts.tip'),
                important: translate('editor.markdown.alerts.important'),
                warning: translate('editor.markdown.alerts.warning'),
                caution: translate('editor.markdown.alerts.caution'),
              },
            );
            if (saved) notify.success(translate('editor.markdown.exported'));
          } catch (error) {
            notify.error(translate('editor.markdown.exportFailed'), error);
          }
        },
      },
      {
        id: 'file.save',
        label: (tr) => tr('editor.save'),
        group,
        shortcut: 'save',
        enabled: () => isActiveTab() && current().active !== null,
        run: () => {
          const path = current().active;
          if (!path) return;
          // A .resx or .settings shown in its table: the table's session saves (issue #62).
          const kind = resourceKind(path);
          if (
            (kind === 'resx' || kind === 'settings') &&
            modeOf(kind, useResourceView.getState().modes[absolutePath(root, path)]) === 'view'
          )
            return saveResourceView(tabId, path);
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
  // Markdown document: view mode remembered per file (editor, side by side, preview only).
  const markdown = !!active && isMarkdownPath(active);
  const modeKey = markdown ? absolutePath(root, active) : '';
  const storedMode = useMarkdownView((s) => (modeKey ? s.modes[modeKey] : undefined));
  const previewable = markdown && !!info && !info.tooLarge;
  const mode: MarkdownMode = previewable ? (storedMode ?? 'editor') : 'editor';
  return (
    <div className="editor-area">
      <div className="editor-tabbar">
        <EditorTabs tabId={tabId} root={root} docs={state.docs} active={active} />
        {previewable && (
          <div className="editor-tools">
            <MarkdownModes
              value={mode}
              onChange={(m) => useMarkdownView.getState().setMode(modeKey, m)}
            />
          </div>
        )}
        {resource && (
          <div className="editor-tools">
            <ResourceModes
              kind={resource}
              value={resourceViewer ? 'view' : 'text'}
              onChange={(m) =>
                void switchResourceMode(
                  tabId,
                  active!,
                  resourceKey,
                  m,
                  !!state.docs.find((d) => d.path === active)?.dirty,
                  () => saveDocument(tabId, root, active!),
                )
              }
            />
          </div>
        )}
        {logFile && (
          <div className="editor-tools">
            <LogModes
              value={logViewer ? 'viewer' : 'text'}
              onChange={(m) => useLogView.getState().setFileMode(logKey, m)}
            />
          </div>
        )}
      </div>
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
        {active && !viewer && <DiskChangeNotice tabId={tabId} root={root} path={active} />}
        {resourceViewer && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <ResourceView
                kind={resource!}
                tabId={tabId}
                root={root}
                path={active!}
                documentText={documentText}
              />
            </Suspense>
          </div>
        )}
        {logViewer && (
          <div className="editor-log-view">
            <Suspense fallback={null}>
              <LogView
                key={active}
                tabId={tabId}
                source={{ kind: 'file', location: active, onDisk: onDisk(root, active) }}
                root={root}
                attached={tab.workspace?.attached ?? NO_FOLDERS}
              />
            </Suspense>
          </div>
        )}
        <div className={`editor-panes ${mode}${viewer ? ' hidden' : ''}`}>
          <div ref={host} className="editor-host" />
          {previewable && (
            <Suspense fallback={null}>
              <MarkdownPreview
                editor={PREVIEW_ACCESS}
                tabId={tabId}
                root={root}
                path={active}
                mode={mode}
                view={view}
              />
            </Suspense>
          )}
        </div>
        {active && !shown && !viewer && (
          <p className="editor-overlay faint" aria-live="polite">
            {t('editor.opening', { name: fileName(active) })}
          </p>
        )}
        {shown && 'error' in shown && !viewer && (
          <div className="editor-overlay" role="alert">
            <p className="strong">{t('editor.openFailed', { name: fileName(active!) })}</p>
            <p className="faint">{describeError(shown.error, t)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** Segmented control of a log file: the log viewer or the text editor (keyboard: ←/→). */
function LogModes({
  value,
  onChange,
}: {
  value: LogFileMode;
  onChange: (mode: LogFileMode) => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      [
        {
          value: 'viewer',
          icon: TableProperties,
          label: t('logs.viewer'),
          title: t('logs.viewerTip'),
        },
        { value: 'text', icon: FileText, label: t('logs.textMode'), title: t('logs.textModeTip') },
      ].map((o) => ({
        value: o.value as LogFileMode,
        title: o.title,
        label: (
          <>
            <o.icon size={13} aria-hidden />
            {o.label}
          </>
        ),
      })),
    [t],
  );
  return (
    <Segmented value={value} options={options} onChange={onChange} aria-label={t('logs.modes')} />
  );
}

/** Segmented control of the Markdown view modes, in the tab bar (keyboard: ←/→). */
function MarkdownModes({
  value,
  onChange,
}: {
  value: MarkdownMode;
  onChange: (mode: MarkdownMode) => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      [
        {
          value: 'editor',
          icon: Code2,
          label: t('editor.markdown.editor'),
          title: t('editor.markdown.editorTip'),
        },
        {
          value: 'split',
          icon: Columns2,
          label: t('editor.markdown.split'),
          title: t('editor.markdown.splitTip'),
        },
        {
          value: 'preview',
          icon: BookOpen,
          label: t('editor.markdown.preview'),
          title: t('editor.markdown.previewTip'),
        },
      ].map((o) => ({
        value: o.value as MarkdownMode,
        title: o.title,
        label: (
          <>
            <o.icon size={13} aria-hidden />
            {o.label}
          </>
        ),
      })),
    [t],
  );
  return (
    <Segmented
      value={value}
      options={options}
      onChange={onChange}
      aria-label={t('editor.markdown.modes')}
    />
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
      (counts.get(fileName(d.path)) ?? 0) > 1
        ? (displayPath(d.path).split('/').slice(-2, -1)[0] ?? '')
        : '',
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
    { label: translate('editor.copyRelativePath'), onClick: () => copy(relativePath(path)) },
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
      // In an attached folder, its label instead of its id (`contoso-ui/src/main.ts`).
      title={displayPath(path)}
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
