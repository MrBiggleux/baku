// Native Markdown preview (issue #18), next to the editor or alone (reading mode). Loaded with
// `React.lazy` by the editor area when a Markdown document is active: markdown-it and the
// styles of the preview are never on the start-up path, and Mermaid is loaded only by a
// document that has a diagram.
//
// The text comes from the editor's model (unsaved changes included), rendered 150 ms after the
// last keystroke, block by block (markdown/render.ts, markdown/dom.ts). In the "editor" mode,
// nothing is shown: only the headings are published for the Outline panel.
import { useEffect, useEffectEvent, useMemo, useRef, type MouseEvent, type RefObject } from 'react';
import type { EditorView, highlightCode, documentText, onDocumentChange } from '../../editor';
import { useThemeKind, useThemePalette } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { fileName } from '../../lib/editorActions';
import { patchBlocks } from '../../markdown/dom';
import {
  diagramTheme,
  drawDiagrams,
  highlightBlocks,
  linkPluginMatches,
  loadRemoteImages,
  resetDiagrams,
  showImages,
  type Pass,
} from '../../markdown/enhance';
import { linkTarget } from '../../markdown/links';
import { openTextLink } from '../../plugins/textLinks';
// The export to HTML (issue #74) shares the preview's rendering and sanitising: it lives in this
// lazy chunk, loaded by the palette command through this module.
// eslint-disable-next-line react-refresh/only-export-components
export { exportMarkdownHtml } from '../../markdown/exportHtml';
import { markdownHeadings, renderMarkdown, type AlertKind } from '../../markdown/render';
import { lineOfTop, normalizeAnchors, topOfLine, type LineAnchor } from '../../markdown/scrollSync';
import { useEditors } from '../../store/editors';
import { recordNavigation } from '../../store/navigationHistory';
import type { MarkdownMode } from '../../store/markdownView';
import { markdownOutline } from '../../lib/outline';
import { useOutline } from '../../store/outline';
import { useSettings } from '../../store/settings';
import { trustOf, useTrust } from '../../store/trust';
import { useWorkspace } from '../../store/workspace';
import '../../styles/markdown.css';

/** Pause after the last keystroke before the preview follows (ms). */
const DEBOUNCE_MS = 150;
/** After a programmatic scroll, the other side ignores its own scroll events this long (ms). */
const SYNC_GUARD_MS = 120;

/** Documents whose web images were asked for, in a workspace that is not trusted (ADR 0023). */
const withWebImages = new Set<string>();

/** Anchor to reach once a document opened by a link is rendered (`other.md#section`). */
const pendingAnchors = new Map<string, string>();

/**
 * What the preview needs from the editor facade. Passed in by the editor area rather than
 * imported: the facade then stays in the editor area's chunk (a module shared by two lazy
 * chunks would land in the start-up chunk, Monaco with it).
 */
export interface EditorAccess {
  documentText: typeof documentText;
  onDocumentChange: typeof onDocumentChange;
  highlightCode: typeof highlightCode;
}

