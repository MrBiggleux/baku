// Enhancements of new preview blocks, after they are shown: code highlighted with the editor's
// TextMate grammars (through the editor facade), Mermaid diagrams (lazy chunk), images of the
// workspace. All asynchronous and in small steps: typing never waits for them.
import type { CodeToken } from '../editor';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import type { DiagramTheme } from './mermaid';
import { imageSource } from './links';

/** Lets the browser paint and handle input between two pieces of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Cancellation of a pass of enhancements (the document changed, the preview closed). */
export interface Pass {
  cancelled: boolean;
}

/** The editor's `highlightCode` (src/editor/index.ts), passed in by the editor area. */
export type Highlighter = (code: string, fence: string) => Promise<CodeToken[][] | null>;

/**
 * Highlights the code blocks of the preview `root` that are not yet (new blocks, or blocks a
 * cancelled pass did not reach).
 */
export async function highlightBlocks(root: Element, highlight: Highlighter, pass: Pass) {
  for (const pre of root.querySelectorAll<HTMLElement>(
    'pre.md-code[data-lang]:not([data-highlighted])',
  )) {
    const code = pre.firstElementChild;
    if (!code || pass.cancelled) return;
    const lines = await highlight(code.textContent ?? '', pre.dataset.lang ?? '').catch(() => null);
    if (pass.cancelled) return;
    pre.dataset.highlighted = 'true';
    if (!lines) continue;
    const fragment = document.createDocumentFragment();
    lines.forEach((line, i) => {
      if (i) fragment.append('\n');
      for (const token of line) {
        if (!token.type) {
          fragment.append(token.text);
          continue;
        }
        const span = document.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.text;
        fragment.append(span);
      }
    });
    code.replaceChildren(fragment);
    await breathe();
  }
}

/** Colours of the diagrams from the palette applied on `<html>` (hooks/useTheme.ts). */
export function diagramTheme(dark: boolean): DiagramTheme {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string) => style.getPropertyValue(name).trim();
  const text = v('--text');
  return {
    dark,
    fontFamily: v('--font-ui') || 'sans-serif',
    variables: {
      background: v('--editor-bg'),
      textColor: text,
      titleColor: text,
      lineColor: v('--text-muted'),
      primaryColor: v('--bg-elev-2'),
      primaryTextColor: text,
      primaryBorderColor: v('--accent'),
      secondaryColor: v('--bg-elev'),
      secondaryTextColor: text,
      secondaryBorderColor: v('--border-strong'),
      tertiaryColor: v('--bg-hover'),
      tertiaryTextColor: text,
      tertiaryBorderColor: v('--border-strong'),
      mainBkg: v('--bg-elev-2'),
      nodeBorder: v('--accent'),
      nodeTextColor: text,
      clusterBkg: v('--bg-elev'),
      clusterBorder: v('--border-strong'),
      edgeLabelBackground: v('--editor-bg'),
      noteBkgColor: v('--bg-elev'),
      noteTextColor: text,
      noteBorderColor: v('--border-strong'),
      actorBkg: v('--bg-elev-2'),
      actorBorder: v('--accent'),
      actorTextColor: text,
      actorLineColor: v('--text-muted'),
      signalColor: text,
      signalTextColor: text,
      labelBoxBkgColor: v('--bg-elev'),
      labelBoxBorderColor: v('--border-strong'),
      labelTextColor: text,
      loopTextColor: text,
      activationBkgColor: v('--bg-hover'),
      activationBorderColor: v('--border-strong'),
      sequenceNumberColor: v('--on-accent'),
    },
  };
}

/** Drawn diagrams by theme and source: re-rendering a block never redraws its diagram. */
const drawn = new Map<string, string>();
const MAX_DRAWN = 64;

/** Asks to draw every diagram of the preview again (the theme changed). */
export function resetDiagrams(root: Element) {
  for (const diagram of root.querySelectorAll<HTMLElement>('.md-mermaid[data-state]'))
    delete diagram.dataset.state;
}

/**
 * Draws the Mermaid diagrams of the preview `root` not drawn yet. Mermaid is loaded on the
 * first diagram only. On an error, the message and the source are shown.
 */
export async function drawDiagrams(
  root: Element,
  theme: DiagramTheme,
  pass: Pass,
  errorTitle: string,
) {
  const diagrams = [...root.querySelectorAll<HTMLElement>('.md-mermaid:not([data-state])')];
  if (!diagrams.length) return;
  const { drawDiagram } = await import('./mermaid');
  const themeKey = JSON.stringify(theme);
  for (const diagram of diagrams) {
    if (pass.cancelled) return;
    diagram.dataset.source ??= diagram.querySelector('code')?.textContent ?? '';
    const source = diagram.dataset.source;
    const key = `${themeKey}\n${source}`;
    try {
      let svg = drawn.get(key);
      if (svg === undefined) {
        svg = await drawDiagram(source, theme);
        if (drawn.size >= MAX_DRAWN) drawn.delete(drawn.keys().next().value!);
        drawn.set(key, svg);
      }
      if (pass.cancelled) return;
      // Mermaid's own output in strict mode (labels sanitised by Mermaid itself).
      diagram.innerHTML = svg;
      diagram.dataset.state = 'drawn';
      diagram.setAttribute('role', 'img');
      diagram.setAttribute('aria-label', source.split('\n')[0] ?? '');
    } catch (error) {
      if (pass.cancelled) return;
      const message = document.createElement('p');
      message.className = 'md-mermaid-error';
      message.setAttribute('role', 'alert');
      const title = document.createElement('strong');
      title.textContent = errorTitle;
      message.append(title, '\n', error instanceof Error ? error.message : String(error));
      const pre = document.createElement('pre');
      pre.className = 'md-mermaid-source';
      const code = document.createElement('code');
      code.textContent = source;
      pre.append(code);
      diagram.dataset.state = 'error';
      diagram.removeAttribute('role');
      diagram.removeAttribute('aria-label');
      diagram.replaceChildren(message, pre);
    }
    await breathe();
  }
}

/** Texts of the image placeholder, translated by the preview. */
export type ImageLabel = (path: string) => string;

function placeholder(img: HTMLImageElement, path: string, label: ImageLabel) {
  const box = document.createElement('span');
  box.className = 'md-image-placeholder';
  box.setAttribute('role', 'img');
  const alt = img.getAttribute('alt') ?? '';
  box.setAttribute('aria-label', alt || label(path));
  box.title = label(path);
  const code = document.createElement('code');
  code.textContent = path;
  box.append(alt ? `${alt} · ` : '', code);
  img.replaceWith(box);
}

/**
 * Shows the images: web images (`https:`) and embedded data as is, SVG files of the workspace
 * read as text; other workspace images get a placeholder (raster files need the asset protocol
 * of the desktop app, not enabled yet; the demo has no image files).
 */
export async function showImages(
  preview: Element,
  root: string,
  docPath: string,
  label: ImageLabel,
  pass: Pass,
) {
  for (const img of preview.querySelectorAll<HTMLImageElement>('img[data-md-src]')) {
    if (pass.cancelled) return;
    const raw = img.dataset.mdSrc ?? '';
    delete img.dataset.mdSrc;
    img.loading = 'lazy';
    const source = imageSource(docPath, raw);
    if (source.kind === 'url') img.src = source.url;
    else if (source.kind === 'file' && /\.svg$/i.test(source.path)) {
      try {
        const file = await backend.readFile(...onDisk(root, source.path));
        if (pass.cancelled) return;
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.text)}`;
      } catch {
        if (pass.cancelled) return;
        placeholder(img, source.path, label);
      }
    } else placeholder(img, source.kind === 'file' ? source.path : raw, label);
  }
}