/** Scrolls the preview to an anchor (heading, footnote) and gives it the focus. */
function scrollToAnchor(scroller: HTMLElement | null, id: string) {
  const target = scroller?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
  if (!scroller || !target) return;
  scroller.scrollTop +=
    target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

interface Props {
  /** Stable object (module constant of the editor area). */
  editor: EditorAccess;
  tabId: string;
  root: string;
  path: string;
  mode: MarkdownMode;
  /** The editor view of the area, for the scroll synchronisation of the split mode. */
  view: RefObject<EditorView | null>;
}

export default function MarkdownPreview({ editor, tabId, root, path, mode, view }: Props) {
  const t = useT();
  const shown = mode !== 'editor';
  const container = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // React tip: refs for what the DOM work needs without re-rendering: the line count of the
  // last rendering, the measured anchors (dropped when the layout changes), the current pass.
  const lineCount = useRef(1);
  const anchors = useRef<LineAnchor[] | null>(null);
  const pass = useRef<Pass>({ cancelled: true });

  const alertTitles = useMemo(
    (): Record<AlertKind, string> => ({
      note: t('editor.markdown.alerts.note'),
      tip: t('editor.markdown.alerts.tip'),
      important: t('editor.markdown.alerts.important'),
      warning: t('editor.markdown.alerts.warning'),
      caution: t('editor.markdown.alerts.caution'),
    }),
    [t],
  );

  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const accent = useSettings((s) => s.accent);
  // The web images of a trusted workspace load at once; elsewhere, on a click.
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const trusted = useTrust((s) => trustOf(s.roots, workspace) === 'trusted');

  // Enhancements of the blocks not done yet: images, highlighted code, diagrams. React tip:
  // `useEffectEvent` gives effects a function that always sees the latest props (theme,
  // language) without making them dependencies of those effects.
  const enhance = useEffectEvent(() => {
    pass.current.cancelled = true;
    const current: Pass = { cancelled: false };
    pass.current = current;
    const element = body.current;
    if (!element) return;
    void (async () => {
      await showImages(
        element,
        root,
        path,
        (p) => t('editor.markdown.imageUnavailable', { path: p }),
        trusted || withWebImages.has(`${tabId}\n${path}`)
          ? null
          : (host) => t('editor.markdown.imageRemote', { host }),
        current,
      );
      await linkPluginMatches(
        element,
        (match) => t('editor.markdown.linkTitle', { match }),
        current,
      );
      await highlightBlocks(element, editor.highlightCode, current);
      await drawDiagrams(
        element,
        diagramTheme(kind === 'dark'),
        current,
        t('editor.markdown.diagramError'),
      );
    })();
  });

  // Rendering: now, then 150 ms after the last change of the text.
  useEffect(() => {
    const outline = useOutline.getState();
    let timer = 0;
    const render = () => {
      timer = 0;
      const text = editor.documentText(tabId, path);
      if (text === undefined) return;
      const lines = text.split('\n').length;
      if (!shown || !body.current) {
        const symbols = markdownOutline(markdownHeadings(text), lines);
        outline.publish(tabId, { path, source: 'markdown', symbols });
        return;
      }
      performance.mark('markdown:render-start');
      const { blocks, headings } = renderMarkdown(text, alertTitles);
      patchBlocks(body.current, blocks);
      performance.measure('markdown:render', 'markdown:render-start');
      lineCount.current = lines;
      anchors.current = null;
      outline.publish(tabId, {
        path,
        source: 'markdown',
        symbols: markdownOutline(headings, lines),
      });
      enhance();
      const anchor = pendingAnchors.get(`${tabId}\n${path}`);
      if (anchor !== undefined) {
        pendingAnchors.delete(`${tabId}\n${path}`);
        scrollToAnchor(container.current, anchor);
      }
    };
    render();
    const stop = editor.onDocumentChange(tabId, path, () => {
      clearTimeout(timer);
      timer = window.setTimeout(render, DEBOUNCE_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
      pass.current.cancelled = true;
    };
  }, [editor, tabId, path, shown, alertTitles]);

  // The outline belongs to the document while it is active.
  useEffect(() => {
    return () => useOutline.getState().clear(tabId, path);
  }, [tabId, path]);

  // A heading chosen in the Outline panel: the editor goes there, and the preview too when it is
  // alone on screen (the split mode follows the editor's scrolling by itself).
  useEffect(() => {
    const stop = useOutline.subscribe((state, previous) => {
      const request = state.anchor;
      if (!request || request === previous.anchor || mode !== 'preview') return;
      if (request.tabId === tabId && request.path === path)
        scrollToAnchor(container.current, request.anchor);
    });
    return stop;
  }, [tabId, path, mode]);

  // Theme or accent changed: the diagrams are drawn again with the new colours.
  const themed = useRef(false);
  useEffect(() => {
    if (!themed.current) {
      themed.current = true;
      return;
    }
    if (body.current) {
      resetDiagrams(body.current);
      enhance();
    }
  }, [kind, palette, accent]);

  // The workspace has just been trusted: its web images no longer wait.
  useEffect(() => {
    if (trusted && body.current) loadRemoteImages(body.current);
  }, [trusted]);

  // Anchors measured lazily, dropped when the size of the content changes (images, diagrams,
  // width of the pane).
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const observer = new ResizeObserver(() => (anchors.current = null));
    observer.observe(element);
    return () => observer.disconnect();
  }, [shown]);

  const measure = (): LineAnchor[] => {
    if (anchors.current) return anchors.current;
    const scroller = container.current!;
    const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const found: LineAnchor[] = [];
    for (const el of scroller.querySelectorAll<HTMLElement>('[data-line]'))
      found.push({ line: Number(el.dataset.line), top: el.getBoundingClientRect().top - top });
    anchors.current = normalizeAnchors(found, {
      line: lineCount.current,
      top: scroller.scrollHeight,
    });
    return anchors.current;
  };

  // Scroll synchronisation, both ways, in the split mode only.
  const guard = useRef({ editorUntil: 0, previewUntil: 0 });
  useEffect(() => {
    const editorView = view.current;
    const scroller = container.current;
    if (mode !== 'split' || !editorView || !scroller) return;
    const toPreview = (line: number) => {
      if (performance.now() < guard.current.editorUntil) return;
      guard.current.previewUntil = performance.now() + SYNC_GUARD_MS;
      scroller.scrollTop = topOfLine(measure(), line);
    };
    const stop = editorView.onScroll(toPreview);
    const onScroll = () => {
      if (performance.now() < guard.current.previewUntil) return;
      guard.current.editorUntil = performance.now() + SYNC_GUARD_MS;
      editorView.scrollToLine(lineOfTop(measure(), scroller.scrollTop));
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    // Entering the split mode: the preview starts where the editor is.
    toPreview(editorView.topLine());
    return () => {
      stop();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [mode, view, path]);

  // Links: anchors scroll the preview, workspace files open in the editor, web addresses in the
  // browser. React tip: one handler on the container (event delegation) for every link.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    // A web image not loaded yet: the click asks for all those of the document.
    if (body.current && (e.target as Element).closest('[data-md-remote]')) {
      withWebImages.add(`${tabId}\n${path}`);
      loadRemoteImages(body.current);
      return;
    }
    const link = (e.target as Element).closest('a');
    if (!link || e.button !== 0) return;
    e.preventDefault();
    // A Jira key or a GitHub reference linked by its plugin (issue #74).
    if (link.dataset.pluginLink) return void openTextLink(link.dataset.pluginLink);
    const target = linkTarget(path, link.getAttribute('href'));
    if (target.kind === 'anchor') scrollToAnchor(container.current, target.id);
    else if (target.kind === 'external') void backend.openUrl(target.url);
    else if (target.kind === 'file') {
      if (target.anchor) pendingAnchors.set(`${tabId}\n${target.path}`, target.anchor);
      recordNavigation(tabId);
      useEditors.getState().open(tabId, target.path, { pin: true });
    }
  };

  if (!shown) return null;
  return (
    <div
      ref={container}
      className="md-preview"
      role="region"
      aria-label={t('editor.markdown.previewOf', { name: fileName(path) })}
      // Focusable: the keyboard scrolls it (arrows, Page Down) and Tab reaches its links.
      tabIndex={0}
      onClick={onClick}
    >
      <div ref={body} className="md-body" />
    </div>
  );
}
